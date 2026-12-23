# Workstation 专用 GenNova-D 路由

本目录供独立 Workstation 服务使用。Web 应用和专用路由分别构建，发布时一起归档。现有的 GenNova-D 服务、模型进程和其他站点无需重建。

## 构建

按仓库说明检出锁定的子模块并构建 Next.js standalone。以下命令从仓库根目录执行。构建机需安装 Git、Python 3.10+，并提供与线上兼容的 sage-control-plane 0.8.0.0 源码。将 `CONTROL_PLANE_SRC` 指向其包含 `sage_control_plane` 的目录，`RELEASE` 指向本次独立发布目录。

```sh
set -eu
umask 077
mkdir -p "$RELEASE"
bridge=deploy/workstation-bridge
python3 "$bridge/prepare.py" "$CONTROL_PLANE_SRC/sage_control_plane/codex_router.py" "$RELEASE/router"
cp "$bridge/serve.py" "$bridge/routes.example.json" "$RELEASE/"
python3 -m unittest discover -s scripts/tests -p test_workstation_bridge.py
```

构建器只读上游文件。它先校验上游 SHA-256，再将差异应用到单独的副本，并校验结果。已有目标、来源或结果不匹配都会终止构建。升级控制面时应同步评审补丁和输入输出哈希。不要对已有的线上目录执行构建。

## 运行

- Web 服务仍使用已有的私有 env 文件、密钥文件、状态目录及 127.0.0.1:3001。服务端设置如下。已采用相同本地入口和统一路由模式的旧部署会自动识别专用路由。其他部署可显式设置 `WORKSTATION_BRIDGE_TEXT_DEFAULT=0`，保留常规路由策略。
- 只在专用路由进程中使用站点已有的密钥、路由和流量统计文件。保留 `SAGE_ROUTER_KEY_CONFIG`、`SAGE_ROUTER_ROUTES_CONFIG`、`SAGE_ROUTER_TRAFFIC_DB`、`SAGE_ROUTER_TRAFFIC_SNAPSHOT` 四个绝对路径。首次配置时可参考 `routes.example.json`。种子定义别名、顺序和并发上界，实际模型及额度由实时目录决定。切勿将密钥、原始请求、数据库或私有环境文件加入发布包。

```dotenv
WORKSTATION_UNIFIED_ROUTER_MODE=true
VLLM_HUST_BASE_URL=http://127.0.0.1:18186
WORKSTATION_BRIDGE_TEXT_DEFAULT=1
WORKSTATION_IMPLICIT_THINKING_MODELS=Qwen/Qwen3.5-35B-A3B
WORKSTATION_READ_ONLY=true
WORKSTATION_LOCAL_BACKEND_CONTROL_ENABLED=false
WORKSTATION_AUTO_START_GATEWAY=false
WORKSTATION_AUTO_HEAL_GATEWAY=false
WORKSTATION_ENFORCE_BOOTSTRAP_MODEL_ON_START=false
WORKSTATION_INTERACTIVE_MODEL_MENU=false
```

已有容器可将新生成的 router 目录挂到原路由模块挂载点，保留原启动命令。独立部署可用以下命令在已有的路由虚拟环境内启动，需已安装 uvicorn、FastAPI、httpx 和上述控制面依赖。使用独立容器的就绪探针时设置 `WORKSTATION_ROUTER_STARTED_FILE=/tmp/started`，每个新容器必须有自己的空临时目录。探针同时检查标志文件及监听端口。

```sh
export PYTHONPATH="$CONTROL_PLANE_SRC"
export SAGE_LLM_REQUEST_TIMEOUT_SECONDS=-1
export NO_PROXY=127.0.0.1,localhost
exec python "$RELEASE/serve.py" "$RELEASE/router"
```

## 验收和回退

