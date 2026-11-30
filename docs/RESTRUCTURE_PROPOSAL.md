# 项目重构与批次流水线方案

状态：待负责人批准 · 起草 2026-11-30 · 基线 `0d4fb86` · 修订 2026-11-30（二）：依批次实数据修订第四节——批次归属改由花名册判定（不再依赖库内 batch 标签）、`stage` 改名 `phase` 并固化封闭枚举、ledger 改 ndjson 且不落汇总数字

批准后按第八节阶段执行。本文件在 Phase 4 迁移至 `docs/proposals/restructure-2026-11.md`。本方案替代此前会话中关于"批次编排/续跑/文档整理"的所有口头讨论，是唯一权威施工图。

## 一、目标与非目标

**目标**

1. **一次委托、一次跑通。** 给定"30 个合格入库"这类目标语义（不是"跑完 30 个名字"），流水线自动推进到达标或明确阻塞；跨会话只凭批次 ID 恢复现场，无需重读聊天、重拼队列、重述目标。
2. **结构分层。** `docs/` 给人看、`tools/` 给机器跑、`data/` 记账和交付。每个确定性程序都在 `tools/` 下有唯一入口。
3. **记事本（批次账本）。** 每个批次、每款资产有一条可续跑的进度记录；十万份按 30 → 100 → 500 → … 分阶段生产，每阶段共享同一套账本机制。
4. **补全三处缺口。** 跨品类调度、正式写库入口、建模缺证补证——这次 30 份任务里靠临时脚本顶上的三件事，全部转为仓库内正式工具。

**非目标**

- 不改 B-1 审批语义（`src/review.mjs` 的 review/stage/addSpec 校验逻辑保持原样，它仍是唯一合法审批路径）。
- 不动评估线（P2：audit-p2、Gold、接口协议的 B 侧实现）。
- 不在本方案内做十万份规模化；本方案只交付"30 份能一次跑通"的机制，规模化是后续批次的重复使用。
- 不追求 token 消耗的实验性度量；token 下降是机制的自然结果。

## 二、两个必须先说清的概念

### 2.1 正式入库 vs 正式发布

| | 正式入库（accepted） | 正式发布（published） |
| --- | --- | --- |
| 通俗 | 成品检验合格，进仓库上账 | 出库、装箱、贴签、交付客户 |
| 数据表现 | `assets.status = candidate_approved` + 当前版本正文 + 绑定该版本的 spec 审批 | `publications` 表逐条绑定（asset + version + review + qcode + sha256 + path）+ 独立发布目录导出 |
| 触发命令 | `review-import` + `add-spec`（经 6.2 的 commit 入口编排） | `catalog.mjs publish --expect-manifest` |
| 授权 | 批次级授权（负责人批准批次，程序按款执行） | 每次发布单独授权，始终人工触发 |
| 代码依据 | `src/policy.mjs` `findings().counts.accepted` | `findings().counts.published` |
| 本次铰链任务 | **14** | **0** |

**关键规则：**

- 交付计数以**入库**为准。业务目标"30 份"= 30 个 `accepted`，与发布无关。
- **计数权威只有一个**：对正式库跑 `catalog.mjs validate --strict` 得到的 `accepted`。批次账本、回执 JSON 里的数字一律视为缓存/线索，每次续跑开头重算。这样"3 / 5 / 9 / 14 各指不同问题"的口径混乱从机制上根除。
- 计数可回退：某款改版或撤销审批后 accepted 自动减少（现有 `findings()` 已按 version+sha256+review 绑定实现），所以绝不能用"累计写库次数"当进度。

### 2.2 "工具一次只能干一个品类"是什么意思

现有生产入口都是**单品类执行器**：

- `production-e2e.mjs` 第 24–25 行硬校验"恰好一个目录 ID"；第 48 行要求该目录是已批准的物品类型。
- `production-batch.mjs` 第 34 行的目录种子只有一个 `category` 字段。
- 一次调用 = 一个品类 + 一份该品类的原厂资料配置 → 一个隔离运行目录。

