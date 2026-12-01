# 日常维护与交付

## B 线开发集评估

在仓库根目录用 Node.js 24+ 运行。手上没有 A 样本时，用 Git 和内置 C492 合成夹具生成两个版本的 v1 交换包，走与外部包相同的入口。全程在本机运行 Mock 单角色和双角色审核，无需模型凭证。

```sh
node b-independent-evaluation/pipeline/run-evaluation.mjs demo
```

默认将每次运行的输出集中在 `b-independent-evaluation/output/`。演练会在其中写入合成样本、报告与独立 SQLite 账本。控制台输出首版和修订版的结果目录。默认每版 10 个案例，首版报告交付 Q 映射冲突和疑似漏去重，修订版清除这两个诊断。缺少来源的款式仍可进入待定抽样层。

收到 A 的包后，把下面的路径换成包含 `manifest.json` 的冻结目录。审核输出目录由 B 单独管理。默认固定种子为 `b-development-v1`，每类任务最多抽 20 个案例。

```sh
node b-independent-evaluation/pipeline/run-evaluation.mjs run --bundle <A的冻结包目录>
```

- **输入。** v1 包含清单、对象记录、证据引用、绑定的快照及适用的正文和审核回执。接收器校验文件字节、对象引用、版本、来源及 SHA-256。以 `source_snapshot_path` 指定快照，或在 `source/` 下提供摘要唯一匹配的文件。支持 `synthetic`、`historical`、`production` 来源；外部证据只有 URI 时标为待核查。拒收原因写入 `rejections/`。
- **抽样与盲标。** 可传 `--seed <种子> --per-task <正整数>`。在目录分类、范围、Q 映射、款式去重、Spec 质量五类任务内按层抽样，优先覆盖不同实体或来源组。`sampling.json` 保存候选数、抽中数和名单摘要。`blind/cards.jsonl` 与各自的 `labeler_1.jsonl`、`labeler_2.jsonl` 可分别交给标注员；`adjudicator.jsonl` 供分歧裁决。
- **诊断与回传。** `report.json` 汇总结构诊断、角色调用、任务覆盖和指标分母。Mock 对业务判断保留待定，结构检查发现的问题单列为建议；无人工参考时一致率为 `null`。`feedback.jsonl` 是给 A 的反馈，包含原 run、记录 ID、版本绑定和问题代码。`case-map.jsonl` 保留全部案例到生产记录的映射。
- **重放与复评。** 同包、同抽样参数和同一评估器会核对已写产物的摘要，取回原运行结果。一个生产 run ID 在同一工作目录绑定一个包。A 修订后使用新 run ID，B 再次执行 `run`。A 可用 `node tools/orchestration/production-pilot.mjs locate <原包目录> <feedback.jsonl> <feedback_id>` 定位原稿。
- **独立参考。** `private/` 内有模型审核账本、空的独立参考账本、输入证据和两种模式的预测。保管人拿到授权真实开发数据后，复制参考库到独立的可写目录，按下节 P2 流程盲标和裁决。评分时使用 `private/bundles.json`、`private/predictions-single.json` 或 `private/predictions-dual.json` 以及实际获批的政策账本。保留原运行回执和产物供重放。

