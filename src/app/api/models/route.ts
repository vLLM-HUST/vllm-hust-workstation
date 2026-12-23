import { recordApiRequest, recordUpstreamRequest } from "@/lib/metrics";
import { fetchUpstreamEngineProbe, fetchUpstreamModels } from "@/lib/upstream";
import { isUnifiedRouterMode } from "@/lib/config";

import { usesNativeChat } from "@/lib/directChat";
import { profilesFor } from "@/lib/chatProfile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const start = performance.now();
  const unifiedRouterMode = isUnifiedRouterMode();
  const [modelsProbe, engineProbe] = await Promise.all([
    fetchUpstreamModels(),
    unifiedRouterMode
      ? Promise.resolve({
          reachable: false,
          status: null,
          durationSeconds: 0,
          state: "unsupported" as const,
          modelIds: [],
        })
      : fetchUpstreamEngineProbe(),
  ]);

  recordUpstreamRequest(
    "/api/models",
    "/v1/models",
    modelsProbe.status ?? 0,
    modelsProbe.durationSeconds
  );
  if (engineProbe.status !== null) {
    recordUpstreamRequest(
      "/api/models",
      "/v1/management/engines",
      engineProbe.status,
      engineProbe.durationSeconds
    );
  }

  const usableIds = engineProbe.state === "healthy" ? engineProbe.modelIds : modelsProbe.ids;
  const availableIds = usableIds;
  const profiles = { ...modelsProbe.profiles };
  for (const id of availableIds) {
    if (usesNativeChat(id)) profiles[id] = { ...profiles[id], thinking: true };
  }
  const liveModelSwitchSupported = usableIds.length > 1;

  recordApiRequest("/api/models", "GET", 200, (performance.now() - start) / 1000);
  return Response.json(
    {
      object: "list",
      data: availableIds.map((id) => ({ id, object: "model" })),
      upstreamAvailable: modelsProbe.reachable,
      profiles: profilesFor(availableIds, profiles, process.env.WORKSTATION_CHAT_PROFILES),
      liveModelSwitchSupported,
      engineReady:
        engineProbe.state === "healthy"
          ? true
          : engineProbe.state === "unhealthy"
            ? false
            : modelsProbe.reachable
              ? modelsProbe.ids.length > 0
              : false,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
