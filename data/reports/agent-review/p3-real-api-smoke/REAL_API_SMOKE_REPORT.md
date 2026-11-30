# P3-0 Vertex AI 真调用冒烟

## Challenge 最小复测 · 2026-11-24

**P3-0 真实执行闭环通过并结束。** C021 的原 Reviewer、独立 Skeptic、此次 Challenge 均可追溯至隔离 SQLite；评价器读取了三份有效意见，独立 Gold 仍为 0。

- 离线重放了保存的原始响应。旧 Reviewer 曾把类别 ID、规则 ID 或字段名当证据 ID；首版 Schema 的共享对象使 Evidence 枚举串到 Decision 等字段；旧 Challenge 把整句政策描述填进 `policy_rule`。三类原始响应仍会被拒绝。22 项 Node/Chrome 测试全通过。
- 新授权最多 2 次。本次实际新增 **1 次 Challenge 请求，1 次成功**，模型 `gemini-3.1-flash-lite`，项目 已授权的 Vertex 项目，位置 global。1,946 输入、218 输出 token，合计 2,164。以原公开单价估计约 0.00081 美元，未查询实账。Reviewer 和 Skeptic 均复用已保存结果，连通性探针未重跑。
- 通过校验的 Challenge 为 `decision=keep`、`policy_rule=TAX-01`、`disposition=proposal`，引用 `db:category:C021`。反证看过两份独立意见后，仍建议保留「笔」作为导航，并提到部分子类的 Q 映射需补查，未提出具体反例。
- 三份意见的引用均支持「C021 的名称是笔」。该证据无法证明全部子类覆盖充分、Q 适用或分类意见具有独立正确性。各角色及程序聚合的评估均为无版本拒绝、有效 Gold 0、参考一致率 N/A。工程链路完成，独立质量评估待开展。
- 运行记录保存在 `private/vertex-challenge-v4/`。该运行以原账本备份为起点，新增 Challenge 记录及评价。主库、历史账本、P0 快照的哈希前后一致。只处理 C021 开发案例，保留测试未访问。后续转入政策定标与独立 Gold，不再对 C021 发起优化调用。

## 代理修复复测 · 2026-11-24

**API 连通性已恢复。真实 Reviewer、独立 Skeptic 和离线评价已跑通；模型反证输出被拒，Dual 完整链路仍差一步。**

- 沙箱外 WinINET 启用了 FlClashCore 的 `127.0.0.1:10910`，无显式 PAC。WinHTTP 为直连，原进程无代理变量，所查 VS Code 设置未找到代理键。DNS 可解析 OAuth 和 Vertex；直连失败发生在 TCP 443，未进入 TLS。curl 经该端口收到 CONNECT 200、TLS 成功、两个 Google 根路径均返回 HTTP 404，证实它可用作 HTTP CONNECT 代理；未测或使用 SOCKS5。Windows 和浏览器配置并不自动传给 Node。
- 给当前进程设置 HTTP_PROXY、HTTPS_PROXY、NODE_USE_ENV_PROXY 后，Node 无凭据 fetch 同样收到两个 404。Google Auth ADC 成功取令牌，约 1.94 秒。官方 SDK 在 已授权的 Vertex 项目/global 返回 `VERTEX_OK` 与 JSON `{"status":"ok"}`，确认此模型端点、鉴权和结构化输出可用。
- 累计 **12 次 SDK 生成尝试，11 次成功 HTTP 响应**，共 12,509 输入和 1,847 输出 token，按公开标准单价估计约 USD 0.0059。失败的直连无计费回执，实际账单未查。预算已用完。
- 早期两次 Reviewer 引用了非证据 ID。第一版枚举修复因共享 Schema 对象污染其他字段，另两次输出被拒。将证据枚举放入独立对象后，Reviewer/Skeptic 有效入隔离账本，双方初始请求均无前序观点。第三次 Challenge 真实返回，但把政策正文当成规则 ID，被现有校验拒绝。已为后续增加规则 ID 和动作的 Schema 枚举，本轮只有离线验证。
- 离线评估从最终隔离账本读取真实意见。Reviewer 与 Skeptic 都建议保留 C021 导航，同意只表示未分歧。引用支持核对为 1/1（仅目录名），无错误版本。Gold 仍为 0，参考一致率 N/A。该 Reviewer 同时是单审有效结果，在 Dual 编排的首个独立阶段取得。
- 四次运行的源数据库、快照和规格索引核对均一致。真实输入仅 C021 开发案例。实际输出保存在 `private/vertex-proxy-3/development.sqlite`，未写入历史账本、生产库或 Git。

