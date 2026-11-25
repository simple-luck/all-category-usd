# 日常维护与交付

## P2 政策定标与独立评估

长期阶段设计见 [Master Proposal v3](MASTER_PROPOSAL.md)，近期任务见[当前状态](../../docs/STATUS.md)，政策状态见 [定标矩阵](POLICY_STATUS_MATRIX.md) 和 [Active Policy Manifest](ACTIVE_POLICY_MANIFEST.json)。P1 命令继续用于历史重放；P2 只接受完整版本绑定。以下命令从仓库根目录运行。

```powershell
node asset_catalog/audit-p2.mjs policy
node asset_catalog/audit-p2.mjs partition <P1源账本> <新开发账本> development review
node asset_catalog/review-workbench.mjs --ledger <新开发账本> --port 8787
node asset_catalog/audit-p2.mjs run <开发账本> <case_id> <证据JSON数组> <配置JSON>
node asset_catalog/audit-p2.mjs partition <P1源账本> <新独立参考账本> development reference
node asset_catalog/audit-p2.mjs partition <P1源账本> <保管人账本> holdout reference
node asset_catalog/audit-p2.mjs contamination <开发账本> <保管人账本> <保管人报告路径>
```

工作台的「负责人政策卡」支持草稿与提交。服务端配置 `REVIEW_POLICY_OWNER_KEY` 才能凭同一密钥批准提交的选项。运行账本不能充当独立参考账本。保管人应给参考库和保留库设置独立的文件权限，并避免与开发库一起分发。P1 混合账本的旧访问需要显式 `--legacy-holdout true`，仅供历史追溯。

独立验证员使用 `reference-card <账本> <partition> <配置JSON> <case_id> <证据JSON数组>`。保管人配置含 reviewer、role（labeler 或 adjudicator）和 access_token，并将同一凭据放入 `P2_REFERENCE_TOKEN` 环境变量。配置和结果都应保存在受控路径；审核者声明是否见过模型判断。用 `reference-submit` 加上同样参数和末尾的参考 JSON 路径提交，JSON 包含 case_id、绑定 binding、exposure 和结构化 answer。两位独立标签一致或有明确裁决，且可匹配批准规则后才计 Gold。

Runner 配置包含 run_id、mode（single、dual、triple）、models（reviewer 必填，skeptic/challenge/arbiter 可覆盖）、prompt_version、parameters 和 provider_id。Mock 用 `provider_id: "mock"`，不联系网络。真实调用另外需要批准的兼容端点 endpoint、`P2_PROVIDER_KEY`、`P2_ENABLE_LIVE=yes` 和明确预算。现场从保管人处获取原始 P1 账本时用只读连接。

`evaluate <参考账本> development <案例证据数组JSON> <预测数组JSON> <政策审批账本>` 从参考账本获取有效标签，不接受预测文件自带的 Gold。证据数组每项含 case_id、evidence，可附 valid_targets、verified_q_relations 或 spec_errors 注入评估约束。P2 评估只开放开发分区。无有效 Gold 时参考一致、正确弃权及严重错误率不可计算。

以下命令按 Node 24 在仓库根目录执行。生产试跑前在隔离目录初始化 SQLite，使用授权历史数据时将其恢复为独立副本。完整历史迁移和运行记录见 [WORKLOG.md](../../WORKLOG.md)。

## 审查录入

在审查清单里确定变更后，用 UTF-8 JSON 数组提交决定。每条记录都有 `subject`、`id`、`decision`（`approved`、`rejected`、`needs_changes`）和 `reason`。命令在一个事务内处理整个数组，记录操作者、时间、规则版本和原始决定。可将依赖决定排在同一批次前部。

```powershell
$run = Join-Path ([IO.Path]::GetTempPath()) ('usd-catalog-' + [guid]::NewGuid())
$db = Join-Path $run 'catalog.sqlite'
$reports = Join-Path $run 'reports'
$reviews = Join-Path $run 'reviews'
node asset_catalog/catalog.mjs init-db --db $db
node asset_catalog/catalog.mjs review-import --db $db --input reviewed.json --reviewer reviewer_id
```

| 审查对象 | 批准时使用的字段 |
| --- | --- |
| `category` | `kind`、`definition_in`、`definition_out`、可选 `synonyms`、`parent_id`、`name`。物品类型需要 `delivery_category`。新增分类同时提供 `create: true`、T 编号、名称和父级，根目录父级写 `null`。 |
| `category_mapping` | 历史类别 ID、`action`、`target`。归入子类型时提供 `subtype`。真实款式归属通过下方的 `asset` 决定提交。 |
| `asset` | `category`、`traits`、`identity`、`features`、`differentiator`、`verified_urls`，可沿用已登记字段。人审重复时提供 `canonical_id`；不同于已批准迁移的逐款归属例外用 `explicit_asset_override: true` 并写明理由。 |
| `asset_assignment` | 为待审历史款式按已批准映射登记 `category` 与可选 `subtype`。候选范围、来源与规格仍各自审核。 |
| `qcode` | `category_id`、可选 `asset_id`、`qcode`、`relation`、`evidence_url`、`evidence_label`、`evidence_description`。类别审查 ID 为类别 ID，逐款审查 ID 为 `类别ID/款式ID`。类别可用 `excluded_subtypes` 指定需要逐款审核的边界子类型。撤销交付 Q 提交拒绝决定。 |
| `distinct` | `id` 为 `left_id/right_id`，提供重复审查表所列 `pair_sha256`，理由写明两款证据及可复现差异。 |
| `score` | 已批准物品类型，`value` 为 1–5 整数，记录 `frequency`、`interaction`、`feasibility`、`diversity`。 |
| `spec` | `version`、`sha256` 和 `checks` 对象，其中 `asset_boundary`、`brand_free`、`physics`、`source_claims` 均需逐项确认。当前版本和 SHA-256 从网页快照或发布预演获取。 |

