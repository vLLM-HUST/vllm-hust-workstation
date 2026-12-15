"use client";
import { useCallback, useEffect, useState } from "react";
import type { Message } from "@/types";
import { CHAT_SESSION_KEY, decodeChatSession, encodeChatSession } from "@/lib/chatSession";
import { makeConversation, readConversations, saveConversation, type Conversation } from "@/lib/conversations";

const META="ws.current.chat";
const storageWarning="本机保存失败，请在离开前导出对话。";
export function useChatSession(streaming:boolean) {
  const [active,setActive]=useState<Conversation>({id:"",messages:[],model:"",title:"",updated:0,draft:""});
  const [archive,setArchive]=useState<Conversation[]>([]);
  const [notice,setNotice]=useState("");
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let live=true;
    let initial=makeConversation();
    let restored=false;
    try {
      const saved=sessionStorage.getItem(CHAT_SESSION_KEY);
      const meta=JSON.parse(sessionStorage.getItem(META)||"null");
      if(saved) {
        initial.messages=decodeChatSession(saved).messages;
        restored=true;
      }
      if(meta?.id) initial={...initial,...meta,messages:initial.messages};
      initial.model ||= initial.messages.findLast(m=>m.modelId)?.modelId ?? "";
    } catch {setNotice("本机会话无法恢复，请检查存储空间。");}
    setActive(initial);
    if (typeof indexedDB==="undefined") { setReady(true); return; }
    void readConversations().then(rows=>{
      if(!live) return;
      const found=rows.find(r=>r.id===initial.id);
      if(found && (!restored || found.updated>initial.updated)) setActive(found);
      setArchive(rows.filter(r=>r.id!==initial.id));
    }).catch(()=>live && setNotice(storageWarning)).finally(()=>live && setReady(true));
    return ()=>{live=false;};
  },[]);
  const persist=useCallback((c:Conversation,busy=false,remove=false)=>{
    if(typeof indexedDB!=="undefined") void saveConversation(c,busy,remove).catch(()=>setNotice(storageWarning));
  },[]);
  useEffect(()=>{
    if(!ready) return;
    const save=()=>{
      const {messages,...meta}=active;
      try {
        // An attachment can exceed the tab quota. Keep a pointer to IndexedDB in that case.
        sessionStorage.removeItem(CHAT_SESSION_KEY);
        sessionStorage.setItem(META,JSON.stringify(meta));
        sessionStorage.setItem(CHAT_SESSION_KEY,encodeChatSession(messages,streaming));
      } catch {
        if(typeof indexedDB==="undefined") setNotice(storageWarning);
      }
      persist(active,streaming,!messages.length && !active.draft.trim());
    };
    const timer=setTimeout(save,250);
    window.addEventListener("pagehide",save);
    return ()=>{clearTimeout(timer);window.removeEventListener("pagehide",save);};
  },[ready,active,streaming,persist]);
  const setMessages=useCallback((next:React.SetStateAction<Message[]>)=>{
    setActive(c=>{
      const messages=typeof next==="function"?next(c.messages):next;
      return {...c,messages,updated:Date.now()};
    });
  },[]);
  const settleAdvisory=useCallback((conversation:string,id:string,question:string,answer:string,result:Message["advisory"])=>{
    const update=(c:Conversation)=>{
      if(c.id!==conversation) return c;
      const index=c.messages.findIndex(m=>m.id===id && m.role==="assistant" && m.content===answer);
      if(index<1 || c.messages[index].advisory?.status!=="pending" ||
          c.messages.slice(0,index).findLast(m=>m.role==="user")?.content!==question) return c;
      return {...c,messages:c.messages.map((m,i)=>i===index?{...m,advisory:result}:m)};
    };
    setActive(update);
    setArchive(rows=>rows.map(update));
  },[]);
  function open(next:Conversation,discard=false) {
    if(streaming || !ready || next.id===active.id) return;
    const keep=!discard && (active.messages.length>0 || !!active.draft.trim());
    if(!discard) persist(active,false,!keep);
    setArchive(old=>[...(keep?[active]:[]),...old.filter(c=>c.id!==next.id && c.id!==active.id)]);
    setActive(next);
  }
  function rename(c:Conversation,title:string) {
    const item={...c,title:title.trim().slice(0,80)};
    if(c.id===active.id) setActive(item);
    else setArchive(old=>old.map(row=>row.id===c.id?item:row));
    persist(item);
  }
  // Never read privileged instructions from stored or imported conversations.
  const [instructions, setInstructions] = useState(new Map<string,string>());
  function setInstruction(value:string, id=active.id) {
    setInstructions(previous=>{
      const next=new Map(previous);
      if (value.trim()) next.set(id,value);
      else next.delete(id);
      return next;
    });
  }
  function remove(c:Conversation) {
    if(streaming) return;
    setInstruction("",c.id);
    if(c.id===active.id) open(makeConversation(),true);
    else setArchive(old=>old.filter(row=>row.id!==c.id));
    persist(c,false,true);
  }
  const list=(active.messages.length || active.draft.trim())?[active,...archive]:archive;
  return {
    active,list,ready,open,remove,rename,notice,settleAdvisory,messages:active.messages,setMessages,
    instruction:instructions.get(active.id) ?? "",setInstruction,
    setDraft:(draft:string)=>setActive(c=>({...c,draft,updated:Date.now()})),
    setModel:useCallback((model:string)=>setActive(c=>({...c,model})),[]),
  };
}