单品类本身不是缺陷——它保证了哈希绑定、隔离库、源库保护的严谨性。问题在于**没有任何工具负责"把 20 个单品类批次拼成一批、算总账、在品类间调配缺口"**。这次 30 份跨 20 个品类，这个"拼"的活全靠会话临时脚本（`hinge-30-pilot` 目录下 15+ 个一次性脚本，其中 `close-more-gaps.mjs` 用字符串替换从上一个脚本生成下一个）。6.1 的调度器补的就是这个缺口。

## 三、目标目录结构

```
全品类USD/
├── AGENTS.md                  # Agent 规范：硬规则 + 指路（精简重写，见 7.3）
├── docs/                      # ── 给人看的 ──────────────────
│   ├── INDEX.md               #   唯一导航：按"你要干什么"查入口
│   ├── status.md              #   唯一状态页：现在能用什么、去哪查批次
│   ├── requirements/          #   需求层：业务需求（10 万份目标、Spec 验收标准）
│   ├── proposals/             #   方案层：Master Proposal v3、本重构方案
│   ├── policies/              #   政策层：审批政策、业务决定、接口协议、所有权、Git 协作
│   ├── architecture/          #   架构层：流水线图解、每个工具的用法（原 WORKFLOW.md 拆分）
│   ├── tasks/                 #   任务层：批次任务文档（Codex/WorkBuddy 从这里读活）
│   │   └── templates/         #     任务模板（军令状 schema、判断任务卡模板）
│   └── archive/               #   归档层：历史报告、旧版方案、WORKLOG
├── tools/                     # ── 给机器跑的 ────────────────
│   ├── catalog.mjs            #   CLI 总入口（validate/publish/review-import/add-spec…）
│   ├── orchestration/         #   调度：run-batch（新，跨品类总调度）
│   │                          #         category-e2e（原 production-e2e，单品类叶子）
│   ├── discovery/             #   发现：category-batch（原 production-batch）、directory-*
│   ├── generation/            #   出稿：generate-spec（原 spec-pilot-page）
│   ├── evidence/              #   补证：research-identity（原 production-resume，判同款）
│   │                          #         close-gaps（新，建模缺证）
│   ├── review/                #   复审：spec-review（原 production-spec-review）、draft-review
│   ├── commit/                #   写库：commit-batch（新，正式入库唯一入口）
│   ├── evaluation/            #   评估线：audit-*
│   └── shared/                #   公共库（原 src/：legacy/policy/review/delivery/…）
├── data/                      # ── 记账与交付 ───────────────
│   ├── catalog.sqlite         #   正式库（唯一写库目标）
│   ├── reviews/               #   B-1 审批输入留档
│   ├── batches/               #   批次账本（记事本，见第四节）
│   │   ├── index.json         #     批次注册表
│   │   └── <batch-id>/        #     task.json + ledger.ndjson + receipts/
│   ├── migrations/            #   Schema 迁移
│   └── backups/               #   生产配置注册表（production-profiles.json）
├── tests/                     #   自动检查（保持 CI 可跑）
└── Run-Production.cmd / Resume-Production.cmd   # 双击入口，改指向新工具
```

**分层原则（写进 AGENTS.md 的硬规则）：**

1. `docs/` 里不出现可执行逻辑；`tools/` 里不出现政策决定——所有"批准/拒绝"仍只能通过 B-1 审批记录。
2. 每个工具一个唯一入口文件；调用方通过 `docs/architecture/` 的用法页引用，不允许私造平行脚本进临时目录。**临时脚本时代就此终结**：任何新生确定性逻辑先落 `tools/`，再使用。
3. `data/` 只由 `tools/` 读写；批次账本是唯一允许频繁追加的 JSON/SQLite。

## 四、记事本：批次账本

### 4.1 三层文件

**`data/batches/index.json`** — 批次注册表（人可读，程序可查）：

```json
{
  "batches": [{
    "id": "hinge-30-pilot",
    "goal": "30 个真实独立款式正式入库（accepted），覆盖 20 个已批准物品类型的铰链交互",
    "task": "data/batches/hinge-30-pilot/task.json",
    "ledger": "data/batches/hinge-30-pilot/ledger.ndjson",
    "created": "2026-11-30T21:46:00+08:00",
    "status": "in_progress"
  }]
}
```

