"""Loopback TCP handover only. Never parse or replay an application request."""
import asyncio, fcntl, json, os, sys, time, urllib.request, tempfile
from pathlib import Path

base=Path("/control")
state=base/"state.json"
def current():
    return json.loads(state.read_text())
def mutate(op,expected=None,target=None):
    with (base/"lock").open("a") as f:
        fcntl.flock(f,fcntl.LOCK_EX)
        d=current()
        if d["active"]!=expected:raise RuntimeError("active release changed")
        if op=="stage":
            if d.get("until") or target["port"] not in (3017,3018,3019) or target["port"]==expected["port"]:
                raise RuntimeError("invalid transition")
            d.update(previous=expected,active=target,until=time.time()+240)
        elif op=="accept":
            if not d.get("until") or time.time()>=d["until"]:raise RuntimeError("not pending")
            d.update(until=0,bad=None)
        elif op=="rollback":
            if not d.get("previous"): raise RuntimeError("no standby")
            d.update(active=d["previous"],previous=None,until=0,bad=expected["sha"])
        else:raise ValueError(op)
        with tempfile.NamedTemporaryFile(dir=base,mode="w",delete=False) as tmp:
            json.dump(d,tmp);tmp.flush();os.fsync(tmp.fileno())
        os.replace(tmp.name,state)
        fd=os.open(str(base),os.O_DIRECTORY)
        try:os.fsync(fd)
        finally:os.close(fd)
        print(op,json.dumps(d),flush=True)
def health(item):
    try:
        url="http://127.0.0.1:"+str(item["port"])
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(url+"/",timeout=3) as r:
            if item["build"].encode() not in r.read(2000000):return False
        with opener.open(url+"/api/models",timeout=5) as r:
            doc=json.load(r)
            return bool(doc.get("engineReady") and doc.get("data"))
    except Exception:return False
async def watchdog():
    last=None;errors=0
    while True:
        try:
            d=current(); active=d["active"];prev=d.get("previous")
            if last!=active:errors=0;last=active
            if prev:
                expired=d.get("until") and time.time()>d["until"]
                if not expired:
                    ok=await asyncio.to_thread(health,active)
                    errors=0 if ok else errors+1
                if expired or errors>=3:
                    if expired or await asyncio.to_thread(health,prev):
                        mutate("rollback",active)
        except Exception as exc:print("monitor",type(exc).__name__,flush=True)
        await asyncio.sleep(8)
async def pump(r,w):
    while True:
        chunk=await r.read(65536)
        if not chunk:
            if w.can_write_eof():w.write_eof()
            return
        w.write(chunk)
        await w.drain()
async def accept(reader,writer):
    upstream=None; tasks=[]
    try:
        d=current()
        for item in (d["active"],d.get("previous")):
            if item is None:break
            try:
                r,upstream=await asyncio.wait_for(asyncio.open_connection("127.0.0.1",item["port"]),1.5)
                break
            except (OSError,asyncio.TimeoutError):continue
        if not upstream:return
        tasks=[asyncio.create_task(pump(reader,upstream)),asyncio.create_task(pump(r,writer))]
        await asyncio.wait(tasks,return_when=asyncio.FIRST_EXCEPTION)
    except (OSError,asyncio.CancelledError):pass
    finally:
        for task in tasks:task.cancel()
        if tasks:await asyncio.gather(*tasks,return_exceptions=True)
        if upstream:upstream.close()
        writer.close()
async def main():
    test=await asyncio.start_server(accept,"127.0.0.1",3029)
    monitor=asyncio.create_task(watchdog())
    print("test port ready",flush=True)
    while not (base/"enabled").exists():await asyncio.sleep(.1)
    while True:
        try:
            live=await asyncio.start_server(accept,"127.0.0.1",3001,backlog=512)
            break
        except OSError as exc:
            if exc.errno!=98:raise
            await asyncio.sleep(.03)
    Path("/tmp/started").touch()
    print("serving 3001",flush=True)
    await asyncio.gather(monitor,live.serve_forever(),test.serve_forever())
if __name__=="__main__":
    if len(sys.argv)==1:asyncio.run(main())
    elif sys.argv[1]=="show":print(state.read_text())
    elif sys.argv[1]=="enable":(base/"enabled").touch()
    else:mutate(sys.argv[1],*[json.loads(s) for s in sys.argv[2:]])
