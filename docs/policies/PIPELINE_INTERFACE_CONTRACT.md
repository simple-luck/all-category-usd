# 生产与独立评估交换协议

## 可直接复用的现有接口

生产身份沿用 `category_nodes.id`、`assets.id`。Q 是业务分类映射，保留原始、参考、候选、正式交付等来源。Spec 键沿用 `asset_id@version`，原始 Markdown 字节的 SHA-256 用来核对内容。发生归并或改名时保留旧 ID 与 canonical ID 的映射。生产当前回执 `publish` 已输出可发布规格及哈希，浏览快照覆盖历史存量。正式清单对目前 0 发布的主库无法供 B 抽满历史样本。可用 P0 快照与 `audit-baseline.mjs:contextBuilder` 投影所需字段。存在集合与哈希要绑定到同一快照。 [生产 Schema](../../data/migrations/001.sql) · [发布代码](../../tools/shared/delivery.mjs#L160) · [上下文投影](../../tools/shared/audit-baseline.mjs#L109)

`freezeCase` 已有 `case_id`、`task_type`、`split`、`snapshot_hash`、`policy_version`、`policy_hash`、`evidence_hash`、`spec_sha256`、`case_hash`。继续使用 `requireBinding` 比较全部字段。旧 P1 无绑定意见只供回放。P2 的证据和卡片散列使用对象键递归排序的 JSON SHA-256，数组保持原序。Markdown 按原字节散列，换行或编码变更会改变结果。现有上下文附 `retrieved_at`，重放保留原投影字节或原冻结时间，实时重采集产生新绑定。 [冻结实现](../../tools/shared/audit-contract.mjs) · [P2 入口](../../tools/evaluation/audit-p2.mjs)

## 最小新增协议设计 v1

在独立工作目录用 UTF-8 JSON manifest + JSONL 对象与反馈，可引用经授权的 SQLite 或 Markdown 附件。下表定义设计及兼容边界。生产发布回执和评估绑定均有现有入口；完整包实现与双方联调以[当前状态](../../docs/STATUS.md)为准。

| 文件或记录 | 必填字段及语义 | 所有权 |
| --- | --- | --- |
| `manifest.json` | `schema_version`（交换包初版 `1`）、`db_schema_revision`（已应用迁移 ID 和摘要）、`production_run_id`（唯一、不可重用）、`production_version`、`created_at`（UTC）、`git_commit`（完整 ID）、`working_tree_dirty`、`source_snapshot_sha256`、`policy_version`、`policy_hash`、`production_gate_version`、`files`（相对路径、字节数、SHA-256）、`origin`（历史、生产、合成）、`generation`（人工或工具，以及模型、参数和提示版本或明确人工） | A；复用已归档输入禁写。含未提交改动的探索包记录受控补丁摘要，只在开发集使用 |
| `records.jsonl` | `record_id`（`category:<id>`、`asset:<id>` 或 `spec:<asset_id>@<version>`）、`category_id`、`asset_id`、`spec_version`、`spec_sha256`（不适用字段为 null）、`status`、`human_confirmation`、`origin`、`evidence_refs`、`review_refs`，以及适用的 Q 关系、重定向和正文路径 | A；每个 run 内唯一，以 run + record_id 定位。待审批、人工已确认、拒绝、合成单列 |
| `evidence.jsonl` 和审核引用 | `id`、来源类型、定位、获取时间、内容哈希、来源 URI 或受控对象引用；支撑哪条声明及确认状态另记。`review_refs` 指向可追溯操作者、时间、决定、理由、适用政策和对象版本 | A 发布生产证据和历史决定。B 若独立核对或补证，单独存其来源与事实判断 |
| 案例映射、预测、`feedback.jsonl` | 保留 P2 `binding`，另绑定 `production_run_id`、`record_ids`（去重至少左右两项）、`evaluation_run_id`、`eval_git_commit`、模型 ID、Provider、参数、提示摘要、证据和错误代码、影响级别、可复现步骤、状态；原始预测限授权范围 | B；反馈去标注正文、参考答案与保留集身份。A 只在生产决策中引用反馈 ID |
| 评估清单和指标 | 冻结抽样种子、分层、去重簇和列表哈希；标注集版本、规则批准快照、输入包/评估器/预测摘要，指标含分子、分母、null、覆盖率、排除原因；按任务和角色列示 | B；独立参考及冻结测试明细由保管人独立管理 |

输入校验先检查版本、必填、完整文件散列和 ID 唯一性，再校验所有 B 侧记录与 A 的版本匹配。未知主版本、找不到记录、哈希不符或混入保留卡时拒绝整次读入并保留失败报告。新增可选字段兼容，破坏性变更加主版本并用旧包回归。相同 run 和摘要可重放；相同 ID 不同内容拒绝。写入临时目录后原子发布，最终路径只读。预测按角色一份，同一个 `evaluateP2` 输入禁止重复 case_id。原始模型响应存在非确定性，精确重放用已归档响应，复调用单独记新 run。真实运行复现需已提交代码、运行时、锁文件、原证据和完整配置，凭证只引用外部授权位置。

## SQLite 权限与迁移

- A 独占运行写入库和输出目录。B 文件级只读挂载离线快照，写自己的 development review 账本。人工参考使用独立 development reference 库。保管人独占 holdout reference 和冻结历史记录。已知 `catalog.mjs:validate` 会写 run log、报告和重复清单；使用 `--db`、`--out`、`--reviews`。工作台总是可写打开 `--ledger`，P0 快照只读。禁止拿正式库做开发。
- SQLite 写库活跃时用 SQLite backup 获取一致快照，勿直接拷贝主文件后忽略 WAL。版本化快照独立于 Git 分发，记 SHA-256、ACL、来源和配套资料。双方本地路径均可位于 Git 目录外，避免当前 ignore 只覆盖指定路径的风险。Runner 用每 run 独立账本或单写者，当前没有多进程互斥保证。
- Schema 变更由首责提交新迁移，共同验证旧快照、空库、失败恢复和必要的重放路径。对已应用且按哈希锁定的生产批次追加新 revision。升级运行副本后快照发布版本和摘要更新，B 继续保留旧版兼容测试。共享迁移 SQL、合成 fixture 和清单，不合并二进制账本。
- P1 的开发及测试在历史账本同存；只由保管人运行分区并分发 70 张开发卡副本。角色和分区校验只是应用层保护，部署需不同目录 ACL。当前 P2 CLI 从本地配置取得 reviewer、role 并比较环境共享 token，只有保管人可建立该配置并绑定真实审核身份。正式多人使用需逐人授权与裁决角色分离，应用端的角色声明本身无法证明身份或盲态。公开可重现合成样本需显式 synthetic，且不得进入生产或真实 Gold 统计。

## 独立性与报告口径

P1 导入意见、P3 建议、生产历史审查、合成标签和未标注样本，各使用自己的来源与状态。只将通过盲态独立双标或裁决、绑定同一输入、事实证据可核验且命中正式政策适用域的记录纳入 Gold。标注员先看到对象和原始可复核证据，隐藏生产判定、模型回答和另一标注员结论。生产规则只用于候选分层和自动检查。保留集应按产品族、同资产、成对去重 subject、同 Spec 哈希、共享或高度相似来源分组后再隔离；人工复核模糊重复和历史曝光。开发集调参，冻结测试只由保管人在授权的独立流程执行，回传聚合结果，扣除曝光案例再另建版本。P2 暂只开放开发集评估，正式冻结评分入口需单独实现。

无参考时可测结构合规、覆盖、成功率、证据存在或独立核对结果、跨角色分歧、延迟和 token。决策正确率、正确弃权、严重误判及策略效果需有效参考，分母 0 输出 null。用同一冻结案例、证据、规则与评估器评测各策略，按任务报告覆盖、分歧、每例成本、严重错误及配对差异，遇到小层样本明确样本量。 [历史人工审核计划](../archive/P1.3_GOLD_REVIEW_PLAN.md) · [验收结果](../archive/PARALLEL_READINESS_REPORT.md)