**`data/batches/<id>/task.json`** — 军令状（一次委托的机器可读形态）：

```json
{
  "schema_version": 1,
  "batch_id": "hinge-30-pilot",
  "mode": "fill_quota",
  "completion": {
    "metric": "accepted",
    "target": 30,
    "source_db": "data/catalog.sqlite",
    "membership": "花名册（ledger.ndjson 登记的全部 asset_id）是本批次成员的唯一权威；库内 assets.batch 标签降级为出处备注（记入每款 db_batch_tag 字段），不参与计数",
    "definition": "花名册成员在正式库中通过 findings() accepted 判定（当前版本正文 + 绑定该版本的 B-1 spec 审批 + 无阻断）的款式数；直接复用 findings() 既有绑定规则，不另写计数 SQL"
  },
  "candidate_scope": {
    "categories": "all_approved_with_delivery_q",
    "interaction": "hinge",
    "requires": ["category_approved", "delivery_q_verified"]
  },
  "coverage": {
    "min_per_category": 1,
    "replacement": "same_category_first_then_pool"
  },
  "autonomy": [
    "查原厂资料", "补证", "同范围补候选", "重试可恢复错误",
    "续跑已获授权的复审和入库步骤"
  ],
  "stop_when": [
    "candidate_pool_exhausted", "budget_exhausted", "policy_conflict",
    "physical_measurement_required_and_no_substitute", "external_permission_needed"
  ],
  "budget": { "vertex_requests": 40, "notes": "费用以云端账单为准" },
  "publish": { "separate": true, "note": "发布按既有授权单独执行，不计入本批完成条件" }
}
```

**`data/batches/<id>/ledger.ndjson`** — 记事本（一行一款，断点续跑的唯一依据）。**不落任何汇总数字**：accepted / gap / 分布一律由调度器启动时对正式库现算现报，账本里不存在第二个数字来源。示例行（前两行为真实已入库款，第三行为缺证款格式示意，Phase 1 回填真实条目）：

```json
{"schema_version":1,"asset_id":"kettle_damped_metal_lid","category":"C479","qcode":"Q127956","phase":"committed","spec_sha256":"<64位完整哈希>","attempts":1,"updated_at":"2026-11-30T13:12:00+08:00","blocked_reason":null,"next_action":null,"candidate":{"url":"https://assets.breville.com/…","locator":"整机示意和部件识别"},"receipts":{"commit":"receipts/batch4-production.json#kettle_damped_metal_lid"},"db_batch_tag":"hinge-30-vertex-nov30"}
{"schema_version":1,"asset_id":"microwave_drop","category":"C479","qcode":"Q…","phase":"committed","spec_sha256":"<64位完整哈希>","attempts":1,"updated_at":"2026-11-30T13:09:52+08:00","blocked_reason":null,"next_action":null,"candidate":{"url":"…","locator":"…"},"receipts":{"commit":"receipts/batch4-production.json#microwave_drop"},"db_batch_tag":"legacy"}
{"schema_version":1,"asset_id":"<缺证款示例>","category":"…","qcode":"…","phase":"evidence_gap","spec_sha256":null,"attempts":2,"updated_at":"…","blocked_reason":null,"next_action":"close-gaps：绑定原厂手册尺寸/止挡","candidate":{},"receipts":{},"db_batch_tag":null}
```

| 字段 | 含义 |
| --- | --- |
| `schema_version` | 行格式版本；格式演进时程序据此兼容读取 |
| `asset_id` | 款式身份证号，全流程唯一；幂等键之一 |
| `category` / `qcode` | 已批准目录 ID 与交付 Q |
| `phase` | 流水线进度，封闭枚举（见 4.2），工具不得自造值 |
| `spec_sha256` | 当前正文版本哈希（未出稿为 null）；幂等键之二 |
| `attempts` | 当前阶段已尝试次数，重试上限与幂等判定依据 |
| `updated_at` | 本行最后更新时间 |
| `blocked_reason` / `next_action` | 卡点归因 / 下一步动作；null 表示正常推进 |
| `candidate` | 该款原厂证据出处（url + locator） |
| `receipts` | 各阶段回执指针（`文件#asset_id`），供回查 |
| `db_batch_tag` | 库内 assets.batch 原值（如 `legacy`、`hinge-30-vertex-nov30`），仅出处审计，不参与计数 |

