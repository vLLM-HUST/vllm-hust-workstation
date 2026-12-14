import type { Message } from "@/types";

export function answerRows(messages:Message[]) {
  const rows:Message[][]=[];
  for(const m of messages) {
    const last=rows.at(-1);
    if(m.role==="assistant" && m.comparison && last?.[0].role==="assistant" && last[0].comparison===m.comparison)
      last.push(m);
    else rows.push([m]);
  }
  return rows;
}

export function selectedPath(messages:Message[]) {
  return answerRows(messages).flatMap(row=>{
    const m=row.length>1 ? row.find(item=>item.chosen) : row[0];
    if(!m || (m.role==="assistant" && m.completionStatus && !["completed","truncated"].includes(m.completionStatus))) return [];
    return m.content.trim() ? [m] : [];
  });
}

export function pendingChoice(messages:Message[]) {
  const last=messages.at(-1);
  if(!last?.comparison) return false;
  const row=answerRows(messages).at(-1)!;
  return row.length>1 && row.some(m=>!!m.content.trim() && (m.completionStatus==="completed" || m.completionStatus==="truncated"))
    && !row.some(m=>m.chosen);
}

export function selectAnswer(messages:Message[], item:Message) {
  if(!item.comparison || !item.content.trim()) return messages;
  return messages.map(m=>m.comparison===item.comparison?{...m,chosen:m.id===item.id}:m);
}

export function speed(msg:Message) {
  return msg.tokensUsed && msg.durationMs ? (msg.tokensUsed*1000/msg.durationMs).toFixed(1)+" tok/s" : "—";
}
