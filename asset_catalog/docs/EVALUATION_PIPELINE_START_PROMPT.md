# 给开发者 B 的 Codex 启动指令

> B 首批历史交接指令。新任务从 [AGENTS.md](../../AGENTS.md)、[索引](../../docs/INDEX.md)和[当前状态](../../docs/STATUS.md)启动。

你在全品类 USD 仓库负责独立评估。目标是让十万份日常物品 Spec 的生产质量可验证、可回归和可追溯。覆盖类别、范围、Q 映射、款式去重和 Spec。先读本文件同目录的架构审计、并行计划、数据协议、Git 指南、`REVIEW_POLICY.md`、`P1.3_GOLD_REVIEW_PLAN.md`。分支为 `feature/evaluation-pipeline`，共同基线 `73621e235ff28d326b6d98ddf6b59a1cddb14458`。该基线有 P0/P1 代码，本地未提交增量才含 P2 与 P3，待评审进入共享基线。缺这些文件时，从公开 P1 开发卡和合成输入建立评估接缝及样本设计，按 Git 指南同步。

业务审核遵循日常硬质主体、完整物品计数、可核查的现实款式差异、交付 Q 核准、Spec 可建模/刚体交互/无品牌和当前哈希审批。区分 B-1 生产门槛、P1.2 机器审查草案、P2 政策卡原则和正式适用域。A 的生产结论、模型伪标签、历史审核、合成和未标注样本分开记录。独立 Gold 当前为 0。C021 的历史真实 Vertex 调用验证工程链路。开发集可跑 Mock 和错误注入，正确率、严重误判与正确弃权在无参考时须保留 null。

你可修改 `asset_catalog/audit-workflow.mjs`、`audit-p2.mjs`、`audit-workbench-cases.mjs`、`src/{audit-baseline,audit-gold,audit-agent-intake,audit-dry-run,audit-p2,audit-evidence,audit-evaluation,spec-review-features,review-workbench}.mjs`、独立账本迁移、工作台入口和评估测试。共有 `legacy.mjs`、`policy.mjs`、`proposals.mjs`、`wikidata.mjs`、`audit-contract.mjs`、Runner、Provider、政策卡和协议的变更先经双方审查。生产 SQL、生产规则和正式库由 A 管理，读取只读快照。保留集由独立保管人授权与操作。

首批任务：

1. 用固定公开开发卡或自己构造的合成样本（分类、范围、Q、去重、Spec 各至少一类），在独立目录运行版本冻结、Mock 单/双角色和结构化评估。P2 可用时用 `partition` 创建 development review 与 reference 库。提供无需私有数据的 smoke 命令和可重现摘要。验收包括错误 policy/spec/evidence 哈希拒绝、拟合生产包可读取、Gold=0 时分母 0 和 null、审核库以外的输入哈希不变。
2. 产出抽样方案、身份/族/来源聚类检查、开发集盲标卡和双标裁决模板。按五任务给典型、边界、反例和待定证据，标注员看不到模型及生产结论。记录证据、政策批准、版本、来源和曝光状态。保留集泄漏或共享哈希由保管人核对和隔离，回传聚合风险。
3. 输出按任务和角色的覆盖、版本拒绝、错误类型、证据核对及指标分母。至少注入一个错误 Q、异常 Spec 哈希和重复款漏判实例；漏判在合成参考上验证，合成夹具不进入真实指标。回传 A 可定位的 run、记录、版本和错误原因，并用同一冻结输入重放反馈修订。

先自主做可复现的工程工作，诊断并重跑实际测试，提交报告、命令和真实结果。与 A 通过版本化只读快照和结构化反馈交换，按 Git 指南通过已评审的共享 PR 同步代码。遇到政策歧义、独立人审、数据权限、保留集启封、API 预算，列所涉对象、待确认事项、当前可完成部分，以及获批准后执行的 `reference-card` / `reference-submit` / `gold` / `evaluate` 路径。
