# 全品类 3D 资产项目工程现状审计

## 1. 执行摘要：当前项目真实状态

审计日期 2026-11-24（北京时间）。代码基线 `73621e2`，数据取自本地正式 SQLite、P0 快照及 P1 审核账本。路径均相对于仓库根目录。报告交付给无法访问仓库的顾问时，可使用附录定位原始证据。

项目已经保全历史分类和 Spec，可以浏览、审查、按版本审批并在隔离环境验证发布。当前主库有 **1,909 个历史分类节点、135 条款式记录、119 份完整历史 Spec**，另有 16 条原型。**正式验收和正式发布均为 0**。共有 2 条已批准交付 Q 映射，适用于明确边界内的椅类与搅拌机。该成果支持继续定标及小规模试验。

审核系统已有结构化卡片、可保存的人审界面、两路历史 Agent 意见导入、程序裁决、Gold 导出和评估器。已有 20 条开发案例的 Agent 试审记录，12 条人审初判事件涉及 8 个案例。**独立 Gold 为 0，审核准确率不可计算。** 现有代码没有从证据冻结到真实模型执行、独立人类参考、盲评和受控应用的完整闭环。P1.3 为方案，核心缺口集中在版本绑定、独立评测和可复现模型编排。

本轮复跑 16 项 Node/Chrome 测试，全部通过。数据库查询及对账只读，未启动真实模型付费调用、实时外部证据复核或生产写入。

## 2. 当前成果总览：已实现、已验证、部分实现、仅规划

| 状态 | 能力 | 证据 |
|---|---|---|
| 已实现且实际验证 | 历史数据导入与往返、关系校验、备份恢复、Spec 哈希核对 | `legacy.mjs:91–175`、`audit-baseline.mjs:25–108`，本轮只读对账及测试 |
| 已实现且实际验证 | 分类与 Q 审查、范围门槛、去重信号、网页渲染、版本审批及发布回执 | `policy.mjs:8–182`、`review.mjs:37–末尾`、`delivery.mjs:57–末尾`；试点与发布为隔离测试 |
| 已实现且实际验证 | 结构化人审、保存/复开/导出、CLI 标签与裁决、机械试审 | Chrome 与 audit-workflow 测试，全量业务验证尚未进行 |
| 已实现但本轮未验证外部服务 | Wikidata 联网、历史真实子 Agent 调用 | `wikidata.mjs:6–末尾` 模拟测试通过；历史运行由产物佐证 |
| 部分实现 | 外部证据绑定、试审复现、独立 Gold 与盲测管理、严重错误指标 | 具备数据结构和基础门槛，缺证据真实性检查、独立参考及完整评测协议 |
| 仅规划或尚未实现 | P1.3 政策卡和自动分流、真实模型运行器、公平对照、全量 Shadow Review、自动批准 | P1.3 方案、历史实施规范；未找到可用入口 |
| 未知 | Master Proposal v2 正文、历史 Agent 的精确型号和费用、离线文件的历史访问范围 | 本地搜索及历史产物不足 |

## 3. 业务目标与已经确认的决策

| 已确认原则 | 依据与实际批准边界 |
|---|---|
| 10 万份可用于后续仿真建模的 Spec。一个真实、可区别的物品款式计一次，按核对的 Wikidata Q 分组。可采用文件或数据库交付。 | `docs/bulk-asset-spec-requirements(1).md:3–9,70–111`。目标单位为款式 Spec；3D 模型制作是后续用途。 |
| 正文需说明形态、尺寸、材质、部件、交互及关键约束。估值注明、规格无品牌。最终文件与总表数量对应。 | 原需求 80–111 行。程序还要求来源核验、候选/范围/Q 批准、去重、版本和哈希及验收检查项，见 `DECISIONS.md:7–12`、`policy.mjs:130–182` 和 `review.mjs`。 |
| 日常用途、稳定刚体主体。少量固定软质随硬质主体；柔性主体、专业生产线、非食品且非室内盆栽的活体排除。食品和室内盆栽允许刚体表达。 | 原需求 13–39 行及汉堡示例，`DECISIONS.md:7–12`。程序在 `scopeFor` 中对已录入的材料和交互标记判断。 |
| 有独立用途的完整物品单独计数。笔盖、杯盖、柜门随父资产；可拆部件可作为独立刚体。 | 原需求 33–39、199–223 行，`components` 分开记录 detachable 和 independent_rigid_body。现有组件表为 0，文本描述不等于已结构化入库。 |
| 目录用于导航，物品类型对应现实对象，款式依据真实、可建模差异。同一型号的颜色或开合状态不足以新增款。 | 原需求 39–78 行、`DECISIONS.md:7–16`。P1.2 将结构、部件、交互和视觉特征具体化，机器细则仍为草案。 |
| C021「笔」保留导航；C093「椅凳」承接结构及用途不同的合适款式；C492 搅拌机覆盖台式、手持等实际款式。 | `data/reviews/approved_structure_20261122.json`、`DECISIONS.md:14–20`；库中类型交付 Q C093→Q15026、C492→Q501862 均为 verified/exact。登高凳待另审。 |
| 保留历史 Q 与匹配参考，正式交付 Q 必须单独通过审核。 | 原需求 92–111 行、`DECISIONS.md:11–20`。可讨论上位关系，当前实库有 46 条 broader 历史参考，正式 broader 批准为 0。椅子和搅拌机决策支持相应类别内复用，无法证明可普遍使用上位 Q。 |

