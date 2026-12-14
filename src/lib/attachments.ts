import type { Message } from "@/types";

export interface Attachment { name:string; kind:"text"|"image"; data:string }
export const supported=".pdf,.txt,.md,.csv,.tsv,.json,.jsonl,.py,.ipynb,.c,.h,.cpp,.hpp,.rs,.go,.java,.js,.jsx,.ts,.tsx,.yaml,.yml,.log,.sh,.toml,.ini,.tex,.xml,.html,.css,.sql,.png,.jpg,.jpeg,.webp";
export const imageType=/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function validAttachments(items:unknown):items is Attachment[] {
  return Array.isArray(items) && items.length<=5 && items.every(f=>
    f && typeof f.name==="string" && f.name.length<=260 && typeof f.data==="string" &&
    ((f.kind==="text" && f.data.length<=150000) || (f.kind==="image" && f.data.length<=3000000 && imageType.test(f.data))));
}

export function plainText(m:Pick<Message,"content"|"files">) {
  return m.content+(m.files??[]).filter(f=>f.kind==="text").map(f=>"\n\n附件 "+f.name+"\n"+f.data).join("");
}

export function asInput(m:Message) {
  const text=plainText(m);
  const images=m.files?.filter(f=>f.kind==="image");
  return {role:m.role,content:images?.length?[{type:"input_text",text},
    ...images.map(f=>({type:"input_image",image_url:f.data}))]:text};
}
export function includesImages(messages:Pick<Message,"files">[]) {
  return messages.some(m=>m.files?.some(f=>f.kind==="image"));
}
