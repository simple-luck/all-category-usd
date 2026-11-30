# 全项目架构审计

> 历史架构审计，反映合入共享增量前的快照。当前实现与验证状态见[状态页](../../docs/STATUS.md)。

2026-11-25。审计对象包括 Git 基线 `73621e2` 与同目录尚未提交的 P2/P3 增量。文中的「已验证」表示本轮只读盘点或测试有证据，「历史验证」表示沿用仓库运行记录，「部分实现」表示存在代码但覆盖或业务条件不足，「设计」表示文档阶段，「未实现」表示未找到有效运行入口。两套阶段编号分别来自 [方案 B](../../docs/codex完整执行方案.md) 和 [Master Proposal v3](MASTER_PROPOSAL.md)。

## 业务目标与现状

目标是给可仿真 3D 模型提供十万份可建模、可操作、可追溯的日常物品规格。每款只计一次，按核准的 Wikidata Q 分组交付。现实物品类型与导航目录分开，款式差异以真实几何、结构、材质、尺寸或交互为据；颜色、品牌和开合状态单独不足以计新款。专用部件随主体，食品和室内盆栽适用原需求例外。生产门槛还包含核验来源、无品牌正文、当前版本及哈希审批。原需求的参考可选与当前生产门槛的来源核验存在适用边界待确认。 [原始需求](<../../docs/bulk-asset-spec-requirements(1).md>) · [生效决定](DECISIONS.md) · [定标矩阵](POLICY_STATUS_MATRIX.md)

目前系统主要做两件事。一是把旧目录与规格整理成可审查的账本，保留原目录和原稿，生成浏览站点，并能对已批准款式做交付核对。二是复制历史数据里的案例，交给规则、审核员或模型提出判断，再独立检查结果。现在可浏览的 119 份正文来自历史库存，主库已验收、已发布均为 0。独立 Gold 为 0。历史真实模型运行覆盖 C021「笔」的单案例工程链路。

## 实际数据流

```mermaid
flowchart LR
  H["旧 HTML、旧款式和旧 Spec"] --> I["归档、提取、回环核对"]
  I --> DB[("生产 SQLite")]
  DB --> T["树结构审查、范围及 Q 提案"]
  T --> R["已批准决定和受控迁移"]
  R --> DB
  D["人工或外部提供的候选、证据、Markdown"] --> R
  DB --> V["校验和浏览站点"]
  DB --> P["批准加版本哈希校验"]
  P --> F["按 Q 发布、回执与计数"]
  DB --> S["历史只读快照与上下文"]
  S --> C["抽样、开发案例与密封保留集"]
  C --> M["开发审核账本、模型或 Mock"]
  C --> G["独立参考账本、双标和裁决入口"]
  M --> E["版本和错误检查"]
  G --> E
  E --> O["结构化诊断、人工决策"]
```

发布路径已用隔离样本走通。完整的「错误反馈归因 → 生产策略更新 → 新批次 → 同口径复评」、十万量级调度与自动化产能均待建设。SQLite 发布回执和当前可验收版本联合决定正式计数。历史家具 8 份及 100 款分别有单独归档与导出脚本，不能并入主库发布总数。旧 `taxonomy/` 和 `outputs/scope-planning/` 为历史分类和范围盘点输入，后者保留自己的脚本。 [生产入口](../../tools/catalog.mjs) · [历史工作记录](../../docs/archive/worklog.md) · [交付实现](../../tools/shared/delivery.mjs) · [试点](../../data/reports/pilot.md)

## 代码依赖

```mermaid
flowchart TD
  PC["catalog.mjs"] --> L["legacy.mjs / 001.sql"]
  PC --> PR["proposals / tree-audit / tree-migration / q-audit"]
  PC --> PD["review / policy / delivery / wikidata"]
  PR --> L
  PD --> L
  P1["audit-workflow"] --> B["audit-baseline / audit-gold"]
  B --> L
  B --> PD
  P2["audit-p2 / P3 CLI"] --> X["audit-p2 / audit-runner"]
  X --> B
  X --> K["audit-contract / audit-evidence / audit-evaluation"]
  X --> L
  P2 --> VP["vertex-provider / Google SDK"]
  P1 --> K
  UI["review-workbench / templates"] --> B
  UI --> K
  UI --> Y["policy-cards / audit_workbench.sql"]
  P2 --> Y
```