## 4. 未解决的业务政策及其影响

| 事项 | 待决问题与后果 | 证据 |
|---|---|---|
| 圆珠笔、中性笔、走珠笔 | 是否共用滚珠笔主类型，凝胶、油性和液态供墨怎样表达。共享按动、拔帽或旋转只能触发对照。影响跨类重复派工与历史 Q。 | `asset_catalog/reports/agent-review/p1/pen-study/REVIEW.md` |
| 签字笔、毛笔、蜡笔 | 签字笔可作候选检索词，纤维尖与刷形尖仍需实物证据。毛笔身份与柔性关键交互交付资格分别审批。蜡笔有独立身份依据，最终类型/交互仍待审。 | 同上；`review_policy_p1_2.yaml` |
| 固定芯、自动铅笔、彩色铅笔 | 工作结构有差异，正式层级及彩色铅笔的边界需裁定。C063 的参考 Q 与原稿 Q 不同。 | `DECISIONS.md:22–34`，笔类试验 |
| 椅凳、套装与软质边界 | 餐椅可作场景功能标注，具体款式仍需设计差异。登高凳等用途不同需另审。套件、玩偶、拖把、空/满容器分别评估交付边界。 | `DECISIONS.md:17–34`，工作台分类动作测试 |
| Q 层级和淘汰规则 | 比例尺 C178 与原稿 Q 冲突。准确上位、较具体、相关关系如何作为不同使用级别，仍需正式批准。房门、钳类、托盘交叉及历史删除分开裁决。 | `DECISIONS.md:22–34`、`reports/q-audit/summary.md` |
| 投产与评分 | 真实试产的类别和范围/Q 先审批。确定评分口径、抽样覆盖和产能；scores、pilot_samples 均为 0。 | 原需求 45–68 行，`reports/pilot.md` |

## 5. 文档结构、引用关系和版本冲突

日期以正文或 Git 记录为准。Git 只有 2026-11-22 初始版和 2026-11-24 协作提交；对正文无日期者，无法据此还原创建时间。历史阶段多在 11-22 至 11-24，见 `WORKLOG.md`。

| 路径 | 角色、引用和维护建议 |
|---|---|
| `docs/bulk-asset-spec-requirements(1).md`、`docs/问题清单.txt` | 最高业务依据与原始问题。保留；原需求的 `../asset-spec.md` 未在根目录找到，实际模板在 `asset_catalog/templates/spec_template.md`。 |
| `docs/codex完整执行方案.md`、`docs/多Agent逐条审核工作流_Codex实施规范.md` | 两套阶段编号的历史工程计划；包含拟议 Python CLI 等表述，现行 Node 命令见代码及运行说明。保留作历史，v3 统一编号。 |
| `asset_catalog/docs/DECISIONS.md`、`WORKFLOW.md`（同目录） | 已确认目录、待决业务与实际维护命令。目录批准仍以入库记录/输入为证。保留，按新决议更新。 |
| `asset_catalog/docs/AGENT_REVIEW_WORKFLOW.md` | P0/P1 运行和重放入口，链接历史报告；加入 P1.1 界面与规则版本说明。 |
| `asset_catalog/docs/P1.1_WORKBENCH.md` | 实际工作台启动、快照与测试。规则版本说明需要区分 P1.1 事件及 P1.2 证据草案。 |
| `asset_catalog/docs/P1.3_GOLD_REVIEW_PLAN.md`（2026-11-24） | 人审路由和独立验证设计。25 条为目标；保留为提案。 |
| `asset_catalog/docs/REVIEW_POLICY.md`、`REVIEW_POLICY_人话版.md`（同目录） | 历史政策与阅读版。阅读版纳入 P1.2 更新；机器执行不读取这两个 Markdown。保留并标清批准范围。 |
| `asset_catalog/reports/agent-review/p0/`、`p1/`（同目录） | 2026-11-23 阶段证据。P0 含启动快照；P1 含候选、审核账本、运行、截图及 P1.2 研究。不能将目录整体视为可删除报告。 |
| `asset_catalog/reports/q-audit/`、`tree-audit/`（同目录） | 实际 Q/分类报告路径。附件所列 `reports/agent-review/q-audit/` 和 `tree-audit/` 未找到。保留报告与输入历史；集中待决事项。 |
| `asset_catalog/reports/inventory.md`、`migration.md`、`pilot.md`、`quality.md`、`publish_dry_run.json`（同目录） | 运行产物和当时统计，实时数以 SQLite 为准。试点报告是库存抽查，dry-run 清单为空。 |
| `WORKLOG.md`、`docs/GITHUB_HANDOFF.md`、根 README | 时间线、分享与归档边界。部分测试和工作台需要受控配发本地文件。 |