将所有 backend_url 和 WORKSTATION_MODEL_ORIGIN 设为同一个 HTTPS 源站（不带路径）。WORKSTATION_MODEL_KEY_FILE 指向只读项目密钥，私有证书另设 WORKSTATION_MODEL_CA 指向信任的 PEM。每 15 秒从该源站的 `/v1/models` 重新读取就绪模型。空结果立即清空，探测失败最多沿用 45 秒前的快照。模型切换仅影响新请求。旧 Responses 路由的 supports_thinking 仅标记 Qwen4。9460 的 DeepSeek-V4.1-Flash-1214-W8A8 使用已验证的原生 Chat，Workstation 的 /api/models 应独立报告可选思考能力，保留显式站点限制。官网与 Workstation 均默认关闭，用户可以手动切换。启用后的真实请求必须走已核验的推理协议，不能静默回退到纯文本。上游缺失或返回矛盾的模型 ID 时，界面只标记用户选择，不能把模型自述当作路由证明。

上下文取上游模型目录和项目策略声明的较小值。单次输出同样继承模型与项目的有效上限，显式请求可使用更小预算。部署前确认引擎或计量网关会按实际分词后的剩余上下文限制生成。网关对 UTF-8 字节数的估算只用于统计。生成请求不设读取时限，目录探测仍有超时。

先用隔离的端口与测试凭据验收 `/api/models`、`/api/versions`、模型切换、显式小预算及流式终态。确认无活动请求后再交接端口。保留旧 Web 与路由发布目录，异常时将两者挂载恢复到同一旧版本，沿用原配置与存储。

## 对话与可选服务

路由只选择物理后端，不改写用户、系统或工具消息。旧补丁所需的 model_context 模块保留空操作接口。Web 默认使用原生对话模板，显式传入的 system 消息优先于可选的 WORKSTATION_SYSTEM_PROMPT。搜索由用户开启，工作站先检索再提交带引用标记的文本，附件和双模型对比暂停搜索。摘要独立保存，不参与搜索。

工作站每分钟刷新可选功能。研究服务通过本机 /research/targets 探测，公式检查通过本机 /audit 的 HEAD 响应判断，仅点击时提交。研究服务初次部署由管理员独立验收权限。Mod 目录中的适用条件描述历史验证范围，筛选当前实例配置须匹配已核验身份、部署凭据和目标兼容性。启用状态仍需独立运行证据。

## 官网与 Workstation 来源验收

仅在配套的专用回环路由使用此映射。9460 的 Web 实例设置 WORKSTATION_DASHBOARD_SITE=9460。官网仍走 /v1/chat/completions，Workstation 的 DeepSeek-V4.1-Flash-1214-W8A8 普通文本请求走内部路径 /workstation/v1/chat/completions。两者均直调同一个 /v1/chat/completions，默认关闭思考。Workstation 带工具、图片或 Responses 专属字段的请求及其他模型保留 /v1/responses。内部路径仅由服务端选择，鉴权、准入与额度跟随规范化后的协议。不要把回环端口暴露给浏览器。统计的是入口，不证明访问者身份。两者沿用专用项目和服务端每次生成的随机 trace。上游 Idempotency-Key 分别使用 web. 和 ws. 前缀，禁止转发外部提供的标识，不重试推理。直连项目不能借用前缀归为网站。

升级先按配套发布流程在独立路由和备用 Web 槽位核对摘要、监听归属和原配置。用两条真实对话验证两次 Chat 在同一账本各新增一条对应入口记录，核对首段正文、思考开关、用量与结束标志，再用直连带同名标记的请求验证隔离。核对 Dashboard 的来源合计、空窗最后受理时间与统一推理网关 4xx。未识别的旧共享请求保留未确认。若来源缺失、重复、协议映射改变或延迟异常，恢复先前配套槽位，不改账本。

### Browser inference

Follow [the Workstation inference checks](../../.agents/skills/workstation-inference/SKILL.md).
Production browser chat, summary, research completions and advisory calls use the dedicated HTTPS endpoint.
Keep server-side project authentication, quotas and source tagging. Other deployments stay same-origin.