Spec 质量审核会把[五份合格写作示例](../../b-independent-evaluation/references/bulk-asset-spec-requirements.md#具体示例)随模型请求传入，报告记录参考材料摘要。示例用于比较整机描述、交互和物理约束，个案证据与独立人工参考各自管理。汉堡把承托约束写在「交互」中，生产格式检查仍会提示缺少章节。四项原始元数据齐全的旧稿可直接用于质量比较，去重标签按下节单独处理。

### 人工查看与验收

负责人打开输出目录的 `human-review.html` 查看最近一次成功运行的结果。报告列出抽样分母、结构反馈及对应的正文和证据。抽查应包含收到反馈与没有反馈的款式，分别记录正确提示、误报和漏报。参加独立标注时只打开分配给自己的 `blind/blind-review.html` 与空表；看过诊断的案例另记曝光。两张页面均可离线打开。

当前批次入口使用 Mock。五份 Spec 用于示范写作标准。正式衡量审核质量时，先冻结真实开发样本、适用规则和验收门槛，两人独立标注，分歧再裁决；证据须有核验记录。对同一版本的真实模型预测和有效人工参考按任务计分，同时报告标注数、可评分数、弃权、误报和漏报。新增证据时需重新冻结输入，参考与预测指向同一版本。人工参考和评分命令见下节 P2 流程。

### B 线按同一交付 Q 筛选疑似重复款

目录重叠由 A 的目录审查处理。B 从冻结包内每款最高版本的 Spec 读取可选的单行 `tag`。以下示例使用合成搅拌机的核准交付 Q。

```yaml
qcode: Q501862
tag: Q501862-RED-OPENABLE-HINGED_LID
```

标签以 Q 编号开头，使用连字符分隔特征，同一特征内用下划线，如 `HINGED_LID`。B 核对标签、正文和交付映射的 Q，统一特征大小写、顺序和重复项。比较时忽略[解析器词表](../../b-independent-evaluation/pipeline/dedup-tag.mjs)中的颜色、开关状态及占位符。上例和蓝色同机构款会进入 `Q501862-HINGED_LID-OPENABLE` 组。只有颜色或占位符时不会建立标签组。未提供 tag 的旧稿继续参与原有身份、产品族、来源和正文线索的检查；格式错误或 Q 冲突进入草稿诊断。

`dedup-tag-groups.json` 列出本包内命中同一标签且尚有不同主款的完整候选组，包含各款的原始 tag、Spec 版本与 SHA-256。评估器从候选对中抽样，在 `feedback.jsonl` 以 `possible_duplicate_tag` 提示人工比较实物来源、机构和尺寸。归并决定由生产流程登记。运行以下命令可复现首版命中、登记归并后复评清除的过程。

```sh
node b-independent-evaluation/pipeline/run-evaluation.mjs demo-tags
```

## P2 政策定标与独立评估

长期阶段设计见 [Master Proposal v3](../archive/MASTER_PROPOSAL.md)，近期任务见[当前状态](../../docs/STATUS.md)，政策状态见 [定标矩阵](../policies/POLICY_STATUS_MATRIX.md) 和 [Active Policy Manifest](../policies/ACTIVE_POLICY_MANIFEST.json)。P1 命令继续用于历史重放；P2 只接受完整版本绑定。以下命令从仓库根目录运行。

```powershell
node tools/evaluation/audit-p2.mjs policy
node tools/evaluation/audit-p2.mjs partition <P1源账本> <新开发账本> development review
node tools/evaluation/review-workbench.mjs --ledger <新开发账本> --port 8787
node tools/evaluation/audit-p2.mjs run <开发账本> <case_id> <证据JSON数组> <配置JSON>
node tools/evaluation/audit-p2.mjs partition <P1源账本> <新独立参考账本> development reference
node tools/evaluation/audit-p2.mjs partition <P1源账本> <保管人账本> holdout reference
node tools/evaluation/audit-p2.mjs contamination <开发账本> <保管人账本> <保管人报告路径>
```

工作台的「负责人政策卡」支持草稿与提交。服务端配置 `REVIEW_POLICY_OWNER_KEY` 才能凭同一密钥批准提交的选项。运行账本不能充当独立参考账本。保管人应给参考库和保留库设置独立的文件权限，并避免与开发库一起分发。P1 混合账本的旧访问需要显式 `--legacy-holdout true`，仅供历史追溯。

独立验证员使用 `reference-card <账本> <partition> <配置JSON> <case_id> <证据JSON数组>`。保管人配置含 reviewer、role（labeler 或 adjudicator）和 access_token，并将同一凭据放入 `P2_REFERENCE_TOKEN` 环境变量。配置和结果都应保存在受控路径；审核者声明是否见过模型判断。用 `reference-submit` 加上同样参数和末尾的参考 JSON 路径提交，JSON 包含 case_id、绑定 binding、exposure 和结构化 answer。两位独立标签一致或有明确裁决，且可匹配批准规则后才计 Gold。

Runner 配置包含 run_id、mode（single、dual、triple）、models（reviewer 必填，skeptic/challenge/arbiter 可覆盖）、prompt_version、parameters 和 provider_id。Mock 用 `provider_id: "mock"`，不联系网络。真实调用另外需要批准的兼容端点 endpoint、`P2_PROVIDER_KEY`、`P2_ENABLE_LIVE=yes` 和明确预算。现场从保管人处获取原始 P1 账本时用只读连接。

`evaluate <参考账本> development <案例证据数组JSON> <预测数组JSON> <政策审批账本>` 从参考账本获取有效标签，不接受预测文件自带的 Gold。证据数组每项含 case_id、evidence，可附 valid_targets、verified_q_relations 或 spec_errors 注入评估约束。P2 评估只开放开发分区。无有效 Gold 时参考一致、正确弃权及严重错误率不可计算。

以下命令按 Node 24 在仓库根目录执行。生产试跑前在隔离目录初始化 SQLite，使用授权历史数据时将其恢复为独立副本。完整历史迁移和运行记录见 [WORKLOG.md](../../docs/archive/worklog.md)。

## 审查录入

在审查清单里确定变更后，用 UTF-8 JSON 数组提交决定。每条记录都有 `subject`、`id`、`decision`（`approved`、`rejected`、`needs_changes`）和 `reason`。命令在一个事务内处理整个数组，记录操作者、时间、规则版本和原始决定。可将依赖决定排在同一批次前部。

```powershell
$run = Join-Path ([IO.Path]::GetTempPath()) ('usd-catalog-' + [guid]::NewGuid())
$db = Join-Path $run 'catalog.sqlite'
$reports = Join-Path $run 'reports'
$reviews = Join-Path $run 'reviews'
node tools/catalog.mjs init-db --db $db
node tools/catalog.mjs review-import --db $db --input reviewed.json --reviewer reviewer_id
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
node tools/catalog.mjs q-lookup --cache (Join-Path $run 'wikidata-cache') --qcodes Q104555,Q1257896
```

## 候选与小批试产

候选文件为 JSON 数组，每条包含稳定的英文 `id`、`title`、批准的 `category`、内部实物 `identity`、相对既有款式的 `differentiator`，以及 `features` 中的 `shape`、`structure`、`dimensions`、`material_function`、`interaction` 中至少一项。`evidence` 条目提供 `url`、`locator` 和可选 `model`。内部部件录入 `components`，每项给出 `name`、`detachable` 和 `independent_rigid_body`。

`traits` 使用 `boundary: "standalone"`、`independentUse: true`、`usage: "daily"`、`interaction: "rigid"`。确认材质属于 `rigid` 或 `rigid_minor_soft` 后填写 `material`。食品例外用 `exception: "food"`、`living: "none"`，室内盆栽用 `exception: "indoor_potted_plant"`、`living: "indoor_potted_plant"`。其他候选使用 `exception: "none"`、`living: "none"`。

```powershell
node tools/catalog.mjs stage-candidates --db $db --batch pilot_01 --input candidates.json
node tools/catalog.mjs validate --db $db --out $reports --reviews $reviews
node tools/catalog.mjs review-import --db $db --input candidate_review.json --reviewer reviewer_id
node tools/catalog.mjs add-spec --db $db --id reviewed_asset_id --input draft.md
```

规格草稿按[原有四字段模板](../../tools/templates/spec_template.md)编写。每类先调查 5–10 个候选，优先覆盖多来源。给 `pilot-sample --input` 的 JSON 数组记录 `batch`、`category_id`、`source_scope`、`search_minutes` 与 `raw`，每个原始候选含 `id`、`source` 及可选 `exclusion`。实际记录落库，并报告样本的有效、规格和验收数。

生产生成器要求整体字段 overall 含 dimensions 和 datum。components 只列主要部件，每件填 id、name、shape、dimensions、placement、connection、motion。材质、颜色、纹理和表面处理可按建模价值补充。每项保留 value 和指向已登记证据的 source_ids。没有精确尺寸时，dimensions 写毫米区间，并用 estimate 写估算依据。非关键细节可以省略或写入 notes。只有阻碍主要结构或交互的缺证写入 unknowns，此时可用 --draft 生成待补证稿。

交付正文按需求示例，标题下一段连贯描述用途、整体尺寸、外形、材质和主要部件，随后保留「交互」和「关键约束」。单体物品无需拆分时，components 显式填空数组。复杂物品仍可在生成输入和审阅证据中逐件记录，建模取舍与估算依据归入关键约束。 可在输入中用 overview 提供已整理的描述段落，含 text 与证据 source_ids，整机与主要部件输入仍用于检查覆盖。

```powershell
node tools/catalog.mjs pilot-sample --db $db --out (Join-Path $reports 'pilot.md') --seed 20261122 --input pilot_observations.json
node tools/catalog.mjs review-import --db $db --input spec_review.json --reviewer reviewer_id
node tools/catalog.mjs validate --db $db --out $reports --reviews $reviews --strict
node tools/catalog.mjs render-site --db $db --out (Join-Path $run 'site')
node tools/catalog.mjs publish --db $db --dry-run --report (Join-Path $reports 'publish-dry-run.json')
# 获正式发布授权后执行
node tools/catalog.mjs publish --db $db --out (Join-Path $run 'pilot_01') --expect-manifest (Join-Path $reports 'publish-dry-run.json')
```

`validate` 允许登记后尚未编写规格的候选，`--strict` 将已批准候选的发布前阻断项报告为失败。发布到新的版本目录，已发布目录可用同一命令复核清单和哈希。新版本或撤销审批使当前计数回退，历史发布保留以供追溯。实际发布可指定已核对的预演 JSON，清单中的任何对象、Q、版本、正文哈希、审核编号或来源编号不一致时，须重新预演并核对授权范围。

## 原厂资料生产批次

用 Node 24 运行 [production-batch.mjs](../../tools/discovery/category-batch.mjs)。输入为授权的只读 SQLite 和已批准的物品类型。目录种子可以选择原厂目录里的商品路径与变体，也可以给商品路径关键词和采集上限。C498 的 [验收种子](../../data/reviews/c498-source-batch.json)使用 Fellow、Bonavita 的公开水壶目录。

```powershell
node tools/discovery/category-batch.mjs --source-db <授权快照.sqlite> --config data/reviews/c498-source-batch.json --run-dir <独立运行目录> --max-items 4
node tools/discovery/category-batch.mjs --source-db <同一快照.sqlite> --config data/reviews/c498-source-batch.json --run-dir <同一运行目录> --review <审核意见.json>
```

续跑复用隔离库、网页缓存和 SQLite 账本。`--max-items` 限制本次处理条数。`--replay-cache <旧运行目录>` 在新目录用已保存且校验过摘要的网页重跑。已经记账的意见绑定摘要，修订已裁决的意见时开新运行目录。项目目录规则、运行代码和源快照摘要也与运行绑定。

先读 `reconciliation.json` 的商品与目录链接和 `history.json` 的既有款式，Agent 逐条给出处、证据与结论。`--review` 传 JSON 数组，每项填 `url`、`model`、`outcome`、`reason` 和 `sources`。每条来源填 `id`、`url`、`locator` 和 `claim`。`outcome` 采用 `new`、`same`、`excluded` 或 `pending`。`same` 填 `same_as`，指向历史对象或本批主候选。`new` 补 `id`、`identity`、`traits`、`features` 以及 [Spec 生成器](../../tools/generation/generate-spec.mjs)的 `spec` 输入，其中来源编号与定位需和审核回执相符。

程序在副本中执行候选范围门槛、身份冲突检查、登记和 B-1 草稿检查。逐条对账表列出来源、去向、缺证和草稿的审阅页。语义意见由 Agent 提供，仍需沿用候选、来源、当前 Spec 版本与哈希的正式审批。

### 按目录运行生产链路

在 Windows 双击仓库根目录的 [Run-Production.cmd](../../Run-Production.cmd)，输入目录 ID 或库中的完整名称。开发者也可以调用 `node tools/orchestration/category-e2e.mjs C498`。本地忽略目录 `data/backups/production-profiles.json` 记录源库、各目录的原厂发现来源、可核查的声明和复审配置。

一次运行依次发现型号、核对原厂证据、对照历史款和同系列、生成 Spec、补查未决项，并将 B-1 验收结果写入隔离 SQLite。未达到门槛的条目保留在批次 SQLite。可验收的正文需要绑定四项语义审核和当前正文哈希，再通过候选审核、`add-spec`、版本审核和严格校验。运行末尾生成发布预演。相同输入自动恢复同一批次；`--stop-after discovery` 用于验收断点，`--replay-cache` 用于已留存官网资料的重放。首次启用另一个目录时需登记原厂资料入口和审核方式。正式库写入沿用已有授权与审批。

没有预置声明的新型号仍会进入补证。程序把抓取摘要、可定位的摘录、同类历史对象和缺口生成待审材料，并保存到批次 SQLite。后续模型按任务 ID、材料摘要与证据编号引用。

Spec 复审消费者使用 `production-spec-review.mjs`。传入 `--queue`、`--source-db`、`--out`，选择真实 `--live` 或隔离 `--fixture`。真实模式需本批预算授权。提供 `--supplements` 时，可按可信域、原文和定位补证，成功后自动重审该款。用同一输出目录续跑，按数据库、正文、证据、政策及角色复用已落账意见。模拟结论只验证技术流程。真实双角色通过后输出待提交 B-1 的意见，正式写库按已有审批入口。

### 一键续跑与补证

Windows 直接双击仓库根目录的 [Resume-Production.cmd](../../Resume-Production.cmd)。本地记住当前批次配置，打开已有的复审页。

生产开发者首次用 `node tools/evidence/research-identity.mjs --setup <本地配置.json>` 登记新批次。配置指向原批次的 `parent` 和独立输出 `output`，并列出 `hosts`、`pages_per_item` 及需要核查的 `jobs`。任务可指定型号页、历史对象 ID、原厂资料地址和检索词。程序按条限量读取官网，跟进官网手册和零件链接，保存来源原字节与摘要。用完本次额度后保留未决条目，重启复用已落盘的进度。缺文本提取器时，PDF 只封存原件并记录限制。

模型复审使用现有 Vertex 客户端，须在本地批次配置中显式设置项目和请求上限，并设置经授权的环境变量。程序核对两角色引用的事实和对象。两方都建议归并至同一历史对象时，另起隔离子批次写入归并意见。无法证明同款、遇到意见分歧或超出本批预算时，条目保留待核。实际生产候选审批和正式交付继续走 B-1。

## 在隔离 SQLite 中复审目录

目录、资产和 Spec 的真实多 Agent 审核统一通过 Google Vertex AI API 执行。各审核角色由流水线发起独立 API 请求，记录模型版本、请求数和用量。Codex 负责开发、启动和排查流水线，不能代跑模型审核角色。Vertex 不可用或授权预算不足时保留待审。离线模拟只用于工程校验。

`node tools/discovery/directory-pipeline.mjs --db <封存的SQLite> --out <新目录> --research <来源配置.json> --reviews <审批目录>`

来源配置登记可信官网域名、起始目录或产品地址、检索关键词和已有初审队列。程序先审计整树，再沿原厂页面链接补证，生成 B-1 可追溯的隔离副本和决策清单。结构变动、历史分歧、政策疑问、缺少实物证据或没有已核证决定的项目保留待审。已核证的原位类型批准仍经现有审核入口写入副本。运行可将真实资料送给复审程序做离线联调，真实模式沿用原入口的授权和限额。输出 `receipt.json` 列出未处理项目。正式库使用原审批流程。

自动搜证使用 `--discover-live`。研究配置填 `hosts`、历史队列及 `search` 的项目、模型和请求上限，可选 `search.ids` 指定待审节点。自动任务从 SQLite 取名称、父类、别名和重叠线索，依据 Google 搜索引用发现网址。候选链接仍按可信域检查并打开官网原文。每批输出 `search-receipts.json`，分开记录搜索查询和模型用量。工程验收可使用 `--search-fixture` 回放搜索回执。

## 扩展目录审查批次

每批计划在 `data/reviews` 保存一个 JSON，在 `data/migrations` 保存同名 SQL。以现有 [迁移计划](../../data/reviews/tree_review_20261122.json) 为例，`changes` 写稳定 ID、预期的 `oldParent`、要调整的名称、父级、类型或映射目标，以及已确认的理由。不同批次使用各自的 `revision`。需要使用新版证据表时，通过计划里的 `inputs.families`、`inputs.proposals`、`inputs.overlaps` 指向本批次使用的 TSV 文件。

没有 `--apply` 时命令只读检查并输出前后差异。审批后加 `--apply` 提交。建议在正式提交前用 `--db` 指向备份副本演练。已应用的批次由输入哈希锁定，后续调整采用新批次。分类结构、Q 候选和交付审核分别记录。

```powershell
node tools/catalog.mjs migrate-tree-review --db $db --revision tree_review_20261122 --out (Join-Path $reports 'tree-migration-preview.json')
node tools/catalog.mjs migrate-tree-review --db $db --revision tree_review_20261122 --apply --out (Join-Path $reports 'tree-migration-applied.json')
node tools/catalog.mjs audit-tree --db $db --out (Join-Path $reports 'tree-audit')
node tools/catalog.mjs render-site --db $db --out (Join-Path $run 'site')
```