### 4.2 阶段枚举（phase）

> 原字段名 `stage` 与正式库 `assets.stage`（商品成熟度：candidate / prototype / spec）撞名异义，一律改名 `phase`。枚举为封闭集合，工具不得自造新值；`reviewed`、`ready_for_b1`、`blocked`、`rejected` 直接取自现有代码词汇。

| phase | 人话 | 下一步 |
| --- | --- | --- |
| `discovered` | 进了花名册，待判断 new/same/excluded | 生成判断任务卡（见 6.4） |
| `staged` | 已登记候选（traits/evidence 齐） | `generation/generate-spec` 出稿 |
| `drafted` | 已出稿 | 无缺证 → 排复审；有 gaps → `close-gaps` |
| `evidence_gap` | 建模缺证（尺寸/机构/止挡/手册绑定） | `close-gaps` 补证 → 重出稿 |
| `identity_pending` | 是否同款待判 | `research-identity` 判断卡 |
| `in_review` | 复审中 | 等结果（网络故障只挂起本款本阶段） |
| `reviewed` | 双角色复审通过 | 装配 B-1 决定 JSON |
| `ready_for_b1` | B-1 决定齐备，可入库 | `commit-batch`（preflight → `--apply`） |
| `committed` | 已入库（终态） | — |
| `replaced` | 被同组候选替换（终态，保留记录不计交付） | — |
| `blocked` | 触发军令状 `stop_when`（终态，`blocked_reason` 归因） | 人工处理 |
| `rejected` | 终态否决（`reason` 归因） | — |

### 4.3 计数、归属与幂等规则（严谨性核心）

1. **库管合格，花名册管归属。** accepted 每次启动由 `findings()` 对正式库现算，账本不落任何汇总数字；某款是否属于本批次只看花名册，库内 `assets.batch` 标签仅记入 `db_batch_tag` 备查。本次铰链批 14 = 花名册成员全部通过 `findings()` 判定（其中 3 款库内标签为 `legacy`、11 款为 `hinge-30-vertex-nov30`，均不影响计数）。
2. **幂等键 = asset_id + spec_sha256。** 同款同哈希重跑不重复计数、不重复写库（`review()` 已有 repeated 判定、`addSpec` 已按哈希复用版本，直接继承）；行内 `attempts` 供重试上限判定，防重跑重复写库。
3. **断点规则。** 每完成一个阶段原子改写该款所在行（读全文件 → 改该行 → 临时文件 + rename，沿用现有 atomic 模式）；中断后重跑，从该款 `phase` 对应的下一步继续，已落账回执（receipts）不复用不重放。
4. **回执进仓库。** 所有 run 目录回执收编到 `data/batches/<id>/receipts/`，不再散落 `.codex/visualizations` 临时目录。

## 五、自动导航：批次调度器主循环

`tools/orchestration/run-batch.mjs <batch-id>`，一条命令即全部入口：

```
加批次互斥锁（BEGIN EXCLUSIVE，沿用现有模式）
loop:
  1. 对账    对正式库 findings()/validate 现算缺口；核对每款 phase 写回账本（只写每款状态行，不落汇总数字）
  2. 报告    打印：accepted=N/target、缺口按 phase 分布（待补证 X、待审 Y、需补位 Z）
  3. 补位    某组候选耗尽且军令状允许替换 → 从同组候选池取下一个 → 原款记 replaced、新条目记 discovered
  4. 派活    按 phase 分发：
       discovered        → 生成判断任务卡（Agent 判断 new/same，见 6.4）
       staged            → generation/generate-spec 出稿
       drafted(+gaps)    → evidence/close-gaps 补证 → 重出稿
       identity_pending  → evidence/research-identity
       in_review        → 等复审结果（可重试错误自动重试，见 6.4）
       reviewed          → 装配 B-1 决定 JSON（commit-batch 的输入）
       ready_for_b1     → commit/commit-batch 写库
  5. 判断    军令状未授权的动作 → 该款置 blocked，全局不停
  6. 收敛    达标（gap=0）或触发 stop_when → 写最终报告，退出
```

