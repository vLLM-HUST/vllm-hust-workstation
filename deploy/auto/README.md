# Workstation 主分支自动发布

本目录管理 9470 的 Web 发布程序。控制机运行 systemd 定时器和 Kubernetes 发布任务，工作节点运行流量入口、Web 服务和临时构建容器。控制机每次任务结束约三分钟后检查一次 `main`，相同提交跳过。控制脚本和应用代码分开部署，普通应用发布不会更新控制机上的程序。

## 发布和回退

1. 发布任务锁定 GitHub 提交，核对文件对象、子模块锁和 npm 包完整性。下载阶段禁止运行包脚本。构建与模拟对话容器不挂载生产密钥和流量库。
2. 在空闲目录执行 lint、Vitest、类型检查、Next.js 构建、独立启动和模拟对话。检查当前使用的专用路由是否能从仓库补丁重建。未启用配套发布时，路由基准不同会停止发布。启用后按下方已审核的来源、配置和制品清单验收。
3. 3017、3018、3019 三个回环端口分别用于当前服务、备用服务和候选服务，角色随发布轮换。发布前核对新旧版本的页面、模型目录、限额、核验状态和 MOD 权限，并保留上一版本的静态资源。若 main 已推进，放弃过时的候选。
4. 固定入口 3001 按连接切换，新连接进入候选，原连接留在原进程。等待旧连接释放后复核公网构建编号、浏览器资源摘要和接口，至少观察 60 秒。验收失败或四分钟内未确认会恢复上一版本。工作节点还会定期检查首页和模型就绪状态，连续三次失败且备用健康时回退。
5. 预检失败保留现役版本并延迟重试。切换后回退的提交会被隔离，直到有新提交。回退按 Web 槽位恢复其固定路由，不回滚外部存储、模型进程或数据库迁移。

## 从仓库恢复

使用经过审核的固定提交和已检出的锁定子模块。以下步骤面向空目录和首次安装。已有站点更新发布程序时在新目录生成，逐项核对后安装变更文件。保留运行中的 `state.json`、`enabled`、各版本目录和服务配置。切勿用整目录同步覆盖运行状态。

### 1. 准备离线发布文件

在仓库根目录运行。使用 Linux、Python 3.10+ 和 Git。将 `site.example.json` 复制为仓库外的私有配置，替换控制机目录、工作节点站点根目录、Kubeconfig 路径、命名空间、节点名和固定镜像摘要。示例镜像不可直接运行。镜像需提供 Bash、Python 3、Git、curl、tar 和 cmp，兼容站点现有 Linux ARM64 Node 及路由虚拟环境。控制机上的 kubeconfig 需要能管理目标命名空间的临时 Pod、Deployment、日志和 exec。仅向可信维护人开放主分支写权限。

```sh
set -eu
umask 077
A=deploy/auto
B=$(mktemp -d)/bundle
python3 "$A/render.py" "$SITE_JSON" "$B"
python3 "$A/prepare_cache.py" "$B/worker/tools"
python3 -m unittest discover -s scripts/tests -p test_auto_publish.py
```

`SITE_JSON` 指向上述私有文件。生成的 `controller/` 对应 `CONTROLLER_DIR`，`worker/` 对应 `SITE_ROOT/ws-auto`。共享的 `probe.py` 会被复制到两端。模板中的节点名和镜像由渲染器填充。工作节点的每个版本目录必须保留独立的 `.slot` 文件。

在受信构建环境准备 npm 和专用路由基准。`CONTROL_PLANE_SRC` 指向已验证的控制面源码目录，详见[专用路由文档](../workstation-bridge/README.md)。`BRAND_ENV` 使用 [brand.env.example](brand.env.example) 的四个公开构建参数，禁止加入密钥。

```sh
T="$B/worker/tools"
curl -fsSL https://registry.npmjs.org/npm/-/npm-10.9.4.tgz -o "$T/npm.tgz"
echo "4bfba8a0c823024d1926ec9d97a37a00eb60fd2adf44b3d34a686fc32e8f51e4  $T/npm.tgz" | sha256sum -c -
install -m 600 "$BRAND_ENV" "$T/brand.env"
python3 deploy/workstation-bridge/prepare.py "$CONTROL_PLANE_SRC/sage_control_plane/codex_router.py" "$T/router"
```

### 2. 安装和引导

先在工作节点准备已有服务依赖。站点根目录下的 `app/workstation/` 需要 `tools/node-v20.19.6-linux-arm64/bin/node`、`router/.venv`、`config/workstation.env`、对应的密钥文件与 `state/`。控制面源码位于 `app/gennova-business/ws-rc13/src`。专用模型路由与公网通道独立维护。示例模板沿用本站的回环端口及挂载布局。

