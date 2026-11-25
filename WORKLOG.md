# 方案 B 执行记录

日期 2026-11-22（北京时间）。业务依据为 [bulk-asset-spec-requirements(1).md](<docs/bulk-asset-spec-requirements(1).md>)。执行顺序采用 [方案 B](docs/codex完整执行方案.md)，问题定位参考 [问题清单](docs/问题清单.txt)。

## 核验结果

- 原始分类 **1,909** 个（214 个组、1,695 个历史叶节点），原始款式 **135** 条（119 份完整规格、16 条原型）。
- 原始 HTML 与归档 SHA-256 均为 `ce225b959a7569e9f135623eacdebd50f6c161f4fe99e5fd91f7e998c608dcd6`。归档包含完整 HTML、嵌入 JSON、119 个规格文件。全部分类及款式字段随版本 1 往返复核，119 份 Markdown 与原字段逐字节相等。
- 迁移建议保留 1,847、提升 1、候选子类型归并 11、待定 50、移动 0、排除 0。19 条款式涉及建议改挂或待定归属，详见迁移报告。
- Q 审查 1,815 行，范围信号 38 行，重复候选对 59 行。重复信号可能来自多款共用同一本说明书，实际同款由审查决定。
- 严格校验通过，结构错误 0。当前登记 135，有完整规格 119，候选已批准 0，已验收 0，已发布 0。
- 自动化测试 8/8 通过。隔离库验证人审、版本改变后失效、跨类跨批次去重、实际写文件及按路径和 SHA-256 对账。Wikidata 在线分支用模拟响应验证，实库查询为离线待审。
- 真实历史库存预抽样在测试通过后执行。笔和电子家电层各抽查 5 款；本次导入基线在所选椅、杯和食品类别中没有款式记录。真实候选试产与实际交付仍等类别、范围和 Q 批准。生产库无新增规格，发布预演清单为 0。

## 分阶段交付

| 阶段 | 代码与测试 | 生成文件和状态 |
| --- | --- | --- |
| P0 盘点 | [legacy.mjs](asset_catalog/src/legacy.mjs)；脚本提取、计数和重复脚本测试 | [库存报告](asset_catalog/reports/inventory.md)、[基线元数据](asset_catalog/data/raw/snapshot.json)、[原始 HTML](asset_catalog/data/raw/source.html)、[原始 JSON](asset_catalog/data/raw/legacy_catalog.json) |
| P1 主库 | [001.sql](asset_catalog/data/migrations/001.sql)、[legacy.mjs](asset_catalog/src/legacy.mjs)；原文件、中文、精确字节、重复导入和二次导入测试 | [SQLite](asset_catalog/data/catalog.sqlite)、[规格归档](asset_catalog/data/raw/specs)、[往返 JSON](asset_catalog/data/exports/legacy_roundtrip.json) |
| P2 迁移建议 | [proposals.mjs](asset_catalog/src/proposals.mjs)；全量映射和争议类别回归测试 | [分类审查](asset_catalog/data/reviews/category_migration.csv)、[款式审查](asset_catalog/data/reviews/asset_migration.csv)、[范围审查](asset_catalog/data/reviews/scope_review.csv)、[前后树建议](asset_catalog/data/reviews/tree_proposal.json)、[迁移报告](asset_catalog/reports/migration.md) |
| P3 Q 与证据 | [wikidata.mjs](asset_catalog/src/wikidata.mjs)、[review.mjs](asset_catalog/src/review.mjs)；Q 冲突、离线、缓存及重试测试 | [Q 审查清单](asset_catalog/data/reviews/qcode_review.csv)，保留节点 Q、匹配参考 Q、原稿 Q，真实交付 Q 均待审 |
| P4 校验审核 | [policy.mjs](asset_catalog/src/policy.mjs)、[review.mjs](asset_catalog/src/review.mjs)；正文、引用、循环、范围、组件、去重和拒绝主记录测试 | [质量报告](asset_catalog/reports/quality.md)、[重复审查](asset_catalog/data/reviews/duplicate_review.csv)、[人工审批清单](asset_catalog/docs/DECISIONS.md) |
| P5 网页 | [delivery.mjs](asset_catalog/src/delivery.mjs)、[site.html 模板](asset_catalog/templates/site.html)；页面脚本语法、数据、计数及正文排除测试 | [SQLite 生成网页](asset_catalog/site/index.html)、[网页快照](asset_catalog/site/snapshot.json) |
| P6 最小试点 | [delivery.mjs](asset_catalog/src/delivery.mjs)、[规格模板](asset_catalog/templates/spec_template.md)；隔离候选、样本持久化、有效计数和规格审查测试 | [预抽样报告](asset_catalog/reports/pilot.md)，隔离单款试点完成，真实试产待批准 |
| P7 发布 | [delivery.mjs](asset_catalog/src/delivery.mjs)；隔离发布、复跑对账、哈希/撤销及版本回退测试 | [真实库发布预演](asset_catalog/reports/publish_dry_run.json)，发布测试文件由测试夹具生成并清理 |