- **故障隔离**：任何单款单阶段失败只置该款 blocked/重试队列；Vertex 不可用时仅 4 的复审分支挂起，发现、补证、出稿继续。网络类错误（provider_error、超时、HTTP 5xx）标记为**可重试**，不落终态（见 6.4 修复项）。
- **两种任务模式**（军令状字段显式声明）：`fixed_list`（跑完名单即结束）与 `fill_quota`（按回执核算缺口直到达标）。默认后者。

## 六、三处补全详细设计

### 6.1 跨品类调度器 `tools/orchestration/run-batch.mjs`

- **输入**：批次 ID（从 `data/batches/index.json` 解析 task.json + ledger.ndjson）。
- **职责**：读正式库获取已批准品类 + 交付 Q → 按军令状把名额拆成单品类子任务 → 逐个调用单品类执行器（原 production-e2e 转 `category-e2e`，作为叶子）→ 汇总各子任务回执 → 更新账本 → 循环。
- **候选池与名额**：扩展现有 `src/production-quota.mjs` 的"品类 × floor/target/候选池/缺口"模型——它已经有组×名额×池耗尽判定，只是被第 36 行 `check(input.origin === 'synthetic')` 锁死在合成预演。方案：新增真实模式（origin: 'production'），复用其容量核算逻辑，去掉重写的必要。
- **守门**：补位只从"已批准品类 + 已核验交付 Q"的候选池取，不绕过 `review.mjs` 第 148–151 行的批准门槛。
- **锁**：批次级 `batch-lock.sqlite` 互斥，防止两个会话双跑同一批次（现有各脚本已有同款锁模式，提升到批次层）。

### 6.2 正式写库入口 `tools/commit/commit-batch.mjs`

把这次验证过的临时脚本 `import-vertex-batch.mjs` 转正（其两阶段逻辑已在 4 批入库中实战验证）：

- **输入**：复审 `ready_for_b1` 的款（asset_id + spec_sha256 + 双角色意见）+ 草稿路径 + 源库哈希。
- **两阶段**：默认 preflight——备份正式库到临时副本，在副本上生成 B-1 决定 JSON（四项 checks + verified_urls + 哈希绑定）、`review-import` + `add-spec`、`validate --strict`、`publish --dry-run`，输出回执。加 `--apply` 才对正式库执行同样序列。
- **写库后**：回执（含 source_before/after 哈希）写回批次账本，validate 的 accepted 计数随回执落账。
- **授权**：沿用 `P3_VERTEX_APPROVED` 模式，新增批次级环境变量（如 `PRODUCTION_COMMIT_APPROVED=<batch-id>`），加上军令状里 completion.source_db 声明；写库 reviewer 身份记录沿用现有 actor 命名。
- **红线**：不做任何审批判断——只搬运已获双角色通过的意见；`policy_conflict` / `needs_changes` 的款直接置 blocked 返回调度器。

### 6.3 建模缺证通道 `tools/evidence/close-gaps.mjs`

与现有判同款补证（`research-identity`，原 production-resume）**明确分离**——这次 27 份待核里绝大多数卡在后者覆盖不到的"建模缺证"：

| | research-identity（现有） | close-gaps（新增） |
| --- | --- | --- |
| 回答的问题 | 这款是不是历史某款的同款？（归并） | 这款缺的尺寸/机构/止挡/手册绑定是什么？ |
| 输入 | pending 条目 + 可信域 | 账本里 phase=evidence_gap 的款 + gaps 明细 + 可信域 |
| 动作 | 抓页面 → 双角色判 same/pending | 抓原厂手册/装配图 PDF → 提取（pdftotext 已在用）→ 生成**判断任务卡**给 Agent |
| 出口 | 归并意见入复审 | 判断结果结构化写回 → 重新出稿（新 spec 版本）→ 重新入复审队列 |

