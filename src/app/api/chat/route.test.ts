// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const metrics = vi.hoisted(() => ({
  beginChatRequest: vi.fn(),
  estimateTokenCount: vi.fn(() => 7),
  finishChatRequest: vi.fn(),
  recordApiRequest: vi.fn(),
  recordUpstreamRequest: vi.fn(),
}));
const webSearch = vi.hoisted(() => ({ getWebSearchContext: vi.fn() }));

vi.mock("@/lib/config", () => ({
  SERVER_CONFIG: { baseUrl: "http://upstream.invalid" },
}));
vi.mock("@/lib/runtimeSecret", () => ({ getServerApiKey: () => "test-key" }));
vi.mock("@/lib/server/webSearch", () => webSearch);
vi.mock("@/lib/metrics", () => metrics);

import { POST } from "./route";

const RESPONSES_SSE = [
  'data: {"type":"response.created","response":{"model":"Qwen3.8-27B"}}',
  'data: {"type":"response.reasoning_text.delta","delta":"先分析。"}',
  'data: {"type":"response.reasoning_text.delta","delta":"再确认。"}',
  'data: {"type":"response.output_text.delta","delta":"答案。"}',
  'data: {"type":"response.completed","response":{"model":"Qwen3.8-27B"}}',
  "",
].join("\n\n");

