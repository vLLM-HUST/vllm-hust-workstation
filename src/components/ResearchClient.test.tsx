import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import ResearchClient, { TimingSummary } from "./ResearchClient";

it("shows native clocks separately and never substitutes transport timing", async () => {
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  const host=document.createElement("div"); const root=createRoot(host);
  try {
    await act(async()=>root.render(<TimingSummary receipt={{total_ms: 1000, browser_total_ms: 2000, browser_receipt_fetch_ms: 300,
      native_timing: {status:"available", inference_ms:6, queue_ms:1, scheduled_to_first_token_ms:2, decode_ms:4}}} />));
    expect(host.textContent).toContain("6.0 ms");
    expect(host.textContent).toContain("1000.0 ms");
    expect(host.textContent).toContain("2000.0 ms");
    expect(host.textContent).toContain("300.0 ms");
    expect(host.textContent).toContain("不是纯 GPU");
    for (const native of [undefined, {status:"invalid"}, {status:"incomplete_sample", inference_ms:999}]) {
      await act(async()=>root.render(<TimingSummary receipt={{total_ms:1000, native_timing:native}} />));
      expect(host.textContent).toContain("不可用（非成功计时样本）");
      expect(host.textContent).not.toContain("999.0 ms");
    }
  } finally { await act(async()=>root.unmount()); }
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it("requires scoped credentials, keeps them out of storage and exposes raw request controls", async () => {
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  const fetch=vi.fn().mockResolvedValue(new Response(JSON.stringify({targets:[{id:"physical",model:"physical-model",engine_model:"actual-model",shared:true}, {id:"other",model:"other-model",engine_model:"actual-model",shared:true}]}),{status:200}));
  vi.stubGlobal("fetch",fetch);
  const host=document.createElement("div"); document.body.append(host);
  const root=createRoot(host);
  const set = (input: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,value);
    input.dispatchEvent(new Event("input",{bubbles:true}));
  };
  try {
    await act(async()=>root.render(<ResearchClient />));
    expect(fetch).not.toHaveBeenCalled();
    expect(host.textContent).toContain("将原始输入直接发送到指定后端");
    expect(host.textContent).not.toContain("首次部署");
    const input=host.querySelector<HTMLInputElement>('[aria-label="研究凭据"]')!;
    await act(async()=>set(input,"fixture-research-key"));
    await act(async()=>host.querySelector<HTMLButtonElement>("button")!.click());
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer fixture-research-key");
    expect(host.querySelector('[aria-label="原始 prompt"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="原始输入格式"]')).not.toBeNull();
    const stops=host.querySelector<HTMLInputElement>('[aria-label="停止序列"]')!;
    expect(stops.value).toBe("[]");
    await act(async()=>set(stops,'["END","\\n"]'));
    expect(host.textContent).toContain('"stop": [');
    expect(host.textContent).toContain('"END"');
    await act(async()=>set(stops,'[null]'));
    expect(host.textContent).toContain('不是有效 JSON 参数');
    await act(async()=>set(stops,'["END"]'));
    const prompt=host.querySelector<HTMLTextAreaElement>('[aria-label="原始 prompt"]')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(prompt,"raw fixture");
      prompt.dispatchEvent(new Event("input",{bubbles:true}));
    });
    const digest="5fae6d9e3bf4726980adb39bcaa10ca500158271adbc63392b35bb393357a317", trace="1".repeat(32);
    let clock=0;
    vi.spyOn(performance,"now").mockImplementation(()=>clock);
    fetch.mockImplementationOnce(async()=>{
      clock=100;
      return new Response('data: {"choices":[{"text":"ok","finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        {headers:{"x-research-trace-id":trace,"x-research-backend":"physical","x-research-prompt-sha256":digest}});
    });
    const receipt={state:"completed",trace_id:trace,target:"physical",model:"physical-model",engine_model:"actual-model",
      chat_template_applied:false,prompt_sha256:digest,done:true,finish_reasons:["stop"],
      output_text_sha256:"2689367b205c16ce32ed4200942b8b8b1e262dfc70d9bc9fbc77c49699a4f1df"};
    fetch.mockImplementationOnce(async()=>{ clock=900; return Response.json(receipt); });
    await act(async()=>[...host.querySelectorAll("button")].find(button=>button.textContent==="发送原始 prompt")!.click());
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
      expect(host.textContent).toContain("原始流正常结束");
    });
    const sent=JSON.parse(fetch.mock.calls[1][1].body);
    expect(sent.prompt).toBe("raw fixture");
    expect(sent.stop).toEqual(["END"]);
    expect(sent.messages).toBeUndefined();
    expect(host.textContent).toContain("原始流正常结束");
    expect(host.textContent).toContain('"browser_total_ms": 100');
    expect(host.textContent).toContain('"browser_receipt_fetch_ms": 800');
    expect(host.textContent).toContain("不能把 HTTP TTFT 当作 GPU 内核耗时");
    expect(host.textContent).toContain("公网访问时还包含 Cloudflare");
    expect(JSON.stringify(localStorage)).not.toContain("fixture-research-key");
    expect(JSON.stringify(sessionStorage)).not.toContain("fixture-research-key");
    expect(host.textContent).not.toContain("fixture-research-key");
    for (const mismatch of [{output_text_sha256:digest},{done:false},{finish_reasons:["length"]}]) {
      fetch.mockResolvedValueOnce(new Response('data: {"choices":[{"text":"ok","finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        {headers:{"x-research-trace-id":trace,"x-research-backend":"physical","x-research-prompt-sha256":digest}}));
      fetch.mockResolvedValueOnce(Response.json({...receipt,...mismatch}));
      await act(async()=>[...host.querySelectorAll("button")].find(button=>button.textContent==="发送原始 prompt")!.click());
      await vi.waitFor(async()=>{
        await act(async()=>{await new Promise(resolve=>setTimeout(resolve,5));});
        expect(host.textContent).toContain("输出摘要或结束状态与回执不一致");
      });
      expect(host.querySelector('[aria-label="分层计时"]')).toBeNull();
    }
    const selector=host.querySelector<HTMLSelectElement>('[aria-label="固定研究后端"]')!;
    await act(async()=>{ selector.value="other-model"; selector.dispatchEvent(new Event("change",{bubbles:true})); });
    expect(host.querySelector('[aria-label="分层计时"]')).toBeNull();
    expect(host.textContent).not.toContain('"browser_total_ms": 100');
    expect(host.textContent).toContain("未沿用上一后端计时");
    const logout=[...host.querySelectorAll("button")].find(button=>button.textContent==="退出研究权限")!;
    await act(async()=>logout.click());
    expect(host.querySelector('[aria-label="原始 prompt"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('[aria-label="研究凭据"]')!.value).toBe("");
  } finally { await act(async()=>root.unmount()); host.remove(); }
});