**机器规则比较与调用链**（`asset_catalog/docs/`）：三个文件均为 JSON 语法的 YAML，10 个规则 ID 相同，状态 draft_pending_human_approval，禁用 auto_apply 和 auto_pass。基础版 `review_policy.yaml` 定义适用条件、例子、证据、结论、不确定性等。P1.1 加 base_version、范围/资产身份拆分的旧映射、Q 角色和去重定义；部分中文为问号。P1.2 再加 based_on、TAX-01 判定顺序、TAX-02 关系、修复 IDENT-01 定义；非此次范围的遗留问号仍在。

- `audit-workflow.mjs:18–29,49–81` 的 `loadPolicy` 默认读基础版，可用 `--policy` 显式选择，人工批准文件绑定哈希和版本；用于 label-import、gold-export、evaluate。它是资格与版本门槛，程序没有通用解释器执行 YAML 的每条业务语义。
- `audit-gold.mjs:8–10,114–151` 采样硬编码基础版；`review-workbench.mjs:11,34–53,168–202,269–297` 写 P1.1 事件并附 P1.2 证据版本；`audit-dry-run.mjs:106–末尾` 从卡片取版本，硬编码局部判断。`legacy.mjs:9` 及生产 `policy.mjs/review.mjs` 使用 B-1 工程规则。

| 冲突或张力 | 规划处理 |
|---|---|
| 需求说参考资料可选，当前生产门槛要求核验来源。 | 明确为交付增强门槛，负责人确认适用范围。 |
| 已确认笔目录文档允许圆珠笔、蜡笔挂款，P1.2 重新挑战滚珠类边界。 | 保留现有应用状态与 P1.2 草案，审批后版本化调整。 |
| 基础 Gold、P1.1 事件、P1.2 展示和 B-1 各用不同版本标记。 | 冻结版本清单和动作映射，先解决贯通再评测。 |
| P1.1 工作台定稿可导出候选，P1.3 要求独立参考。 | 补显式参考入库通道与作者、盲态和证据验证；历史事件保留原语义。 |
| P0–P7 目录工程与 Agent P0–P1.3 使用同名阶段。 | v3 明确两个里程碑系列，验收各自挂证据。 |

## 6. 当前 SQLite 数据结构和数据数量

主库 `asset_catalog/data/catalog.sqlite`，schema_version 24、user_version 1。P0 的 `catalog.sqlite` 与 `recovered.sqlite` 位于 `asset_catalog/reports/agent-review/p0/`，schema_version 1、user_version 1；本轮两文件 SHA-256 均为 `700e78dbcb46913354c6cd79ff8afc09258ccf96d47fc1271feea4b92f035da4`。业务表行数与主库一致。审核账本 `asset_catalog/reports/agent-review/p1/review.sqlite`，schema_version 5。四库完整性均 ok、外键异常 0。

