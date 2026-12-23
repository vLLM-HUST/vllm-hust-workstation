import { expect, test } from "vitest";
import { ChatWindow } from "./chatWindow";

test("four disjoint groups, exact elapsed clocks and one receipt even before finish",()=>{
  let now=1200000;
  const store=new ChatWindow(()=>now);
  for(const site of ["website","workstation"] as const) for(const thinking of [false,true]){
    const run=store.start(site,thinking);
    expect(store.visible(site,run.id,2)).toBe(false);
    run.token(113.25);
    run.token(300);
    run.body();
    now+=800;
    expect(store.visible(site==="website"?"workstation":"website",run.id,650)).toBe(false);
    expect(store.visible(site,run.id,650)).toBe(true);
    expect(store.visible(site,run.id,651)).toBe(false);
    run.finish(true,{prompt_tokens:8,completion_tokens:32});
    run.finish(false);
  }
  const data=store.read(1204);
  for (const row of Object.values(data.groups)) expect(row).toEqual({
    requests:1,completed:1,prompt:8,output:32,streams:1,ttft:113.25,reported:1,wait:650
  });
  expect(JSON.stringify(data)).not.toContain("receipt");
  expect(store.read(1504).groups.website_on.requests).toBe(0);
});
test("late, invalid, failed, missing and non-stream samples",()=>{
 let now=900000;
 const store=new ChatWindow(()=>now);
 const a=store.start("website",false);
 a.token(100); a.body(); a.finish(true);
 const b=store.start("website",false);
 b.token(50);b.body();b.finish(false);
 store.start("website",false).finish(true);
 now+=2000;
 for(const n of [1,1.2,-1,NaN,Infinity,700000]) expect(store.visible("website",a.id,n)).toBe(false);
 expect(store.visible("website",a.id,900)).toBe(true);
 expect(store.read(901).groups.website_off).toEqual({requests:3,completed:2,prompt:0,output:0,streams:1,ttft:100,reported:1,wait:900});
 expect(store.read(900).groups.website_off.requests).toBe(0);
 now+=410000;
 expect(store.visible("website",b.id,900)).toBe(false);
});