将两个生成目录的内容分别安装到上节对应路径。私有配置、凭据、日志、缓存、流量记录和运行状态均留在站点。首次启动前，在控制机的 `CONTROLLER_DIR` 中构建初始版本。以下命令只适用于全新的空闲 3017 目录。

```sh
python3 -Bu - <<'PY'
from publish import main_head, job, web
sha = main_head()
for phase in ("fetch", "compile", "fixture"):
    job(phase, 3017, sha)
print(web(3017, sha))
PY
```

在工作节点使用本目录的 `seed.py` 复核构建编号和资源摘要，写入首次状态。已有状态或已启用的入口会阻止初始化。

```sh
python3 deploy/auto/seed.py "$SITE_ROOT/ws-auto" 3017
```

回到控制机的 `CONTROLLER_DIR`，创建回环入口并验证 3029 预览端口。预览阶段入口还没有接管 3001，Pod 暂时不会显示 Ready。

```sh
python3 -Bu -c 'from backend import switch_deploy; switch_deploy()'
# 等待入口 Pod 进入 Running 后执行
python3 -Bu -c 'from publish import state, probe; probe(3029, state()["active"])'
```

仅在预览检查通过、旧入口已排空且 3001 可交接时启用。确认公网通道已指向工作节点的回环 3001，检查公网构建后再启动定时器。

```sh
python3 -Bu -c 'from backend import update; update("enable")'
python3 -Bu -c 'from publish import state, probe, inspect, public, retry; a=state()["active"]; retry(lambda:probe(3001,a)); retry(lambda:inspect(public,a),pause=10)'
install -m 644 workstation-main-9470.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now workstation-main-9470.timer
```

首次安装只有一个已验证版本，下一次成功发布后会有热备用。若从现有站点恢复，应优先保留受信备份中的版本目录和实际切流状态。

## 运行检查

在控制机的 `CONTROLLER_DIR` 执行。实际流量目标以 `state()` 为准，`result.json` 记录最近任务的结果。

```sh
systemctl list-timers --all workstation-main-9470.timer
journalctl -u workstation-main-9470.service -n 60 --no-pager
python3 -B -c 'from backend import state; print(state())'
cat result.json
```

创建 `PAUSED` 文件可暂停后续发布，已经开始的任务会继续。删除该文件后可运行 `systemctl start workstation-main-9470.service` 立即检查。需要手工回退时先确认备用健康且没有发布任务运行，再执行 `python3 -Bu publish.py rollback`。该操作会切换真实流量并隔离刚撤回的提交。

## 已审核路由与 Web 配套发布

本模式需要单独审核并安装发布程序。未安装控制机和工作节点的新脚本时，继续使用原有的逐文件基准检查。禁止用候选覆盖基准。控制机与工作节点上的清单由运维维护，候选代码不具有清单写权限。

1. 在独立回环端口部署已审核的路由服务。启动器读取 WORKSTATION_ROUTER_PORT，支持原端口及 18196、18197、18198。沿用只读的源文件、路由配置及独立鉴权。新旧服务使用独立状态目录，分别验收并发限制、配额、统计、恢复及授权边界后才能登记。控制器不会创建目标路由或更改其存储。保持原服务，直到没有活动或备用 Web 版本引用它且在途连接排空。
2. 将同一份 router-bindings.json 原子安装在控制机发布目录和工作节点 ws-auto/tools 下。清单为对象数组，包含现役和所有待验收路由。每项提供 deployment、port、source（上游 codex_router.py SHA-256）、artifacts（三个模块文件名映射至 SHA-256）、config_sha256（routes.json SHA-256）。摘要均为小写十六进制。维护者应从审核通过的制品独立计算各摘要，禁止直接信任候选自报。Pod 须使用标准只读挂载路径并由 PID 1 持有对应监听套接字。
3. 工作节点在构建初期和独立资产检查阶段各核对一次。控制机独立核对批准清单、运行文件和端口归属。每个 Web 槽位固定自己的路由入口，纯 Web 发布复用既有路由进程。首次迁移时先将现役路由登记并做一次同路由 Web 发布，确认当前及备用槽位记录后再引入变更。
4. 新旧 Web 和各自路由须分别通过模型目录、额度、来源状态和 MOD 权限检查。切换只修改 Web 入口，已建立的连接继续使用其原始进程。观察失败或控制机中断触发原看门狗，回退同时恢复之前的 Web 与其固定路由。发布状态的 active、previous 及 router 字段可核对两套组合。排空不足保留原实例，撤销注册前须检查备用槽位。回退不涉及数据、凭据、外部服务和推理进程。

