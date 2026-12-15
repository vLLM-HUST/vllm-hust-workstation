// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { localServiceReady } from "./optionalServices";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("recognizes protected research and POST-only advisory without submitting content", async () => {
  const request = vi.fn().mockResolvedValueOnce(new Response(null, {status:401}))
    .mockResolvedValueOnce(new Response(null, {status:405, headers:{Allow:"POST"}}));
  vi.stubGlobal("fetch", request);
  expect(await localServiceReady("research")).toBe(true);
  expect(await localServiceReady("advisory")).toBe(true);
  expect(request.mock.calls.map(([,init]) => init.method)).toEqual(["GET","HEAD"]);
  for (const [,init] of request.mock.calls) expect(init.body).toBeUndefined();
});
it("hides unavailable services and never follows redirects or remote endpoints", async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue(new Response(null,{status:302}));
  vi.stubGlobal("fetch", request);
  expect(await localServiceReady("advisory")).toBe(false);
  expect(await localServiceReady("research")).toBe(false);
  vi.stubEnv("WORKSTATION_RESEARCH_URL","https://example.invalid");
  expect(await localServiceReady("research")).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
});
