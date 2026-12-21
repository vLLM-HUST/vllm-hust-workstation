"""Read-only deployment assertions. Never send prompts or use API keys."""
import sys, json, hashlib, urllib.request as u
def require(ok,detail):
    if not ok:raise RuntimeError(detail)
def get(host,path):
    req=u.Request(host+path,headers={"User-Agent":"GenNova-Workstation-Client/1.0","Cache-Control":"no-cache"})
    with u.build_opener(u.ProxyHandler({})).open(req,timeout=6) as response:
        require(response.status==200,"HTTP "+path)
        return response.read(8*1024*1024)
def inspect(host,item,full=True):
    for page in (["/","/research","/mods","/switch"] if full else ["/"]):
        html=get(host,page).decode()
        require(item["build"] in html and item["browser"] in html,"unexpected release "+page)
        require("推理栈" not in html and "深度思考：已关闭" in html,"dashboard regression")
    if full:
        js=get(host,"/_next/static/chunks/app/"+item["browser"])
        require(hashlib.sha256(js).hexdigest()==item["digest"],"bundle digest")
    doc=json.loads(get(host,"/api/models"))
    ready=sorted(i["id"] for i in doc["data"])
    require(ready and doc["engineReady"] and doc["upstreamAvailable"],"model discovery")
    require(len(ready)<2 or doc["liveModelSwitchSupported"],"switch disabled")
    profiles=doc["profiles"]
    for name in ready:
        p=profiles[name]
        require(type(p["context"]) is int and 512<p["context"]<2**53 and 0<p["output"]<=min(p["context"],16384),"invalid limits")
    versions=json.loads(get(host,"/api/versions"))
    require(type(versions["available"]) is bool,"provenance response")
    if full:
        for name in ("mods","mod-runtime"):
            doc=json.loads(get(host,"/api/"+name))
            require(doc.get("administrator") is False and isinstance(doc["mods" if name=="mod-runtime" else "catalog"],list),"MOD permissions")
    return (ready,{key:[p.get(n) for n in ["context","output","thinking","vision"]] for key,p in profiles.items()},versions["available"])
if __name__=="__main__":
    host,active,prev=sys.argv[1:]
    item=json.loads(active)
    a=inspect("http://127.0.0.1:"+host,item)
    if prev!="-":
        old=json.loads(prev)
        b=inspect("http://127.0.0.1:"+str(old["port"]),old,False)
        require(a==b,"active and candidate model profiles or verification state differ")
    print("probes passed",host,item["build"],len(a[0]),"models")