- 判断任务卡复用现有两套接口格式：发现裁决用 `--review` 意见数组；建模核对按 spec-review 的证据绑定格式（url + locator + quote + sha256）。**不发明第三套格式。**
- 典型卡片（正是这次"40864 手册是否匹配该资产"类问题）：输入只给该款的资产身份、相关摘录、适用规则、已有疑点；Agent 结论写回账本该款的 evidence 字段，程序继续推进。
- 每款补证预算（页数/来源数）沿军令状；达到上限仍缺 → 按 5 的补位规则处理，原款记 replaced 并保留待核记录。

### 6.4 附带修复：可重试错误不得落终态

`production-spec-review.mjs`（转 `tools/review/spec-review.mjs`）第 144–168 行：网络/引用失败被 catch 成 `provider_error` 并落账，下次同 key 命中 `prior.get` 直接返回——一次断网被永久当成"已审完"。修复：`provider_error` 与 `interrupted` 语义统一为**未决**，续跑时视为缓存未命中，自动重试（`production-resume.mjs` 第 210–212 行"先预留 slot 再 IO"的防超支模式已验证，移植过来）。这是"网络故障只挂起审核、恢复后继续"能否成立的先决条件。

**代理配置收敛**：三处散落的代理来源（PowerShell 注册表读取、e2e 的 registry.network_proxy、resume 的 cfg.network_proxy）统一为 `data/backups/production-profiles.json` 的 `network_proxy` 单一来源；所有出网工具启动时做一次连通性探测（吸收 `Resume-Formal-Hinge.ps1` 的 curl 探测），失败仅挂起网络分支并提示，不中止全局。

## 七、文档整理：五层结构与迁移映射

### 7.1 迁移映射表（Phase 1 执行，全部 git mv 保历史）

| 现位置 | 新位置 |
| --- | --- |
| `docs/bulk-asset-spec-requirements(1).md` | `docs/requirements/business-requirements.md` |
| `asset_catalog/docs/ASSET_CATALOG_MASTER_PROPOSAL_v3.md` | `docs/proposals/master-proposal-v3.md` |
| `asset_catalog/docs/MASTER_PROPOSAL.md`、`P1.1_WORKBENCH.md`、`P1.3_GOLD_REVIEW_PLAN.md`、`PARALLEL_READINESS_REPORT.md`、`EVALUATION_PIPELINE_START_PROMPT.md` | `docs/archive/` |
| `REVIEW_POLICY.md`（+人话版）、`review_policy*.yaml`、`POLICY_STATUS_MATRIX.md`、`ACTIVE_POLICY_MANIFEST.json`、`DECISIONS.md`、`PIPELINE_INTERFACE_CONTRACT.md`、`PARALLEL_DEVELOPMENT_PLAN.md`、`GIT_COLLABORATION_GUIDE.md`、`AGENT_REVIEW_WORKFLOW.md`、`COLLABORATOR_HANDOFF.md` | `docs/policies/`（去 asset_catalog 前缀） |
| `KNOWLEDGE_GOVERNANCE.md` | `docs/policies/knowledge-governance.md` |
| `WORKFLOW.md` | 拆分：工具用法 → `docs/architecture/tool-usage.md`；政策内容并入 policies |
| `PROJECT_ARCHITECTURE_AUDIT.md`、`PROJECT_SYSTEM_EXPLAINED.md` | `docs/architecture/` |
| `SPEC_PIPELINE_START_PROMPT.md` | `docs/tasks/templates/` |
| `WORKLOG.md` | `docs/archive/worklog.md` |
| `asset_catalog/*.mjs`（各生产/评估脚本） | `tools/` 对应子目录（第三节） |
| `asset_catalog/src/` | `tools/shared/` |
| `asset_catalog/data/` | `data/`（根目录；同步改 catalog.mjs 默认路径与 production-profiles 注册表） |

