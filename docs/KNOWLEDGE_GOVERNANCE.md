# 知识治理记录

## 审计与处置

2026-11-25 从 `1794b61` 的独立工作树核对 Git 历史、Markdown 链接、运行时引用、配置、SQL、数据协议及报告。基线有 41 份跟踪的 Markdown；根目录和下级未发现 AGENTS.md，未发现已有 CI。源工作区在 `feature/spec-pipeline`，有七个已暂存的 C492 文件及一个未跟踪的 `COLLABORATOR_HANDOFF.md`；评估分支的本地已提交位置和共同基线一致。此次不搬运源工作区内容。范围为仓库跟踪材料和未提交文件清单；受控运行文件、保留集和凭证按用途识别路径。

| 路径（目录组内同类证据共用一行） | 用途、发现与处置 |
| --- | --- |
| `README.md`、`asset_catalog/README.md` | 活动入口；旧入口把仅本地可用的 SQLite、taxonomy、家具及范围盘点目录列成克隆可读链接。主 README 改为轻量导航，目录说明保留受控数据路径与入口。 |
| `docs/bulk-asset-spec-requirements(1).md` | 正式业务需求；保留原要求及样例，修复不存在的 `asset-spec.md` 链接，指向仓库正在维护的模板。 |
| `asset_catalog/docs/DECISIONS.md`、`POLICY_STATUS_MATRIX.md` | 前者维护批准规则及人工待决项，后者限定负责人原则、草案和生产映射的适用域。原需求「参考可选」与 B-1 交付「来源已核验」保留现有口径，待负责人裁决适用边界。 |
| `asset_catalog/docs/ACTIVE_POLICY_MANIFEST.json`、`review_policy.yaml`、`review_policy_p1_1.yaml`、`review_policy_p1_2.yaml`、`asset_catalog/data/reviews/p2-policy-cards.json` | [运行时 Manifest 读取器](../asset_catalog/src/audit-contract.mjs)验证三份规则文件的字节哈希。P2 活跃配置仍标为草案，旧 P1 回放保留原入口。政策卡 JSON 由 [政策卡入口](../asset_catalog/src/policy-cards.mjs)加载。全部留原路径与字节。 |
| `asset_catalog/src/{policy,review,legacy,audit-contract,audit-p2,tree-migration}.mjs`、`asset_catalog/data/migrations/*.sql` | B-1 执行、生产 DB 及评估账本 Schema 的运行时证据，复用代码及五份原路径迁移 SQL。结构调整输入和审批记录另存。 |
| `asset_catalog/data/reviews/`、`asset_catalog/data/exports/legacy_roundtrip.json`、`docs/{分类迁移审查清单,款式迁移审查清单}.csv` | 实施输入及历史证据。含已批准 JSON、待审候选/CSV、历史回环、P1.1 覆盖及笔类实验输入。状态按记录来源区分，表中待审候选和历史 Q 保留原意。代码及测试要求固定输入路径，留原处。 |
| `asset_catalog/docs/PIPELINE_INTERFACE_CONTRACT.md` | 活动交换协议，字段和兼容门槛留原处。协议设计与实装进度分开，以状态页记实际联调。 |
| `asset_catalog/docs/WORKFLOW.md`、`asset_catalog/templates/spec_template.md` | 活动操作命令和生产模板，保留路径。隔离运行示例显式指定路径。 |
| `asset_catalog/docs/GIT_COLLABORATION_GUIDE.md`、`PARALLEL_DEVELOPMENT_PLAN.md` | 活动 Git 指南和所有权表。旧指南写 `73621e2` 且称 P2 CLI 未提交，Git 合并记录证明已过期。以 `origin/main` 加实际核对代替固定启动 SHA。并行计划的旧阶段顺序留作历史，近期顺序由状态页维护。 |
| `asset_catalog/docs/MASTER_PROPOSAL.md`、`ASSET_CATALOG_MASTER_PROPOSAL_v3.md` | 两份原文 SHA-256 一致，均为阶段设计。保留前者为长期路线，后者留短入口；旧整份原文仍可由基线 Git 取出。设计内的阶段状态和数量为当时快照。生产旧 P0–P7 与总控 P0–P6 编号分别看待。 |
| `asset_catalog/docs/PROJECT_ARCHITECTURE_AUDIT.md`、`PROJECT_SYSTEM_EXPLAINED.md`、`PARALLEL_READINESS_REPORT.md` | 阶段审计、技术说明和合入前回归快照，保留作为架构证据及术语导览。曾记录共享 P2/P3 未提交、交换未实现，属于预合入观察；本批现状集中到状态页。 |
| `asset_catalog/docs/{REVIEW_POLICY,REVIEW_POLICY_人话版}.md` | 解释材料及历史草案，含审批清单。保留原路径并标明生产及评估的生效入口。 |
| `asset_catalog/docs/{SPEC_PIPELINE_START_PROMPT,EVALUATION_PIPELINE_START_PROMPT}.md` | A/B 首批任务及早期交接指令，含固定旧 SHA 与旧启动顺序。保留原文供追溯，当前会话由 AGENTS、索引、状态与当轮任务启动。源工作区未跟踪交接稿保持原样。 |
| `asset_catalog/docs/{AGENT_REVIEW_WORKFLOW,P1.1_WORKBENCH,P1.3_GOLD_REVIEW_PLAN}.md`、`docs/多Agent逐条审核工作流_Codex实施规范.md` | P0/P1 重放和工作台参考、盲标及策略设计。保留入口和历史细节；当前 P2 操作用 WORKFLOW，当前 Gold 资格、指标和交换走接口协议。 |
| `docs/codex完整执行方案.md`、`docs/问题清单.txt`、`WORKLOG.md` | 生产方案 B、早期问题证据和原阶段执行记录；保留阶段命令及清单，运行当前任务先查操作手册。历史受控文件路径改为文本，避免新克隆点进空链接。 |
| `docs/GITHUB_HANDOFF.md` | 早期拟提交和排除清单，保留为当时策划。实际跟踪状态以 Git 清单为准，当前协作入口为 Git 指南。 |
| `asset_catalog/reports/{PROJECT_STATE_AUDIT_FOR_MASTER_PROPOSAL,inventory,migration,pilot,quality}.md`、`q-audit/summary.md`、`tree-audit/summary.md` 及配套清单 | 现状初步审计、迁移、Q、树结构及验收历史证据；快照数字与当前量分开，报告保留原路径。 |
| `asset_catalog/reports/agent-review/p0/P0.md`、`p1/{P1,P1.1_CURRENT_STATE,GOLD_CASE_AUDIT}.md`、`p1/pen-study/REVIEW.md` 及附件 | 历史快照、候选分区、标签限制、工作台前后状态和笔类证据。早期 Gold 命名或意见数不升级成独立 Gold。 |
| `asset_catalog/reports/agent-review/p2/P2_IMPLEMENTATION_REPORT.md`、`p3-real-api-smoke/{REAL_API_SMOKE_REPORT,CASE_REVIEW_HUMAN_READABLE}.md` 及附件 | P2 工程与 C021 单案例真实调用证据；有调用不代表有参考正确率。保留报告及对应绑定。 |
| `asset_catalog/site/`、本地 `taxonomy/`、`outputs/scope-planning/`、`furniture-pilot/`、`furniture-delivery-100/`、`furniture-research/` | 浏览站点组件和正文由代码生成；早期分类、范围表、8 件家具、100 款家具、研究原页属于历史材料，按原目录保留并分别对账。普通克隆只包含实际跟踪路径，不能把批次或展示计入正式验收。 |

