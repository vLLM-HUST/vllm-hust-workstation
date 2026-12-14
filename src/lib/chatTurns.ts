import type { Message } from "@/types";

// Keep saved alternatives readable without feeding them into the next request.
// Users can still start a branch from any archived reply.
export function selectedPath(messages: Message[]) {
  return messages.filter(m => {
    if (!m.content.trim()) return false;
    if (m.role !== "assistant") return true;
    if (m.comparison && !m.chosen) return false;
    return !m.completionStatus || ["completed", "truncated"].includes(m.completionStatus);
  });
}

export function speed(msg:Message) {
  return msg.tokensUsed && msg.durationMs ? (msg.tokensUsed*1000/msg.durationMs).toFixed(1)+" tok/s" : "—";
}

export function branchAt(messages:Message[],msg:Message) {
  const cut=messages.findIndex(m=>m.id===msg.id);
  if(cut<0)return [];
  const prior=messages.slice(0,cut).filter(m=>!msg.comparison || msg.comparison!==m.comparison);
  return [...selectedPath(prior),msg].map(({...item})=>{
    delete item.comparison;
    delete item.chosen;
    return item;
  });
}

export function memoText(summary:string, followedByPrompt:boolean) {
  return "前文摘要\n"+summary.trim()+(followedByPrompt ? "\n\n最近提问\n" : "");
}

export function perTokenMs(first:number, last:number, count?:number) {
  if (!first || last<=first || !count || count<2) return;
  return (last-first)/(count-1);
}

function quantiles(samples:number[]) {
  if(!samples.length) return;
  samples.sort((a,b)=>a-b);
  const at=(p:number)=>{
    const i=p*(samples.length-1);
    const left=samples[Math.floor(i)];
    return left+(samples[Math.ceil(i)]-left)*(i%1);
  };
  return {n:samples.length,p50:at(0.5),p95:at(0.95)};
}

// Group completed requests by the responding model.
export function timings(messages:Message[]) {
  const groups=new Map<string,Message[]>();
  for(const m of messages) {
    if(m.role!=="assistant" || m.completionStatus!=="completed" || !m.modelId || m.latencyMs==null) continue;
    const id=m.actualModel || m.modelId;
    if(!groups.has(id)) groups.set(id,[]);
    groups.get(id)!.push(m);
  }
  return Array.from(groups,([id,rows])=>({
    id, first:quantiles(rows.map(m=>m.latencyMs!))!,
    tpot:quantiles(rows.flatMap(m=>m.tpotMs==null?[]:[m.tpotMs])),
    total:quantiles(rows.flatMap(m=>m.durationMs==null?[]:[m.durationMs])),
  }));
}
