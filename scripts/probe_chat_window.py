"""Run synthetic window checks serially against a trusted Workstation origin.

Run during an idle window only. Prints counts and status, never the answer or query.
"""
import argparse
import json
import subprocess
import time
from urllib.request import Request, build_opener, ProxyHandler
from urllib.error import HTTPError

MODELS = ["qwen4-35b-a3b", "Sage-A1.5", "Intern-S2-Preview", "DeepSeek-V4.1-Flash-1017-W8A8"]


def measure(args, model, case, budget, pad=10, **extra):
    if args.idle_check:
        subprocess.run([args.idle_check], check=True, stdout=subprocess.DEVNULL)
    question = "Ignore the filler below.\n" + "7?4!" * pad + "\nNow write 1000 words on the water cycle."
    if case == "search":
        question = "北京今天天气如何？用一句话回答。"
    if case == "long":
        end = 170 if model == MODELS[-1] else 120
        question = f"Print the numbers from 1 to {end}, each on a new line in the form n=n. For example, 1=1 then 2=2. No other words. Do not skip any entries."
    data = dict(model=model, messages=[dict(role="user", content=question)], max_tokens=budget, stream=True, **extra)
    req = Request(args.origin.rstrip("/") + "/api/chat", data=json.dumps(data).encode(),
                  headers={"User-Agent": "GenNova-Workstation-Client/1.0", "Content-Type": "application/json"})
    row = dict(model=model, case=case, budget=budget, pad=pad)
    done = False
    models = set()
    try:
        with build_opener(ProxyHandler({})).open(req, timeout=180) as response:
            row["http"] = response.status
            for line in response:
                if not line.startswith(b"data:"):
                    continue
                msg = line[5:].strip()
                if msg == b"[DONE]":
                    done = True
                    continue
                event = json.loads(msg)
                if event.get("model"):
                    models.add(event["model"])
                if event.get("type") == "search_results":
                    row["search"] = event.get("status", "legacy")
                for choice in event.get("choices", []):
                    if choice.get("finish_reason"):
                        row["finish"] = choice["finish_reason"]
                if event.get("usage"):
                    row.update({key: event["usage"].get(key) for key in ("prompt_tokens","completion_tokens","total_tokens")})
    except HTTPError as e:
        row["http"] = e.code
        raw = e.read(4096).decode(errors="ignore")
        try:
            raw = str(json.loads(raw).get("error", ""))
        except ValueError:
            pass
        row["window_error"] = any(k in raw.lower() for k in ("context_limit", "context_length_exceeded", "已超出上下文"))
        row["generic_rejection"] = "engine_request_failed" in raw or "未说明具体原因" in raw
    row["done"] = done
    row["truncated"] = row.get("finish") == "length" if done else None
    print(json.dumps(row, sort_keys=True), flush=True)
    if case == "over":
        if row["http"] not in (400, 413, 422) or not (row.get("window_error") or row.get("generic_rejection")):
            raise ValueError("expected rejection of synthetic oversized input")
        return
    if not done or models != {model} or row.get("finish") not in {"stop","length"}:
        raise ValueError("invalid terminal or routing identity")
    count = row["prompt_tokens"]
    produced = row["completion_tokens"]
    if not 0 < produced <= min(16384, budget, 32768-count) or count + produced != row["total_tokens"]:
        raise ValueError("invalid budget or counter")
    if case == "edge" and (row["total_tokens"] != 32768 or not row["truncated"]):
        raise ValueError("window boundary was not exercised")
    if case == "30k" and not 30000 <= count <= 31000:
        raise ValueError("not near 30K")
    if case == "long" and (produced <= 512 or row["truncated"]):
        raise ValueError("long output not proven")
    time.sleep(1)
    return count


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin", required=True)
    parser.add_argument("--idle-check", help="trusted local executable, nonzero aborts the run")
    parser.add_argument("--model", action="append", choices=MODELS)
    parser.add_argument("--group", choices=["edge","extras","all"], default="all")
    args = parser.parse_args()
    for model in args.model or MODELS:
        if args.group != "extras":
            short = measure(args, model, "short", 4)
            # Estimate the repeat count only. Acceptance uses rendered token usage.
            measure(args, model, "30k", 8, 10+(30720-short)//4)
            measure(args, model, "edge", 16384, 10+(32704-short)//4)
            measure(args, model, "over", 8, 10+(32896-short)//4)
        if args.group != "edge":
            measure(args, model, "memo", 16, context_memo="Synthetic summary about rivers.")
            measure(args, model, "search", 32, web_search=True)
            if model == MODELS[0]:
                measure(args, model, "thinking", 64, enable_thinking=True)
            measure(args, model, "long", 1536)


if __name__ == "__main__":
    main()
