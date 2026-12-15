from jobs import *
from pair import check_live, select
gate="ws-auto-switch"
def deploy(name,spec):
    submit(dict(apiVersion="apps/v1",kind="Deployment",metadata=dict(name=name,labels=labels(name)),
        spec=dict(replicas=1,strategy=dict(type="Recreate"),selector=dict(matchLabels=labels(name)),
                  template=dict(metadata=dict(labels=labels(name)),spec=spec))))
def execgate(*args):
    return k("exec","deploy/"+gate,"--",*args,timeout=32)
def update(op,*items):
    return execgate("python3","-B","/control/gate.py",op,*[json.dumps(i,separators=(",",":")) for i in items])
def state():return json.loads(update("show"))
def switch_deploy():
    p=common([(auto+"/control","/control",False)],["python3","-Bu","/control/gate.py"],True)
    c=p["containers"][0]
    c["resources"]={"requests":{"cpu":"100m","memory":"96Mi"},"limits":{"cpu":"1","memory":"512Mi"}}
    c["readinessProbe"]={"exec":{"command":["bash","-ec","test -f /tmp/started && exec 3<>/dev/tcp/127.0.0.1/3001"]},"periodSeconds":3,"timeoutSeconds":2}
    deploy(gate,p)
def appname(port):
    check(port in slots,"illegal port")
    return "ws-auto-web-"+str(port)
def approved(row):
    table=Path("router-bindings.json")
    if row is None and not table.exists():return
    check(row is not None and table.is_file(),"inconsistent controller/worker router approval")
    expected=select(json.loads(table.read_bytes()),dict(source=row["source"],artifacts=row["artifacts"]))
    check(expected==row,"router registration drift")
    check_live(row,k)

def web(port,sha,row=None):
    approved(row)
    spec=json.loads(json.dumps(template))
    spec["volumes"][0]["hostPath"]["path"]=path(port)+"/standalone"
    c=spec["containers"][0]
    if row:
        c.setdefault("env",[]).append(dict(name="VLLM_HUST_BASE_URL",value="http://127.0.0.1:"+str(row["port"])))
    cmd=c["command"][2]
    check(cmd.count("PORT=3001 ")==1 and cmd.count("0100007F:0BB9")==1,"bad template")
    c["command"][2]=cmd.replace("PORT=3001 ",f"PORT={port} ").replace("0100007F:0BB9",f"0100007F:{port:04X}")
    c["readinessProbe"]["exec"]["command"][2]=c["readinessProbe"]["exec"]["command"][2].replace(":3001/",f":{port}/")
    name=appname(port)
    deploy(name,spec)
    k("rollout","status","deploy/"+name,"--timeout=65s",timeout=80)
    meta=json.loads(k("exec","deploy/"+name,"--","cat","/root/.local/share/workstation/release-live/BUILD_SOURCE.json"))
    check(meta["base_commit"]==sha and re.fullmatch(r"[\w-]{4,80}",meta["build_id"]),"release metadata")
    if row:check(row["artifacts"]==meta["router_sha256"],"Web/router artifact mismatch")
    return dict(port=port,sha=sha,router=row,build=meta["build_id"],browser=meta["browser"],digest=meta["browser_sha256"])
def retire(port):
    name=appname(port)
    check(port not in [v["port"] for v in (state()["active"],state().get("previous")) if v],"slot protected")
    raw=k("get","deploy",name,"--ignore-not-found","-o","json")
    if raw:
        check(json.loads(raw)["metadata"]["labels"]==labels(name),"unmanaged deployment")
        # Includes existing proxied streams, even after a rollback.
        execgate("bash","-ec",f"grep -qE '^[[:space:]]*[0-9]+: 0100007F:{port:04X} [0-9A-F:]+ 01 ' /proc/net/tcp && exit 1 || test $? -eq 1")
        k("delete","deployment",name,"--cascade=foreground","--wait=true","--timeout=65s",timeout=75)
    check(not k("get","pods","-l","app="+name,"-o","name"),"slot not drained")
    for phase in ("fetch","compile","fixture","assets"):
        podname="ws-auto-"+phase+"-"+str(port)
        data=k("get","pod",podname,"--ignore-not-found","-o","json")
        if data:
            pod=json.loads(data)
            check(pod["metadata"]["labels"]==labels(podname),"unmanaged pod")
            check(pod["status"]["phase"] in ("Succeeded","Failed"),"unfinished builder")
            k("delete","pod",podname,"--wait=true","--timeout=30s")
