import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getEvoScientistIntegrationStatus,
  getEvoScientistSpawnEnv,
  resolveEvoScientistCommand,
  findExecutableInPath,
  createEvoScientistConfigRoot,
  probeEvoScientistRuntime,
  removeEvoScientistConfigRoot,
  resolvePythonBinary,
} from "./server/evoscientist";

const originalEnv = { ...process.env };
const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "workstation-evosci-test-"));
  tempDirs.push(dir);
  return dir;
}

function executable(filePath: string, body: string): void {
  writeFileSync(filePath, body, "utf8");
  chmodSync(filePath, 0o755);
}

afterEach(() => {
  vi.unstubAllGlobals();
  process.env = { ...originalEnv };
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("EvoScientist runtime selection", () => {
  it("prefers the checkout's locked virtual environment", () => {
    const workdir = tempDir();
    const binDir = join(workdir, ".venv", "bin");
    mkdirSync(binDir, { recursive: true });
    const python = join(binDir, "python");
    executable(python, "#!/bin/sh\nexit 0\n");

    delete process.env.WORKSTATION_EVOSCI_PYTHON_BIN;
    process.env.WORKSTATION_EVOSCI_WORKDIR = workdir;
    process.env.WORKSTATION_EVOSCI_BIN = join(workdir, "missing-evosci");
    process.env.PATH = "";

    expect(resolvePythonBinary()).toBe(python);
  });

  it("marks a runtime ready only when its import probe succeeds", async () => {
    const workdir = tempDir();
    if (process.platform === "win32") {
      const pkg=join(workdir,"EvoScientist");
      mkdirSync(pkg);
      for(const name of ["__init__", "cli", "sessions"]) writeFileSync(join(pkg, name+".py"), "");
      await expect(probeEvoScientistRuntime("py.exe", workdir)).resolves.toBe(true);
      await expect(probeEvoScientistRuntime("py.exe", workdir, true)).resolves.toBe(false);
      return;
    }
    const good = join(workdir, "good-python");
    const bad = join(workdir, "bad-python");
    executable(good, "#!/bin/sh\nexit 0\n");
    executable(bad, "#!/bin/sh\nexit 1\n");

    await expect(probeEvoScientistRuntime(good, workdir)).resolves.toBe(true);
    await expect(probeEvoScientistRuntime(bad, workdir)).resolves.toBe(false);
  });

  it("writes discovered context capability into an isolated runtime config", () => {
    const configHome = tempDir();
    process.env.XDG_CONFIG_HOME = configHome;
    const configRoot = createEvoScientistConfigRoot({
      model: "served-model",
      baseUrl: "http://runtime.example/v1",
      apiKey: "test-only",
      contextWindowTokens: 32768,
    });
    tempDirs.push(configRoot);

    const config = readFileSync(join(configRoot, "evoscientist", "config.yaml"), "utf8");
    expect(config).toContain("context_window_tokens: 32768");
    removeEvoScientistConfigRoot(configRoot);
  });
});

it("does not mistake a directory for a launcher", () => {
  expect(findExecutableInPath(tempDir().replaceAll("\\", "/"))).toBeNull();
});

it.skipIf(process.platform === "win32")("does not pass site credentials to the import probe",async()=>{
  const workdir=tempDir(), python=join(workdir,"probe");
  process.env.WORKSTATION_ADMIN_TOKEN="test-only";
  executable(python,'#!/bin/sh\n[ -z "$WORKSTATION_ADMIN_TOKEN" ] && [ "$PYTHONDONTWRITEBYTECODE" = 1 ]\n');
  expect(await probeEvoScientistRuntime(python,workdir)).toBe(true);
});

it.skipIf(process.platform === "win32")("checks CLI, module imports, pinned model and connectivity independently",async()=>{
  const dir=tempDir(), cli=join(dir,"EvoSci"),python=join(dir,"python");
  process.env.WORKSTATION_EVOSCI_WORKDIR=dir;
  process.env.WORKSTATION_EVOSCI_BIN=cli;
  delete process.env.WORKSTATION_EVOSCI_PYTHON_BIN;
  process.env.PATH=dir;
  process.env.WORKSTATION_EVOSCI_MODEL="fixed";
  process.env.VLLM_HUST_API_KEY="test-only";
  executable(python,"#!/bin/sh\nexit 0\n");
  const get=vi.fn().mockImplementation(()=>Promise.resolve(Response.json({data:[{id:"fixed"}]})));
  vi.stubGlobal("fetch",get);
  expect(await getEvoScientistIntegrationStatus()).toMatchObject({ready:false,unavailableReason:"command"});
  mkdirSync(join(dir,"EvoScientist/cli"),{recursive:true});
  writeFileSync(join(dir,"EvoScientist/cli/__init__.py"),"");
  expect(await getEvoScientistIntegrationStatus()).toMatchObject({ready:true,commandMode:"python-module"});
  executable(cli,"#!/bin/sh\nexit 1\n");
  expect(await getEvoScientistIntegrationStatus()).toMatchObject({ready:true,commandMode:"binary"});
  get.mockResolvedValueOnce(Response.json({data:[{id:"unrelated"}]}));
  expect(await getEvoScientistIntegrationStatus()).toMatchObject({ready:false,unavailableReason:"model"});
  get.mockRejectedValueOnce(new Error("offline"));
  expect(await getEvoScientistIntegrationStatus()).toMatchObject({ready:false,unavailableReason:"backend"});
  const broken=join(dir,"broken-python");
  executable(broken,"#!/bin/sh\nexit 1\n");
  process.env.WORKSTATION_EVOSCI_PYTHON_BIN=broken;
  expect(await getEvoScientistIntegrationStatus()).toMatchObject({ready:false,unavailableReason:"imports"});
  expect(get.mock.calls.every(([url])=>String(url).endsWith("/v1/models"))).toBe(true);
});

it("does not forward site secrets or silently substitute a broken pinned interpreter", () => {
  process.env.WORKSTATION_ADMIN_TOKEN = "test-only";
  process.env.VLLM_HUST_API_KEY = "chat-only";
  process.env.WORKSTATION_EVOSCI_PYTHON_BIN = join(tempDir(), "missing");
  expect(resolvePythonBinary()).toBeNull();
  const env = getEvoScientistSpawnEnv({apiKey:"isolated"});
  expect(env.CUSTOM_OPENAI_API_KEY).toBe("isolated");
  expect(env.WORKSTATION_ADMIN_TOKEN).toBeUndefined();
  expect(env.VLLM_HUST_API_KEY).toBeUndefined();
});

it.skipIf(process.platform === "win32")("checks a pinned installed module without executing its main",async()=>{
  const dir=tempDir(), site=tempDir(), pkg=join(site,"EvoScientist");
  mkdirSync(pkg);
  for(const file of ["__init__", "sessions", "cli"]) writeFileSync(join(pkg,file+".py"),"");
  process.env.WORKSTATION_EVOSCI_WORKDIR=dir;
  process.env.WORKSTATION_EVOSCI_BIN=join(dir,"missing-cli");
  process.env.WORKSTATION_EVOSCI_PYTHON_BIN="python3";
  process.env.PYTHONPATH=site;
  process.env.VLLM_HUST_API_KEY="test-only";
  process.env.WORKSTATION_EVOSCI_MODEL="fixed";
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({data:[{id:"fixed"}]})));
  const python=resolvePythonBinary()!;
  expect(await probeEvoScientistRuntime(python,dir,true)).toBe(false);
  writeFileSync(join(pkg,"__main__.py"),"raise RuntimeError('probe must not run tasks')");
  process.env.WORKSTATION_EVOSCI_WORKDIR=tempDir();
  expect(await getEvoScientistIntegrationStatus()).toMatchObject({ready:true,commandMode:"python-module"});
  expect(resolveEvoScientistCommand("task",process.env.WORKSTATION_EVOSCI_WORKDIR).slice(0,3))
    .toEqual([python,"-m","EvoScientist"]);
});
