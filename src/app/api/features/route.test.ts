// @vitest-environment node
import { expect, it, vi } from "vitest";
import { localServiceReady } from "@/lib/server/optionalServices";
import { GET } from "./route";

vi.mock("@/lib/server/optionalServices", () => ({ localServiceReady: vi.fn(async () => true) }));

it("probes only research and advisory, without launching task processes", async () => {
  expect(await (await GET()).json()).toEqual({ research: true, advisory: true });
  expect(vi.mocked(localServiceReady).mock.calls).toEqual([["research"], ["advisory"]]);
});
