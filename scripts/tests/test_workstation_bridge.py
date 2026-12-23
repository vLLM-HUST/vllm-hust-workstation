"""Workstation-only gateway contract. No production network, keys or state."""
import json
import os
from unittest.mock import patch
from dataclasses import dataclass
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import AsyncMock, Mock

BRIDGE_DIR = Path(__file__).resolve().parents[2] / "deploy" / "workstation-bridge"
sys.path.insert(0, str(BRIDGE_DIR))
try:
    import ws_discovery as discovery
    from model_context import mark_model
    from prepare import build
finally:
    sys.path.pop(0)


@dataclass(frozen=True)
class Route:
    public_name: str
    backend_url: str
    backend_id: str
    backend_model: str
    display_name: str
    aliases: tuple
    max_active_requests: int
    max_context_tokens: int
    max_output_tokens: int = 512


def seeds():
    config = json.loads((BRIDGE_DIR / "routes.example.json").read_text())
    result = []
    for row in config["models"]:
        row["public_name"] = row.pop("id")
        row.pop("hardware", None)
        result.append(Route(**row))
    return result


@patch.dict(os.environ, WORKSTATION_MODEL_ORIGIN="https://models.example.org")
class BridgeTest(unittest.IsolatedAsyncioTestCase):
    def test_server_generated_entry(self):
        rid="ab"*16
        for route,label in (("/v1/chat/completions","web"),("/v1/responses","ws"),
                            ("/workstation/v1/chat/completions","ws")):
            self.assertEqual(discovery.entry_headers(route,rid),{"Idempotency-Key":label+"."+rid})
        self.assertEqual(discovery.entry_headers("/v1/models",rid),{})
        with self.assertRaises(ValueError):
            discovery.entry_headers("/v1/responses","client")
        self.assertIn("**entry_headers(entry, trace_id)", (BRIDGE_DIR/"gnd_router.patch").read_text())

    def test_origin_binding(self):
        for url in ("https://wrong.example.org", "http://models.example.org", "https://user@models.example.org"):
            with patch.dict(os.environ, WORKSTATION_MODEL_ORIGIN=url), self.assertRaises(ValueError):
                discovery.Discovery(seeds(), Mock())

    def test_client_identity(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "project"
            path.write_text("example")
            with patch.dict(os.environ, WORKSTATION_MODEL_KEY_FILE=str(path)):
                options = discovery.client_options()
                self.assertEqual(options["headers"]["Authorization"], "Bearer example")
                self.assertFalse(options["follow_redirects"])
                self.assertTrue(options["verify"].check_hostname)

    def test_context_tracks_live_catalogue_and_project_policy(self):
        routes = {route.public_name: route for route in seeds()}
        for name in ("Sage-A1.5", "new-model"):
            for context, restricted, expected in [
                (1048576, None, 1048576), (1048576, 8192, 8192),
                (65536, 1048576, 65536), (32768, None, 32768),
            ]:
                model = dict(id=name, context_tokens=context, max_output_tokens=393216,
                             capabilities={"context_tokens": restricted})
                route, = discovery.discover({"data": [model]}, routes)
                self.assertEqual(route.max_context_tokens, expected)
                self.assertEqual(route.max_output_tokens, min(expected, 393216))

    def test_catalogue_context_fits_public_profile(self):
        routes = {route.public_name: route for route in seeds()}
        for size, expected in [(2**53 - 1, 2**53 - 1), (2**53, None)]:
            item = dict(id="new", max_model_len=size, max_output_tokens=8192,
                        capabilities={"output_tokens": None})
            ready = discovery.discover({"data": [item]}, routes)
            self.assertEqual([r.max_context_tokens for r in ready],
                             [] if expected is None else [expected])
        item["context_tokens"] = 4096
        route, = discovery.discover({"data": [item]}, routes)
        self.assertEqual((route.max_context_tokens, route.max_output_tokens), (4096, 4096))

    def test_limits_and_dynamic_backend(self):
        routes = {route.public_name: route for route in seeds()}
        model = {"id": "new-model", "context_tokens": 65536, "max_output_tokens": 32768}
        ready = discovery.discover({"data": [
            model, dict(model, id="gone", ready=False), {"id": "missing", "max_model_len": 32768},
            dict(model, id="Sage-A1.5", capabilities={"context_tokens": 8192, "output_tokens": 2048}),
        ]}, routes)
        self.assertEqual([m.public_name for m in ready], ["Sage-A1.5", "new-model"])
        self.assertEqual([(m.max_context_tokens, m.max_output_tokens) for m in ready],
                         [(8192, 2048), (65536, 32768)])
        self.assertEqual(ready[1].backend_model, "new-model")
        self.assertEqual(ready[1].backend_url, discovery.origin())
        with self.assertRaises(ValueError):
            discovery.discover({"data": [model, model]}, routes)

    def test_all_declared_context_limits_apply(self):
        routes = {route.public_name: route for route in seeds()}
        model = {"id": "Sage-A1.5", "max_output_tokens": 16384}
        for limits, expected in [
            ({"context_tokens": 32768, "max_model_len": 4096,
              "capabilities": {"context_tokens": 8192}}, 4096),
            ({"context_tokens": 2048, "max_model_len": 8192}, 2048),
            ({"context_tokens": None, "max_model_len": 8192}, 8192),
            ({"context_tokens": 8192}, 8192),
        ]:
            with self.subTest(limits=limits):
                route, = discovery.discover({"data": [dict(model, **limits)]}, routes)
                self.assertEqual((route.max_context_tokens, route.max_output_tokens),
                                 (expected, expected))

    def test_invalid_secondary_limit_does_not_publish_a_larger_window(self):
        routes = {route.public_name: route for route in seeds()}
        valid = {"id": "healthy", "context_tokens": 32768, "max_output_tokens": 4096}
        for limit in (0, -1, False, "8192", 512):
            with self.subTest(limit=limit):
                invalid = dict(valid, id="limited", max_model_len=limit)
                models = discovery.discover({"data": [invalid, valid]}, routes)
                self.assertEqual([m.public_name for m in models], ["healthy"])

    async def test_transient_error_expiration_and_empty_snapshot(self):
        publish = Mock()
        worker = discovery.Discovery(seeds(), publish)
        client = AsyncMock()
        response = Mock()
        response.json.return_value = {"data": [{"id": "new", "max_model_len": 32768,
                                                 "max_output_tokens": 16384}]}
        client.get.return_value = response
        await worker.refresh(client)
        client.get.side_effect = TimeoutError()
        await worker.refresh(client)
        self.assertEqual(publish.call_count, 1)
        worker.last_success -= discovery.STALE + 1
        await worker.refresh(client)
        publish.assert_called_with([])
        client.get.side_effect = None
        await worker.refresh(client)
        response.json.return_value = {"data": []}
        await worker.refresh(client)
        publish.assert_called_with([])
        self.assertEqual(publish.call_count, 4)

    def test_route_identity_never_changes_conversation(self):
        from copy import deepcopy
        for field in ("messages", "input"):
            for tail in ("who?", [{"type": "input_text", "text": "next"}]):
                for prior in ([], [{"role": "assistant", "content": "old"}],
                              [{"role": "tool", "content": "output"}]):
                    payload = {field: [{"role": "system", "content": "original"}, *prior,
                                       {"role": "user", "content": tail}]}
                    before = deepcopy(payload)
                    mark_model(payload, "new")
                    self.assertEqual(payload, before)

    def test_unknown_router_source_cannot_replace_a_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            source, release = Path(tmp) / "unknown.py", Path(tmp) / "release"
            source.write_text("pass")
            with self.assertRaises(ValueError):
                build(source, release)
            self.assertFalse(release.exists())
