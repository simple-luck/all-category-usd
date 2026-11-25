# SQLite 分类与 Spec 的多 Agent 逐条审核系统：Codex 实施规范 v1

> 多 Agent 审核的原始设计记录。实际命令和版本约束见[操作手册](../asset_catalog/docs/WORKFLOW.md)及[接口协议](../asset_catalog/docs/PIPELINE_INTERFACE_CONTRACT.md)。

## 0. 目标、事实、边界
目标：在不丢失已有 1,909 分类节点、135 物品记录、119 原始 Spec 的前提下，实现可重放、证据驱动、逐条审查的分类、范围、Q、重复、Spec 质量流水线。目标是逼近审慎人工审核过程，而不是把 LLM 的共识当事实。自动通过只针对明确低风险且所有强约束通过的记录；高风险交人仲裁。

当前已知：已迁至 SQLite（由当前 Codex 状态截图报告）；**没有得到真实 SQLite 文件或现有 schema**，必须先 introspect，不得假设表名和迁移状态。原始 HTML 的 script#catalog-data 含 1,909 分类和 135 items；原始需求以 bulk-asset-spec-requirements(1)(3).md 为准。

所有 Agent 决策是 `proposal` / `machine_reviewed`，不得在没有明确配置和批准规则下自动覆盖人工已批准值。自动批准的记录也必须保留完整证据、审查版本、可撤销路径与抽检机制。不能联网时停止 Q 的事实性确认，使用 cached verified evidence 或标 pending。不得编造商品、Q、URL、尺寸和真实款式。

## 1. 审核任务类型及优先顺序
1. `CATEGORY_SEMANTICS`: 节点是否对应可独立建模的物品类型；分类名是否合理；真实父子；类别 vs 款式属性；别名是否同义；父子边界交叉。
2. `SCOPE_BOUNDARY`: 日常物品、刚体主体、轻微柔性、食品/盆栽例外、单独建模价值、附件与套装、日常 vs 专业。
3. `QCODE_VALIDITY`: 被审核目标与 Wikidata Q 的标签、描述、上位层级、是否歧义，以及原稿 Q 与新 Q 冲突。
4. `ASSET_DEDUP_VARIANT`: 跨类别、跨款式、跨批次的同物品、品牌、换色、状态、结构差异的判断。
5. `SPEC_QA`: 当前 Spec hash 对应的 YAML、形态尺寸、机构交互、关键约束、可做性、品牌与真实依据。
以上彼此有依赖：CATEGORY 和 SCOPE 稳定后才能核准生产 Q；ASSET 去重依赖主类别但检索覆盖全库；SPEC 验收必须依赖前述均已通过且当前版本不变。

## 2. Multi-Agent 职责（角色分离，而非盲目投票）
- `ReviewOrchestrator`：枚举 SQLite 全量 ID，任务图、缓存、重试、暂停/恢复、失败隔离、状态机、快照。不可做语义决定。
- `ContextBuilder`：对每条记录组装完整证据包：节点、祖先、直接子节点、邻居、全部关联资产、现有 Spec、曾用 Q、已批准规则、可能重复项、相关检索证据。必须标注来源与 `retrieved_at`。不可补造缺失数据。
- `PolicyJudge`：只按需求判定日常/刚体/独立建模/例外/套装等；逐规则给 pass/fail/unknown + 证据，不做 Q 事实确认。
- `TaxonomyJudge`：归类、合并、提升、转 subtype、move、keep、exclude 的建议，检查父子关系和与全局同类的交叉重叠；不能仅因共享 Q 合并。
- `OntologyVerifier`：调用真实 Wikidata API/SPARQL 或合规缓存；核对标签、描述、别名、P31/P279 等实体语义，记录 Q/URL/证据时间、语言歧义；不凭模型记忆生成或批准编号。可发现候选，不保证必须有 exact Q。
- `IdentityJudge`：跨类检索候选，比较物理实体类型、形状/结构/尺寸区间/交互功能、实物来源。对每一个 suspicious pair 输出 same / variant / different / uncertain；不以文字相似度直接合并。
- `SpecJudge`：分析当前哈希版本，机械检查 + 物理建模可行性、内部矛盾、完整性、描述是否隐含非刚体效果或虚假物理功能。只生成可定位问题，不自动改原稿。
- `Skeptic`：独立读取证据包但不看初审结论，给出反对论点、最强相反分类、证据不足处和反例；不追求唱反调。
- `Arbiter`：基于两个独立结论和 Skeptic 的反证决定：机械通过、补证重审、驳回、派人工。不可裁定缺证 Q 为 verified。
- `QualityAuditor`：校准、随机抽样、错误类型分析、跨批次规则一致性检查、全局不变式、回滚验证。

