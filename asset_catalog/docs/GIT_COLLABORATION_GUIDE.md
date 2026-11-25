# Git 协作指南

| 工作 | 分支 |
| --- | --- |
| 生产 A | `feature/spec-pipeline` |
| 独立评估 B | `feature/evaluation-pipeline` |
| 跨线共享变更 | 从共同基线开 `codex/<主题>`，分别由所有权人审核 |
| 共同基线 | `origin/main`，按实际提交核对，[当前状态](../../docs/STATUS.md)记录最近核对结果 |

两人用不同克隆或独立 worktree。已有未提交改动时保留原工作区，新工作从干净基线另起。当前文件归属见[所有权表](PARALLEL_DEVELOPMENT_PLAN.md#目录与文件所有权)。

## 从干净工作区启动

```powershell
git clone https://github.com/simple-luck/all-category-usd.git usd-catalog
Set-Location usd-catalog
git fetch --prune origin
git branch -r
git switch --track origin/feature/spec-pipeline
git status --short --branch
git rev-parse HEAD
node --version
node --test asset_catalog/tests/handoff.test.mjs
node scripts/check-project-docs.mjs
```

B 使用 `origin/feature/evaluation-pipeline`。本地已有对应分支时切到该分支并核对远端，能快进的干净分支用 `git merge --ff-only`。首次创建尚未发布的分支时用 `git switch -c <分支> origin/main`。保留本地独立提交，按 PR 合并约定解决分叉。

## 运行材料

Node.js 24 快测无需模型凭据、历史 SQLite 或 Chrome。拿到授权后对活动库使用 SQLite backup 生成离线副本，记录来源和 SHA-256。生产测试用独立运行目录，`validate` 显式传 `--db --out --reviews`。B 由保管人配发对应分区和数据，参考库、开发库、保留集分开保管。命令、SDK 与授权条件见[操作手册](WORKFLOW.md)。有配套历史文件、Chrome 和安装依赖后可运行 `npm --prefix asset_catalog run test:history`。

## PR 与合并

1. 核对 `git status --short` 和 `git diff --check`。按明确路径暂存，审查 `git diff --cached --stat` 和 `git diff --cached`。运行库、受控材料、保留集、凭据和未经授权的来源独立分发，部分自定义文件名需要人工排除。早期 Git 历史曾跟踪主库，扩大发放权限前先审查历史。
2. 提交并按授权推送工作分支，向 main 开 PR。说明输入来源与版本、实际命令、结果、兼容性、人工决策和回滚。共享 Schema、政策、接口和指令由双方审查；业务批准及 Gold 由各自负责人确认。
3. 合并前同步 `origin/main`，跑受影响测试及共享接缝。SQL、政策和协议冲突由所有权人协调，运行库从授权快照重建。保留双方可追溯版本，禁止强推和无授权合并。