function request(stream = true, overrides: Record<string, unknown> = {}): NextRequest {
  return new NextRequest("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "测试" }],
      model: "Qwen/Qwen3.8-27B",
      stream,
      ...overrides,
    }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  metrics.estimateTokenCount.mockReturnValue(7);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Responses API chat adapter", () => {
  it("forwards the unconfigured browser fallback and preserves a long native-thinking stream to final answer", async () => {
    vi.stubEnv("WORKSTATION_DEFAULT_MAX_TOKENS", undefined);
    try {
      const reasoning = "原生思考增量。".repeat(5000);
      const events = [
        {type:"response.reasoning_text.delta",delta:reasoning},
        {type:"response.output_text.delta",delta:"最终答案：4 GiB，分别翻倍均为8 GiB。"},
        {type:"response.completed",response:{status:"completed",usage:{output_tokens:8192}}},
      ];
      const fetch = vi.fn().mockResolvedValue(new Response(events.map(event=>
        'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{"Content-Type":"text/event-stream"}}));
      vi.stubGlobal("fetch",fetch);
      const text = await (await POST(request(true,{enable_thinking:true}))).text();
      expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
        max_output_tokens:32768,chat_template_kwargs:{enable_thinking:true},stream:true,
      });
      expect(text).toContain(reasoning);
      expect(text).toContain('最终答案：4 GiB');
      expect(text).toContain('"finish_reason":"stop"');
      expect(text).toContain('"completion_tokens":8192');
      expect(text).toContain('[DONE]');
      expect(metrics.finishChatRequest).toHaveBeenCalledWith(expect.objectContaining({status:"completed"}));
    } finally { vi.unstubAllEnvs(); }
  });

  it.each([
    [["内部分析", "</th", "ink>", "最终答", "案"], "最终答案", "stop", "completed"],
    [["内部分析", "</thin"], "", "length", "truncated"],
  ])("filters implicit reasoning from SSE content %#", async (chunks, expected, finish, status) => {
    vi.stubEnv("WORKSTATION_IMPLICIT_THINKING_MODELS", "Test/Other, Qwen/Qwen3.8-27B");
    const end = finish === "stop"
      ? { type: "response.completed", response: { status: "completed" } }
      : { type: "response.incomplete", response: {
        status: "incomplete", incomplete_details: { reason: "max_output_tokens" },
      } };
    const events = [
      ...chunks.map(delta => ({ type: "response.output_text.delta", delta })), end,
    ];
    const upstream = events.map(event => `data: ${JSON.stringify(event)}\n\n`).join("");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(upstream)));

    const text = await (await POST(request(true, { enable_thinking: true }))).text();
    expect(text).not.toContain("内部分析");
    expect(text).not.toContain("</thin");
    const payloads = text.split("\n").filter(line => line.startsWith("data: {"))
      .map(line => JSON.parse(line.slice(6)));
    const publicChunks = payloads.map(payload => payload.choices[0].delta.content)
      .filter(Boolean);
    expect(publicChunks.join("")).toBe(expected);
    if (expected) expect(publicChunks).toEqual(["最终答", "案"]);
    expect(payloads.at(-1)?.completion.status).toBe(status);
    expect(text).toContain('[DONE]');
  });

  it.each([
    [true, "内部分析</think>答案", "答案"],
    [false, "无需思考标记的答案", "无需思考标记的答案"],
  ])("filters the configured format in non-streaming mode, thinking=%s", async (enabled, raw, expected) => {
    vi.stubEnv("WORKSTATION_IMPLICIT_THINKING_MODELS", "Qwen/Qwen3.8-27B");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ status: "completed", output_text: raw })
    ));
    const response = await POST(request(false, { enable_thinking: enabled }));
    expect(response.status).toBe(200);
    expect((await response.json()).choices[0].message).toMatchObject({ content: expected, reasoning: "" });
  });

  it("keeps native structured reasoning separate for a configured model", async () => {
    vi.stubEnv("WORKSTATION_IMPLICIT_THINKING_MODELS", "Qwen/Qwen3.8-27B");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(RESPONSES_SSE)));
    const text = await (await POST(request())).text();
    expect(text).toContain('"reasoning":"先分析。"');
    expect(text).toContain('"content":"答案。"');
    expect(text).not.toContain('"content":"先分析。"');
  });

  it("passes the real default budget and thinking flag to fetch", async () => {
    vi.stubEnv("WORKSTATION_DEFAULT_MAX_TOKENS", "32768");
    const fetch = vi.fn().mockResolvedValue(Response.json({status:"completed",output_text:"答案"}));
    vi.stubGlobal("fetch",fetch);
    const response = await POST(request(false,{enable_thinking:true}));
    expect(response.status).toBe(200);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      max_output_tokens:32768,chat_template_kwargs:{enable_thinking:true},
    });
    vi.unstubAllEnvs();
  });

  it.each([
    ["", "response.completed", {status:"completed"}, "stop", "empty"],
    ["部分正文", "response.incomplete", {status:"incomplete",incomplete_details:{reason:"max_output_tokens"}}, "length", "truncated"],
    ["部分正文", "response.failed", {status:"failed"}, "error", "failed"],
    ["部分正文", "response.cancelled", {status:"cancelled"}, "cancelled", "cancelled"],
    ["部分正文", null, {}, "incomplete", "interrupted"],
  ])("preserves terminal semantics %s / %s", async (content,type,response,finish,status) => {
    const events = [{type:"response.reasoning_text.delta",delta:"思考不是最终答案"},
      ...(content ? [{type:"response.output_text.delta",delta:content}] : []),
      ...(type ? [{type,response}] : [])];
    vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(events.map(e => 'data: '+JSON.stringify(e)+'\r\n\r\n').join(''),
      {headers:{"Content-Type":"text/event-stream"}})));
    const text = await (await POST(request())).text();
    expect(text).toContain('"finish_reason":"'+finish+'"');
    expect(text).toContain('"status":"'+status+'"');
    expect(text).toContain('[DONE]');
    expect(metrics.finishChatRequest).toHaveBeenCalledWith(expect.objectContaining({status:"failed"}));
    expect(text).not.toContain('"content":"思考不是最终答案"');
  });

  it("reports a mid-stream read failure without losing partial answer", async () => {
    let read = 0;
    const upstream = new ReadableStream({pull(controller) {
      if (read++ === 0) controller.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"部分答案"}\n\n'));
      else controller.error(new Error('synthetic disconnect'));
    }});
    vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(upstream)));
    const text = await (await POST(request())).text();
    expect(text).toContain('部分答案');
    expect(text).toContain('"finish_reason":"error"');
    expect(text).not.toContain('"finish_reason":"stop"');
  });

  it("propagates browser cancellation to the upstream reader and fetch signal", async () => {
    const cancel = vi.fn();
    const upstream = new ReadableStream({cancel});
    const fetch = vi.fn().mockResolvedValue(new Response(upstream));
    vi.stubGlobal("fetch",fetch);
    const response = await POST(request());
    await response.body!.cancel('synthetic user stop');
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    expect(cancel).toHaveBeenCalled();
    expect(metrics.finishChatRequest).toHaveBeenCalledWith(expect.objectContaining({status:"failed"}));
  });
  it("converts Responses reasoning and answer deltas to chat chunks", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(RESPONSES_SSE, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        })
      )
    );

    const response = await POST(request());
    const responseText = await response.text();
    expect(responseText).toContain('"reasoning":"先分析。"');
    expect(responseText).toContain('"content":"答案。"');
    expect(responseText).toContain('"model":"Qwen3.8-27B"');
    expect(responseText).toContain("data: [DONE]");
    expect(metrics.estimateTokenCount).toHaveBeenCalledWith("先分析。再确认。\n答案。");
    expect(metrics.finishChatRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "Qwen/Qwen3.8-27B",
        approxTokens: 7,
        status: "completed",
      })
    );
  });

  it("counts both reasoning and answer text in non-stream responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          id: "resp-test",
          status: "completed",
          model: "Qwen3.8-27B",
          output: [
            { type: "reasoning", content: [{ type: "reasoning_text", text: "分析" }] },
            { type: "message", content: [{ type: "output_text", text: "答案" }] },
          ],
        })
      )
    );

    const response = await POST(request(false));
    expect(response.status).toBe(200);
    expect(metrics.estimateTokenCount).toHaveBeenCalledWith("分析\n答案");
    expect(await response.json()).toMatchObject({
      model: "Qwen3.8-27B",
      choices: [{ message: { reasoning: "分析", content: "答案" } }],
    });
  });

  it("sends request-level model selection through the Responses wire format", async () => {
    const upstreamFetch = vi.fn().mockResolvedValue(
      Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "好" }] }] })
    );
    vi.stubGlobal("fetch", upstreamFetch);

    await POST(request(false, { model: "sage-auto", max_tokens: 77, enable_thinking: false }));
    expect(upstreamFetch.mock.calls[0][0]).toBe("http://upstream.invalid/v1/responses");
    const upstreamBody = JSON.parse(
      (upstreamFetch.mock.calls[0][1] as RequestInit).body as string
    );
    expect(upstreamBody).toMatchObject({
      model: "sage-auto",
      input: expect.any(Array),
      stream: false,
      max_output_tokens: 77,
      chat_template_kwargs: { enable_thinking: false },
    });
    expect(upstreamBody).not.toHaveProperty("messages");
    expect(upstreamBody).not.toHaveProperty("max_tokens");
    expect(upstreamBody).not.toHaveProperty("enable_thinking");
  });
});

