"use client";

import { useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { estimateTokens } from "@/lib/chatProfile";

export function SessionInstruction({ value, save, disabled }: {
  value: string; save: (value: string) => void; disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, edit] = useState("");
  const commit = (next: string) => {
    save(next.trim() ? next : "");
    dialog.current?.close();
  };
  return <>
    <button className="desk-btn session-prompt" aria-label="会话系统指令" title={value ? "本会话已启用系统指令" : "会话系统指令"}
      aria-haspopup="dialog" aria-pressed={Boolean(value)} disabled={disabled} onClick={() => {
        edit(value); dialog.current?.showModal(); field.current?.focus();
      }}>
      <SlidersHorizontal size={16}/><span>{value ? "指令已启用" : "会话指令"}</span>
    </button>
    <dialog ref={dialog} aria-labelledby="instruction-title" className="desk-dialog desk-edit session-editor"
      onClose={()=>edit("")}>
      <h2 id="instruction-title">本会话的系统指令</h2>
      <p className="desk-hint">保存后从下一次发送起生效，切换模型时继续使用。留空使用站点默认设置。</p>
      <textarea ref={field} aria-label="系统指令内容" placeholder="可选" rows={6}
        value={draft} onChange={event=>edit(event.currentTarget.value)} onKeyDown={event=>{
          if (event.key==="Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing)
            commit(draft);
        }}/>
      <p aria-live="polite">约占 {draft.trim() ? estimateTokens(draft)+4 : 0} 个上下文 token</p>
      <p className="desk-hint">仅保存在当前页面内存，刷新后清除，不写入历史或导出文件。指令随聊天发送到模型，不传给搜索服务。新会话不继承。</p>
      <div className="desk-row">
        <button className="desk-btn" onClick={()=>commit("")} disabled={!value}>清除指令</button>
        <button className="desk-btn" onClick={()=>dialog.current?.close()}>取消</button>
        <button className="desk-btn" onClick={()=>commit(draft)}>保存</button>
      </div>
    </dialog>
  </>;
}