持续使用 [进程级启动脚本](../../../run-p3-vertex.ps1) 的 `-ProxyPort 10910`，凭据路径由环境提供。本机执行策略拒绝运行 ps1，因此实测使用下方内联方式；未修改全局系统设置。

```powershell
$env:HTTP_PROXY = 'http://127.0.0.1:10910'
$env:HTTPS_PROXY = $env:HTTP_PROXY
$env:NODE_USE_ENV_PROXY = '1'
# 获得新预算后设置 P3_VERTEX_APPROVED 和 P3_VERTEX_REMAINING_REQUESTS，再运行：
node asset_catalog/audit-p3-smoke.mjs asset_catalog/reports/agent-review/p3-real-api-smoke/private/next-run
```

## 首次直连记录

2026-11-24。**真实执行闭环部分完成，调用在连通性阶段中止。**

| 项目 | 实际结果 |
|---|---|
| Provider、项目、位置 | Vertex AI，已授权的 Vertex 项目，global |
| Model ID | `gemini-3.1-flash-lite`。Google 官方文档已列出该模型、global 和结构化输出能力。本账户访问权限尚未实测成功。 |
| SDK 与鉴权 | `@google/genai@3.6.1`、`vertexai: true`、ADC 指向仓库外 Service Account。文件格式、项目及官方 token URI 校验通过。访问令牌取得状态未知。 |
| 阶段 A | SDK 发起 1 次最小纯文本请求，成功 0，未获取 HTTP 状态、模型正文或 token usage。结构化 JSON 探针尚未执行。|
| 阶段 B、C | Single、Dual 均未执行，阶段 A 失败时 CLI 停止。真实意见入 SQLite 为 0。 |
| 阶段 D、E | 独立核查了 C021 的部分输入事实。没有真实模型输出可验，Gold 为 0。评估指标见 evaluation.json。 |
| 阶段 F | Windows Node 24 与 Chrome，21/21 测试通过，包含 Vertex 适配器隔离测试。正式库、历史账本、快照及主库 Spec 索引在运行前后相同。 |

最初拟用 2.5 Flash-Lite，查到已退役。负责人明确批准切换 3.1 Flash-Lite。调用程序将每次输入限制为 6,000 UTF-8 字节，生成上限 1,024 token，设置 30 秒请求超时、关闭 SDK HTTP 重试、保留 Runner 有限重试及总计 12 次的预算闸门。按标准公开单价估计单次 6,000 输入 token 加 1,024 输出 token，小于 0.004 美元；12 次约 0.037 美元。未收到实测计费回执。 [模型文档](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-1-flash-lite) · [官方定价](https://cloud.google.com/model-garden/pricing)

## 阻断证据

SDK 返回传输或认证异常。后续两条无凭据 HTTPS 请求分别到 `oauth2.googleapis.com/token` 与 `aiplatform.googleapis.com`，均在 8 秒后超时。WinHTTP 显示直接连接，进程中未检测到代理环境配置。当前从本机无法取得这两个官方主机的响应。仅凭这些结果无法判定 OAuth 签发、项目 API 启用、IAM、配额、模型或 Location 权限，也无法判断服务端是否收到第一次尝试。

阶段 A 只发送短文本探针。C021 审核上下文、Holdout、其他案例和生产决策均未发送。凭据仍在仓库外且 Git 跟踪列表未发现该凭据。原始 API 响应只在成功取得后才保存到 Git 忽略的 private 运行目录。本次没有模型输出。

## 重跑方式

先验证同一执行环境能访问 Google 两个官方主机，再用独立运行目录和同一经授权的模型重跑。使用系统 Node 24 时执行以下命令。凭据路径从当前环境安全设置，不记录进报告。

```powershell
npm ci --prefix asset_catalog --ignore-scripts
$env:P3_VERTEX_APPROVED = 'yes'
node asset_catalog/audit-p3-smoke.mjs asset_catalog/reports/agent-review/p3-real-api-smoke/private/vertex-run-2
```

本机使用 VS Code Node 24 兼容入口及 npm 11 CLI 安装锁定依赖。测试命令与 P2 相同，包含 `tests/vertex-provider.test.mjs`。报告目录的公开清单只含脱敏状态，程序生成的私有清单保留实际尝试过程和后续模型原文。

P3 正式对照还需核查适用政策的账本绑定、独立 Gold、保留集权限及重复污染。目前没有可报告的模型分歧率或 Gold 准确率。