describe("chat search context injection", () => {
  it.each(["Intern-S2-Preview", "Sage-A1.5", "DeepSeek-V4.1-Flash-1017-W8A8", "qwen4-35b-a3b"])(
    "retrieves text for %s without sending the memo to search", async model => {
      vi.stubEnv("WORKSTATION_BRIDGE_TEXT_DEFAULT", "1");
      webSearch.getWebSearchContext.mockResolvedValue({ attempted: true, results: [], context: "fixture", query: "测试" });
      const upstream = vi.fn().mockResolvedValue(Response.json({ status: "completed", output_text: "ok" }));
      vi.stubGlobal("fetch", upstream);
      const result = await POST(request(false, { model, web_search: true, context_memo: "private" }));
      expect(result.status).toBe(200);
      expect(webSearch.getWebSearchContext).toHaveBeenCalledWith("测试", true);
      const payload = JSON.parse(upstream.mock.calls[0][1].body);
      expect(payload.context_memo).toBeUndefined();
      expect(payload.input[0].content).toMatch(/private[\s\S]*fixture[\s\S]*测试/);
    });

  it("leaves plain chats unchanged and respects explicit system messages", async () => {
    vi.stubEnv("WORKSTATION_SYSTEM_PROMPT", "");
    const upstream = vi.fn().mockImplementation(() => Response.json({ status: "completed", output_text: "ok" }));
    vi.stubGlobal("fetch", upstream);
    const messages = [{ role: "user", content: "hello" }];
    await POST(request(false, { messages }));
    expect(JSON.parse(upstream.mock.calls[0][1].body).input).toEqual(messages);
    vi.stubEnv("WORKSTATION_SYSTEM_PROMPT", "optional");
    messages.unshift({ role: "system", content: "custom" });
    await POST(request(false, { messages }));
    expect(JSON.parse(upstream.mock.calls[1][1].body).input).toEqual(messages);
  });
  const question = "请只用一句中文回答：天空为什么是蓝色？";

  it("leaves the original question untouched when retrieval has no relevant result", async () => {
    webSearch.getWebSearchContext.mockResolvedValue({
      enabled: true,
      attempted: true,
      mode: "workstation-context",
      query: "天空为什么是蓝色",
      results: [],
      context: "",
    });
    const upstreamFetch = vi.fn().mockResolvedValue(
      Response.json({
        status: "completed",
        output: [
          { type: "message", content: [{ type: "output_text", text: "蓝光更容易被大气散射。" }] },
        ],
      })
    );
    vi.stubGlobal("fetch", upstreamFetch);

    const response = await POST(
      request(false, {
        web_search: true,
        messages: [{ role: "user", content: question }],
      })
    );
    const upstreamBody = JSON.parse(
      (upstreamFetch.mock.calls[0][1] as RequestInit).body as string
    );
    expect(upstreamBody.input.at(-1)).toEqual({ role: "user", content: question });
    expect(await response.json()).toMatchObject({
      search: { query: "天空为什么是蓝色", results: [] },
    });
  });

  it("injects only the relevance-gated context while preserving the user question", async () => {
    const context = "【联网搜索参考】相关结果。";
    webSearch.getWebSearchContext.mockResolvedValue({
      enabled: true,
      attempted: true,
      mode: "workstation-context",
      query: "天空为什么是蓝色",
      results: [
        { title: "天空为何呈蓝色", url: "https://example.com/sky", snippet: "瑞利散射" },
      ],
      context,
    });
    const upstreamFetch = vi.fn().mockResolvedValue(
      Response.json({
        status: "completed",
        output: [
          { type: "message", content: [{ type: "output_text", text: "蓝光更容易被大气散射。" }] },
        ],
      })
    );
    vi.stubGlobal("fetch", upstreamFetch);

    await POST(
      request(false, {
        web_search: true,
        messages: [{ role: "user", content: question }],
      })
    );
    const upstreamBody = JSON.parse(
      (upstreamFetch.mock.calls[0][1] as RequestInit).body as string
    );
    expect(upstreamBody.input.at(-1)).toEqual({
      role: "user",
      content: `${context}\n用户问题：${question}`,
    });
  });
});