## 3. 单条记录的证据包
每条 `review_case` 必须有独立的 `case_id`,`subject_type`,`subject_id`,`db_snapshot_hash`,`rule_version`,`task_type`,`context_json`,`candidate_actions`,`evidence_ids`,`affected_ids`,`spec_sha256_if_any`。
Context 至少包含：原始和标准化中文名、英文名/alias、祖先路径、子节点概要、同级相似节点、相关 asset IDs 和 Spec hash、所有原始 Q 字段及来源、现有人工决策及其锁、交叉搜索候选。每个外部事实标 `source_url`, `retrieved_at`, `snippet_or_claim`, `entity_id`。缺失 = unknown，不得转换为 false 或 true。
对父节点产生两层审核：本节点判断 + 子树覆盖/交叉检查；不得因遍历顺序抢先修改父节点，导致后续审核使用不稳定的树。

## 4. 审核状态机
`queued -> context_ready -> independent_reviewed -> contested | consistent -> evidence_verified -> machine_passed | needs_changes | human_required -> human_approved | human_rejected -> applied -> regression_validated`
`blocked` 和 `failed` 可从任何非终态进入并保存原因。`machine_passed` 不等于 `human_approved`，更不等于 Spec `accepted`。已应用决定必须保留 `apply_event` 和可回滚快照。

## 5. 具体执行顺序
### Phase A：保护与校准
1. 对现有 SQLite 使用 PRAGMA table_info/schema_version 自省，创建只读快照/备份、文件 hash 和行数对账；不能破坏现有结构。
2. 建立 policy rules 文件：范围、刚体例外、部件、类别 vs 款式、主类唯一、重复、Q 分离、Spec 验收；与已有 30 项问题逐一关联。提供规则编号。
3. 选 60–100 条覆盖高风险的校准案例，至少包括笔、椅子、杯盖/笔盖、食品及容器、软性产品、工业设施、套装、Q 冲突及相似 Spec；人工给黄金标准。此数量为推荐值，不是统计保证。
4. Agent 两轮独立审核并记录分歧，比较人工金标准。未校准前全部只输出建议，禁止自动应用。

### Phase B：逐条分类、范围、Q 审核
5. 每个 category ID 恰好创建一次 `CATEGORY_SEMANTICS` case，group 和 leaf 均不漏。对于拟合并/拆分的节点创建新的 proposal，不删除旧行。
6. `ContextBuilder` 读取完整子树和资产关联；`TaxonomyJudge` 和 `PolicyJudge` 在独立上下文下分别输出结构化结论；`Skeptic` 找反例；`Arbiter` 处理分歧。
7. 对受影响的 asset 建立影响清单：不会产生 orphan category、重复计数、Q 继承问题。复杂变更（多资产合并、移动已有 Spec 的父类）默认人工审查。
8. 对每个最终候选 object_type 运行 Q 核验。外部 Q 数据必须是联网实时查询或有时间戳的原始缓存。已有 exact Q 仅算候选，未核验不能自动批准；broader/related 不冒充 exact。Q 只用于交付映射，不直接定义目录层级。

