import { speed } from "@/lib/comparison";
import { modelDisplayName } from "@/lib/modelDisplay";
import type { Message } from "@/types";
import { BarChart3 } from "lucide-react";

export default function ReplyStats({msg}:{msg:Message}) {
  const ms=(value?:number)=>value==null?"—":value+" ms";
  return <details className="desk-stats" open={!!msg.comparison}>
    <summary><BarChart3 size={14}/>推理详情</summary>
    <dl>
      <dt>发送模型</dt><dd>{msg.modelId?modelDisplayName(msg.modelId):"未记录"}</dd>
      {msg.actualModel && msg.actualModel!==msg.modelId && <><dt>响应模型</dt><dd>{modelDisplayName(msg.actualModel)}</dd></>}
      <dt>首次输出</dt><dd>{ms(msg.latencyMs)}</dd>
      <dt>总耗时</dt><dd>{ms(msg.durationMs)}</dd>
      <dt>输入 / 输出 tokens</dt><dd>{msg.inputTokens??"—"} / {msg.tokensUsed??"—"}</dd>
      <dt>端到端输出速率</dt><dd>{speed(msg)}</dd>
    </dl>
    <small>首次输出按首个可观测增量计。速率为上游输出 tokens（含思考）除以总耗时，缺失用量时不估算。</small>
  </details>;
}