图中的模块组表示存在组内依赖。例如 `audit-baseline` 调用 `policy.mjs` 的去重、图和正文规则以及 `proposals.mjs` 的 CSV；`audit-gold` 调用生产去重和 Spec 解析生成候选。P2 通过 `audit-gold` 复用动作枚举并沿用 P1 评价逻辑。若把同一生产规则结果当成参考答案，错误会同步传播。固定快照、固定导出的对象字段和独立证据能缓解。生产入口的 imports 无审核、Runner 或 Provider 模块。 [生产入口 1–11 行](../../tools/catalog.mjs#L1) · [上下文读取 109 行起](../../tools/shared/audit-baseline.mjs#L109) · [候选生成 29 行起](../../tools/shared/audit-gold.mjs#L29) · [P2 依赖](../../tools/shared/audit-p2.mjs#L1)

## 模块状态与证据

| 模块 | 输入与输出 | 状态与代码证据 |
| --- | --- | --- |
| 归档、盘点、导入 | 旧 HTML → 源摘要、原始 JSON、数据库和导出 | 已验证。 `legacy.mjs` 的 `extract/importLegacy/verifyPreservation` 和 `catalog.test.mjs` 回环覆盖 119 份正文。 |
| 树、范围与 Q | 稳定分类 ID、迁移计划、实物与 Q 证据 → 清单、迁移、待审、交付 Q | 已验证迁移及离线默认行为，自动发现覆盖部分实现。 `tree-audit.mjs` 输出重叠建议，`tree-migration.mjs` 接收显式计划；`review.mjs` 记录审核；`wikidata.mjs` 提供可选查询。实体存在、关系、生产审批分列。 |
| 资产及款式身份 | 候选的 identity、结构特征、证据及部件 → 候选、重复队列、人审裁定 | 部分实现。`review.mjs:stage/review` 与 `policy.mjs:duplicates` 实现确定性信号、跨批重复和人工归并闸门。自动发现代表性款式、语义覆盖与自动修正未见稳定入口。 |
| 数量计划 | 已批准物品类型及四维评分 → 小批样本、调查记录及验收计数 | 部分实现。`reviews` 的 score 审批、`scores` 表、`delivery.mjs:pilot` 存在，主库样本、评分均 0；全局目标、配额与排程属设计。 |
| Spec 和发布 | Markdown、来源、审批、Q → 版本化正文、站点、清单、回执 | 存储、确定性 QA、发布已通过夹具测试。`addSpec` 接收现成 Markdown，自动生成及来源溯证、规模化 QA 属部分设计。正式发布 0。 |
| P0/P1 取样 | 快照、规则和历史对象 → 上下文、候选、开发卡、保留卡 | 已验证工程流程。`audit-baseline.mjs` 使用 SQLite backup；`audit-gold.mjs` 按风险分层固定种子。历史 6,157 候选，100 张卡为 20 定标、50 校准、30 保留。历史 runner 和导入结果只用于追溯。 |
| 工作台和政策卡 | 案例、快照和审批权限 → 审核事件、进度、政策修订 | 工作台已验证含 Chrome。P2 卡草稿、提交、负责人审批和显式案例适用域已实现且未提交。B-1 仍是生产校验，P1.2 是 P2 机器审核草案，四张卡的负责人确认原则、正式事件、生产映射分开。 |
| Runner 与 Provider | 冻结卡、证据、政策、模型和提示 → 调用日志和待审意见 | 本地增量。`audit-runner.mjs` 支持 single/dual/triple、有限重试和同请求复用。OpenAI 兼容 HTTP 适配存在；Vertex 真实 C021 冒烟有离线回放。未证明正式单多策略对照、跨进程并发或规模能力。 |
| 独立参考与评估 | 冻结输入、证据、人工参考、预测 → 版本拒绝、证据核对、按任务诊断 | P2 工程验证通过。`audit-p2.mjs` 要求独立人审、事实支撑、双标一致或裁决、规则适用域批准。Gold 为 0，审核准确率、误通过率、严重错判率、正确弃权及策略相对效果未能验证。当前评价 CLI 仅开发集。 |

[主库 Schema](../../data/migrations/001.sql) · [审查迁移 Schema](../../data/migrations/tree_review_20261122.sql) · [P1 运行记录](../../data/reports/agent-review/p1/P1.md) · [P2 工程记录](../../data/reports/agent-review/p2/P2_IMPLEMENTATION_REPORT.md) · [历史真实冒烟](../../data/reports/agent-review/p3-real-api-smoke/REAL_API_SMOKE_REPORT.md)

## 数据盘点和优先缺口

- 主库与 P0 快照 `PRAGMA quick_check` 均通过。两库各 1,909 分类、135 资产、119 Spec 版本、1,513 Q 映射、136 来源、46 条历史 reviews、0 持久化调研记录、0 评分和 0 发布。P1 账本同样通过，100 案例、180 历史意见、12 工作台事件及 0 标签。历史 reviews 为业务操作轨迹。已查的四个 P3 运行库参考记录均为 0。
- 两条 Git 分支均缺本地 P2/P3 增量。干净基线缺原始 HTML、原始 Spec 和审核账本，完整测试失败。当前本地夹具齐备的全套通过。先建立无需真实数据的快速验收，再受控配发历史验证档。
- 生产 CLI 的 `validate` 打开可写连接、写 run log，默认同时生成质量报告和重复队列；工作台默认会写审核账本。隔离需要显式指定库和输出目录。
- 独立 Gold、冻结集谱系和访问控制先于质量宣称。P2 历史扫描发现三张保留卡与开发集共享 Spec 哈希。P1 保留集另置的文件仍需保管人配置权限及复核历史曝光。
- 业务规模化先用小批贯通分类、款式、配额、Spec、来源和发布。评估工程优先补齐来源独立验证、总分母、按产品族聚类的抽样和严重错误反馈映射。

[验收和 Git 记录](PARALLEL_READINESS_REPORT.md) · [协作计划](PARALLEL_DEVELOPMENT_PLAN.md)
