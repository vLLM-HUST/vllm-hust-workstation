"""Dedicated Workstation publisher. Operator code is outside the fetched tree."""
from backend import *
from probe import inspect
import traceback
status=Path("result.json")
public="https://ws.sage.org.ai"
def record(sha,stage,**kw):
    data=dict(sha=sha,stage=stage,time=int(time.time()),**kw)
    tmp=status.with_suffix(".new")
    tmp.write_text(json.dumps(data,sort_keys=True)+"\n")
    tmp.replace(status)
    log(stage,sha,kw)
def main_head():
    raw=sp.check_output(["curl","-fsS","--proto","=https","-H","Cache-Control: no-cache","--max-time","16","--retry","2",
        "https://api.github.com/repos/vLLM-HUST/vllm-hust-workstation/commits/main"],timeout=58)
    sha=json.loads(raw)["sha"]
    check(bool(re.fullmatch("[a-f0-9]{40}",sha)),"invalid GitHub revision")
    return sha
def probe(port,item,prev=None):
    if item.get("router"):approved(item["router"])
    log(execgate("python3","-B","/control/probe.py",str(port),json.dumps(item),json.dumps(prev) if prev else "-"))
def retry(call,n=3,pause=4):
    for attempt in range(n):
        try:return call()
        except Exception as exc:
            if attempt==n-1:raise
            log("probe retry",type(exc).__name__)
            time.sleep(pause)
def promote(item,prior,front=3001,drill=False):
    probe(item["port"],item,prior)
    probe(front,prior)
    if not drill:
        retry(lambda:inspect(public,prior,False))
        check(main_head()==item["sha"],"superseded before cutover")
    check(state()["active"]==prior,"live revision changed")
    if item.get("router"):approved(item["router"])
    if prior.get("router"):approved(prior["router"])
    log("staging",item["build"],"previous",prior["build"])
    try:
        update("stage",prior,item)
        retry(lambda:probe(front,item,prior))
        if drill:raise RuntimeError("injected post-switch failure")
        # Let the edge pool retire idle connections before checking the new build.
        time.sleep(9)
        retry(lambda:inspect(public,item,True),n=4,pause=10)
        for i in range(6):
            time.sleep(10)
            check(state()["active"]==item,"watchdog rollback")
            retry(lambda:probe(front,item,prior),2)
        retry(lambda:inspect(public,item,False),pause=10)
        # Revalidate the candidate's registered listener after the public checks.
        probe(front,item,prior)
        update("accept",item)
    except BaseException:
        d=state()
        if d["active"]==item and d.get("previous")==prior:
            update("rollback",item)
        check(state()["active"]==prior,"unexpected rollback result")
        retry(lambda:probe(front,prior))
        if not drill:
            time.sleep(9)
            retry(lambda:inspect(public,prior,False),pause=10)
        log("rollback verified",prior["build"])
        raise
def free_port(d):
    protected={v["port"] for v in (d["active"],d.get("previous")) if v}
    for port in slots:
        if port not in protected:return port
    raise RuntimeError("no spare slot")
def poll():
    d=state()
    if d.get("until"):
        log("existing release in probation, local watchdog owns recovery");return
    sha=main_head()
    last=json.loads(status.read_text()) if status.exists() else {}
    if d["active"]["sha"]==sha:
        if last.get("stage")!="current" or last.get("sha")!=sha:
            record(sha,"current",build=d["active"]["build"])
        else:log("current",sha)
        return
    if d.get("bad")==sha or (last.get("sha")==sha and last.get("stage")=="quarantined"):
        log("quarantined, waiting for a new commit",sha);return
    attempt=1
    if last.get("sha")==sha and last.get("stage")=="failed":
        if time.time()-last["time"]<min(3600,300*2**min(4,last["attempt"]-1)):
            log("retry delayed",sha);return
        attempt=last["attempt"]+1
    candidate=None
    port=free_port(d)
    try:
        record(sha,"building",port=port,attempt=attempt)
        retire(port)
        for phase in ("fetch","compile","fixture","assets"):
            if phase=="assets":
                check(state()["active"]==d["active"],"changed during build")
            row=job(phase,port,sha,d["active"]["port"])
        candidate=web(port,sha,row)
        retry(lambda:probe(port,candidate,d["active"]))
        if main_head()!=sha:
            retire(port);record(sha,"superseded");return
        record(sha,"validating",build=candidate["build"])
        promote(candidate,d["active"])
        record(sha,"current",build=candidate["build"],router=row,standby=d["active"].get("router"))
    except BaseException as exc:
        live=state()
        if live["active"]==candidate and not live.get("until"):
            log("already committed",sha);return
        stage="quarantined" if live.get("bad")==sha else "failed"
        record(sha,stage,attempt=attempt,error=str(exc)[:260])
        if port not in [v["port"] for v in (live["active"],live.get("previous")) if v]:
            try:retire(port)
            except Exception:log("inactive slot retained for draining",port)
        raise
def manual():
    d=state()
    check(d.get("previous"),"no standby")
    probe(d["previous"]["port"],d["previous"])
    update("rollback",d["active"])
    probe(3001,d["previous"])
    record(d["active"]["sha"],"quarantined",build=d["previous"]["build"])
if __name__=="__main__":
    with open("publish.lock","a") as f:
        fcntl.flock(f,fcntl.LOCK_EX | fcntl.LOCK_NB)
        if sys.argv[1:]==["rollback"]:manual()
        elif not sys.argv[1:]:poll()
        else:raise SystemExit("usage: publish.py [rollback]")