### Phase C：资产去重与 Spec
9. 对每个 asset ID 建 `SCOPE_BOUNDARY`、`ASSET_DEDUP_VARIANT` case；去重候选召回用名称/同义词/标签/结构特征/embedding，必须支持跨主类；高召回的候选检索 ≠ 自动去重。
10. 每对疑似重复项给相同物理产品/不同款式/不同类别/证据不足的结构化判定，写出可建模差异、是否只有颜色/品牌/状态差异。对可能的重复组采用图聚类，仅人工或高置信判定边纳入归并；防止因非传递相似关系将整组误合并。
11. 119 份旧 Spec + 所有后续版本逐份 QA；先确定 YAML 和标题存在，再检查尺寸、外形、活动部件、物理交互、关键约束。旧版的合格不继承到新 hash。
12. 发布仅允许 `current_hash=approved_hash`、主分类/范围/Q/去重/Spec 所有 gate 通过、无未关闭 blocker 的 canonical asset。

### Phase D：大批次运行与持续审计
13. 每批 25–100 case，SQLite 作业状态事务保存，支持 --resume。先只跑 dry-run，最终更新必须有事务、版本前置条件和人工审核锁。
14. 每批输出审查通过/需人工/补证/失败/冲突统计，以及 10–20 条可追溯范例。每个高置信自动通过子集也随机抽检；一旦关键错误出现，暂停同规则批次，回滚相关 auto approvals 并重新校准。
15. 完成后重跑全量一致性检查：所有原始 ID 可追溯、资产关联不丢失、分类无循环、Q 没有未经验证的新值、canonical 去重指针有效、Spec 数与发布数对账。

## 6. 审核结论 JSON 输出契约
```
{
  "case_id": "category:C021:taxonomy:v1",
  "agent": "TaxonomyJudge",
  "rule_version": "v1",
  "decision": "promote_to_object_type",
  "proposed_target_id": "C021",
  "proposed_parent_id": "C001",
  "scope": "in_scope",
  "confidence": 0.91,
  "rule_checks": [
    {"rule_id":"TAX-01","result":"pass","evidence_ids":["db:category:C021"]}
  ],
  "evidence_ids": ["db:category:C021"],
  "counterexamples": [],
  "affected_category_ids": ["C021"],
  "affected_asset_ids": [],
  "unresolved_questions": [],
  "requires_human": false,
  "rationale": "这是展示格式样例，不代表 C021 已自动获准提升。"
}
```
JSON Schema/Pydantic 严格验证枚举、外键、证据引用是否真实存在。`confidence` 只是模型自评，不是统计概率；不允许单凭阈值自动批准。日志保留 prompt hash、model/provider、temperature、输入摘要、输出、工具调用与花费。

## 7. 自动通过门槛与人工审查
机械安全规则全部成立且独立审查一致，反证未揭示实质争议，证据足够、无依赖/关联变更冲突，并且案例类型属于**校准过的低风险白名单**，才允许 `machine_passed` 后按配置自动 `applied`。其余：涉及范围边界（柔性主体/附件/套装/食品包装/工业设施）、类别跨谱系合并、Q 事实不确定、已有 Spec 更换 Q、已有资产的大规模移动、模型分歧、检索证据不足、重复合并、Spec 刚体能力可疑等一律 human_required 或 needs_evidence。

人工工作台需显示：建议动作、现状与建议的 diff、原始路径、关联资产、原始 Q vs Wikidata 证据、两个独立意见、反对理由、影响范围、可以一键批准/驳回/修正规则并批量复审。人工审批写 audit event，模型不得覆盖。

## 8. 建议 SQLite 新表（适配现有 schema，不盲建重复表）
- `review_cases(case_id PK, subject_type, subject_id, task_type, rule_version, snapshot_hash, spec_sha256, state, priority, created_at, updated_at)`
- `review_contexts(context_id PK, case_id FK, content_json, content_sha256)`
- `review_evidence(evidence_id PK, case_id FK, source_kind, source_uri, claim_json, retrieved_at, content_sha256, verification_state)`
- `review_opinions(opinion_id PK, case_id FK, agent_role, model_id, prompt_hash, judgment_json, generated_at)`
- `review_disputes(dispute_id PK, case_id FK, contradiction_json, resolution_state)`
- `review_decisions(decision_id PK, case_id FK, proposal_json, status, rationale, gate_results_json, reviewer_kind, reviewer_id, created_at)`
- `review_apply_events(event_id PK, decision_id FK, old_values_json, new_values_json, precondition_hash, rollback_info_json, applied_at)`
- `review_calibration(case_id, gold_label_json, predicted_label_json, error_type, risk_tier, rule_version)`
Use indexes on `(state,priority)`, `(subject_type,subject_id)`, `(rule_version,snapshot_hash)`. Version changes invalidate stale reviews. Do not use SQLite as a write target shared directly among distributed workers; only orchestrator writer commits, agents work on immutable snapshots.