### 7.2 治理规则（写入 AGENTS.md）

1. **一页一事**：每页开头一句话写明"本页回答什么问题"；回答不了的拆页或归档。
2. **INDEX 只导航不重复**：按"你要干什么"列表（跑一批 Spec / 续跑修复 / 改生成器 / 审目录），每行只给主入口 + 政策段落 + 输入输出位置，不复制内容。
3. **状态页只放现在**：`docs/status.md` 首页 = 当前可用入口 + 真实限制 + 批次查询方式；进展数字一律留在批次回执。
4. **孤儿即处理**：任何文档必须被 INDEX 索引；连续两个迭代无人引用的移入 archive。
5. **任务文档生命周期**：批次创建时在 `docs/tasks/` 建任务说明（人话版军令状），批次结束连同回执摘要归档；Codex/WorkBuddy 开工读 `docs/tasks/` + 账本，不读聊天。

### 7.3 AGENTS.md 重写要点

保留：审批授权、隔离库、所有权、危险操作等硬规则。改写：开工路径改为"读 INDEX + status → 按任务类型进入 docs/tasks/ 对应任务 → 工具只从 tools/ 调用 → 临时脚本禁令"。删除：长篇流程描述（移入 architecture）。

## 八、实施阶段

**顺序原则（负责人 2026-11-30 决定）：先目录重构，再在新路径下原生补全工具与调度层，最后续跑 30 份。** 理由：Phase 0 已固化基线（工作区干净、测试绿、无在跑批次），重构先行无断流风险，且 `commit-batch`、`run-batch` 等新工具直接落在新路径，避免写完再迁两次。

### Phase 0 — 固化基线 ✅ 已完成（2026-11-30）

- Codex 未提交改动按 5 组提交（`fde0d9f`–`cb7ec00`），重构方案单独提交（`1a8fd05`），`.workbuddy/` 入忽略（`9cb2c27`）。
- `npm test` 基线绿（check:docs + handoff 3/3）；生产库哈希 `3f4c8c26…c1545` = batch4 source_after（核验未变）。
- `hinge-30-pilot` 收编入 `asset_catalog/data/batches/hinge-30-pilot/`（四批回执计数复核 2/5/9/14 一致，提交 `3c9eafa`）。
- 30 款花名册已核对：14 committed（3 款 legacy 标签）+ 16 evidence_gap（其中 14 款从未进入正式库，2 款为已登记候选；待审 0）。

### Phase 1 — 目录重构 ✅ 已完成（2026-11-30，提交 `a361291`）

- 按 7.1 映射执行；同步更新全部 import 路径、`catalog.mjs` 默认路径、production-profiles 注册表、两个 .cmd、CI 配置、测试。
- 旧路径不留副本，git mv 保历史；`asset_catalog/` 目录消失。
- **验收**：`npm test` 绿；Run-Production / Resume-Production 双击可用；生产库哈希不变。

### Phase 2 — 记事本 + 写库入口 + 调度器 + 补证通道 ✅ 已完成（2026-11-30，提交 `629c6e5`、`0542fa7`）