| 业务表 | 行数 | 关键字段/关系 |
|---|---:|---|
| source_snapshot | 1 | HTML/JSON 哈希、payload |
| category_nodes / category_mappings | 1909 / 1909 | 节点 ID、parent_id、kind/status、原始 Q/原始 JSON；迁移 proposed/approved action、target、review_id |
| assets / asset_mappings | 135 / 135 | 历史与主归属、批次、状态、identity/features、canonical_id；建议归属 |
| spec_versions | 119 | asset_id+version，正文 BLOB、sha256、raw_qcode、来源 |
| components / evidence | 0 / 136 | 资产组件可拆/独立刚体；来源、型号、定位、verified |
| reviews / q_mappings | 46 / 1513 | 审批主体、结论、版本、哈希；Q origin/relation/verification/审批引用 |
| duplicate_decisions / pilot_samples / scores / publications | 0 / 0 / 0 / 0 | 去重配对哈希、试点样本、适用性评分、发布版本回执 |
| run_logs | 28 | 命令、输入哈希、规则版本、结果 |
| taxonomy_revisions / taxonomy_revision_notes / taxonomy_revision_overlaps | 1 / 255 / 18 | 版本、批准依据、适用节点与重叠对 |

实查类别为 group 213（批准 1）、object_type 8（批准 2）、legacy_subtype 18（批准 17）、unclassified 1670（均待审）。总批准 20，待审 1889，排除/停用 0；没有独立 variant 枚举。迁移提案 keep 1845、merge_to_subtype 18、move 2、promote 1、review 43；已批准 keep 9、merge_to_subtype 18、move 2、promote 1， null 1879。有效审批缺失 0。历史 214 组与现行 213 的口径分别来自原始 kind 与现行 kind。

资产全部 pending，119 条有正文，16 条原型。124 条主归属为空，现行读取可回退历史叶类，此为待整理状态。46 条生产审批全为批准，分别是分类 3、分类映射 30、归属 11、Q 2。Spec 审批、验收、发布均 0。只读 `reconcile` 返回历史计数一致、errors=[]、Q 混用/Spec/阶段/ID 错误均 0；119 个正文哈希全部匹配；分类循环 0，`findings` 的结构 critical 0。P0 记录 3 个与原始结构不同的父级，属于有记录的整理；本轮未发现批准分类映射缺记录。更广意义的“审批意图是否全部执行”需逐事件重放，本轮无法全面断言。

Q 关系为 exact 666、broader 46、narrower 9、unknown 792、related 0；核验 verified 2、unchecked 1511，未出现文字状态 pending。origin 分解为 delivery 2、legacy_node 664、legacy_reference 719、legacy_spec 119、tree_review_candidate 9。因此 666 个 exact 记录仅 2 个构成交付映射。

审核账本有 audit_cases 100（case_id、split、rule_version、snapshot_hash、card_json）、audit_labels 0（标注者/裁决者和 JSON）、audit_opinions 180（case_id+run_version+role）、audit_workbench_events 12（原案 ID、reviewer、版本、Spec SHA、状态及 payload）、audit_workbench_progress 1。由 case ID、快照哈希及资产/规格版本软关联主库，生产 reviews 独立。

## 7. 核心代码模块、接口与调用关系

语言为 ESM JavaScript，Node ≥24，`package.json` 无 npm 运行依赖，使用内置 SQLite、HTTP、crypto 等。Chrome 供 UI 测试；Python 文件是辅助测试。未发现仓库 CI 定义。

