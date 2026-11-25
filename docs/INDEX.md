# 项目知识索引

新会话先读 [AGENTS.md](../AGENTS.md)、本页、[当前状态](STATUS.md)和本轮任务。随后按下表选读；历史文档用于回答具体追溯问题。

| 层 | 要解决的问题 | 权威维护位置 |
| --- | --- | --- |
| L0 | Codex 如何工作、何时请人决定 | [AGENTS.md](../AGENTS.md)。[治理记录](KNOWLEDGE_GOVERNANCE.md)维护归档、规则变更和校验方法。 |
| L1 | 做什么、如何正式判断 | [业务需求](<bulk-asset-spec-requirements(1).md>)定义目标与范围，[业务决定](../asset_catalog/docs/DECISIONS.md)记录正式项目裁决，[B-1 实现](../asset_catalog/src/policy.mjs)与[审批入口](../asset_catalog/src/review.mjs)记录实际执行行为。遇到冲突，按 AGENTS.md 暂停受影响决定。 |
| L1 / 评估 | 当前评估用哪份材料 | [运行时 Manifest](../asset_catalog/docs/ACTIVE_POLICY_MANIFEST.json)选择对应草案及哈希，[政策状态矩阵](../asset_catalog/docs/POLICY_STATUS_MATRIX.md)说明原则、卡片适用域和待裁决项。 |
| L2 | 真实进度与运行入口 | [当前状态](STATUS.md)区分实现、运行和验证；[生产 CLI](../asset_catalog/catalog.mjs)、[评估 CLI](../asset_catalog/audit-p2.mjs)、[生产 Schema](../asset_catalog/data/migrations/001.sql)和[评估 Schema](../asset_catalog/data/migrations/audit_p2.sql)用于核实实际行为；[操作手册](../asset_catalog/docs/WORKFLOW.md)维护命令。 |
| L2 | 生产与评估如何交换数据 | [接口协议](../asset_catalog/docs/PIPELINE_INTERFACE_CONTRACT.md)。各方按版本与 SHA-256 绑定，落地进度见[当前状态](STATUS.md)。 |
| L3 | 眼下做什么、长期项目如何推进 | [当前状态](STATUS.md#当前优先任务)维护近期优先级，具体交付以本轮任务或 Git Issue 为准。[Master Proposal v3](../asset_catalog/docs/MASTER_PROPOSAL.md)是长期阶段设计。 |
| L3 | 谁改什么、如何合入 | [所有权表](../asset_catalog/docs/PARALLEL_DEVELOPMENT_PLAN.md#目录与文件所有权)与 [Git 协作指南](../asset_catalog/docs/GIT_COLLABORATION_GUIDE.md)。 |
| L4 | 当时为什么这样做，有什么证据 | [归档及治理审计](KNOWLEDGE_GOVERNANCE.md#审计与处置)、[历史执行记录](../WORKLOG.md)、[报告目录](../asset_catalog/reports/)。 |

做生产任务时，按需加读业务决定与操作手册。做评估任务时，按需加读运行时 Manifest、接口协议和操作手册的评估部分。涉及跨线改动时，再读所有权表和 Git 指南。
