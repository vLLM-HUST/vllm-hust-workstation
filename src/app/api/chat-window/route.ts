import { chatWindow } from "@/lib/chatWindow";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store"};
const reply=(status:number)=>new Response(null,{status,headers});
const enabled=()=>process.env.WORKSTATION_DASHBOARD_SITE==="9460";
export function GET(req:Request){
  if(!enabled()) return reply(404);
  const at=Number(new URL(req.url).searchParams.get("at"));
  const now=Math.floor(Date.now()/1000);
  if(!Number.isSafeInteger(at)||at<now-65||at>now+2) return reply(400);
  return Response.json(chatWindow.read(at),{headers});
}
export async function POST(req:Request){
  if(!enabled()) return reply(404);
  const site=req.headers.get("X-Display-Site");
  const size=Number(req.headers.get("content-length"));
  if((site!=="website" && site!=="workstation") || !Number.isSafeInteger(size) ||
     size<1 || size>128 || req.headers.get("content-type")!=="application/json") return reply(400);
  try{
    const v=await req.json();
    if(!v || Object.keys(v).length!==2 || typeof v.receipt!=="string" ||
       !/^[a-f0-9-]{36}$/.test(v.receipt) || !Number.isSafeInteger(v.ms)) return reply(400);
    return reply(chatWindow.visible(site,v.receipt,v.ms)?204:400);
  }catch{return reply(400);}
}