- 回填 30 款账本：`data/batches/hinge-30-pilot/` 写 `task.json` + `ledger.ndjson`（14 committed——含 3 款库内标签为 legacy 的款，按花名册归批、`db_batch_tag` 如实记录；16 缺口记 `evidence_gap`，14 款未登记款的 `next_action` 含"先登记候选"前置步骤）。
- `tools/commit/commit-batch.mjs` 转正（6.2）；`tools/orchestration/run-batch.mjs`（6.1）；`tools/evidence/close-gaps.mjs`（6.3）；provider_error 重试修复 + 代理配置收敛（6.4）。
- **验收**：新会话只给 `hinge-30-pilot`，能报出 accepted=14/30（与 `findings()` 现算一致，不受 legacy 标签影响）、缺口 16 的 phase 分布；断点续跑（中途 kill 再跑，无重复计数、无遗漏）；拔代理演练——仅审核分支挂起，其他分支继续，恢复后自动续审；小批补位演练通过。
- **实际结果**：`backfill-ledger` 生成 30 行（14 committed 全部带 spec hash 与回执指针、16 缺口全部带 gaps 与 next_action、覆盖 20 品类），口径不符即拒绝写入；`run-batch` 连续三次重跑账本哈希不变（`94eb458b…`），报出 14/30 与 16 款待办；`commit-batch` 在库副本上完成"删审批→preflight 13→14→apply 写入→账本回写→重复提交被幂等拦截"全链验证，无授权时拒绝写库；`close-gaps` 对真实页面抓取、存证（sha256）、双语关键词提取、生成判断卡并支持 `--answer` 回写，实测台灯一款走通；补位演练构造 C828 三款全 blocked，调度器正确报 `candidate_pool_exhausted` 并列出需补位品类。
- **顺带修掉的真实故障**：`production-profiles.json` 的 `source_db` 仍指重构前路径，导致 `Run-Production.cmd` 实际无法启动；`category-batch` 模板路径少跳一级；两处网络工具静态导入 Node 24 专属 API，在 Node 22 上直接崩溃；代理端口不可达会拖垮整轮抓取，现改为探测后回退直连（`--require-proxy` 可强制）。
- **未完成**：`ready_for_b1 → --apply` 尚未用真实的 16 款走完，因为缺口款目前全部停在 `evidence_gap`，需先补证并重出稿；C498 的 `category-e2e` 只能跑到 discovery，后续判同款复审需要真实审核凭证。

### Phase 3 — 文档治理（1 天）

- 按 7.1/7.2 完成迁移；重写 INDEX、status、AGENTS；本文件移入 proposals。
- **验收**：新会话按"开工只读 INDEX + status + 当前任务"能正确找到工具和账本；全库无孤儿文档。

### Phase 4 — 总验收 + 续跑 30 份

- **核心场景**：开全新会话，只给批次 ID `hinge-30-pilot`。期望：无需读旧聊天、重拼队列或重述目标，直接报出 14/30 + 缺口分布，并自动执行下一项有授权的工作直到达标或明确阻塞。
- **口径断言**：报出的 accepted 必须等于当场对正式库 validate 的输出。
- 30 份达标后，用同机制开 100 份批次，验证"分阶段生产"的账本复用。

## 九、守恒原则与风险

**守恒（不可妥协）**

1. B-1 是唯一审批路径；调度器与 commit 入口只搬运意见，不做判断。
2. 正式发布永远单独授权，与批次完成无关。
3. 源库保护不变：所有子任务仍在隔离副本跑，写库只在 commit 入口的 apply 阶段发生。
4. 每阶段一提交一验收，出问题回退到上一阶段提交。

**风险与对策**

| 风险 | 对策 |
| --- | --- |
| 重构撞上他人并行开发（A/B 分工） | Phase 0 强制干净工作区；迁移集中在 Phase 1 单日完成，前后通知协作方 |
| import 路径改动遗漏 | Phase 3 全量 grep 旧路径 `asset_catalog/`；CI + 测试兜底 |
| 账本与库漂移 | 4.3 规则：账本不落汇总数字，报数永远现算；归属只看花名册、库标签仅备查 |
| 调度器循环空转（补位失败反复重试） | stop_when 显式枚举；每款重试上限 + blocked 终态 |
| 判断任务卡质量差导致返工 | 卡片输入限定"该款 + 摘录 + 规则 + 疑点"，输出结构化绑定（引用 ID 校验沿用 spec-review 模式） |

## 十、总验收清单

- [ ] 新会话只凭批次 ID 续跑，报数与 validate 一致
- [ ] 断点/断网续跑无重复计数、无终态污染
- [ ] 缺口自动补位且不绕过批准门槛
- [ ] 正式写库两阶段（preflight/apply）+ 回执落账
- [ ] 30 份任务由调度器闭环跑完或明确阻塞报告
- [ ] docs 五层结构落地，INDEX 无孤儿
- [ ] `npm test` 与 CI 全绿
