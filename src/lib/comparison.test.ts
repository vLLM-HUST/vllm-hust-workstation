import { expect, it } from "vitest";
import { answerRows, pendingChoice, selectAnswer, selectedPath, speed } from "./comparison";
import { profilesFor, discoverProfile } from "./chatProfile";
import { decodeChatSession, encodeChatSession } from "./chatSession";
import type { Message } from "@/types";

const replies:Message[]=[
 {role:"user",id:"u",timestamp:1,content:"问题"},
 {role:"assistant",id:"a",timestamp:2,content:"第一种",comparison:"u",modelId:"m1",completionStatus:"completed"},
 {role:"assistant",id:"b",timestamp:3,content:"第二种",comparison:"u",modelId:"m2",completionStatus:"completed"},
];

it("does not send both answers and keeps the selected path on reload",()=>{
  expect(answerRows(replies)).toHaveLength(2);
  expect(pendingChoice(replies)).toBe(true);
  const picked=selectAnswer(replies,replies[2]);
  expect(pendingChoice(picked)).toBe(false);
  const saved=decodeChatSession(encodeChatSession(picked)).messages;
  expect(selectedPath(saved).map(m=>m.content)).toEqual(["问题","第二种"]);
  expect(selectedPath(selectAnswer(saved,replies[1])).at(-1)?.modelId).toBe("m1");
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
