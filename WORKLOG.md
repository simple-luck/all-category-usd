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
