# 问答生成预算与完成状态

普通网页保留默认深度思考，不需要手工填写预算。`.env.example` 和服务端未配置时均采用 32768 总生成 tokens（此前为 4096，现提高 8 倍）；上游原生思考同样消耗这份额度。它是上限而非强制生成长度，不是上下文窗口大小；输入与输出之和必须在后端上下文内，也不保证任意复杂问题一定能生成完。显式请求预算仍优先，部署时必须同步检查运行环境变量，旧值不会被源码 fallback 自动覆盖。

请求显式 `max_tokens` 或 `max_output_tokens` 优先于 `WORKSTATION_DEFAULT_MAX_TOKENS`。两个别名同时出现且不同、非正整数及无效环境配置均拒绝，不静默改预算。Responses 上游只收到规范化的 `max_output_tokens`；`enable_thinking` 转到原生 `chat_template_kwargs.enable_thinking`，不靠系统提示关闭思考。老部署 `.env` 不会因升级代码自动改值，发布时须核对实际 Node 进程中的单个预算配置。

Responses 内层 `response.status` 和 `incomplete_details.reason` 优先于外层事件名称：已观察到 vLLM 在 `response.completed` 事件里返回 `status=incomplete / max_output_tokens`。工作台将其转换为 `finish_reason=length`，不会吞掉后再用 `[DONE]` 冒充成功。非流式同样不再硬填 stop；无终态为未完整完成。

网页完成要求：非空最终正文、正常 stop 和流结束标记均存在。只有思考、额度耗尽、过滤、异常中断、缺失终态及主动停止分别显示说明，保留已收到的部分正文；思考只在独立默认折叠区保留，不填进正文或后续对话历史。页面字符数不是 token 用量；显示的 token 数仅取自上游 usage，并注明包含思考。HTTP 200 表示流已建立，不代表问答成功。

发布只需替换 Workstation standalone 产物与其默认预算配置，无需重启推理引擎或路由器。保留旧产物、活动符号链接目标和服务端私有环境备份；回滚应用链接与原预算配置后仅重启工作台。修复验收必须使用真实网页默认操作，不用请求拦截或模拟响应替代。

## 官网纯文本流

官网固定模型的 POST /api/chat/native 使用同一服务端凭据、Workstation 路由和生产配额，单次派发到 /v1/chat/completions。原 /api/chat 及其 Responses 约定保持不变。只接受 1214 W8A8、stream=true、max_output_tokens=2048，enable_thinking 缺省为 false。禁止将旧站 /v1/responses 当作降级路径，关闭时若收到推理字段应中断。

首个非空 reasoning_content、reasoning 或 content 所在的 SSE 数据到达路由客户端后，发送一次 timing 事件，包含 ttft_ms、first（reasoning 或 content）和 thinking。TTFT 从发起原生请求算起，包含本地路由、排队、预填充和传输，精度受流式分块影响。排除角色、空帧、心跳、用量和终止事件。按模式在既有 Prometheus 注册表记录 gennova_native_chat_time_to_first_token_seconds。未收到有效内容不产生样本。外发流只包含计时、正文、终态和用量。禁止将思考文本和原始响应透传给访问者。

回退时先撤下官网新入口，再切回上一 Web 槽位。无需更改模型、上游路由或其项目凭据。

### Public dashboard

On the single active web process set WORKSTATION_DASHBOARD_SITE to the verified four-digit site only after checking router and model ownership. The existing /metrics endpoint exports gennova_native_chat_window_* gauges in one scrape. Remove the setting if ownership changes or traffic is spread across processes. Do not sum overlapping scrapes or include general Workstation traffic. Validate both thinking modes through the public stream and compare two consecutive samples after every promotion.

The rolling 300 second window includes accepted native requests by finish second. Interruptions, errors and length limits count against success. Only complete visible stop responses contribute first-token times and reported token counts. TPOT uses each timed stream's first-to-last generated delta interval divided by completion tokens minus one, excluding single-token and fully coalesced responses. Timing includes reasoning. Suppress throughput if any successful usage is missing. The process start of measurement, oldest dispatch and scrape time allow downstream rejection of mixed or partial windows. No text, client identifiers or credentials enter the aggregates.
