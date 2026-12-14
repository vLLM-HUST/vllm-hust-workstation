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
      {msg.tpotMs!=null && <><dt>客户端 TPOT</dt><dd>{msg.tpotMs.toFixed(2)} ms</dd></>}
      <dt>端到端输出速率</dt><dd>{speed(msg)}</dd>
      {!msg.tokensUsed && !!msg.durationMs && msg.content.trim() && <><dt>正文字符 / 秒</dt>
        <dd>{(Array.from(msg.content).length*1000/msg.durationMs).toFixed(1)}</dd></>}
    </dl>
    <small>首次输出按浏览器收到首个增量计。速率按总耗时计算。{!msg.tokensUsed && "服务未提供输出用量，仅统计正文字数。"}{msg.tpotMs!=null && "TPOT 按首末增量间隔除以输出 token 数减一计算。"}</small>
  </details>;
}
