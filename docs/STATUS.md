# 当前项目状态

核对日期 2026-11-25，已提交基线 `1794b614c55e1780f2d3a5fdf626edf3f9b30bd1`（共享增量已合入）。本页将基线能力、未合入试点和历史证据分开记录。正式数据的最新数字须以授权快照和运行回执复核。

## 已提交与已验证

| 领域 | 实际状态 |
| --- | --- |
| 生产 | [生产入口](../asset_catalog/catalog.mjs)已实现 SQLite 导入、目录受控迁移、候选登记、范围和重复信号检查、Q 审查、Spec 版本与当前哈希审批、发布预演及按 Q 导出。输入为已有候选、证据和 Markdown。 |
| 评估 | [P2 入口](../asset_catalog/audit-p2.mjs)已实现开发集分区、证据与版本绑定、审核 Runner、结构化意见、独立参考及开发评估。[C021 历史冒烟](../asset_catalog/reports/agent-review/p3-real-api-smoke/REAL_API_SMOKE_REPORT.md)验证真实调用能落账。独立人工 Gold 的最近已知记录为 **0**，准确率和策略优劣仍无有效分母。B 尚未开通协作评估流程。 |
| 数据 | [历史基线审计](../asset_catalog/docs/PROJECT_ARCHITECTURE_AUDIT.md)记录 1,909 节点、135 款、119 份历史正文，正式验收与发布均为 **0**。这些数字有快照口径。合成及历史家具样本各自留档。 |
| 接缝 | [交换协议](../asset_catalog/docs/PIPELINE_INTERFACE_CONTRACT.md)定义 run、对象 ID、版本、政策、证据及原字节哈希绑定。共享基线已具备发布回执和案例冻结。A 的合成样本包、B 的导入及真实反馈联调见下。 |
| 自动检查 | [公共测试](../asset_catalog/package.json)执行活动文档与政策 Manifest 检查、合成 SQLite 和评估绑定回归；GitHub Actions 在 PR 与指定分支 push 时运行。它不需要受控数据、模型凭据或 Gold。 |

## 分支试点与未验证事项

- A 的 `feature/spec-pipeline` 本地暂存了 C492 合成试点、配额和封存包。两隔离目录已对账，2 条登记、1 款合成验收、1 条预演、0 发布；样例反馈可定位，真实 B 导入尚无结果。这属于未合入工作的运行记录，详见[治理审计的 Git 范围](KNOWLEDGE_GOVERNANCE.md#审计与处置)。
- 宠物玩具临时试演产生 3 份有公开证据的草稿，分类门槛挡下 3 条登记。C038 是导航组，C075 玩具球和 C078 漏食玩具仍需确定主归属和 Q。[迁移清单](../asset_catalog/data/reviews/category_migration.csv)
- 公开资料批量采集、声明级溯源、自动草稿、规模化验收和容量测试尚未形成已验证链路。模型准确率、正式保留集对照和跨线真实反馈仍待验证。
- [授权历史测试](../asset_catalog/package.json)需要忽略的原始 Spec/账本及可能的 Chrome，未纳入 CI。独立 Gold 和人工业务裁决属于评估，不以测试通过替代。

## 当前优先任务

1. **A 真实小批**。优先在已批准的 C492 用授权来源核对历史 `blender_tap`，并调查一款可拆刀杆的手持搅拌机。留每款证据、查重结果和正文版本，至少试建模一个关键机构；正式数据只经现有审批。
2. **A 批量输入准备**。以公开宠物玩具小批验证资料→关键声明→疑似重复对→待审草稿，不将待审类型或 Q 用于正式产量。C075/C078 口径由负责人决定。
3. **B 恢复后联调**。用合成封存包验证独立导入与反馈定位。之后由保管人配发授权参考数据，按正式协议积累独立 Gold。

路线阶段及规模化准入见 [Master Proposal v3](../asset_catalog/docs/MASTER_PROPOSAL.md#4-工程阶段先后依赖与退出条件)。业务和权限阻塞的负责方见[治理记录](KNOWLEDGE_GOVERNANCE.md#人工待决)。