| 模块与入口 | 输入→输出，读写边界及状态 |
|---|---|
| `asset_catalog/catalog.mjs:26–末尾` → `legacy.mjs:27–175` | HTML → 归档/SQLite/往返导出；导入写库，读取与核验可隔离。已测试重复导入、内容保真。 |
| `catalog.mjs` → `proposals.mjs:32–末尾`、`tree-audit.mjs:24–末尾`、`tree-migration.mjs:8–末尾` | 主库/审查输入 → 队列、报告或按批准输入执行的事务化迁移。有 dry-run、输入哈希及重复执行检查，隔离测试。 |
| `audit-workflow.mjs:32–49,85–91` → `audit-baseline.mjs:11–末尾`、`audit-gold.mjs:29–151` | 主库/原始 HTML → 快照、恢复、上下文；快照 → 候选账本。Context Builder 读分类、关联资产、Spec、来源和历史审批。 |
| `wikidata.mjs:6–末尾`、`q-audit.mjs:6–末尾` | Q 或映射库存 → 实体事实/缓存或审计报告；fetch 可注入，离线默认，未命中和重试测过；实体事实需人工判断业务适用性。 |
| `policy.mjs:8–182` | Spec SHA/语法、范围标记、身份/特征、图、Q → 待审/发布条件。确定性判定，不调用模型。 |
| `audit-workflow.mjs:60–77` → `audit-dry-run.mjs:15–末尾` / `audit-agent-intake.mjs:4–末尾` | 本地规则或外部角色 JSON → audit_opinions。五任务分支和 Skeptic + Arbiter 能运行；后者为程序聚合，未找到模型 provider、提示或真实编排入口。 |
| `review-workbench.mjs:6–末尾` → `src/review-workbench.mjs:34–297` → `templates/review-workbench.*` | localhost HTTP、只读快照 + 可写审核账本 → 分类、范围、Q、去重、Spec 表单。保存带版本/证据，Chrome 已验证。 |
| `audit-gold.mjs:155–末尾` 与 `audit-evaluation.mjs:26–末尾` | 人工 JSON → 标签/签名集合/裁决及批准 Gold；Gold 与预测 → 指标 JSON。没有端到端独立参考实绩。 |
| `spec-review-features.mjs:16–末尾`、`build-pen-review.mjs` | 字段命中、来源状态及行号 → 待复查的 JSONL；读库、写报告，非机制或仿真证明。 |
| `review.mjs:11–末尾`、`delivery.mjs:93–末尾` | 明确人工生产输入 → 候选/审批/发布回执；去重、版本和文件对账。Agent 审核事件没有直接应用桥。 |

事务、重放、备份已在各链实现。机械试审按案例/角色/run_version 复用；Agent 导入幂等并拒绝同键不同意见。尚缺贯通模型阶段的调度、失败重试与断点；上线回滚机制只在既有数据/发布边界验证，未来 Agent 应用回滚尚未实现。

## 8. P0、P1、P1.1、P1.2、P1.3 阶段成果核对

| 阶段 | 已完成与证据 | 尚欠 |
|---|---|---|
| P0 | 一致性备份、恢复、Context Builder、完整对账。见 P0.md；本轮复查主库与快照，重跑隔离恢复。 | 保持受控配发；未来主库变更需重新对账。 |
| P1 | `candidatePool/selectCases` 和 sampling.json 记录 6157 候选选 100；顺序固定且保存源快照。下表列配额，按案例 ID 防精确重复。 | 相邻实物的跨 split 泄漏、低风险定标、所有 Q/证据独立查证。 |
| P1.1 | 五任务 UI、保存与导出；原候选经覆盖层保留，旧范围兼容。见 GOLD_CASE_AUDIT.md、P1.1_WORKBENCH.md。 | 定稿到正式独立参考需额外导入/批准；资料隔离靠本机保管。 |
| P1.2 | TAX-01、TAX-02、IDENT-01 草案；12 实物/10 对比，119 份特征索引；比较、引用与影响在 UI 可见。 | 分类和 Q 的实质变化待批准；特征是线索；新版动作未统一到评估链。 |
| P1.3 | 有方案和所需基础组件。 | 聚合政策卡、负责人快审、独立参考门禁、路由/抽检和五维状态均未落地。没有发现独立的人工效率统计功能。现有 `search_minutes` 属试点来源调研，评估 duration 属运行指标，不能据此删除为无用。 |

| 任务 | 定标 | 校准 | 保留 |
|---|---:|---:|---:|
| 分类 | 11 | 28 | 16 |
| 范围 | 3 | 7 | 5 |
| Q | 2 | 5 | 3 |
| 去重 | 2 | 5 | 3 |
| Spec | 2 | 5 | 3 |
| 合计 | 20 | 50 | 30 |

## 9. 现有 Agent 审核流程及真实运行记录

**目前没有真正端到端的 AI 审核流水线。** 可运行的是机械版和对历史模型结果的离线导入。链条在真正模型调度、外部证据逐条验证和独立评测处断开。

- 账本共 180 条意见，每批 60 条。两批机械版本各为 20 案×3 角色；第三批 `agent-p1-20261123` 是 20 初审（每类 4）、20 Skeptic、20 程序 Arbiter。至少已有 20 个不同案例的历史真实模型参与记录，分布为定标 8、校准 12，保留 0。两批机械运行也围绕同组案例；意见行数不能当案例覆盖数。
- `p1/agent-review-{a,b}*.json` 与 `p1/agent-dry-run.json`（实际位于 `asset_catalog/reports/agent-review/` 下）保存历史运行。进口自署模型为 Codex independent subagent，精确模型、提示、token、成本和逐调用延迟无法从包内确定。裁决规则保留初审建议，合并反例及待查，所有 20 转人工。
- 历史评估 `agent-evaluation.json` 记录分歧 3/20、弃权 4/20、转人工 20/20。争议涉及比例尺 Q 粒度、透明直尺实物来源、方格华夫饼机运动约束。4 个 Wikidata 事实来源记录不能证明所有引用支持结论。对 66 条引用，报告未计入已验证 ID；该数是验证字段覆盖缺口。

