import { localServiceReady } from "@/lib/server/optionalServices";

export const dynamic = "force-dynamic";
async function probe() {
  const [research, advisory] = await Promise.all([
    localServiceReady("research"), localServiceReady("advisory"),
  ]);
  return { research, advisory };
}

let cached: { until: number; result: ReturnType<typeof probe> } | undefined;
export async function GET() {
  if (!cached || cached.until <= Date.now()) {
    cached = { until: Date.now() + 30000, result: probe() };
  }
  return Response.json(await cached.result, { headers: { "Cache-Control": "no-store" } });
}