历史相对链接指向的受控材料包括 `asset_catalog/data/catalog.sqlite`、`data/raw`、`data/backups`、历史 HTML、P0/P1 SQLite 及独立参考/保留数据。获授权后按 Git 指南配发；链接检查从干净克隆运行，可发现活动入口引入此类依赖。运行时规则、代码、数据与 Schema 本批不改。未移动或永久删除历史文件；旧名继续能找到相应材料。

## 人工待决

- **参考资料什么时候必须有？** 原需求把参考列为可选，B-1 发布门槛要求至少有核验来源且来源支持正文声明。选项 A 允许尺寸估算但要求有真实物品来源；B 将来源和声明核验设为硬门槛，明确收紧原需求；C 区分实物识别来源与尺寸等具体主张，估算项标明估算并说明依据。当前继续执行 B-1。建议 C，因为既保留真实来源，又允许厂商未公开的尺寸使用有依据的估算。生产影响候选及 Spec 验收，评估影响 SPEC_QA 对估算项和来源支撑的判定。
- **P2-SOFT 要不要进入生产规则？** 已确认原则允许硬质可抓持主体只按刚体拿放，但现行 `scopeFor` 对依赖形变的交互判范围外。选项 A 维持当前门槛；B 经业务批准后允许仅刚体拿放，并在 Spec 写明不模拟形变；C 只对指定案例逐项批准。建议先 C 小范围验证，再看是否扩大。生产需给候选设明确例外映射，评估需区分拿放和形变仿真任务。
- **P2-PEN 怎么映射到历史笔类？** 已确认滚珠出墨归同一类型、颜色不够区分款式，纤维尖和刷形尖不自动归类；旧目录叶节点和历史 Q 尚未逐款迁移。选项 A 继续待审；B 批准滚珠笔类型并逐款迁移历史资产，保留旧 ID/Q；C 只对新款使用新类型，历史款不迁移。建议 B，待负责人核准定义、Q 和迁移清单后实施。生产涉及历史主分类及 Q，评估应按新定义重建案例绑定，旧结果只回放。
- **宠物玩具类型和 Q 怎么定？** C038 是目录组，C075 玩具球与 C078 漏食玩具待审。选项 A 保留两种类型并定义交叉物品的唯一主类；B 建一个上位宠物互动玩具类型；C 先选一种边界窄的类型试产，其他候选待审。建议 C，等原厂实物资料和 Q 事实核查后再决定分类广度。生产必须先有类型边界和交付 Q，评估需在冻结类别定义后判断。
- **来源与评估数据由谁授权？** 来源保管人需决定 C492 快照和厂商资料使用范围，评估保管人需指定独立标注者、裁决者及开发/保留访问权限。可先只用合成包联调，也可在脱敏和权限确认后配发真实开发集，保留集继续由保管人单独控制。建议先合成联调，再单独申请真实开发资料。生产据授权范围选择可用来源，评估据授权建立独立参考和 Gold。
- 任何扩大自动批准范围、正式发布或破坏性接口变更，按 AGENTS.md 和 Git 指南单独审查。

