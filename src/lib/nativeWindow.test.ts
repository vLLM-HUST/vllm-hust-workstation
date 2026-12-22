import { it, expect } from "vitest";
import { NativeWindow } from "./nativeWindow";

it("accounts once on finish and expires by second including failures",()=>{
  let now=1000;
  const w=new NativeWindow(()=>now);
  const end=w.begin();
  expect(w.sample()).toMatchObject({active:1,requests:0});
  now++;
  end(true,100,220,{prompt_tokens:6,completion_tokens:4});
  end(false);
  w.begin()(false);
  expect(w.sample()).toMatchObject({active:0,requests:2,completed:1,measured:1,
    prompt:6,output:4,ttft_ms:100,decode:1,tpot_ms:40});
  now+=299;
  expect(w.sample().requests).toBe(2);
  now++;
  expect(w.sample()).toMatchObject({requests:0,ttft_ms:0,decode:0,output:0});
});
it("never invents decode latency or usage from missing, single or buffered chunks",()=>{
  const w=new NativeWindow(()=>1000);
  w.begin()(true,10,15);
  w.begin()(true,30,40,{prompt_tokens:10,completion_tokens:1});
  w.begin()(true,12,12,{prompt_tokens:10,completion_tokens:10});
  expect(w.sample()).toMatchObject({completed:3,measured:2,ttft_ms:52,decode:0,tpot_ms:0});
});
