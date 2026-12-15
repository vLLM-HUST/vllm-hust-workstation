"""Render a ConfigMap and a CPU-only loopback service. Supply a verified image and node."""
import argparse
import hashlib
import json
from pathlib import Path
import re

from serve import FILES


def render(root, image, node, port):
    if not re.fullmatch(r"[^\s]+@sha256:[a-f0-9]{64}", image):
        raise ValueError("pin the image")
    data = {"serve.py": Path(__file__).with_name("serve.py").read_text(encoding="utf8")}
    paths = {"serve.py": "serve.py"}
    for name, sha in FILES.items():
        raw = (root / name).read_bytes()
        if hashlib.sha256(raw).hexdigest() != sha:
            raise ValueError("unexpected artifact")
        key = Path(name).name
        data[key], paths[key] = raw.decode(), name
    name = "ws-sage-advisory-7e74e845-" + str(port)
    config = name + "-" + hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()[:10]
    labels = {"app": name}
    container = dict(name="audit", image=image, imagePullPolicy="IfNotPresent",
                     command=["python3", "-ISBu", "/review/serve.py", "/review", str(port)],
                     volumeMounts=[dict(name="source", mountPath="/review", readOnly=True)],
                     securityContext=dict(allowPrivilegeEscalation=False, readOnlyRootFilesystem=True,
                                          capabilities={"drop": ["ALL"]}),
                     resources=dict(requests={"cpu": "10m", "memory": "32Mi"},
                                    limits={"cpu": "250m", "memory": "128Mi"}))
    probe = ("from http.client import HTTPConnection; c=HTTPConnection('127.0.0.1',"
             + str(port) + ",timeout=2); c.request('HEAD','/audit'); r=c.getresponse(); "
             "assert r.status==405 and r.getheader('Allow')=='POST'")
    container["readinessProbe"] = {"exec": {"command": ["python3", "-ISB", "-c", probe]},
                                   "timeoutSeconds": 4, "periodSeconds": 30, "failureThreshold": 2}
    pod = dict(hostNetwork=True, nodeSelector={"kubernetes.io/hostname": node},
               automountServiceAccountToken=False, enableServiceLinks=False,
               securityContext=dict(runAsNonRoot=True, runAsUser=65534, runAsGroup=65534,
                                    seccompProfile={"type": "RuntimeDefault"}),
               containers=[container], volumes=[dict(name="source", configMap=dict(
                   name=config, items=[dict(key=k, path=v) for k, v in paths.items()]))])
    return dict(apiVersion="v1", kind="List", items=[
        dict(apiVersion="v1", kind="ConfigMap", metadata=dict(name=config), immutable=True, data=data),
        dict(apiVersion="apps/v1", kind="Deployment", metadata=dict(name=name),
             spec=dict(replicas=1, strategy=dict(type="Recreate"), selector=dict(matchLabels=labels),
                       template=dict(metadata=dict(labels=labels), spec=pod)))])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("image")
    parser.add_argument("node")
    parser.add_argument("port", type=int, choices=[55109, 55139])
    print(json.dumps(render(**vars(parser.parse_args()))))