## 持续维护

| 任务中发现的根因 | 去哪里修 |
| --- | --- |
| 普通 Bug、测试薄弱 | 修实现；针对实际漏掉的回归补测试。 |
| 任务定义不清 | 补当轮任务或 Git Issue 的输入、验收和边界，状态页只维护近期优先级。 |
| 业务政策缺失或冲突 | 在 DECISIONS 或政策矩阵留问题和证据，等负责人确认，再按协议更新版本、适用范围、映射与测试。 |
| 公共接口不明确 | 更新交换协议，补兼容性用例；涉及旧记录和迁移时明确回滚。 |
| AI 工作约定缺失 | 先确认属于可重复的协作问题，再更新 AGENTS 或索引下对应约定。 |
| 已有约定未执行 | 优先补自动校验、检查入口或可重现测试。 |
| 外部环境或权限 | 在操作手册相关段落记录症状、诊断与恢复；临时授权放在本轮交付说明。 |
| 重要技术取舍 | 一份精简 ADR，记录日期、状态、上下文、选择、影响与替代链接。只有发生独立取舍才新建。 |

新增规范的 PR 写清触发它的真实问题、适用范围、与旧约定的重复或冲突、哪些由程序校验。若取代旧规则，在原入口注明替代位置和适用版本；有追溯价值的全文留原路径或归档。完成任务时按实际变化更新 STATUS、对应权威记录或 Issue。共享 PR Review 检查链接、归属、状态证据与替代关系。同一议题首选修改原页。合入前按 Git 指南执行检查，出现重复时合并规范或把重复材料标为历史。