## 10. 现有人工审核工作台能力

启动入口 `node asset_catalog/review-workbench.mjs --port 8787`，本地快照、清单、审核账本和保留覆盖文件是依赖。API 提供 /api/list、/case、/details、/targets、/save、/progress、/export、/agent（均在 /api 下）。表单区分移动目标、组件/范围/计数、Q、去重主对象和 Spec 段落；初判后可查看 Agent。追加事件含 base_revision 防覆盖，Chrome 测试覆盖保存、重开、导出和盲测门禁。

实库已有 12 条 submitted 事件，涉及 8 条定标卡，draft/finalized/needs_evidence 为 0。定稿暂是工作台 Gold 候选，不自动写 `audit_labels`。P1.3 的确认 AI、批准政策及独立参考封存未实现。当前本机 reviewer 字符串主要用于归档，保留 key 是接口门禁；文件系统、账本、两套身份的独立访问未实现为强隔离。

## 11. 现有 Gold 和评估机制

`importLabels` 与 `goldExport` 验证案例、规则、审核者和合法结论；一致人工标签或唯一裁决，加上批准政策及版本一致才输出可评测 label。实际只读导出 100 条 awaiting_labels。25 条是方案目标。

| 审核质量项 | 实现/实绩与下一阶段限制 |
|---|---|
| 1 确定性校验 | 已测试结构、范围、解析、版本及计数，可直接复用。 |
| 2 Wikidata 事实 | 有缓存/fetch 和 4 条历史实体，未全量验证；匹配或上位关系需要业务判读。 |
| 3 引用真实性/支持 | 基于引用 ID 和标记汇总，缺内容抓取、定位复验和语义支持检查。 |
| 4 结构化输出 | 两类 JSON 有校验和追溯；字段如 snapshot_hash/db_snapshot_hash、elapsed_ms/duration_ms 未统一。 |
| 5 严重错误 | `severity` 区分 unsafe proposal 与实际误通过；分类未定义严重类，Q 正向枚举与 exact/broader/narrower/related 需统一。 |
| 6 独立 Gold | 存储和审批链可用，生产 Gold 0。需独立验证者、冻结输入和参考入库。 |
| 7 人机隔离 | AI 表与标签表分开，工作台初判前隐藏建议；缺独立参考专用身份和历史曝光证据。 |
| 8 开发/保留隔离 | 抽样分割、导入和 HTTP 门禁通过；本地文件/同库隔离不充分。需查近重复与规则调优污染。 |
| 9 单 Agent | 有初审意见可参考，缺可复现的独立单臂评测。 |
| 10 双 Agent | 历史两路意见，每路 20；无独立 Gold 和可重放模型调用。 |
| 11 三 Agent | 节点名 Arbiter，实际程序裁决。第三真实模型调用未找到。 |
| 12 公平对照 | 无结果；需同样本、冻结输入/配置、统一工具预算和盲评。 |
| 13 指标 | agreement、规则一致、严重误通过、弃权、分歧等已实现。准确性类分母 0；评估按 case ID 匹配，缺版本硬校验。未作答的 Gold 应另计覆盖。 |
| 14 稳定性 | 有确定性复跑和去重校验；未找到模型级交换去重 A/B 或改述稳定性试验。 |
| 15 人工随机抽检 | 有固定种子候选分层；P1.3 面向低风险结果的抽检未运行。 |
| 16 自动审批门槛 | 生产规则给人工审批提供门槛；草案禁自动通过。无按任务/风险质量校准阈值。 |
| 17 Spec 可建模/仿真 | 有人工检查项、结构字段和文本校验。未找到几何模型、物理引擎或仿真任务执行验收。 |

## 12. 关键问题、技术债与风险清单

