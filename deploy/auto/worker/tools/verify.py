import ssl,hashlib,json,os,secrets,socket,subprocess,sys,tempfile,time
from pathlib import Path
from urllib.request import Request,build_opener,ProxyHandler
from urllib.error import HTTPError,URLError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
client=build_opener(ProxyHandler({}))
key=secrets.token_hex(32)
project=secrets.token_hex(32)
local="http://127.0.0.1:"
def get(p,auth=False,retries=1):
 for attempt in range(retries):
  try:
   req=Request(local+p, headers={"Authorization":"Bearer "+key} if auth else {})
   with client.open(req,timeout=6) as r:return json.load(r)
  except (URLError,TimeoutError):
   if attempt+1==retries:raise
   time.sleep(0.5)
def chat(model,text,max_tokens=None,tools=True,thinking=None):
 body=dict(model=model,messages=text if isinstance(text,list) else [dict(role="user",content=text)],stream=False)
 if max_tokens is not None:body["max_tokens"]=max_tokens
 if thinking is not None:body["enable_thinking"]=thinking
 if tools:body.update(tools=[{"type":"function"}],tool_choice="auto")
 req=Request(local+"55619/api/chat",data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
 with client.open(req,timeout=180) as response:
  doc=json.load(response)
  assert doc["model"]==model,(model,doc.get("model"),list(doc))
  return doc
base="qwen4-35b-a3b"
sage="Sage-A1.5"
dynamic="New-Medium"
items=[dict(id=base,context_tokens=1048576,max_output_tokens=393216,capabilities={"output_tokens":None}),
       dict(id=sage,context_tokens=32768,max_model_len=8192,max_output_tokens=16384,capabilities={"output_tokens":16384,"context_tokens":65536}),
       dict(id=dynamic,max_model_len=16384,max_output_tokens=512,capabilities={"output_tokens":1024})]
wires=[]
class Mock(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def send_json(self,doc):
  body=json.dumps(doc).encode()
  self.send_response(200);self.send_header("Content-Type","application/json");self.send_header("Content-Length",str(len(body)));self.end_headers();self.wfile.write(body)
 def do_GET(self):
  assert self.path=="/v1/models"
  assert self.headers.get_all("Authorization")==["Bearer "+project]
  self.send_json(dict(object="list",data=items))
 def do_POST(self):
  assert self.path=="/v1/responses"
  assert self.headers.get_all("Authorization")==["Bearer "+project]
  data=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
  wires.append(data)
  self.send_json(dict(model=data["model"],object="response",status="completed",output=[
    dict(type="message",role="assistant",content=[dict(type="output_text",text="fixture-ok")])]))
def verify():
 for port in (18186,55619):
  with socket.socket() as s:s.bind(("127.0.0.1",port))
 with tempfile.TemporaryDirectory() as folder:
  root=Path(folder)
  origin="https://127.0.0.1:18187"
  cert=root/"cert.pem"
  private=root/"private.pem"
  subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1",
                  "-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1",
                  "-keyout",str(private),"-out",str(cert)],check=True,stderr=subprocess.PIPE)
  tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
  tls.load_cert_chain(cert,private)
  server=ThreadingHTTPServer(("127.0.0.1",18187),Mock)
  server.socket=tls.wrap_socket(server.socket,server_side=True)
  Thread(target=server.serve_forever,daemon=True).start()
  config=json.loads(Path("/candidate/build/deploy/workstation-bridge/routes.example.json").read_bytes())
  for row in config["models"]:row["backend_url"]=origin
  (root/"routes.json").write_text(json.dumps(config))
  (root/"project").write_text(project)
  keyfile=root/"auth.json"
  keyfile.write_text(json.dumps({"keys":[{"key_id":"ws-preview","sha256":hashlib.sha256(key.encode()).hexdigest(),"requests_per_minute":120,"concurrency":2}]}))
  env=dict(os.environ,PYTHONPATH="/candidate/router:/src",PYTHONDONTWRITEBYTECODE="1",
       SAGE_ROUTER_KEY_CONFIG=str(keyfile),SAGE_ROUTER_ROUTES_CONFIG=str(root/"routes.json"),
       WORKSTATION_MODEL_ORIGIN=origin,WORKSTATION_MODEL_KEY_FILE=str(root/"project"),WORKSTATION_MODEL_CA=str(cert),
       SAGE_ROUTER_TRAFFIC_DB=str(root/"check.db"),SAGE_ROUTER_TRAFFIC_SNAPSHOT=str(root/"check.json"),
       SAGE_LLM_REQUEST_TIMEOUT_SECONDS="-1")
  procs=[subprocess.Popen([sys.executable,"/candidate/build/deploy/workstation-bridge/serve.py","/candidate/router"],env=env)]
  try:
   env=dict(os.environ,VLLM_HUST_API_KEY=key,VLLM_HUST_BASE_URL=local+"18186",WORKSTATION_DEFAULT_MAX_TOKENS="16384",
       WORKSTATION_UNIFIED_ROUTER_MODE="true",WORKSTATION_BACKEND_MODE="external",
       HOSTNAME="127.0.0.1",PORT="55619",NEXT_TELEMETRY_DISABLED="1")
   procs.append(subprocess.Popen(["/tools/node-v20.19.6-linux-arm64/bin/node","server.js"],env=env,cwd="/candidate/standalone"))
   get("18186/v1/models",True,28)
   try:get("18186/v1/models")
   except HTTPError as e:assert e.code==401
   else:raise AssertionError("anonymous request accepted")
   for phase in range(2):
    ui=get("55619/api/models",False,25)
    raw=items
    wanted={}
    for model in raw:
     caps=model.get("capabilities") or {}
     context=min(v for v in (model.get("context_tokens"),model.get("max_model_len"),caps.get("context_tokens")) if v is not None)
     output=min(context,model["max_output_tokens"])
     if caps.get("output_tokens") is not None:
      output=min(output,caps["output_tokens"])
     wanted[model["id"]]=(context,output)
    actual={k:(v["context"],v["output"]) for k,v in ui["profiles"].items()}
    print("profiles",actual,flush=True)
    assert actual==wanted and ui["engineReady"]
    if base in wanted:assert ui["data"][0]["id"]==base
    with client.open(local+"55619/",timeout=5) as r:html=r.read().decode()
    assert 'title="深度思考：已关闭" aria-pressed="false"' in html
    path=json.loads(Path('/candidate/standalone/BUILD_SOURCE.json').read_text())['browser']
    assert path in html
    with client.open(local+"55619/_next/static/chunks/app/"+path,timeout=5) as r:js=r.read().decode()
    assert 'getItem("vllm_hust_thinking")' in js and '推理栈' not in js and '与所选模型不符' in js
    assert '推理栈' not in html
    turns=[dict(role="user",content=" initial  question "),dict(role="assistant",content="first answer"),
           dict(role="user",content="  follow up\n原文 ")]
    for target,expected in [(base,turns[:1]),(sage,turns),(base,[dict(role="system",content="explicit")]+turns)]:
     chat(target,expected,16,False)
     assert wires[-1]["input"]==expected and wires[-1]["model"]==target
    for model,limit in wanted.items():
     chat(model,"test")
     wire=wires[-1]
     assert wire["max_output_tokens"]==limit[1] and ("tools" in wire)==(model==base)
     assert wire["chat_template_kwargs"]["enable_thinking"] is False
     chat(model,"test",32768,True,True)
     wire=wires[-1]
     assert wire["chat_template_kwargs"]["enable_thinking"]==(model==base)
     assert wire["max_output_tokens"]==min(limit[1],32768)
     chat(model,"test",limit[1],False)
     assert wires[-1]["max_output_tokens"]==limit[1]
     chat(model,"test",19,False,False)
     assert wires[-1]["max_output_tokens"]==19 and not wires[-1]["chat_template_kwargs"]["enable_thinking"]
     print("fixture",model,limit[1],"default off; opt-in",model==base,flush=True)
    for model in (base,sage):
     chat(model,"b"*70000)
     assert wires[-1]["max_output_tokens"]==wanted[model][1] and wires[-1]["input"][-1]["content"]=="b"*70000
    print("untruncated requests reach tokenizer owner",flush=True)
    if not phase:
     items[2].update(context_tokens=65536,max_output_tokens=2048,capabilities={"output_tokens":1024})
     time.sleep(16)
   print("PASS",flush=True)
  finally:
   server.shutdown();server.server_close()
   for p in reversed(procs):p.terminate();p.wait(timeout=10)
if __name__=="__main__":verify()
