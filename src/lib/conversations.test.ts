import { expect, it } from "vitest";
import { makeConversation, searchConversations, titleOf } from "./conversations";
import { decodeChatSession, encodeChatSession } from "./chatSession";

it("keeps a saved title searchable independently of question and answer text",()=>{
  const a=makeConversation([{id:"q",role:"user",content:"KV Cache",timestamp:1},
    {id:"a",role:"assistant",content:"分页存储",timestamp:2}],"推理实验");
  const b=makeConversation([], "", "论文 草稿");
  expect(searchConversations([a,b],"kv")).toEqual([a]);
  expect(searchConversations([a,b],"存储")).toEqual([a]);
  expect(searchConversations([a,b],"实验")).toEqual([a]);
  expect(titleOf(b)).toBe("论文 草稿");
});
it("persists per-answer routing and latency, not arbitrary imported data",()=>{
  const msg={id:"a",role:"assistant" as const,content:"answer",timestamp:1,modelId:"model",actualModel:"actual",latencyMs:123,durationMs:456};
  expect(decodeChatSession(encodeChatSession([msg])).messages).toEqual([msg]);
});