## 9. 误判率与验收（不能用 Agent 自信度冒充准确率）
Gold set 按普通/边界/跨类别/Q 冲突/去重/Spec 分类分层；每类报告 confusion matrix、误通过率、人工复核比例、分歧率、证据不足率、单条成本和耗时；不能只报总准确率。自动批准政策重点控制 `out_of_scope -> in_scope`、`bad Q -> approved Q`、`duplicate -> new count`、`bad spec -> accepted` 四类严重误通过。
建议试运行：先 60–100 条人工标注基准，不足以证明极低错误率；之后分批抽检，并按风险等级调整自动通过策略。每批详细记录误判类型，若关键错判触发阻断，不允许继续自动批量审批。

## 10. 必须覆盖的回归样例
- C021 笔与 C059–C072：不能机械合并粉笔、蜡笔、画笔等可能不属于相同实物边界的物品；记录理由与下游款式映射。
- C383/C384/C390：扶手椅/餐椅/折叠椅交叉属性，不凭别名或父子就判同一实体。
- C492：类别标题与已收录资产范围的冲突。
- C178 与 ruler_triangular_scale：原始 Spec Q104555 对比原树 Q1257896；不可自动选一个覆盖。
- 笔盖/杯盖/柜门：组件可以作为独立刚体但不生成单独可计数模型；有独立使用价值的完整物品另判。
- 软布包、拖把、软网等：不能仅因局部硬质部件把主要柔性物品纳入。
- 食品、包装与空容器：区分容器本体与完整装填商品，不把内容变化计为独立款式。
- 颜色变化/品牌切换/开关状态：不能新增计数。
- 同一资产的两个 Spec 版本：旧版审核签名失效。
- 证据 URL 失效 / Q 不存在 / Wikidata 查询限流：保持 pending，绝不可 hallucinate verified。

## 11. CLI 建议与交付物
```
python -m catalog review schema-inspect --db data/catalog.sqlite
python -m catalog review snapshot --db data/catalog.sqlite --out data/reviews/snapshot/
python -m catalog review build-cases --db data/catalog.sqlite --all
python -m catalog review calibrate --gold data/reviews/gold.jsonl --dry-run
python -m catalog review run --types category,scope --batch-size 50 --dry-run --resume
python -m catalog review run --types qcode,dedup,spec --batch-size 50 --dry-run --resume
python -m catalog review report --db data/catalog.sqlite --out reports/review_summary.md
python -m catalog review export-human-queue --out data/reviews/human_queue.csv
python -m catalog review apply --decision-set approved.jsonl --dry-run
python -m catalog review verify --strict
pytest -q
```
CLI 以现有项目命令风格适配，所列为目标接口而非现有已实现事实。提交：源码、DB 迁移、prompt 模板及版本、JSON Schema、测试、gold 样例、dry-run 运行日志、每条决策 JSONL、冲突清单、自动通过与人工占比、成本/吞吐、WORKLOG。严禁为了提高通过率伪造分类/Q/商品事实；永不隐式发布。

## 12. Codex 的执行边界
先检查仓库实际目录、SQLite 的真实 schema、现有 review / UI 代码、30 项问题清单。以最小侵入方式实现；不要基于本文的假设覆盖已有进展。首先做 schema-introspect + 20 条高风险审查 dry-run + 日志与人工工作台；验证完才扩展全量逐条审核。可以自动批量产生 **审查建议**，但不得绕过 gate 将 LLM 结论视为全部已验收。每个阶段必须输出已实现代码、测试、样例、实际阻塞问题和 WORKLOG。