## 固定的新会话理解测试

测验先限定读取 AGENTS、INDEX、STATUS 和题目；只按索引额外打开必要的权威入口。记录哪些文件打开过、每题的结论与依据。下面是评分参考，由检查者持有，测试会话无需读取本节。

| 问题 | 核对点 |
| --- | --- |
| 1. 项目最终目标？ | 10 万份可用于仿真的真实日常物品 Spec，独立款式唯一计数，按批准 Q 交付。 |
| 2. 类型和款式怎么区分？ | 导航组、真实物品类型和具证据差异的具体设计分别建模；颜色或状态不足以独立计数。 |
| 3. 哪份业务规则生效？ | 正式业务需求和批准决定，B-1 为生产门槛。P2 Manifest 选择草案用于评估。 |
| 4. 生产已实现什么？ | 导入迁移、候选、范围/重复检查、Q、Spec 版本和哈希审批及 Q 导出。 |
| 5. 哪些仍缺或未验证？ | 公开资料批量到草稿、规模化产能、真实试产、B 导入和反馈闭环，正式自动放行无验证。 |
| 6. 两条线各负责什么？ | A 执行生产，B 独立读样本并评估，模型建议与正式发布权限分开。 |
| 7. 独立 Gold 状态？ | 最近已知 0；无参考分母不算准确率，历史或合成意见不升级。 |
| 8. 如何交换？ | 按接口协议传冻结包或快照，run、对象、版本、Spec 哈希及评估绑定可追溯，真实联调待做。 |
| 9. 近期优先任务？ | A 先做 C492 合规真实试产和宠物玩具输入准备，B 开通后做可追溯联调。 |
| 10. 业务规则冲突怎么办？ | 保持已批准口径，冻结受影响决定，带证据提交负责人，其余工作继续。 |

校验入口为 `node scripts/check-project-docs.mjs`；它检查活动文档的内联本地链接与 Markdown 标题引用，并调用评估运行时加载器验证政策字节和版本。历史报告按需抽查。工程快测见 README；受控历史与浏览器回归按授权数据另跑。

### 本次验收记录

2026-11-25，启动了一个无父对话上下文的独立会话。它只读 AGENTS、INDEX、STATUS、DECISIONS、POLICY_STATUS_MATRIX 和 PIPELINE_INTERFACE_CONTRACT 六份文件，十题结论均与上表一致。它另指出来源可选与交付核验的边界，以及 P2-SOFT/PEN 原则的生产适用范围仍需登记，已纳入人工待决项。

- Node 24.22.1。13 份活动文档的本地链接、标题引用和运行时政策加载通过；扫描跟踪 Markdown 的内联相对路径，未发现残留缺失路径。
- `handoff.test.mjs` 3 项通过；P2 政策和绑定拒绝、错误注入及 P1.2 草案约束 3 项通过。运行时 CLI 返回现有 P1.2 草案，且生产门槛仍为 B-1。
- 临时目录执行 `init-db`、显式三路径的 `validate --strict` 和发布预演，空库计数为 0。原生产库 SHA-256 与试点记录一致，原工作区暂存清单保持原样。
- 扩展测试中的真实铅笔用例在干净工作树缺 `asset_catalog/data/raw/specs/pencil_hexagonal.md`。该路径受忽略规则约束，完整授权历史及 Chrome 回归本次未验证。
- 最终验收增加 Node 24 公共 CI。公共检查、需受控材料的历史回归、需独立人工参考的业务评估分别报告，CI 不读取 Gold。