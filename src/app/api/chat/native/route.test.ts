// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
const metrics = vi.hoisted(()=>({beginChatRequest:vi.fn(),beginNativeSample:vi.fn(()=>sample),finishChatRequest:vi.fn(),
  recordApiRequest:vi.fn(),recordUpstreamRequest:vi.fn(),recordFirstToken:vi.fn()}));
const sample=vi.fn();
vi.mock("@/lib/metrics",()=>metrics);
vi.mock("@/lib/config",()=>({SERVER_CONFIG:{baseUrl:"http://router.invalid"}}));
vi.mock("@/lib/runtimeSecret",()=>({getServerApiKey:()=>"server-only"}));
import { POST } from "./route";
const model="DeepSeek-V4.1-Flash-1214-W8A8";
const messages=[{role:"user",content:"test"}];
function ask(overrides={}) {
  return POST(new Request("http://localhost/api/chat/native",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({model,stream:true,max_output_tokens:2048,messages,...overrides})}));
}
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();vi.clearAllMocks();});
function chunk(delta:object,finish_reason:string|null=null) {
  return "data: "+JSON.stringify({model,choices:[{delta,finish_reason}]})+"\r\n\r\n";
}
const stop=chunk({},"stop")+'data: '+JSON.stringify({model,choices:[],usage:{prompt_tokens:4,completion_tokens:2}})+'\n\ndata: [DONE]\n\n';
function mock(frames:string[]) {
  const now=vi.spyOn(performance,"now").mockReturnValue(0);
  const fetcher=vi.fn<(url:string,opts:RequestInit)=>Promise<Response>>(async()=>new Response(new ReadableStream({
    pull(c) {
      const f=frames.shift();
      if (f===undefined) {c.close();return;}
      now.mockReturnValue(performance.now()+100);
      c.enqueue(new TextEncoder().encode(f));
    }
  },{highWaterMark:0}),{headers:{"Content-Type":"text/event-stream"}}));
  vi.stubGlobal("fetch",fetcher);
  return fetcher;
}
it.each([false,true])("measures first generated data only, thinking=%s",async thinking=>{
  const f=mock([": keepalive\n\n",chunk({role:"assistant",content:""}),
    ...(thinking?[chunk({reasoning_content:"private"})]:[]), chunk({content:"answer"}), stop]);
  const r=await ask(thinking?{enable_thinking:true}:{});
  const text=await r.text();
  expect(f).toHaveBeenCalledOnce();
  const [url,opts]=f.mock.calls[0];
  expect(url).toBe("http://router.invalid/v1/chat/completions");
  expect(JSON.parse(String(opts.body))).toEqual({model,messages,max_tokens:2048,stream:true,
    stream_options:{include_usage:true},chat_template_kwargs:{enable_thinking:thinking}});
  expect(text).not.toMatch(/private|server-only/);
  expect(text).toContain('"ttft_ms":300');
  expect(text).toContain(thinking?'"first":"reasoning"':'"first":"content"');
  expect(text).toContain('"completion_tokens":2');
  expect(text).toContain('[DONE]');
  expect(metrics.recordFirstToken).toHaveBeenCalledExactlyOnceWith(thinking,0.3);
  expect(sample).toHaveBeenCalledExactlyOnceWith(true,300,thinking?400:300,{prompt_tokens:4,completion_tokens:2});
  expect(metrics.finishChatRequest).toHaveBeenCalledOnce();
});
it("rejects reasoning when disabled and does not retry",async()=>{
  const f=mock([chunk({reasoning:"private"}),stop]);
  await expect((await ask()).text()).rejects.toThrow(/interrupted/);
  expect(metrics.recordFirstToken).not.toHaveBeenCalled();
  expect(f).toHaveBeenCalledOnce();
});
it("does not turn an interrupted response into a success",async()=>{
  mock([chunk({content:"partial"})]);
  await expect((await ask()).text()).rejects.toThrow(/interrupted/);
  expect(sample).toHaveBeenCalledExactlyOnceWith(false,100,100,undefined);
});
it("rejects unsupported client options before dispatch",async()=>{
  const f=mock([]);
  for (const bad of [{model:"x"},{enable_thinking:1},{enable_thinking:null},{tools:[]},{messages:[]},{max_output_tokens:9999}])
    expect((await ask(bad)).status).toBe(400);
  expect(f).not.toHaveBeenCalled();
});
it("drains the HTTP response after DONE without aborting the connection",async()=>{
  let drained=false;
  const cancelled=vi.fn();
  const f=vi.fn<(url:string,opts:RequestInit)=>Promise<Response>>(async()=>{
    const stream=new ReadableStream<Uint8Array>({
      start(c){c.enqueue(new TextEncoder().encode(chunk({content:"ok"})+stop));},
      pull(c){drained=true;c.close();},
      cancel:cancelled,
    },{highWaterMark:0});
    return new Response(stream,{headers:{"Content-Type":"text/event-stream"}});
  });
  vi.stubGlobal("fetch",f);
  expect(await (await ask()).text()).toContain("[DONE]");
  expect(drained).toBe(true);
  expect(cancelled).not.toHaveBeenCalled();
  expect(f.mock.calls[0][1].signal?.aborted).toBe(false);
});
it("still aborts a genuinely cancelled upstream",async()=>{
  const cancel=vi.fn();
  const f=vi.fn<(url:string,opts:RequestInit)=>Promise<Response>>(async()=>new Response(
    new ReadableStream({cancel}),{headers:{"Content-Type":"text/event-stream"}}));
  vi.stubGlobal("fetch",f);
  await (await ask()).body!.cancel();
  expect(cancel).toHaveBeenCalledOnce();
  expect(f.mock.calls[0][1].signal?.aborted).toBe(true);
  expect(metrics.finishChatRequest).toHaveBeenCalledOnce();
});
it("rejects extra data arriving after the terminal event",async()=>{
  mock([chunk({content:"first"})+stop,chunk({content:"after"})]);
  await expect((await ask()).text()).rejects.toThrow(/interrupted/);
  expect(sample).toHaveBeenCalledExactlyOnceWith(false,100,100,undefined);
});
