import { once } from "node:events";
import { describe, expect, it } from "vitest";
import { spawnManagedProcess, processGroupTarget } from "./server/evoscientist/lifecycle";

describe("EvoScientist process lifecycle", () => {
  it("targets the complete process group on POSIX", () => {
    expect(processGroupTarget(1234, "linux")).toBe(-1234);
  });

  it("targets the child directly on Windows", () => {
    expect(processGroupTarget(1234, "win32")).toBe(1234);
  });
});

it.skipIf(process.platform==="win32")("streams a deterministic CPU task and stops its isolated process",async()=>{
  const {mkdtempSync,rmSync}=await import("node:fs");
  const {tmpdir}=await import("node:os");
  const {join}=await import("node:path");
  const cwd=mkdtempSync(join(tmpdir(),"ws-task-"));
  const run=(code:string)=>spawnManagedProcess({cwd,env:{NODE_ENV:"test"},command:[process.execPath,"-e",code],killGraceMs:250});
  try {
    const task=run('process.stdout.write(String(6*7))');
    const complete=once(task.child,"close");
    expect(String((await once(task.child.stdout,"data"))[0])).toBe("42");
    expect((await complete)[0]).toBe(0);
    const pending=run('process.stdout.write("ready");setInterval(()=>{},1000)');
    const stopped=once(pending.child,"close");
    try { await once(pending.child.stdout,"data"); }
    finally { pending.terminate(); }
    await stopped;
    expect(()=>process.kill(-pending.child.pid!,0)).toThrow();
  } finally { rmSync(cwd,{recursive:true,force:true}); }
});
