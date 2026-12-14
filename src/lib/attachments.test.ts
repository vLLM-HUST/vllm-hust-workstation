import { expect, it } from "vitest";
import { asInput, includesImages } from "./attachments";
import { decodeChatSession, encodeChatSession } from "./chatSession";
import { branchAt } from "./comparison";
import { inputSize } from "./chatProfile";
import type { Message } from "@/types";

const question:Message={role:"user",id:"q1",content:"解释代码",timestamp:1,
  files:[{name:"demo.py",kind:"text",data:"print(123)"}]};
it("counts and sends attached source before generation",()=>{
  const input=asInput(question);
  expect(input.content).toContain("print(123)");
  expect(inputSize([question],"").prior).toBeGreaterThan(inputSize([{...question,files:[]}],"").prior);
  expect(decodeChatSession(encodeChatSession([question])).messages).toEqual([question]);
});
it("allows inline image data but never imports remote image references",()=>{
  const image:Message={...question,files:[{name:"plot.png",kind:"image",data:"data:image/png;base64,AA=="}]};
  expect(includesImages([image])).toBe(true);
  expect(asInput(image).content).toMatchObject([{type:"input_text"},{type:"input_image"}]);
  expect(()=>decodeChatSession(encodeChatSession([image]).replace("data:image/png;base64,AA==","https://example.invalid/a.png"))).toThrow();
});
it("forks from an alternative without inheriting the unselected version or future turns",()=>{
  const a:Message={id:"a",role:"assistant",content:"甲",comparison:"q1",chosen:true,timestamp:2};
  const b={...a,id:"b",content:"乙",chosen:false};
  const path=branchAt([question,a,b,{...question,id:"q2"}],b);
  expect(path.map(m=>m.content)).toEqual(["解释代码","乙"]);
  expect(path[1].comparison).toBeUndefined();
  expect(b.comparison).toBe("q1");
});
