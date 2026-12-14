/** Server-side only. Existing 9470 releases predate the explicit bridge switch. */
export function usesWorkstationBridge(): boolean {
  const setting = process.env.WORKSTATION_BRIDGE_TEXT_DEFAULT;
  if (setting !== undefined) return setting === "1";
  return process.env.WORKSTATION_UNIFIED_ROUTER_MODE === "true" &&
    process.env.VLLM_HUST_BASE_URL?.replace(/\/+$/, "") === "http://127.0.0.1:18186";
}

export function plainTextRoute(model: string): boolean {
  return usesWorkstationBridge() && Boolean(model) && model !== "qwen4-35b-a3b";
}
