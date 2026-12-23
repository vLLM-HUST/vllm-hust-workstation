// Only the server chooses site and effective mode. This bounded, process-local
// view is supplementary to the gateway ledger. No prompts, accounts or trace IDs.
type Site = "website" | "workstation";
type Group = `${Site}_${"on"|"off"}`;
type Sample = {
  site: Site; group: Group; start: number; end?: number; ok?: boolean;
  ttft?: number; body?: boolean; wait?: number; prompt?: number; output?: number;
};
const empty=()=>({requests:0,completed:0,prompt:0,output:0,streams:0,ttft:0,reported:0,wait:0});
const count=(n:unknown):n is number=>typeof n==="number" && Number.isSafeInteger(n) && n>=0 && n<=1048576;

export class ChatWindow {
  private records=new Map<string,Sample>();
  constructor(private clock=Date.now) {}
  private prune(){
    const now=this.clock();
    for(const [id,s] of this.records){
      if(s.start>now-1000000) break;
      this.records.delete(id);
    }
  }
  start(site:Site,thinking:boolean){
    this.prune();
    if(this.records.size>=16384) this.records.delete(this.records.keys().next().value!);
    const id=crypto.randomUUID();
    const s:Sample={site,group:`${site}_${thinking?"on":"off"}`,start:this.clock()};
    this.records.set(id,s);
    return {
      id,
      token(ms:number){
        if(s.end===undefined && Number.isFinite(ms) && ms>=0 && ms<=600000) s.ttft??=ms;
      },
      body(){ if(s.end===undefined) s.body=true; },
      finish:(ok:boolean,usage?:unknown)=>{
        if(s.end!==undefined) return;
        s.end=this.clock();
        s.ok=ok;
        if(ok && usage && typeof usage==="object" && "prompt_tokens" in usage && "completion_tokens" in usage &&
          count(usage.prompt_tokens) && count(usage.completion_tokens)){
          s.prompt=usage.prompt_tokens;
          s.output=usage.completion_tokens;
        }
      }
    };
  }
  visible(site:Site,id:string,ms:number){
    const s=this.records.get(id),now=this.clock();
    if(!s || s.site!==site || !s.body || s.wait!==undefined || s.ok===false ||
       now-(s.end??s.start)>(s.end===undefined?600000:300000) ||
       !Number.isSafeInteger(ms) || ms<1 || ms>600000 || ms+2<(s.ttft??0)) return false;
    s.wait=ms;
    return true;
  }
  read(at:number){
    this.prune();
    const groups={website_on:empty(),website_off:empty(),workstation_on:empty(),workstation_off:empty()};
    for(const s of this.records.values()){
      if(s.end===undefined || s.end<(at-300)*1000 || s.end>=at*1000) continue;
      const row=groups[s.group];
      row.requests++;
      if(!s.ok) continue;
      row.completed++;
      row.prompt+=s.prompt??0;
      row.output+=s.output??0;
      if(s.ttft!==undefined){row.streams++;row.ttft+=s.ttft;}
      if(s.wait!==undefined){row.reported++;row.wait+=s.wait;}
    }
    for(const r of Object.values(groups)){
      r.ttft=Number((r.ttft/(r.streams||1)).toFixed(3));
      r.wait=Number((r.wait/(r.reported||1)).toFixed(3));
    }
    return {at,groups};
  }
}
const root=globalThis as typeof globalThis & {chatWindow9460?:ChatWindow};
export const chatWindow=root.chatWindow9460??=new ChatWindow();
