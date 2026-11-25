# 全品类 USD

项目整理真实日常物品的目录、款式和仿真建模 Spec。目标与计数口径见[正式业务需求](<docs/bulk-asset-spec-requirements(1).md>)。

- 新会话从 [AGENTS.md](AGENTS.md)、[文档索引](docs/INDEX.md)和[当前状态](docs/STATUS.md)开始。
- A 负责生产，B 负责独立评估。[所有权表](asset_catalog/docs/PARALLEL_DEVELOPMENT_PLAN.md#目录与文件所有权) · [交换协议](asset_catalog/docs/PIPELINE_INTERFACE_CONTRACT.md) · [Git 协作](asset_catalog/docs/GIT_COLLABORATION_GUIDE.md)
- [资产目录说明](asset_catalog/README.md) · [分类浏览页](asset_catalog/site/index.html) · [日常命令](asset_catalog/docs/WORKFLOW.md)

## 新克隆快测

在仓库根目录使用 Node.js 24+。下面的检查无需运行库、历史原稿、Chrome、模型凭据或 npm 安装。

```powershell
node --test asset_catalog/tests/handoff.test.mjs
node scripts/check-project-docs.mjs
```

授权历史数据及浏览器要求见 [Git 指南](asset_catalog/docs/GIT_COLLABORATION_GUIDE.md)。早期家具、范围盘点和受控文件的去向见[历史目录说明](docs/KNOWLEDGE_GOVERNANCE.md#审计与处置)。
