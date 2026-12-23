"""Workstation's local GenNova-D catalogue. No user input controls the origin."""
import asyncio
import logging
import os
import ssl
from pathlib import Path
from urllib.parse import urlsplit
import re
import time
from dataclasses import replace

def origin():
    url = os.environ["WORKSTATION_MODEL_ORIGIN"]
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username is not None
            or parsed.query or parsed.fragment or parsed.path or "\\" in url
            or any(c.isspace() for c in url)):
        raise ValueError("Expected a dedicated HTTPS origin")
    return url


def client_options():
    key = Path(os.environ["WORKSTATION_MODEL_KEY_FILE"]).read_text().strip()
    if not key or any(c.isspace() for c in key):
        raise ValueError("Invalid model credential")
    return dict(verify=ssl.create_default_context(cafile=os.getenv("WORKSTATION_MODEL_CA")),
                follow_redirects=False, headers={"Authorization": "Bearer " + key})



POLL = 15
STALE = 45
SAFE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}(?:/[A-Za-z0-9][A-Za-z0-9_.-]{0,127})?")
LOG = logging.getLogger("sage-codex-router")


def bounded(value, default, upper):
    if value is None:
        return default
    if type(value) is not int or value <= 0:
        raise ValueError("invalid model limit")
    return min(value, upper)


def discover(doc, seeds):
    items = doc["data"]
    if not isinstance(items, list) or len(items) > 512:
        raise ValueError("invalid model list")
    reserved = {a for route in seeds.values() for a in route.aliases}
    ready = {}
    for item in items:
        if item.get("ready", True) is not True or item.get("object", "model") != "model":
            continue
        name = item["id"]
        if not SAFE_NAME.fullmatch(name) or name in reserved or name in ready:
            raise ValueError("invalid or duplicated model ID")
        base = seeds.get(name)
        if base is None:
            base = replace(seeds["Sage-A1.5"], public_name=name, backend_id="gnd-" + name,
                           display_name=name + " (GenNova-D)", backend_model=name, aliases=(),
                           max_active_requests=8)
        # Seed configuration defines identity, aliases and concurrency only.
        # Project limits can be lower than the engine's declared capability.
        caps = item.get("capabilities") or {}
        if not isinstance(caps, dict):
            continue
        # The engine and the project may both declare limits. Neither can
        # raise the other limit, even if both top-level fields are present.
        contexts = [v for v in (item.get("context_tokens"), item.get("max_model_len"),
                                caps.get("context_tokens")) if v is not None]
        outputs = [v for v in (item.get("max_output_tokens"), caps.get("output_tokens"))
                   if v is not None]
        if (not contexts or item.get("max_output_tokens") is None
                or any(type(v) is not int or v <= 0 for v in contexts + outputs)):
            continue
        length = min(contexts)
        if not 512 < length < 2**53:
            continue
        output = min(length, *outputs)
        concurrency = bounded(item.get("max_active_requests"), base.max_active_requests,
                              base.max_active_requests)
        ready[name] = replace(base, max_context_tokens=length, max_output_tokens=output,
                              max_active_requests=concurrency)
    # Stable core order even when the bridge orders workers by availability.
    return [ready[m] for m in dict.fromkeys([*seeds, *ready]) if m in ready]


class Discovery:
    def __init__(self, seeds, publish):
        self.origin = origin()
        if not seeds or any(r.backend_url != self.origin for r in seeds) or \
                "Sage-A1.5" not in {r.public_name for r in seeds}:
            raise ValueError("unexpected Workstation bridge configuration")
        self.seeds = {seed.public_name: seed for seed in seeds}
        self.publish = publish
        self.last_success = None
        self.current = None

    async def refresh(self, client):
        try:
            res = await client.get(self.origin + "/v1/models", timeout=3.0, follow_redirects=False)
            res.raise_for_status()
            models = discover(res.json(), self.seeds)
            self.last_success = time.monotonic()
        except Exception as exc:
            LOG.warning("Workstation discovery failed (%s)", type(exc).__name__)
            if self.last_success is not None and time.monotonic() - self.last_success < STALE:
                return
            models = []
        if models != self.current:
            self.publish(models)
            self.current = models
            LOG.info("Workstation ready models=%s", [m.public_name for m in models])

    async def poll(self, client):
        while True:
            await asyncio.sleep(POLL)
            await self.refresh(client)



def entry_headers(route, trace_id):
    """Bind the original loopback path, independently of the upstream protocol."""
    label = {"/v1/chat/completions": "web", "/v1/responses": "ws",
             "/workstation/v1/chat/completions": "ws"}.get(route)
    if label is None:
        return {}
    if not re.fullmatch(r"[0-9a-f]{32}", trace_id):
        raise ValueError("Invalid router trace")
    return {"Idempotency-Key": label + "." + trace_id}
