# 日常维护与交付

以下命令从项目根目录运行。完整迁移、测试及报告顺序见 [WORKLOG.md](../../WORKLOG.md)。

## 审查录入

在审查清单里确定变更后，用 UTF-8 JSON 数组提交决定。每条记录都有 `subject`、`id`、`decision`（`approved`、`rejected`、`needs_changes`）和 `reason`。命令在一个事务内处理整个数组，记录操作者、时间、规则版本和原始决定。可将依赖决定排在同一批次前部。

```powershell
node asset_catalog/catalog.mjs review-import --input reviewed.json --reviewer reviewer_id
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
node asset_catalog/catalog.mjs q-lookup --qcodes Q104555,Q1257896
```

## 候选与小批试产

候选文件为 JSON 数组，每条包含稳定的英文 `id`、`title`、批准的 `category`、内部实物 `identity`、相对既有款式的 `differentiator`，以及 `features` 中的 `shape`、`structure`、`dimensions`、`material_function`、`interaction` 中至少一项。`evidence` 条目提供 `url`、`locator` 和可选 `model`。内部部件录入 `components`，每项给出 `name`、`detachable` 和 `independent_rigid_body`。

`traits` 使用 `boundary: "standalone"`、`independentUse: true`、`usage: "daily"`、`interaction: "rigid"`。确认材质属于 `rigid` 或 `rigid_minor_soft` 后填写 `material`。食品例外用 `exception: "food"`、`living: "none"`，室内盆栽用 `exception: "indoor_potted_plant"`、`living: "indoor_potted_plant"`。其他候选使用 `exception: "none"`、`living: "none"`。

```powershell
node asset_catalog/catalog.mjs stage-candidates --batch pilot_01 --input candidates.json
node asset_catalog/catalog.mjs validate
node asset_catalog/catalog.mjs review-import --input candidate_review.json --reviewer reviewer_id
node asset_catalog/catalog.mjs add-spec --id reviewed_asset_id --input draft.md
```

规格草稿按[原有四字段模板](../templates/spec_template.md)编写。每类先调查 5–10 个候选，优先覆盖多来源。给 `pilot-sample --input` 的 JSON 数组记录 `batch`、`category_id`、`source_scope`、`search_minutes` 与 `raw`，每个原始候选含 `id`、`source` 及可选 `exclusion`。实际记录落库，并报告样本的有效、规格和验收数。

```powershell
node asset_catalog/catalog.mjs pilot-sample --seed 20261122 --input pilot_observations.json
node asset_catalog/catalog.mjs review-import --input spec_review.json --reviewer reviewer_id
node asset_catalog/catalog.mjs validate --strict
node asset_catalog/catalog.mjs render-site
node asset_catalog/catalog.mjs publish --dry-run --report asset_catalog/reports/publish_dry_run.json
node asset_catalog/catalog.mjs publish --out asset_catalog/data/exports/pilot_01
```

`validate` 允许登记后尚未编写规格的候选，`--strict` 将已批准候选的发布前阻断项报告为失败。发布到新的版本目录，已发布目录可用同一命令复核清单和哈希。新版本或撤销审批使当前计数回退，历史发布保留以供追溯。

## 扩展目录审查批次

每批计划在 `data/reviews` 保存一个 JSON，在 `data/migrations` 保存同名 SQL。以现有 [迁移计划](../data/reviews/tree_review_20261122.json) 为例，`changes` 写稳定 ID、预期的 `oldParent`、要调整的名称、父级、类型或映射目标，以及已确认的理由。不同批次使用各自的 `revision`。需要使用新版证据表时，通过计划里的 `inputs.families`、`inputs.proposals`、`inputs.overlaps` 指向本批次使用的 TSV 文件。

没有 `--apply` 时命令只读检查并输出前后差异。审批后加 `--apply` 提交。建议在正式提交前用 `--db` 指向备份副本演练。已应用的批次由输入哈希锁定，后续调整采用新批次。分类结构、Q 候选和交付审核分别记录。

```powershell
node asset_catalog/catalog.mjs migrate-tree-review --revision tree_review_20261122 --out asset_catalog/reports/tree-migration-preview.json
node asset_catalog/catalog.mjs migrate-tree-review --revision tree_review_20261122 --apply --out asset_catalog/reports/tree-migration-applied.json
node asset_catalog/catalog.mjs audit-tree
node asset_catalog/catalog.mjs render-site
```