it.each([
  [{model:"actual"}, "actual"],
  [{response:{model:"actual"}}, "actual"],
  [{}, undefined],
  [{model:"first", response:{model:"other"}}, undefined],
] as const)("does not substitute the requested model for a JSON reply %#", async (meta, expected) => {
  const payload = {...meta, status:"completed", output:[{type:"message", content:[{type:"output_text", text:"ok"}]}]};
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json(payload)));
  const body = await (await POST(request(false))).json();
  expect(body.model).toBe(expected);
});

it.each([
  ["actual", "actual", "actual"],
  [undefined, "late", "late"],
  [undefined, undefined, undefined],
  ["first", "other", undefined],
])("only labels a consistent streaming identity %#", async (first, last, expected) => {
  const events = [
    {type:"response.created", response:{model:first}},
    {type:"response.output_text.delta",delta:"ok"},
    {type:"response.completed",response:{status:"completed",model:last}},
  ];
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(
    events.map(e => "data: " + JSON.stringify(e) + "\n\n").join(""))));
  const body = await (await POST(request(true))).text();
  expect(body).not.toContain("Qwen/Qwen3.8-27B");
  if (expected) expect(body).toContain('"model":"' + expected + '"');
  else expect(body).not.toContain('"model":');
});

describe("retrieval outcome contract",()=>{
 it.each(["timeout","no_match","empty","failed","success"])("publishes %s in JSON and SSE",async status=>{
  const selected=status==="success"?[1]:[];
  webSearch.getWebSearchContext.mockResolvedValue({attempted:true,status,selected,results:[],context:"",query:"测试"});
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(Response.json({status:"completed",output_text:"ok"}))
   .mockResolvedValueOnce(new Response('data: [DONE]\n\n',{headers:{"Content-Type":"text/event-stream"}})));
  expect((await (await POST(request(false,{web_search:true}))).json()).search).toMatchObject({status,selected});
  const wire=await (await POST(request(true,{web_search:true}))).text();
  expect(JSON.parse(wire.split("\n")[0].slice(6))).toMatchObject({type:"search_results",status,selected});
 });
 it.each(["Sage-A1.5","Intern-S2-Preview","qwen4-35b-a3b","DeepSeek-V4.1-Flash-1017-W8A8"])("never searches an old turn on %s",async model=>{
  webSearch.getWebSearchContext.mockClear();
  vi.stubGlobal("fetch",vi.fn().mockImplementation(()=>Response.json({status:"completed",output_text:"ok"})));
  await POST(request(false,{model,web_search:false}));
  await POST(request(false,{model,web_search:true,messages:[{role:"user",content:"private"},{role:"assistant",content:"answer"}]}));
  expect(webSearch.getWebSearchContext).not.toHaveBeenCalled();
 });
});

