# 全品类 USD

项目整理真实日常物品的目录、款式和仿真建模 Spec。目标与计数口径见[正式业务需求](<docs/bulk-asset-spec-requirements(1).md>)。

- 新会话从 [AGENTS.md](AGENTS.md)、[文档索引](docs/INDEX.md)和[当前状态](docs/STATUS.md)开始。
- A 负责生产，B 负责独立评估。[所有权表](asset_catalog/docs/PARALLEL_DEVELOPMENT_PLAN.md#目录与文件所有权) · [交换协议](asset_catalog/docs/PIPELINE_INTERFACE_CONTRACT.md) · [Git 协作](asset_catalog/docs/GIT_COLLABORATION_GUIDE.md)
- [资产目录说明](asset_catalog/README.md) · [分类浏览页](asset_catalog/site/index.html) · [日常命令](asset_catalog/docs/WORKFLOW.md)

## 新克隆快测

在仓库根目录使用 Node.js 24+。下面的检查无需运行库、历史原稿、Chrome、模型凭据或 npm 安装。

```powershell
npm --prefix asset_catalog run test:public
```

公共检查在 Node.js 24 下运行文档链接与政策 Manifest 检查，以及合成 SQLite、政策绑定和交换评估测试。授权历史数据及浏览器回归使用 `npm --prefix asset_catalog run test:history`，需要保管人配发受控文件。Gold 质量结论属于独立业务评估，不由 CI 代替。运行数据权限见 [Git 指南](asset_catalog/docs/GIT_COLLABORATION_GUIDE.md)。早期家具和范围盘点的去向见[历史目录说明](docs/KNOWLEDGE_GOVERNANCE.md#审计与处置)。