在隔离环境执行 scripts/tests 下的 test_web_pair.py、test_stream_handover.py 与 test_auto_publish.py。它们覆盖摘要变更拒绝、重复登记、已审核双版本、监听归属、旧流完整收到结束事件以及回退。生产首次启用仍需独立安装验收。

## 跨模型检查

配套路由扩展上下文时，由运维在工作节点 control/context-change.json 登记一次性授权，格式为 `{"from":"旧提交完整 SHA","to":"新提交完整 SHA","contexts":{"模型 ID":[旧窗口,新窗口]}}`。输出扩容使用同格式的 outputs 字段，只登记有变化的字段。发布后删除。禁止缩减上限，模型列表、其他能力和核验状态仍须一致。

候选 verify() 用临时 TLS 证书和独立项目凭据验证目录与推理鉴权，并用模拟后端逐条核对多轮、显式系统消息和追问。更新受控安装时将 worker/tools/verify.py 随发布工具一并审核和安装。普通健康探测不生成。仅在独立验收窗口手动运行以下命令，每轮先检查空闲条件，每次最多 16 个输出 token。

```sh
python3 scripts/probe_model_switch.py --origin "$ORIGIN" --idle-check "$IDLE" --model "$FIRST" --model "$SECOND"
```

每款各发一轮 JSON 和一轮切换后的 SSE。保留结果中的关联标识供受控查询，禁止附带真实对话。SKIP 表示条件不足，PASS 仅确认响应模型和终态。实际执行身份另用 execution_trace.py 及受信任的实例凭据验证。

### 浏览器回归

隔离构建启动后使用安装了 Playwright Python 和 Chromium 的测试机执行 python scripts/check_chat_ui.py --origin "$CANDIDATE_ORIGIN"。本机 Edge 可加 --channel msedge。只用于受信版本，勿以优化模式运行 Python。测试使用全新上下文，模拟所有聊天、审核与能力接口。1366 和 375 像素下分别验证功能恢复和失效、原文空白、手动检查、键盘取消和保存、模型切换、清除及双模型对比。与真实推理验收分开记录。

发布控制工具须独立审核，排空检查仅在明确查无已建立连接时放行，无法读取套接字表时延后。遇到已隔离的提交应保留失败记录，重新审核修复后的提交。

## 只读 Mod 存储

在工作节点的 app/workstation 下预建 mod-library、mod-runtime 两个独立私有目录，属主与 Web 相同，权限 0700。目录分别用于制品和运行记录，与流量数据分开。对已渲染模板执行 `python3 deploy/auto/mod_storage.py template.json > template.next.json`。复核差异仅包含两个只读挂载、对应路径和 WORKSTATION_MOD_ACCESS=read-only。备份原模板，在无发布任务时原子替换模板供下一候选使用。配置不涉及控制程序、现役 Pod 或路由。回退时恢复原模板和上一 Web 槽，保留两个目录，按同一时间点分别从可信备份恢复后重新核验身份。

验收 /api/mods 返回 storageReady 和 storageReadOnly 均为 true，管理员写入也应被拒绝。未登记目标时 /api/mod-runtime 仍关闭准备和应用。不得以目录可读代替已安装、运行生效或效果验收。禁止给待审核任务或共享服务配置可写挂载。

### Browser inference

Follow [the Workstation inference checks](../../.agents/skills/workstation-inference/SKILL.md).
Production browser chat, summary, research completions and advisory calls use the dedicated HTTPS endpoint.
Keep server-side project authentication, quotas and source tagging. Other deployments stay same-origin.

### 9460 原生 Chat 的思考能力变更

仅在人工确认对应版本和切流后操作。先分别在两条 Chat 入口用实际推理核实模型支持深度思考。对照旧版和候选的模型、路由、预算、视觉能力和核验状态。9460 专用路由不变时，可单独批准 DeepSeek-V4.1-Flash-1214-W8A8 从文本模式变为可选思考。其他模型、方向、能力和预算改动不在此许可内。

先独立审核 probe.py，并在控制节点和 switch 上核对已安装的副本及摘要。控制脚本不能从待发布应用动态加载。构建完成后，从现役记录与已验证回执提取两份完整提交和两个构建号。在 switch 的 control 目录独占创建 native-thinking-change.json，权限 0600，仅包含 from、to、model、fromBuild、toBuild 五个字段，分别是旧提交、新提交、完整模型名、旧构建号、新构建号。已有文件时先确认所有者和发布状态。审批后执行受管发布，确认或回退后仅删除本次授权。不得关闭模式检查或修改线上回执。

验收须等待页面完成模型发现，再查开关和真实流。复核新页面关闭、手动打开、再次关闭及刷新后关闭。开启时只允许返回思考状态信号，禁止导出原始推理。若服务声明与实测冲突，保留原槽并查明原因。
