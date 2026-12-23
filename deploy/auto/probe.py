"""Read-only deployment assertions. Never send prompts or use API keys."""
from pathlib import Path
from urllib.error import URLError
import sys, json, hashlib, urllib.request as u
def require(ok,detail):
    if not ok:raise RuntimeError(detail)
def get(host,path):
    req=u.Request(host+path,headers={"User-Agent":"GenNova-Workstation-Client/1.0","Cache-Control":"no-cache"})
    opener=u.build_opener(u.ProxyHandler({}))
    # Only retry transient public read timeouts. Never retry failed assertions here.
    attempts=3 if req.type=="https" else 1
    for attempt in range(attempts):
        try:
            with opener.open(req,timeout=6) as response:
                require(response.status==200,"HTTP "+path)
                return response.read(8*1024*1024)
        except (URLError,TimeoutError) as exc:
            if attempt+1==attempts or not isinstance(getattr(exc,"reason",exc),TimeoutError):
                raise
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
        require(type(p["context"]) is int and 512<p["context"]<2**53 and type(p["output"]) is int and 0<p["output"]<=p["context"],"invalid limits")
    versions=json.loads(get(host,"/api/versions"))
    require(type(versions["available"]) is bool,"provenance response")
    if full:
        for name in ("mods","mod-runtime"):
            doc=json.loads(get(host,"/api/"+name))
            require(doc.get("administrator") is False and isinstance(doc["mods" if name=="mod-runtime" else "catalog"],list),"MOD permissions")
    return (ready,{key:[p.get(n) for n in ["context","output","thinking","vision"]] for key,p in profiles.items()},versions["available"])
def compare(item,old,a,b,approval):
    if a==b:
        return
    require(item.get("router") and a[0]==b[0] and a[2]==b[2] and a[1].keys()==b[1].keys(),
            "model list or verification state changed")
    # One reviewed transition from the legacy Responses flag to native Chat.
    # Never authorize a router, budget, vision, other model or reverse change.
    model = "DeepSeek-V4.1-Flash-1214-W8A8"
    if a[0] == [model] and a[1][model][2] is True and b[1][model][2] is False:
        import re
        policy = approval.with_name("native-thinking-change.json")
        expected = {"from":old["sha"],"to":item["sha"],"model":model,
                    "fromBuild":old["build"],"toBuild":item["build"]}
        require(item["router"] == old.get("router") and item["router"].get("port") == 18186
                and item["sha"] != old["sha"] and all(re.fullmatch("[0-9a-f]{40}",x["sha"]) for x in (item,old))
                and a[1].keys() == {model} and a[1][model][:2] == b[1][model][:2]
                and a[1][model][3] is False and b[1][model][3] is False
                and policy.is_file() and not policy.is_symlink()
                and json.loads(policy.read_bytes()) == expected, "unapproved native thinking change")
        return
    changed={}
    outputs={}
    for name,profile in a[1].items():
        previous=b[1][name]
        require(profile[2:]==previous[2:],"mode changed")
        if profile[1]!=previous[1]:
            require(profile[1]>previous[1],"output regression")
            outputs[name]=[previous[1],profile[1]]
        if profile[0]!=previous[0]:
            require(profile[0]>previous[0],"context regression")
            changed[name]=[previous[0],profile[0]]
    expected={"from":old["sha"],"to":item["sha"]}
    if changed:expected["contexts"]=changed
    if outputs:expected["outputs"]=outputs
    require((changed or outputs) and approval.is_file() and json.loads(approval.read_bytes())==expected,
            "unapproved model limits")

if __name__=="__main__":
    host,active,prev=sys.argv[1:]
    item=json.loads(active)
    a=inspect("http://127.0.0.1:"+host,item)
    if prev!="-":
        old=json.loads(prev)
        b=inspect("http://127.0.0.1:"+str(old["port"]),old,False)
        compare(item,old,a,b,Path(__file__).with_name("context-change.json"))
    print("probes passed",host,item["build"],len(a[0]),"models")
