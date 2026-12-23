// @vitest-environment node
import {expect,it,vi,afterEach} from "vitest";
import {chatWindow} from "@/lib/chatWindow";
import {GET,POST} from "./route";
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers();});
it("binds one acknowledgement to its site, returns aggregates only on 9460",async()=>{
  vi.useFakeTimers();
  const url="http://local/api/chat-window";
  const now=Math.floor(Date.now()/1000);
  const req=new Request(url+"?at="+(now+1));
  vi.stubEnv("WORKSTATION_DASHBOARD_SITE","");
  expect(GET(req).status).toBe(404);
  vi.stubEnv("WORKSTATION_DASHBOARD_SITE","9460");
  const run=chatWindow.start("website",true);
  const post=(site:string,extra={})=>{
    const body=JSON.stringify({receipt:run.id,ms:200,...extra});
    return POST(new Request(url,{method:"POST",headers:{"X-Display-Site":site,"Content-Length":String(body.length),"Content-Type":"application/json"},body}));
  };
  expect((await post("website")).status).toBe(400);
  run.token(10);
  run.body();
  run.finish(true);
  expect((await post("workstation")).status).toBe(400);
  expect((await post("website",{thinking:false})).status).toBe(400);
  expect((await post("website")).status).toBe(204);
  expect((await post("website")).status).toBe(400);
  const data=await GET(req).json();
  expect(data.groups.website_on).toMatchObject({requests:1,streams:1,ttft:10,reported:1,wait:200});
  expect(JSON.stringify(data)).not.toContain(run.id);
  expect(GET(new Request(url+"?at="+(now-70))).status).toBe(400);
});