- **高 · 无独立真实标签。** 案例池与初判足以启动定标，无法支持发布准确率或自动批准。
- **高 · 版本不贯通。** `audit-gold.mjs:8–10,179–195`、`audit-workflow.mjs:18–29`、`review-workbench.mjs:11,283–290` 需以实际执行版本编制不可变运行清单，保留历史版本。
- **高 · 盲测可经本地资料访问。** `workbook` 启动加载 holdout 覆盖；保留题与开发题共享账本，普通 HTTP 隔离只覆盖路由。外部协作包应分配独立账本和权限。
- **高 · 低置信统计可能被高估。** `evaluateGold` 检查 ID，不检查内容哈希搭配，已验证引用数依赖输入字段；声称的安全率需明示严重错误分母和有效覆盖。
- **中 · 审核意见与应用仍有人工断点。** 工作台结论只写审核账本，生产通过另外的 review-import 等流程；正式应用前必须保留审批、映射和回滚。
- **中 · 文档、档案与协作环境。** 生成网页仍可浏览，Git 最新提交排除原始数据、主库、账本和保留材料。裸 clone 无法完整重跑有资料依赖的测试。

## 13. 建议复用、修复、开发及暂缓的模块

复用 SQLite 迁移和备份、Context Builder、实物审查卡、工作台事件、已批准生产人工链、Wikidata 检索、确定性校验及评估基础。修复实际规则/版本绑定、动作和证据字段、严重级别契约、脱敏开发包。开发数量有限的政策卡和独立标注流、模型运行清单及三臂 runner。暂缓全量 Shadow Review、批量生产、自动批准或应用；条件及测量见下节。

## 14. 当前是否具备进入 P2 / P3 / P4 的条件

Master Proposal v2 未提供，以下按本次任务描述的顺序解释，不能作为 v2 原有编号的证据。

| 拟进入阶段 | 当前判断 |
|---|---|
| P2 政策定标与最小评估闭环 | 可开始人工定标，使用已读资料和现有界面；聚合政策卡及独立 Gold 未就绪。评估器可运行但还没有真实参考。 |
| P3 单/多 Agent 对照 | 可以设计或离线验收契约；正式对照待冻结版本、运行器和参考集。缺统一证据、模型配置和独立评测。 |
| P4 Shadow Review 或扩大执行 | 可在副本用机械试审做只读演练。真正模型 Shadow 需有生产只读连接、审计输出、质量门槛和证据版本，当前不具备全量条件。任何自动批准、应用及生产放大须等待独立验证和业务审批。 |

## 15. 对 Master Proposal v2 的逐条修订建议

在当前仓库代码与文档中搜索 `master proposal` 及文件名未找到 v2 正文或版本索引。以下是待映射的章节主题，无法提供未经确认的原文编号。

| 主题 | 建议替换内容及原因 |
|---|---|
| 交付及规模 | 明确 100,000 个独立款式 Spec；登记/验收/发布分列，当前 135/0/0，另列正文 119。 |
| 数据与选品 | 将迁移和恢复列为可复用成果。分类争议/Q 例外列出待裁决与证据，而非覆盖历史。 |
| Agent 架构 | 将历史独立初审和 Skeptic 与程序 Arbiter 分开，注明 20 案转人工、真实模型编排待实现。 |
| 质量与效果 | 分离测试通过、AI 自洽、独立参考准确性；明确目前 Gold 0、盲测准确率无分母。25 条为首轮规模。 |
| 人机交互 | 复用工作台保存与证据链；P1.3 只增加政策聚合、路由、独立验证和身份控制。 |
| 业务审批与发布 | 保留现有人工审批/哈希与发布回执。Shadow 只写独立账本，生产动作另行审批。 |
| 工程验证与协作 | 说明 Node 24、本地资料边界、现有隔离测试与 CI 缺口。新增验收以干净副本和明确数据包执行。 |

## 16. 最小可执行的下一阶段工程任务及验收

| 先后 | 阻断、最小产出与位置 | 验收及负责人介入 |
|---|---|---|
| 1 | 政策卡缺口。以 `DECISIONS.md`、P1.2 研究和 P1.3 方案归并真实边界，形成政策版本及适用域；复用 P1.1 界面。 | 记录批准版本、适用例及反例。负责人决定业务边界，技术流程由工程完成。 |
| 2 | 版本/盲态缺口。贯通 `audit-gold.mjs`、工作台与 evaluator 的 ID/版本/快照/Spec/证据及批准签名，隔离保留集。 | 错版本、已看 AI、保留文件未配发和竞争提交等测试。独立验证角色由负责人授权。 |
| 3 | 空 Gold。用现有标签/双标/裁决，加独立 UI 或导入通道，先取 25 条有效参考，先申明抽样口径。 | 仅独立参考入库，空分母显示不可计算。任何模型意见不得转成参考。负责人只裁政策争议。 |
| 4 | 模型系统缺口。外层 runner 保存冻结输入、模型/提示、工具证据、角色、失败原因和运行 ID，用现有意见 schema 入库。 | 同一批次复跑不重记、网络禁用时离线工作、独立初审和反证、三臂同样本；评估失败可追溯。模型预算需授权。 |
| 5 | Shadow 门槛。用只读主库或快照产生审核账本意见与回归报告，连同确定性门槛、证据和错误分层一起输出。 | 比较生产哈希，出现严重误通过/泄漏停止扩大。业务批准后才进入候选生产试点。 |

