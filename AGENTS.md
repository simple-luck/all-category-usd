# Codex 项目约定

## 开始任务

1. 读本文件、[文档索引](docs/INDEX.md)和[当前状态](docs/STATUS.md)，再读本轮任务或 Git Issue。
2. 用索引按需读取规则、架构证据、接口或测试。需要复盘时再读历史报告。
3. 核对分支、HEAD、工作区改动及相关模块所有权。先找现有入口和测试，再改动。
4. 理解需求 → 审计 → 方案 → 实现 → 测试 → 排查迭代 → 验收 → 交付。授权范围内自主完成，并继续推进不受阻塞的部分。

## 两条流水线

- 项目交付 10 万份可用于仿真建模的真实日常物品 Spec，按已核准 Wikidata Q 分组，每个真实独立款式计一次。以[正式业务需求](<docs/bulk-asset-spec-requirements(1).md>)和[已批准业务决定](asset_catalog/docs/DECISIONS.md)为依据。
- A 负责目录、款式、证据、Spec、生产校验及发布。B 负责独立抽样、人工参考、模型审核及误差评估。共享 Schema、政策、协议和代码所有权见[分工表](asset_catalog/docs/PARALLEL_DEVELOPMENT_PLAN.md#目录与文件所有权)。交换按[协议](asset_catalog/docs/PIPELINE_INTERFACE_CONTRACT.md)绑定输入、版本与哈希。
- 开发用隔离副本，历史、合成、真实验收分开统计。测试运行生产 `validate` 时显式指定 `--db --out --reviews`。工作台使用独立评估账本。按 [Git 指南](asset_catalog/docs/GIT_COLLABORATION_GUIDE.md)协作，保留其他开发者的改动与暂存。

## 决策和交付

- 需要人工确认的事项包括业务政策变更或冲突、独立 Gold、重大架构调整、不兼容公共协议变更、外部权限和凭证、高风险数据操作、正式发布及 PR 合并。指出具体对象、证据、所需决定和恢复步骤。
- 准确标记已实现、已运行、已验证、部分实现、设计或未实现。报告注明代码与数据版本、实际命令和结果。合成、Mock、AI 建议及历史意见各按其来源报告。
- 先把可重复验证的约束写进代码、Schema、测试或检查。任务结束按实际变化更新权威位置，给出证据链接。避免给同一任务重复写计划、总结或新版 Proposal。
- 新增长期规则先按[维护机制](docs/KNOWLEDGE_GOVERNANCE.md#持续维护)找根因，说明适用范围、替代关系和可自动检查的部分。共享规范与政策经 Git PR 审查。无变化的文档可以跳过。
