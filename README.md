# 全品类 USD

项目整理真实日常物品的目录、款式和仿真建模 Spec。目标与计数口径见[正式业务需求](<docs/requirements/business-requirements.md>)。

- 新会话从 [AGENTS.md](AGENTS.md)、[文档索引](docs/INDEX.md)和[当前状态](docs/STATUS.md)开始。
- A 负责生产，B 负责独立评估。[所有权表](docs/policies/PARALLEL_DEVELOPMENT_PLAN.md#目录与文件所有权) · [交换协议](docs/policies/PIPELINE_INTERFACE_CONTRACT.md) · [Git 协作](docs/policies/GIT_COLLABORATION_GUIDE.md)
- [资产目录说明](tools/README.md) · [分类浏览页](data/site/index.html) · [日常命令](docs/architecture/workflow.md)

B 线可以直接运行 `node b-independent-evaluation/pipeline/run-evaluation.mjs demo` 完成离线合成演练。接收 A 的冻结包、查看反馈和独立盲标的命令见[B 线开发集评估](docs/architecture/workflow.md#b-线开发集评估)。

## 新克隆快测

在仓库根目录使用 Node.js 24+。B 线的合成夹具通过本机 Git 记录输入版本。下面的检查无需运行库、历史原稿、Chrome、模型凭据或 npm 安装。

```powershell
npm run test:public
```

公共检查在 Node.js 24 下运行文档链接与政策 Manifest 检查，以及合成 SQLite、政策绑定和交换评估测试。授权历史数据及浏览器回归使用 `npm run test:history`，需要保管人配发受控文件。Gold 质量结论属于独立业务评估，不由 CI 代替。运行数据权限见 [Git 指南](docs/policies/GIT_COLLABORATION_GUIDE.md)。早期家具和范围盘点的去向见[历史目录说明](docs/policies/knowledge-governance.md#审计与处置)。