## 17. 附录：关键 SQL、命令、测试结果、文件索引及证据定位

以下 SQL 均以 `new DatabaseSync(path,{readOnly:true})` 执行，主库表和账本表使用各自文件。

```sql
PRAGMA integrity_check;
PRAGMA foreign_key_check;
PRAGMA schema_version;
PRAGMA user_version;
SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%';
SELECT kind,status,count(*) FROM category_nodes GROUP BY 1,2;
SELECT proposed_action,count(*) FROM category_mappings GROUP BY 1;
SELECT approved_action,count(*) FROM category_mappings GROUP BY 1;
SELECT count(*) FROM category_mappings m LEFT JOIN reviews r ON r.id=m.review_id
WHERE m.approved_action IS NOT NULL AND (r.id IS NULL OR r.decision<>'approved');
SELECT stage,status,count(*) FROM assets GROUP BY 1,2;
SELECT count(*) FROM assets WHERE primary_category_id IS NULL;
SELECT count(*),count(DISTINCT asset_id) FROM spec_versions;
SELECT subject,decision,count(*) FROM reviews GROUP BY 1,2;
SELECT origin,relation,verification,count(*) FROM q_mappings GROUP BY 1,2,3;
SELECT count(*) FROM publications;
SELECT split,task_type,count(*) FROM audit_cases GROUP BY 1,2;
SELECT count(*) FROM audit_labels;
SELECT status,count(*),count(DISTINCT case_id) FROM audit_workbench_events GROUP BY 1;
SELECT run_version,role,count(*) FROM audit_opinions GROUP BY 1,2;
WITH RECURSIVE w(start,id,trail,cycle) AS (
  SELECT id,id,','||id||',',0 FROM category_nodes
  UNION ALL
  SELECT w.start,n.parent_id,w.trail||n.parent_id||',',
         instr(w.trail,','||n.parent_id||',')>0
  FROM w JOIN category_nodes n ON n.id=w.id
  WHERE n.parent_id IS NOT NULL AND w.cycle=0
) SELECT count(*) FROM w WHERE cycle;
```

逐表数量用 schema 枚举后执行 COUNT(*)，字段用 PRAGMA table_info。代码补查 `reconcile(db, rawHtmlBytes)`、`findings(db)`、`goldExport(ledger,{version:ruleVersion,approval_status:'draft'})`，119 段 BLOB 重新计算 SHA-256 与 spec_versions 对账。结果见第 6、11 节。

```powershell
# 在仓库根目录执行，等价于普通 Node.js 24+ 的 node --test
$env:ELECTRON_RUN_AS_NODE='1'
$suite=@(Get-ChildItem asset_catalog/tests -Filter '*.test.mjs' | ForEach-Object { $_.FullName })
& 'D:/Microsoft VS Code/Code.exe' --test @suite | Out-String
```

结果 16/16 通过，含恢复、迁移、Q 模拟响应、去重、版本审批、发布对账和 Chrome 的五任务 UI。Chrome/Node 环境存在 Crashpad 访问提示，测试正常退出。本轮未执行辅助 pytest、联网查证、真实模型或生产应用。未安排 CI 运行或远端推送。

关键证据索引：`asset_catalog/data/migrations/{001,audit_ledger,audit_workbench,tree_review_20261122}.sql` 定位 DDL；`reports/agent-review/p0/{P0.md,manifest.json,reconciliation.csv}` 与 `reports/agent-review/p1/{P1.md,sampling.json,agent-dry-run.json,agent-evaluation.json,GOLD_CASE_AUDIT.md}`（均位于 `asset_catalog/` 下）定位历史产物；`asset_catalog/tests/{catalog,audit-workflow,workbench-browser,spec-review-features}.test.mjs` 定位实际回归覆盖。所有未知项保留在对应章节，未据历史规划替代事实。
