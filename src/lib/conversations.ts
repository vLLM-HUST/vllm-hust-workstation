import type { Message } from "@/types";
import { decodeChatSession, encodeChatSession } from "./chatSession";

export interface Conversation {
  id:string;
  title:string;
  updated:number;
  messages:Message[];
  draft:string;
  model:string;
}

export function makeConversation(messages:Message[] = [], title = "", draft = "", model = ""):Conversation {
  return {id:crypto.randomUUID(),title,messages,draft,model,updated:Date.now()};
}
export function titleOf(c:Conversation) {
  return c.title || (c.messages.find(m=>m.role==="user")?.content || c.draft).trim().replace(/\s+/g," ").slice(0,36) || "新对话";
}
export function searchConversations(list:Conversation[], q:string) {
  const key=q.trim().toLowerCase();
  return list.filter(c=>!key || titleOf(c).toLowerCase().includes(key) ||
    c.messages.some(m=>m.content.toLowerCase().includes(key))).sort((a,b)=>b.updated-a.updated);
}

// Local-only history. Read and write each conversation separately, never replace the store.
let opening:Promise<IDBDatabase> | undefined;
function database() {
  if (!opening) opening = new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open("workstation-conversations",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("chats",{keyPath:"id"});
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  return opening;
}

export async function readConversations():Promise<Conversation[]> {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const req=db.transaction("chats").objectStore("chats").getAll();
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result.flatMap(record=>{
      try {
        const messages=decodeChatSession(record.body).messages;
        return [{id:record.id,title:record.title,model:record.model||"",draft:record.draft||"",updated:record.updated,messages}];
      } catch { return []; }
    }));
  });
}

export async function saveConversation(c:Conversation, streaming=false, remove=false) {
  const db=await database();
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction("chats","readwrite");
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    const store=tx.objectStore("chats");
    if(remove) store.delete(c.id);
    else {
      const {messages,...meta}=c;
      store.put({...meta,body:encodeChatSession(messages,streaming)});
    }
  });
}