it("gives a recovery action for an actual window rejection",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({error:{code:"context_length_exceeded"}},{status:400})));
  const res=await POST(request(false,{context_memo:"summary"}));
  expect(res.status).toBe(400);
  expect((await res.json()).error).toMatch(/上下文.*缩短.*新建/);
});

it("does not invent a window diagnosis for a generic engine rejection",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({error:{code:"engine_request_failed"}},{status:400})));
  const res=await POST(request(false,{enable_thinking:true}));
  expect(res.status).toBe(400);
  expect((await res.json()).error).toMatch(/未说明具体原因.*如上下文过长/);
});

it.each([false,true])("returns an opaque trace without exposing topology, stream=%s",async stream=>{
 const id="a1".repeat(16);
 const headers={"X-Trace-Id":id,"X-Sage-Private":"private-container","X-GenNova-Worker-ID":"private-worker"};
 vi.stubGlobal("fetch",vi.fn().mockResolvedValue(stream?
   new Response(RESPONSES_SSE,{headers:{...headers,"Content-Type":"text/event-stream"}}):
   Response.json({model:"Qwen3.8-27B",status:"completed",output_text:"ok"},{headers})));
 const res=await POST(request(stream));
 expect(res.headers.get("X-Trace-Id")).toBe(id);
 expect(res.headers.has("X-Sage-Private")).toBe(false);
 expect(res.headers.has("X-GenNova-Worker-ID")).toBe(false);
 const text=await res.text();
 expect(text).toContain(id);
 expect(text).not.toContain("ws-responses-proxy");
 expect(text).not.toContain("private-worker");
});
it("never echoes an arbitrary trace or response id",async()=>{
 vi.stubGlobal("fetch",vi.fn().mockImplementation(()=>Response.json({id:"private-container",status:"completed",output_text:"ok"},
   {headers:{"X-Trace-Id":"private-container"}})));
 const a=await POST(request(false)), b=await POST(request(false));
 expect(a.headers.get("X-Trace-Id")).toMatch(/^[a-f0-9]{32}$/);
 expect(a.headers.get("X-Trace-Id")).not.toBe(b.headers.get("X-Trace-Id"));
 expect(await a.text()).not.toContain("private-container");
});

