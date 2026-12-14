import { expect, it } from "vitest";
import { selectedPath, speed, perTokenMs, timings } from "./chatTurns";
import { profilesFor, discoverProfile } from "./chatProfile";
import { decodeChatSession, encodeChatSession } from "./chatSession";
import type { Message } from "@/types";

const replies:Message[]=[
 {role:"user",id:"u",timestamp:1,content:"问题"},
 {role:"assistant",id:"a",timestamp:2,content:"第一种",comparison:"u",modelId:"m1",completionStatus:"completed"},
 {role:"assistant",id:"b",timestamp:3,content:"第二种",comparison:"u",modelId:"m2",completionStatus:"completed"},
];

it("retains old replies and sends only the previously chosen one",()=>{
  const saved=decodeChatSession(encodeChatSession([replies[0],replies[1],{...replies[2],chosen:true}])).messages;
  expect(saved).toHaveLength(3);
  expect(selectedPath(saved).map(m=>m.content)).toEqual(["问题","第二种"]);
});
it("allows a follow-up without including any unselected historical reply",()=>{
  const restored=decodeChatSession(encodeChatSession(replies)).messages;
  const followUp={...replies[0],id:"next",content:"追问"};
  expect(selectedPath([...restored,followUp]).map(m=>m.content)).toEqual(["问题","追问"]);
});
it("keeps ordinary replies across a model switch",()=>{
  const ordinary=replies.map(m=>({...m,comparison:undefined}));
  const chat=[ordinary[0],ordinary[1],{...ordinary[0],id:"new"},ordinary[2]];
  expect(selectedPath(chat)).toEqual(chat);
});
it("retains completed siblings if the tab closes mid-stream",()=>{
  const saved=decodeChatSession(encodeChatSession([...replies.slice(0,2),{...replies[2],completionStatus:undefined}],true)).messages;
  expect(saved[1].completionStatus).toBe("completed");
  expect(saved[2].completionStatus).toBe("interrupted");
});
it("shows speed only for measured output with a positive duration",()=>{
  expect(speed({...replies[1],durationMs:50})).toBe("—");
  expect(speed({...replies[1],durationMs:2000,tokensUsed:25})).toBe("12.5 tok/s");
});
it("distinguishes context and generation budgets, preserving route overrides",()=>{
  const live=discoverProfile({max_model_len:8192,max_output_tokens:512});
  const data=profilesFor(["chat","Sage-A1.5","x"],{chat:live},'{"x":{"thinking":false,"vision":true,"output":256}}');
  expect(data.chat).toMatchObject({context:8192,output:512});
  expect(data["Sage-A1.5"].context).toBeUndefined();
  expect(data.x).toMatchObject({thinking:false,vision:true,output:256});
});

it("keeps missing token data missing and excludes failed replies from per-model samples",()=>{
  expect(perTokenMs(500,900,5)).toBe(100);
  expect(perTokenMs(500,900)).toBeUndefined();
  expect(perTokenMs(500,500,10)).toBeUndefined();
  const rows=timings([{...replies[1],latencyMs:100,tpotMs:25},{...replies[2],latencyMs:80},
    {...replies[1],id:"c",latencyMs:300},{...replies[1],id:"d",latencyMs:1400,completionStatus:"failed"}]);
  expect(rows[0].first).toEqual({n:2,p50:200,p95:290});
  expect(rows[0].tpot?.n).toBe(1);
  expect(rows[1].tpot).toBeUndefined();
});

it("keeps the deployed model policy and reads previous workstation exports",()=>{
  const ids=["qwen4-35b-a3b","GLM-4-9B-Chat","Yi-1.5-9B-Chat","new-route"];
  const data=profilesFor(ids,{"new-route":{thinking:true,output:8192}});
  expect(data[ids[0]].thinking).toBe(true);
  for(const id of ids.slice(1,3))expect(data[id]).toMatchObject({thinking:false,output:512});
  expect(data["new-route"]).toMatchObject({thinking:true,output:8192});
  const legacy={...replies[1],modelId:undefined,requestedModel:"Sage-A1.5"};
  expect(decodeChatSession(encodeChatSession([legacy])).messages[0].modelId).toBe("Sage-A1.5");
});
