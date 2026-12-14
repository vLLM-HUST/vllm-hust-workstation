"use client";
import { useState } from "react";
import { History, PenLine, Plus, Search, Trash2, X } from "lucide-react";
import { searchConversations, titleOf, type Conversation } from "@/lib/conversations";
import type { useChatSession } from "./useChatSession";
import { useDialogFocus } from "./useDialogFocus";
export type Session = ReturnType<typeof useChatSession>;
interface Props {
  session:Session;
  busy:boolean;
  choose:(c:Conversation)=>void;
  create:()=>void;
  show:()=>void;
}
export function Recent({session,busy,choose,show,create}:Props) {
  return <section className="desk-recent">
    <div className="desk-row">
      <button className="desk-btn" onClick={create} disabled={busy}><Plus size={16}/>新建对话</button>
      <button className="desk-btn" aria-label="搜索对话" title="搜索对话" onClick={show}><Search size={16}/></button>
    </div>
    <button className="desk-btn" onClick={show}><History size={14}/>历史对话</button>
    <div>{searchConversations(session.list,"").map(c=>
      <button key={c.id} disabled={busy} aria-current={session.active.id===c.id} title={titleOf(c)}
        onClick={()=>choose(c)}>{titleOf(c)}</button>)}</div>
  </section>;
}
export function ChatHistory({session,busy,choose,close,create}: Omit<Props,"show">&{close:()=>void}) {
  const [q,setQ]=useState("");
  const [edit,setEdit]=useState("");
  const [deleting,setDeleting]=useState("");
  const dialog=useDialogFocus(true,close);
  const items=searchConversations(session.list,q);
  return <div className="desk-veil" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}>
    <section className="desk-dialog" role="dialog" aria-label="历史对话" aria-modal="true" ref={dialog} tabIndex={-1}>
      <div className="desk-row"><h2>历史对话</h2>
        <button className="desk-btn" onClick={create} disabled={busy}><Plus size={15}/>新建对话</button>
        <button className="desk-btn" onClick={close} aria-label="关闭历史对话"><X size={17}/></button>
      </div>
      <input type="search" aria-label="搜索对话内容" value={q} onChange={e=>setQ(e.target.value)} placeholder="搜索标题或对话内容"/>
      <p className="desk-hint">保存在当前浏览器，使用共享设备时请留意个人数据。</p>
      {!items.length && <p className="desk-hint">{q?"没有找到匹配的对话":"发送消息后，对话会保存在这里。"}</p>}
      {items.map(c=><div className="desk-row desk-item" key={c.id}>
        {edit===c.id ? <form className="desk-row" onSubmit={e=>{
          e.preventDefault();const title=new FormData(e.currentTarget).get("title")?.toString().trim();
          if(title){session.rename(c,title);setEdit("");}
        }}><input name="title" defaultValue={titleOf(c)} maxLength={80} aria-label="对话名称" required/>
          <button className="desk-btn">保存</button><button type="button" onClick={()=>setEdit("")}>取消</button></form> :
        deleting===c.id ? <><span>从本机删除此对话？</span>
          <button className="desk-btn" disabled={busy} onClick={()=>{session.remove(c);setDeleting("");}}>确认删除</button>
          <button className="desk-btn" onClick={()=>setDeleting("")}>取消</button></> :
        <><button disabled={busy} className="desk-entry" onClick={()=>choose(c)}><b>{titleOf(c)}</b>
          <small>{new Date(c.updated).toLocaleString("zh-CN")} · {c.messages.length} 条消息</small></button>
          <button className="desk-btn" disabled={busy} title="重命名" aria-label="重命名" onClick={()=>setEdit(c.id)}><PenLine size={15}/></button>
          <button className="desk-btn" disabled={busy} title="删除" aria-label="删除" onClick={()=>setDeleting(c.id)}><Trash2 size={15}/></button></>}
      </div>)}
    </section>
  </div>;
}