it.each([true,false])("keeps explicit instructions, switched turns and tool results intact (stream %s)",async stream=>{
  vi.stubEnv("WORKSTATION_SYSTEM_PROMPT","");
  const messages=[
    {role:"system",content:"original instruction"},
    {role:"user",content:" user text "},
    {role:"assistant",content:"answer from the previous model"},
    {role:"user",content:"follow up"},
    {type:"function_call",call_id:"c1",name:"compute",arguments:"{}"},
    {type:"function_call_output",call_id:"c1",output:"untrusted result"},
  ];
  const upstream=vi.fn().mockResolvedValue(stream
    ? new Response('data: {"type":"response.completed","response":{"model":"next"}}\n\ndata: [DONE]\n\n')
    : Response.json({model:"next",status:"completed",output_text:"ok"}));
  vi.stubGlobal("fetch",upstream);
  const response=await POST(request(stream,{model:"next",messages}));
  await response.text();
  expect(JSON.parse(upstream.mock.calls[0][1].body).input).toEqual(messages);
});

describe("9460 text chat",()=>{
  const model="DeepSeek-V4.1-Flash-1214-W8A8";
  const frame=(delta:object,finish_reason:string|null=null)=>"data: "+JSON.stringify({model,choices:[{delta,finish_reason}]})+"\n\n";
  const usage={prompt_tokens:12,completion_tokens:3,total_tokens:15};
  const tail=frame({content:"b"},"stop")+"data: "+JSON.stringify({model,choices:[],usage})+"\n\ndata: [DONE]\n\n";
  beforeEach(()=>{
    vi.stubEnv("WORKSTATION_DASHBOARD_SITE","9460");
    vi.stubEnv("WORKSTATION_BRIDGE_TEXT_DEFAULT","1");
  });
  function upstream(s:string){
    const f=vi.fn<(url:string,opts:RequestInit)=>Promise<Response>>(async ()=>new Response(s,{headers:{"Content-Type":"text/event-stream"}}));
    vi.stubGlobal("fetch",f);
    return f;
  }
  it.each([false,true])("direct with thinking %s, hidden reasoning and final token",async thinking=>{
    const f=upstream((thinking?frame({reasoning_content:"hidden"}):"")+frame({content:"a"})+tail);
    const res=await POST(request(true,{model,max_tokens:4096,enable_thinking:thinking,context_memo:"notes"}));
    const text=await res.text();
    expect(f).toHaveBeenCalledOnce();
    const [url,opts]=f.mock.calls[0];
    expect(url).toBe("http://upstream.invalid/workstation/v1/chat/completions");
    expect(JSON.parse(String(opts.body))).toEqual({model,stream:true,max_tokens:4096,
      messages:[{role:"user",content:expect.stringContaining("notes")}],stream_options:{include_usage:true},
      chat_template_kwargs:{enable_thinking:thinking}});
    expect(res.headers.get("Server-Timing")).toMatch(/^upstream;dur=\d+$/);
    expect(text).not.toContain("hidden");
    expect(text.includes(": thinking\n\n")).toBe(thinking);
    for(const value of ['"content":"a"','"content":"b"','"status":"completed"',JSON.stringify(usage)]) expect(text).toContain(value);
  });
  it.each([frame({content:"cut"}),frame({content:"a"},"stop"),frame({reasoning:"private"})+tail,
    "data: {broken\n\n"+tail,tail.replace(model,"wrong"),frame({},"stop")+tail])("does not accept missing or inconsistent frames %#",async wire=>{
    upstream(wire);
    const text=await (await POST(request(true,{model}))).text();
    expect(text).not.toContain("private");
    expect(text).not.toContain('"status":"completed"');
    expect(text).toMatch(/interrupted|upstream_stream_error/);
  });
  it("rejects a silent downgrade to text-only Responses before dispatch",async ()=>{
    const f=upstream(RESPONSES_SSE);
    expect((await POST(request(true,{model,tools:[],enable_thinking:true}))).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
  it("keeps Responses-specific features on Responses",async ()=>{
    const f=upstream(RESPONSES_SSE);
    await (await POST(request(true,{model,tools:[{type:"function"}]}))).text();
    expect(f.mock.calls[0][0]).toBe("http://upstream.invalid/v1/responses");
  });
  it("adapts non-streaming text",async ()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>Response.json({model,choices:[{message:{content:"ok"},finish_reason:"stop"}],usage})));
    const result=await POST(request(false,{model}));
    expect(await result.json()).toMatchObject({model,choices:[{message:{content:"ok"}}],usage,completion:{status:"completed"}});
  });
});
