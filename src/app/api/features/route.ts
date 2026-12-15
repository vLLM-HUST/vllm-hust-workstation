import { localServiceReady } from "@/lib/server/optionalServices";
import { getEvoScientistIntegrationStatus } from "@/lib/server/evoscientist";

export const dynamic = "force-dynamic";
async function probe() {
  const [research, advisory, lab] = await Promise.all([
    localServiceReady("research"), localServiceReady("advisory"),
    getEvoScientistIntegrationStatus().then(status => status.ready).catch(() => false),
  ]);
  return { research, advisory, lab };
}

let cached: { until: number; result: ReturnType<typeof probe> } | undefined;
export async function GET() {
  if (!cached || cached.until <= Date.now()) {
    cached = { until: Date.now() + 30000, result: probe() };
  }
  return Response.json(await cached.result, { headers: { "Cache-Control": "no-store" } });
}
