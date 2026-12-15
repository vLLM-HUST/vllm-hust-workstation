"""Opt-in, serial synthetic switch test. Never run from the health timer."""
import argparse
import json
import re
import subprocess
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def check(model, stream, history, origin):
    body = dict(model=model, messages=history, stream=stream, max_tokens=16, enable_thinking=False)
    request = Request(origin.rstrip("/") + "/api/chat", data=json.dumps(body).encode(),
                      headers={"User-Agent": "GenNova-Workstation-Client/1.0", "Content-Type": "application/json"})
    with build_opener(NoRedirect, ProxyHandler({})).open(request, timeout=30) as res:
        trace = res.headers.get("X-Trace-Id", "")
        assert res.status == 200 and re.fullmatch("[a-f0-9]{32}", trace)
        if stream:
            data = [line[5:].strip() for line in res if line.startswith(b"data:")]
            assert data and data.pop() == b"[DONE]"
            chunks = [json.loads(line) for line in data]
            answer = "".join((item["choices"][0]["delta"].get("content") or "")
                             for item in chunks if item.get("choices"))
        else:
            chunks = [json.load(res)]
            answer = chunks[0]["choices"][0]["message"]["content"]
        assert all(item.get("id") == trace for item in chunks)
        assert {item["model"] for item in chunks if item.get("model")} == {model}
        assert chunks[-1].get("model") == model
        assert chunks[-1]["choices"][0]["finish_reason"] == "stop" and answer.strip()
        return trace, answer


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    parser.add_argument("--idle-check")
    parser.add_argument("--model", action="append")
    args = parser.parse_args()
    if not (args.origin and args.idle_check and args.model and len(set(args.model)) >= 2):
        print("SKIP live: supply trusted origin, idle check and two or more distinct models")
        return
    traces = {}
    for i, model in enumerate(args.model):
        previous = args.model[i-1]
        messages = [{"role": "user", "content": "只回复数字7。"}]
        for stream, selected in [(False, previous), (True, model)]:
            if subprocess.run([args.idle_check], stdout=subprocess.DEVNULL, timeout=10).returncode:
                print("SKIP remaining live requests: busy")
                return
            trace, answer = check(selected, stream, messages, args.origin)
            assert trace not in traces
            traces[trace] = selected
            print(json.dumps(dict(reported=selected, stream=stream, trace=trace)), flush=True)
            messages.extend([dict(role="assistant", content=answer), dict(role="user", content="只重复上一个数字。")])
    print("PASS live: reported models and terminals only")


if __name__ == "__main__":
    main()