## 从项目根目录重跑

```powershell
# P0
node asset_catalog/catalog.mjs extract --input 'docs/category_tree (2)(2).html'
# P1
node asset_catalog/catalog.mjs init-db
node asset_catalog/catalog.mjs import-legacy --input 'docs/category_tree (2)(2).html'
node asset_catalog/catalog.mjs audit
node asset_catalog/catalog.mjs export-legacy
# P2
node asset_catalog/catalog.mjs propose-migration
# P3
node asset_catalog/catalog.mjs q-lookup --qcodes Q104555,Q1257896
# P4
node asset_catalog/catalog.mjs validate --strict
# P5
node asset_catalog/catalog.mjs render-site
# P0–P7 自动化测试通过后再执行 P6
node --test asset_catalog/tests/catalog.test.mjs
# P6
node asset_catalog/catalog.mjs pilot-sample --seed 20261122
# P7
node asset_catalog/catalog.mjs publish --dry-run --report asset_catalog/reports/publish_dry_run.json
```

## 2026-11-23 · P1.2 分类与款式身份规则草案

修订 TAX-01、TAX-02、IDENT-01，机器草案继承 P1.1 其它规则。用 12 个原厂型号完成 10 组对照。圆珠笔与中性笔共有按动、拔帽、旋转三种设计。当前待批准事项包括滚珠笔和走珠笔边界、签字笔是否作检索属性、铅笔层级、毛笔柔性范围和蜡笔类型。没有引入新 Q。

工作台分类卡先显示现实定义、重叠类、原厂实物与潜在迁移影响。历史「降为款式」动作下可记录款式或筛选属性和目标类型。去重与 Spec 卡提供同一套可比较特征，其中参与比较的版本及资料引用随新标注保存。既有标签沿用各自规则版本，证据草案版本另有字段。浏览器测试写入临时审核账本。

从只读主库导出 119 份 Spec 候选特征，逐份验证 SHA-256。主库计数为 1,909 个节点、135 条资产、119 个 Spec 版本，16 条资产无 Spec。原库和人工审核账本在导出及测试前后 SHA-256 相同。原厂笔类对照与历史库内引用分开登记，历史引用未重新逐条外部确认。

16 项 Node 测试通过，含真实 Chrome 测试。首次测试检出 IDENT-01 继承的旧问号字符串，已修复并复跑。SCOPE 和 Q 规则中原有个别描述字段编码问题保留在旧版及本轮继承内容。系统 Python 是无法启动的 Store 别名，本轮运行 Node 测试套件。VS Code Node 退回方案的 Crashpad 文件访问提示未影响执行。

