import { inferenceUrl,isPublicWorkstation } from "./inferenceUrl";

const pending=new Map<string,{receipt:string;start:number}>();
export function armDisplay(id:string,receipt:string|null,start:number){
  if(!isPublicWorkstation() || !receipt || !/^[a-f0-9-]{36}$/.test(receipt)) return;
  if(pending.size>=64) pending.delete(pending.keys().next().value!);
  pending.set(id,{receipt,start});
}
// Called after React commits the actual Markdown subtree, including deferred renders.
export function firstVisible(id:string,element:HTMLElement){
  const slot=pending.get(id);
  if(!slot || !element.textContent?.trim()) return;
  pending.delete(id);
  const ms=Math.round(performance.now()-slot.start);
  if(document.hidden || ms<1 || ms>600000) return;
  void fetch(inferenceUrl("/api/first-visible"),{method:"POST",credentials:"omit",
    redirect:"error",keepalive:true,referrerPolicy:"no-referrer",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({receipt:slot.receipt,ms})}).catch(()=>{});
}