日常可选 Q 查询默认为离线。需要外部查询时显式添加 `--online`，每次最多十条，结果缓存为审查证据。

```powershell
node asset_catalog/catalog.mjs q-lookup --cache (Join-Path $run 'wikidata-cache') --qcodes Q104555,Q1257896
```

## 候选与小批试产

候选文件为 JSON 数组，每条包含稳定的英文 `id`、`title`、批准的 `category`、内部实物 `identity`、相对既有款式的 `differentiator`，以及 `features` 中的 `shape`、`structure`、`dimensions`、`material_function`、`interaction` 中至少一项。`evidence` 条目提供 `url`、`locator` 和可选 `model`。内部部件录入 `components`，每项给出 `name`、`detachable` 和 `independent_rigid_body`。

`traits` 使用 `boundary: "standalone"`、`independentUse: true`、`usage: "daily"`、`interaction: "rigid"`。确认材质属于 `rigid` 或 `rigid_minor_soft` 后填写 `material`。食品例外用 `exception: "food"`、`living: "none"`，室内盆栽用 `exception: "indoor_potted_plant"`、`living: "indoor_potted_plant"`。其他候选使用 `exception: "none"`、`living: "none"`。

```powershell
node asset_catalog/catalog.mjs stage-candidates --db $db --batch pilot_01 --input candidates.json
node asset_catalog/catalog.mjs validate --db $db --out $reports --reviews $reviews
node asset_catalog/catalog.mjs review-import --db $db --input candidate_review.json --reviewer reviewer_id
node asset_catalog/catalog.mjs add-spec --db $db --id reviewed_asset_id --input draft.md
```

规格草稿按[原有四字段模板](../templates/spec_template.md)编写。每类先调查 5–10 个候选，优先覆盖多来源。给 `pilot-sample --input` 的 JSON 数组记录 `batch`、`category_id`、`source_scope`、`search_minutes` 与 `raw`，每个原始候选含 `id`、`source` 及可选 `exclusion`。实际记录落库，并报告样本的有效、规格和验收数。

```powershell
node asset_catalog/catalog.mjs pilot-sample --db $db --out (Join-Path $reports 'pilot.md') --seed 20261122 --input pilot_observations.json
node asset_catalog/catalog.mjs review-import --db $db --input spec_review.json --reviewer reviewer_id
node asset_catalog/catalog.mjs validate --db $db --out $reports --reviews $reviews --strict
node asset_catalog/catalog.mjs render-site --db $db --out (Join-Path $run 'site')
node asset_catalog/catalog.mjs publish --db $db --dry-run --report (Join-Path $reports 'publish-dry-run.json')
# 获正式发布授权后执行
node asset_catalog/catalog.mjs publish --db $db --out (Join-Path $run 'pilot_01')
```

`validate` 允许登记后尚未编写规格的候选，`--strict` 将已批准候选的发布前阻断项报告为失败。发布到新的版本目录，已发布目录可用同一命令复核清单和哈希。新版本或撤销审批使当前计数回退，历史发布保留以供追溯。

## 扩展目录审查批次

每批计划在 `data/reviews` 保存一个 JSON，在 `data/migrations` 保存同名 SQL。以现有 [迁移计划](../data/reviews/tree_review_20261122.json) 为例，`changes` 写稳定 ID、预期的 `oldParent`、要调整的名称、父级、类型或映射目标，以及已确认的理由。不同批次使用各自的 `revision`。需要使用新版证据表时，通过计划里的 `inputs.families`、`inputs.proposals`、`inputs.overlaps` 指向本批次使用的 TSV 文件。

没有 `--apply` 时命令只读检查并输出前后差异。审批后加 `--apply` 提交。建议在正式提交前用 `--db` 指向备份副本演练。已应用的批次由输入哈希锁定，后续调整采用新批次。分类结构、Q 候选和交付审核分别记录。

```powershell
node asset_catalog/catalog.mjs migrate-tree-review --db $db --revision tree_review_20261122 --out (Join-Path $reports 'tree-migration-preview.json')
node asset_catalog/catalog.mjs migrate-tree-review --db $db --revision tree_review_20261122 --apply --out (Join-Path $reports 'tree-migration-applied.json')
node asset_catalog/catalog.mjs audit-tree --db $db --out (Join-Path $reports 'tree-audit')
node asset_catalog/catalog.mjs render-site --db $db --out (Join-Path $run 'site')
```
