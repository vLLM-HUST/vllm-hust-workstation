// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildResponsesRequest, resolveOutputBudget } from "./chatRequest";
import { readFileSync } from "node:fs";
afterEach(() => vi.unstubAllEnvs());

describe("generation budget and thinking wire contract", () => {
  it("recognizes an existing 9470 deployment and caps legacy 32K output settings", () => {
    vi.stubEnv("WORKSTATION_UNIFIED_ROUTER_MODE", "true");
    vi.stubEnv("VLLM_HUST_BASE_URL", "http://127.0.0.1:18186/");
    vi.stubEnv("WORKSTATION_DEFAULT_MAX_TOKENS", "32768");
    const model = "qwen4-35b-a3b";
    expect(buildResponsesRequest({ model }, [])).toMatchObject({
      max_output_tokens: 16384, chat_template_kwargs: { enable_thinking: false },
    });
    expect(buildResponsesRequest({ model, enable_thinking: true, max_tokens: 64 }, [])).toMatchObject({
      max_output_tokens: 64, chat_template_kwargs: { enable_thinking: true },
    });
    vi.stubEnv("WORKSTATION_BRIDGE_TEXT_DEFAULT", "0");
    expect(resolveOutputBudget({})).toBe(32768);
  });
  it.each(["Sage-A1.5", "Intern-S2-Preview", "DeepSeek-V4.1-Flash-1017-W8A8", "new-model"])(
    "allows long plain text replies without forwarding unsupported options to %s", model => {
      vi.stubEnv("WORKSTATION_BRIDGE_TEXT_DEFAULT", "1");
      const req = buildResponsesRequest({ model, enable_thinking: true, tools: [{}],
        previous_response_id: "old", max_output_tokens: 65536, chat_template_kwargs: { flag: true } }, []);
      expect(req).toEqual({ model, stream: true, input: [], max_output_tokens: 16384,
        chat_template_kwargs: { enable_thinking: false } });
      expect(buildResponsesRequest({ model, max_tokens: 4096 }, []).max_output_tokens).toBe(4096);
    });
  it("keeps the shipped deployment template aligned with the server fallback", () => {
    const template = readFileSync(new URL('../../.env.example',import.meta.url),'utf8');
    const budget = template.match(/^WORKSTATION_DEFAULT_MAX_TOKENS=(\d+)$/m)![1];
    expect(resolveOutputBudget({},budget)).toBe(resolveOutputBudget({},undefined));
  });
  it("supplies 32768 to an ordinary default browser request", () => {
    vi.stubEnv("WORKSTATION_DEFAULT_MAX_TOKENS", "32768");
    expect(buildResponsesRequest({model:"A100",enable_thinking:true}, [])).toMatchObject({
      max_output_tokens:32768,chat_template_kwargs:{enable_thinking:true},stream:true,
    });
  });
  it("preserves explicit budgets and both thinking modes", () => {
    expect(buildResponsesRequest({model:"test",max_tokens:128,enable_thinking:false,
      chat_template_kwargs:{extra_flag:true}},[])).toMatchObject({
      max_output_tokens:128,chat_template_kwargs:{enable_thinking:false,extra_flag:true},
    });
    expect(resolveOutputBudget({max_output_tokens:8192},"4096")).toBe(8192);
    expect(resolveOutputBudget({},"8192")).toBe(8192);
    expect(resolveOutputBudget({},undefined)).toBe(32768);
  });
  it("does not cap explicit large budgets or silently raise an operator override", () => {
    expect(resolveOutputBudget({max_output_tokens:65536},"32768")).toBe(65536);
    expect(resolveOutputBudget({},"4096")).toBe(4096);
  });
  it.each([0,-1,1.5,"4096",NaN,Infinity])("rejects invalid explicit budget %s", value => {
    expect(() => resolveOutputBudget({max_tokens:value})).toThrow();
  });
  it.each(["", "NaN", "0", "-128", "1.5"])("rejects invalid configured budget %s", value => {
    expect(() => resolveOutputBudget({},value)).toThrow();
  });
  it("rejects conflicting aliases instead of silently overriding a request", () => {
    expect(() => resolveOutputBudget({max_tokens:128,max_output_tokens:4096})).toThrow();
  });
  it.each([undefined,null,"", "   "])("rejects an unconfirmed model %s", model=>{
    expect(()=>buildResponsesRequest({model},[])).toThrow("尚未确认");
  });
});