[人话版规则](asset_catalog/docs/REVIEW_POLICY_人话版.md) · [机器草案](asset_catalog/docs/review_policy_p1_2.yaml) · [笔类试验与审批清单](asset_catalog/reports/agent-review/p1/pen-study/REVIEW.md) · [测试截图](asset_catalog/reports/agent-review/p1/pen-study/workbench-category.png)

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
& 'D:/Microsoft VS Code/Code.exe' asset_catalog/build-pen-review.mjs | Out-String
$env:REVIEW_SCREENSHOT_DIR = (Resolve-Path asset_catalog/reports/agent-review/p1/pen-study).Path
$suite = @(Get-ChildItem asset_catalog/tests -Filter '*.test.mjs' | ForEach-Object { $_.FullName })
& 'D:/Microsoft VS Code/Code.exe' --test @suite | Out-String
& 'D:/Microsoft VS Code/Code.exe' asset_catalog/review-workbench.mjs --port 8787 | Out-String
```

## 2026-11-24 · P1.3 人工审核减量方案

用 `node:sqlite` 以只读方式查询 `review.sqlite` 的 `audit_cases`、`audit_labels`、`audit_opinions` 和 `audit_workbench_events`。核对分割 20/50/30。Agent 已覆盖 8 条定标、12 条校准，人工标签 0 条，工作台初判 12 次、涉及 8 条定标。保留测试目前无有效人工参考。

提交[人工审核减量方案](asset_catalog/docs/P1.3_GOLD_REVIEW_PLAN.md)，记录负责人工作量、25 条初版人工参考配额、分类路由、审核状态机、UI、盲测门禁和工程序列。本次提交包括现状核对与方案，工程实现待方案审阅。

## 2026-11-24 · 仓库结构盘点

核对根目录用途、Git 跟踪、可重建文件和代码路径依赖。新增[根目录导航与清理清单](README.md)，仅在 Git 中忽略根目录的 debug.log。家具 100 款 ZIP 有 100 个文件，与解压目录逐项核对 SHA-256 全部一致。小试点 8 份 Spec 没有在 100 款目录中找到同名文件。本轮未删除或移动数据。

随后按协作清单取消旧 taxonomy、主库和原始输入的 Git 跟踪，保留本地文件。审核账本、恢复快照、盲测资料和家具批次继续本地保存，并配置忽略规则。已有 Git 历史可追溯。

## 全树分类审查提案

本轮按需求文档和用户确认的功能优先规则，在只读 SQLite 连接下检查 1,909 个节点。对 24 个根目录及其下全部 215 个有子节点的组逐组记录主功能、结构区分与跨组去重点，逐节点标注名称冲突、范围边界、原始 Q 及审批状态。31 对疑似重叠或需明确区分的类型已列入对照表，30 个节点有专项建议。1,677 个现行物品类型的 Q 待复核，其中 959 个暂无库内可用候选。线上核查覆盖专项清单带来源的条目，其他 Q 依表排队。

宠物喂饮建议按静态承托、供水、主动喂食和储存区分。鸟用喂食器与鱼缸自动喂食器分别有栖食与夹装落料的结构依据，作为专用类型候选。猫犬标签优先进入款式描述。宠物供水、自动喂食及储粮的候选 Q 分别记录适用边界，保留所有未核准状态。

审查报告、建议和证据作为独立文件交付。SQLite 文件审查前后 SHA-256 一致。11 项自动化测试通过。

- [审查摘要](asset_catalog/reports/tree-audit/summary.md)、[全树审查](asset_catalog/reports/tree-audit/all_nodes.csv)、[逐组规则](asset_catalog/reports/tree-audit/family_review.csv)
- [专项修改方案](asset_catalog/reports/tree-audit/specific_proposals.csv)、[重叠对照](asset_catalog/reports/tree-audit/potential_overlaps.csv)、[Q 检索队列](asset_catalog/reports/tree-audit/q_search_queue.csv)
- [执行代码](asset_catalog/src/tree-audit.mjs)、[逐组输入](asset_catalog/data/reviews/family_rules.tsv)、[专项输入](asset_catalog/data/reviews/structural_cases.tsv)、[边界对照输入](asset_catalog/data/reviews/overlap_cases.tsv)

```powershell
node --test asset_catalog/tests/catalog.test.mjs
node asset_catalog/catalog.mjs audit-tree
```

## 审查结论入库迁移

准备了 [版本化迁移 SQL](asset_catalog/data/migrations/tree_review_20261122.sql)、[十项节点改动计划](asset_catalog/data/reviews/tree_review_20261122.json)、[迁移代码](asset_catalog/src/tree-migration.mjs)及 [回归测试](asset_catalog/tests/catalog.test.mjs)。计划复用 C450 作为通用「碗」，在宠物组保留 C187 历史索引，同时调整宠物喂饮、储藏和清洁的现行目录。专项规则、目录边界、重叠对照、修改前后值和证据来源分别入表。分类改变独立于 Q、范围、候选和规格审批。未解决的语义条件留作提案。

迁移按固定输入哈希执行。执行时检查当前父级、既有资产、结构与引用，并逐字节复核基线规格。写入在一个事务内，复跑输出首次登记的前后值。可通过 `--db` 指定独立 SQLite 副本演练。

2026-11-23 以普通 Codex 权限核实工作目录和 .git 所有者，Node.js 24.22.1 与 SQLite 3.53.4 正常执行。VS Code 运行时仍打印 Crashpad 访问提示，各项测试和执行命令均正常退出。

- 先完成 12 项自动化测试、只读预演和备份副本迁移。预演期间正式主库文件 SHA-256 一致。正式应用后，再次执行同一版本未新增迁移记录。
- 正式主库中 10 个计划内节点发生变化。24 个顶层目录和其余分类记录与备份一致。1,909 个历史节点、135 条款式和 119 份原稿均可恢复。正式库与备份的款式、规格版本、历史 Q 和此前审批的 Q 逐行比对一致。
- `PRAGMA integrity_check` 返回 `ok`，外键校验 0 条异常，严格校验通过。新增 215 条目录规则、30 条专项意见、18 条重叠对照和 9 条待审 Q 候选。
- C187 作为宠物导航入口可直接跳到 C450「碗」。洗脚杯与鱼缸刮藻器保留稳定 ID，并调整到宠物清洁组。分类树、迁移清单和 Q 队列已由迁移后的 SQLite 重新生成。

[迁移前备份](asset_catalog/data/backups/catalog-before-tree-review-20261122.sqlite) · [只读预演](asset_catalog/reports/tree-migration-preview.json) · [副本验证](asset_catalog/reports/tree-migration-rehearsal.json) · [正式迁移回执](asset_catalog/reports/tree-migration-applied.json) · [分类网页](asset_catalog/site/index.html)

### 规格正文浏览

2026-11-23 增加「浏览已有规格」入口及逐款阅读页。页面使用 SQLite 中的当前完整规格生成，目录快照保存规格链接。按现行类型与待整理类型合计 1,678 个，优先用主归属、未定主归属时用历史叶类，已有正文覆盖 18 个类型。核验 119 个独立阅读页及 12 项自动化测试，生成过程使用只读连接，主库哈希一致。重建命令为 `node asset_catalog/catalog.mjs render-site`。

## 多 Agent 逐条审核 P0–P1

2026-11-23 从真实主库自省 18 张表、生产库 schema_version 24、user_version 1。保留 [实时 schema](asset_catalog/reports/agent-review/p0/live-schema.json) 与 [快照清单](asset_catalog/reports/agent-review/p0/manifest.json)。SQLite Backup API 创建一致性快照，恢复副本全表逻辑哈希和 DDL 相同。1,909 分类、135 款式、119 Spec 原稿及元数据对账通过。3 条现行父级变化保留原值和现行值。新增 [只读 Context Builder](asset_catalog/src/audit-baseline.mjs)；生产审批复用已有表。

P1 建成独立审核账本。10 条政策规则仍为草案，政策需负责人审批。6,157 条真实候选按 55/15/10/10/10 抽取 100 条并划分 20/50/30。独立人工标签、双标争议、第三人裁决和版本化 Gold 导出已实现。100 条候选均未有人工作答获准。

开发集 20 条机械预演产生 60 条记录，复跑复用 60 条。独立初审和 Skeptic 各审核 20 条，产生 3 条意见分歧、20 条人工转交。4 个 Wikidata 实体的工具证据入审查结果。机械预演的模型费用为 0，两路 Codex Agent 的逐次成本未返回。完整输出见 [P1 报告](asset_catalog/reports/agent-review/p1/P1.md)。所有预演及导入的生产库文件哈希一致。

Node 自动化测试 13 项通过，覆盖全表恢复与只读边界、抽样隔离、无人工审批时的 Gold 空标签、双标裁决、跨批次复跑。首次端到端测试的隔离库未导入已确认的目录映射，导致 Spec 典型样本不足；修正夹具后通过。pytest 测试文件已写入，本机 Python Store 别名无法启动，执行命令返回错误，未报为通过。使用了本机 VS Code 的 Node 24.22.1。

```powershell
node asset_catalog/audit-workflow.mjs schema-inspect --out asset_catalog/reports/agent-review/p0/live-schema.json
node asset_catalog/audit-workflow.mjs snapshot --out asset_catalog/reports/agent-review/p0-recheck
node asset_catalog/audit-workflow.mjs build-cases
node asset_catalog/audit-workflow.mjs gold-export
node asset_catalog/audit-workflow.mjs dry-run --count 20 --evidence asset_catalog/reports/agent-review/p1/wikidata-evidence.json --out asset_catalog/reports/agent-review/p1/dry-run.json
node asset_catalog/audit-workflow.mjs evaluate --input asset_catalog/reports/agent-review/p1/agent-dry-run.json --out asset_catalog/reports/agent-review/p1/agent-evaluation.json
node --test asset_catalog/tests/catalog.test.mjs asset_catalog/tests/audit-workflow.test.mjs
python -m pytest -q asset_catalog/tests/test_audit_workflow.py
```

待负责人确认政策和 Gold 标注。完整全量编排、持续多 Agent 并发及事务化生产应用在校准通过后接入。流程入口见 [审核操作文档](asset_catalog/docs/AGENT_REVIEW_WORKFLOW.md)。

## P1.1 人话规则与人工工作台

先记录 [现状](asset_catalog/reports/agent-review/p1/P1.1_CURRENT_STATE.md)，再提交[负责人阅读版](asset_catalog/docs/REVIEW_POLICY_人话版.md)和 [P1.1 机器规则](asset_catalog/docs/review_policy_p1_1.yaml)。TAX-01 的圆珠笔与蜡笔边界保留人工查证。范围、资产身份、独立计数和组件刚体独立记录，旧记录保留。

分别评估 100 张卡片的任务适用性、难度与证据。工作台采用同分割覆盖层，4 张开发卡和 3 张盲测卡替换为真实同类对比，原卡片与历史意见可追溯。55/15/10/10/10 和 20/50/30 配额均保持，直接审核的主体键跨分割重叠 0。真实同款跨批次及成套组件对照仍有取证缺口。[案例审计](asset_catalog/reports/agent-review/p1/GOLD_CASE_AUDIT.md)

本地 HTTP 页面已启动，浏览、筛选、保存草稿、提交、定稿及导出均走真实 SQLite。新增两张表只用于独立审核账本，正式账本原有 100 张卡片、180 条意见、0 条历史人工标签一致，外键正常。页面默认开放 70 张开发卡；盲测需要保管人密钥；提交初判前 Agent 接口拒绝访问。生产 SQLite 的 SHA-256 前后一致。

测试共 14 项通过。Chromium 用审核账本副本实际操作 C021、C390、C178 对应的比例尺 Q 案、范围卡、两款磨豆机和一份料理机 Spec，验证草稿、刷新续审、定稿、查询真实目标、主资产选择、段落和哈希绑定及下载导出。初次浏览器测试修复了测试选择器引号和伪造 Origin 检查，随后 Chromium 采用独立临时配置运行成功。[操作、命令与截图](asset_catalog/docs/P1.1_WORKBENCH.md)

下一步由负责人确认规则边界并用工作台完成标注。工作台定稿产生待校准的 Gold 候选，生产审批及自动处理规则仍单独审查。

```powershell
node --test asset_catalog/tests/catalog.test.mjs
node asset_catalog/catalog.mjs migrate-tree-review --out asset_catalog/reports/tree-migration-preview.json
node asset_catalog/catalog.mjs migrate-tree-review --apply --out asset_catalog/reports/tree-migration-applied.json
node asset_catalog/catalog.mjs audit
node asset_catalog/catalog.mjs propose-migration
node asset_catalog/catalog.mjs validate --strict
node asset_catalog/catalog.mjs audit-tree
node asset_catalog/catalog.mjs render-site
```

执行环境缺少可用的独立 Python、Node 命令和 Git 命令，工作区未发现 Git 元数据。本次使用 VS Code 的 Electron Node 24.22.1 运行同一套代码及测试。PowerShell 可先设置 `$env:ELECTRON_RUN_AS_NODE='1'`，将以上各行的 `node` 替换为 `& 'D:/Microsoft VS Code/Code.exe'`，按本机安装路径调整。初始化、重复导入和发布均有事务或内容对账。CLI 的数据库作业结果记录在 `run_logs`。

## 待审与后续入口

最新目录粒度及仍待核准的 Q、范围边界见[人工决定清单](asset_catalog/docs/DECISIONS.md)。原 HTML 及既有 CSV 保留作历史参考。日常维护走 [SQLite 流水线](asset_catalog/docs/WORKFLOW.md)，批准后才进行小批来源调查、规格补写和正式对账发布。

## Q 审计补充

根据用户确认的笔类分层、椅凳终端目录和搅拌机终端目录，对 SQLite 进行只读审计。119 份原稿共 17 个 Q，118 份与其他款式共用 Q，唯一单款组为量角器 Q204984，与目录 Q 相符。同一个历史叶类使用多个原稿 Q 的情况为 0 个。实库批准交付 Q 为 0 条。审计前后 SQLite 文件 SHA-256 一致。

- [审计代码](asset_catalog/src/q-audit.mjs)与[自动化测试](asset_catalog/tests/catalog.test.mjs)，当前 9/9 通过。
- [审计摘要](asset_catalog/reports/q-audit/summary.md)、[全部 Q 来源](asset_catalog/reports/q-audit/q_inventory.csv)、[17 个原稿分组](asset_catalog/reports/q-audit/spec_q_groups.csv)、[119 份逐款核对](asset_catalog/reports/q-audit/spec_q_detail.csv)、[重点目录历史 Q](asset_catalog/reports/q-audit/focus_categories.csv)。

```powershell
node --test asset_catalog/tests/catalog.test.mjs
node asset_catalog/catalog.mjs audit-q
```

## 目录与交付 Q 整理

已将用户确认的目录决定录入 SQLite。C021 保留为文具下的笔类目录，圆珠笔、蜡笔等历史叶类继续按类型组织。C093 成为椅凳末级目录，16 个旧子类改为可追溯的历史子类型。复用 C492 作为搅拌机末级目录，C493 手持搅拌机转为历史子类型。网页默认展示现行分类，可切换查看历史分类。

- 椅凳类别采用 Q15026。现有双级木凳原型已挂入 C093，历史 Q88549777 保留，交付 Q 待审。
- 搅拌机类别采用 Q501862。10 份已有规格现归入 C492，继续共用一个 Q。台式、手持浸入式和完整的便携杯式在同一目录分款，手持款暂无入库记录。手持的上位类关系见 [Wikidata](https://www.wikidata.org/wiki/Q1934490)。
- 当前批准类别 Q 映射 2 条，逐款批准 Q 0 条。重新核验 1,909 个历史分类、135 条款式和 119 份原稿，原稿逐字节通过。10 项自动化测试通过，严格校验结构错误 0，当前规格验收和发布均为 0。

[审批输入](asset_catalog/data/reviews/approved_structure_20261122.json) · [分类迁移](asset_catalog/data/reviews/category_migration.csv) · [款式迁移](asset_catalog/data/reviews/asset_migration.csv) · [Q 审核](asset_catalog/data/reviews/qcode_review.csv) · [生成网页](asset_catalog/site/index.html)

```powershell
node --test asset_catalog/tests/catalog.test.mjs
node asset_catalog/catalog.mjs review-import --input asset_catalog/data/reviews/approved_structure_20261122.json --reviewer user-confirmed-2026-11-22
node asset_catalog/catalog.mjs audit
node asset_catalog/catalog.mjs propose-migration
node asset_catalog/catalog.mjs validate --strict
node asset_catalog/catalog.mjs audit-q
node asset_catalog/catalog.mjs pilot-sample --seed 20261122
node asset_catalog/catalog.mjs render-site
node asset_catalog/catalog.mjs publish --dry-run --report asset_catalog/reports/publish_dry_run.json
```

## 2026-11-24 · Master Proposal v3 P2 工程接管

安装 Master Proposal v3，新增 Active Policy Manifest、政策状态矩阵、政策卡、独立参考分库、证据与版本校验、P2 评估及 Node 模型 Runner。保留 B-1 生产审批和历史 P1 运行口径。只读复核主库和历史账本。隔离开发库 C021 的 dual Mock 跑通 CLI，当前真实独立 Gold 为 0，未运行真实模型。保留集 30 条中 3 条出现与开发集共享 Spec 的信号，历史暴露状态待保管人确认。

Node/Chrome 基线 16 项，P2 回归 19 项。首次分库测试发现 INSERT 占位符数量错误，修正后全通过。生产库与历史账本哈希保持一致。执行方法见 asset_catalog/docs/WORKFLOW.md，细节见 asset_catalog/reports/agent-review/p2/P2_IMPLEMENTATION_REPORT.md。

## 2026-11-24 · P3-0 Vertex AI

接入 Google Gen AI SDK 的 Vertex 模式与 Service Account ADC。负责人授权使用 gemini-3.1-flash-lite 做单案例冒烟。1 次纯文本尝试未收到 HTTP 响应，随后 Google OAuth 与 Vertex 官方端点的无凭据连通性诊断均超时。真实 Single、Dual 与评估尚未执行，主库和历史账本未变。Node/Chrome 回归 21 项全部通过。执行命令、脱敏清单和案例核对见 [P3-0 真实调用报告](asset_catalog/reports/agent-review/p3-real-api-smoke/REAL_API_SMOKE_REPORT.md)。

随后确认 FlClashCore 在 127.0.0.1:10910 提供 HTTP CONNECT。Node 进程级代理下 OAuth 与 Vertex 可达，ADC 取令牌成功。累计 12 次 SDK 尝试、11 次 HTTP 成功。开发案例 C021 的 Reviewer 和独立 Skeptic 入库并完成离线评价，模型反证的规则 ID 无效而拒收。现有授权预算已用完，真实 Gold 仍为 0。未更改全局网络和生产数据。

追加授权后收到 1 次有效 Vertex Challenge，复用已保存的 Reviewer 和独立 Skeptic。离线回放原始错误响应且 22 项 Node/Chrome 测试通过。Challenge 针对 C021 建议保留导航，规则、证据、动作均通过校验。评估结果 Gold 0、参考一致率不可计算。P3-0 停止，进入政策定标与独立参考阶段。
