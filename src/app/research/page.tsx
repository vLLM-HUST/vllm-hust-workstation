import ResearchClient from "@/components/ResearchClient";
import { localServiceReady } from "@/lib/server/optionalServices";

export const dynamic = "force-dynamic";
export default async function ResearchPage() {
  if (!await localServiceReady("research")) {
    return <main className="app-text mx-auto max-w-5xl p-6">研究服务暂不可用，请稍后再试。</main>;
  }
  return <ResearchClient />;
}
