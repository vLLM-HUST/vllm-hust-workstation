"""Workstation-only gateway contract. No production network, keys or state."""
import json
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


class BridgeTest(unittest.IsolatedAsyncioTestCase):
    def test_limits_and_dynamic_backend(self):
        routes = {route.public_name: route for route in seeds()}
        model = {"id": "new-model", "context_tokens": 65536, "max_output_tokens": 32768}
        ready = discovery.discover({"data": [
            model, dict(model, id="gone", ready=False), {"id": "missing", "max_model_len": 32768},
            dict(model, id="Sage-A1.5", capabilities={"context_tokens": 8192, "output_tokens": 2048}),
        ]}, routes)
        self.assertEqual([m.public_name for m in ready], ["Sage-A1.5", "new-model"])
        self.assertEqual([(m.max_context_tokens, m.max_output_tokens) for m in ready],
                         [(8192, 2048), (32768, 16384)])
        self.assertEqual(ready[1].backend_model, "new-model")
        self.assertEqual(ready[1].backend_url, discovery.BRIDGE)
        with self.assertRaises(ValueError):
            discovery.discover({"data": [model, model]}, routes)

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

    def test_model_switch_keeps_history_and_tool_turns_intact(self):
        history = [{"role": "assistant", "content": "old"}, {"role": "user", "content": "who?"}]
        payload = {"input": history}
        mark_model(payload, "new")
        self.assertIn("本轮模型：new", payload["input"][-1]["content"])
        self.assertEqual(history[-1]["content"], "who?")
        continuation = {"messages": history, "previous_response_id": "previous"}
        mark_model(continuation, "new")
        self.assertIs(continuation["messages"], history)

    def test_unknown_router_source_cannot_replace_a_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            source, release = Path(tmp) / "unknown.py", Path(tmp) / "release"
            source.write_text("pass")
            with self.assertRaises(ValueError):
                build(source, release)
            self.assertFalse(release.exists())
