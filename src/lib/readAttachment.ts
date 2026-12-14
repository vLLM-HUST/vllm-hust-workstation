import { imageType, type Attachment, supported } from "./attachments";
async function readPdf(file:File) {
  const pdf=await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs",import.meta.url).toString();
  const task=pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useSystemFonts:true});
  try {
    const doc=await task.promise;
    if(doc.numPages>150) throw new Error("PDF 超过 150 页，请拆分后再试。");
    let text="";
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i);
      const content=await page.getTextContent();
      const body=content.items.map(x=>"str" in x ? x.str+(x.hasEOL?"\n":" ") : "").join("").trim();
      if(body)text+="\n[第 "+i+" 页]\n"+body;
      page.cleanup();
      if(text.length>150000)throw new Error("PDF 正文过长，请拆分后再试。");
    }
    if(!text)throw new Error("PDF 没有可提取文字，请先对扫描件进行 OCR。");
    return text;
  } finally {await task.destroy();}
}

export async function readAttachment(file:File):Promise<Attachment>{
  const name=file.name;
  if(!file.size || file.size>10*1024*1024)throw new Error("请使用非空且不超过 10 MiB 的文件。");
  const extension=name.toLowerCase().slice(name.lastIndexOf("."));
  if(!supported.split(",").includes(extension)) throw new Error("不支持该格式，请选择文本、代码、PDF 或常用图片。");
  if([".png",".jpg",".jpeg",".webp"].includes(extension)){
    if(file.size>2*1024*1024)throw new Error("每张图片最多 2 MiB。");
    const data=await new Promise<string>((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result));
      reader.onerror=()=>reject(new Error("无法读取图片。"));
      reader.readAsDataURL(file);
    });
    if(!imageType.test(data))throw new Error("图片格式无效。");
    return {name,kind:"image",data};
  }
  let data;
  if(extension===".pdf") data=await readPdf(file);
  else {
    if(file.size>600000)throw new Error("文件过长，请拆分后再试。");
    data=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
  }
  if(!data.trim() || data.includes("\0") || data.length>150000)throw new Error("需提供有效文本，单个文件最多 15 万字符。");
  return {name,kind:"text",data};
}
