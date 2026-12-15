# SAGE 手动公式检查

从 RIDE-Lab/SAGE 的 7e74e8454935e4314671abc6921b9c29c798a7d8 提取 serve.py 中 FILES 列出的三个文件，保留目录结构和原始字节。使用与工作站相同的已批准、锁定摘要且非特权用户可执行 python3 的镜像，节点选择工作站所在节点。只使用 CPU。审核范围是登记的 KV 缓存依赖关系，不判断一般事实或任意系数。

```sh
python3 -B render.py "$SOURCE" "$IMAGE" "$NODE" 55139 > candidate.json
kubectl -n "$NS" create --dry-run=server -f candidate.json
kubectl -n "$NS" create -f candidate.json
```

在同节点隔离端口验收。HEAD /audit 应返回 405 并允许 POST，GET /health 应返回服务名。POST /audit 只接受 question 和 answer 两个字段。固定问题为 KV 缓存显存公式。回答 `$$Memory = 2 * B * L * T * H_kv * d_head * p$$`、删除因子 T、无公式三种情况分别返回 no_dependency_gap、issues、unchecked。核对 UTF-8 问答 SHA-256。服务不打印问答。禁止通过外部端口公开审核服务。

确认正式回环端口空闲后以 55109 再次渲染并创建，保留清单。检查 Web /api/features 及通过 /api/advisory 的三例。已打开标签页在下次能力刷新后显示按钮。只有手动选择完整回答才提交，切换会话不继承报告。删除候选清单对应对象。回退仅删除本次新建的正式清单对象，等待下一轮能力刷新，保留聊天与推理服务。旧报告不参与后续输入。
