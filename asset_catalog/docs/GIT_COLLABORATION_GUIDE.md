# Git 协作指南

| 分支 | 状态与用途 |
| --- | --- |
| `main` | GitHub 与本地均为 `73621e235ff28d326b6d98ddf6b59a1cddb14458`。已提交代码构成共同基线，完整历史测试还需受控材料。 |
| `feature/spec-pipeline` | 本机已创建，共同基线，A 的初始分支。 |
| `feature/evaluation-pipeline` | 本机已创建，共同基线，B 的初始分支。 |

此次查询 GitHub 只返回 `main`。使用上表的分支名符合作业给出的约定。当前机的原工作区仍有前人 P2/P3 改动。两人用不同电脑时各 clone，当前机也可在另一空目录做隔离 clone。若同机确需复用对象，再按现有本地分支创建独立 worktree；有当前的脏工作区时继续留在原工作区，不靠切换或 stash 移动这些改动。

## A 从自己的电脑启动

```powershell
# 在你有权限的父目录执行，目标目录为新目录。
git clone https://github.com/simple-luck/all-category-usd.git usd-spec
Set-Location usd-spec
git fetch --prune origin
git switch -c feature/spec-pipeline 73621e235ff28d326b6d98ddf6b59a1cddb14458
git log -1 --oneline
git status --short --branch
node --version
$run = Join-Path ([System.IO.Path]::GetTempPath()) ('usd-spec-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $run | Out-Null
node asset_catalog/catalog.mjs init-db --db (Join-Path $run 'catalog.sqlite')
node asset_catalog/catalog.mjs --help
```

将批准配发的生产快照用 SQLite backup 或离线快照方式写入另一个运行文件，保留源校验值。真实库、历史 HTML、原始 Spec 缺省不随 clone 提供。生产稳定入口仍可用 Node 24 的 SQLite。需要完整审计测试时配发对应档案。

## B 从自己的电脑启动

```powershell
git clone https://github.com/simple-luck/all-category-usd.git usd-eval
Set-Location usd-eval
git fetch --prune origin
git switch -c feature/evaluation-pipeline 73621e235ff28d326b6d98ddf6b59a1cddb14458
git log -1 --oneline
git status --short --branch
node --version
node --input-type=module -e "import assert from 'node:assert/strict'; import {evaluateGold} from './asset_catalog/src/audit-evaluation.mjs'; const r=evaluateGold([{case_id:'synthetic',task_type:'SPEC_QA',label:null}],[{case_id:'synthetic',decision:'pending'}]); assert.equal(r.human_labeled_cases,0); assert.equal(r.decision_agreement.rate,null); console.log('Synthetic evaluation smoke passed')"
$run = Join-Path ([System.IO.Path]::GetTempPath()) ('usd-eval-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $run | Out-Null
```

`audit-workflow.mjs` 访问历史库时应指定获授权的路径。上述合成快测可在只含已提交代码的环境执行。若对应远程 feature 分支经授权发布后已存在，首次 clone 用 `git switch --track origin/feature/evaluation-pipeline` 或 A 对应名称。当前基线无 `audit-p2.mjs`。在共享增量经评审进入 `origin/main` 后，先合并基线更新，再执行：

```powershell
git fetch origin
git merge origin/main
node asset_catalog/audit-p2.mjs policy
# 保管人提供授权的开发源账本路径。运行前验证文件 SHA-256。
$sourceLedger = Read-Host '输入已授权的开发源账本完整路径'
node asset_catalog/audit-p2.mjs partition $sourceLedger (Join-Path $run 'review.sqlite') development review
node asset_catalog/audit-p2.mjs partition $sourceLedger (Join-Path $run 'reference.sqlite') development reference
```

从仓库根目录运行 `npm --prefix asset_catalog test` 执行纯代码快测，配发受控文件及 Chrome 后运行 `npm --prefix asset_catalog run test:history`。合成数据按同一 schema 制作且标注来源。只有要运行 Vertex 入口且已取得运行授权时，按锁文件安装 SDK 并准备独立凭据。工作台或 Chrome 回归依赖配套历史输入及 Chrome；运行合成快测无需私有模型配置。

## 发布与同步顺序

1. 原工作区维护人确认并逐文件评审 P2/P3 增量。至少将 P2 入口、源、SQL、规则、测试及相互依赖的工作台变更作为一个可运行提交序列，通过安全扫描后经共享 PR 进入 main。P3 的可分享代码、锁文件、脱敏报告按依赖另审。随后 A、B 合并更新。原工作区未提交内容不能通过 `git fetch` 取得。
2. 每人对自己的分支小步提交。使用 `git status --short`、`git diff --check`、`git add -- <明确路径>`、`git diff --cached --stat`、`git diff --cached`，确认无运行库、凭据、保留材料、大型产物及未经授权的来源。当前 ignore 不覆盖通用 `.env`、任意 JSON 配置和所有自定义 SQLite 名称。Git 历史中旧初始提交包含 `asset_catalog/data/catalog.sqlite`，当前版本已移除。授权扩大访问范围前须审查历史权限。
3. 取得发布授权后，A 运行 `git push -u origin feature/spec-pipeline`，B 运行对应评价分支命令。向 main 提交 PR，写明输入快照摘要、运行命令和结果、共享变更、兼容性、数据权限和回滚方式。另一方审查，涉及业务规则时由负责人审批，涉及保留集时由保管人审批。合并前 `git fetch origin`、`git merge origin/main`，重跑受影响功能与共享接缝回归。
4. 遇到冲突，先用 `git status` 确认冲突文件并找所有权负责人。SQL、政策和协议按业务语义协调追加版本，二进制运行库从批准快照重建。解决后 `git add -- <已解决文件>`、`git diff --cached --check`、完成 merge 并重验。暂不继续时仅在此次 merge 起始工作区干净的情况下使用 `git merge --abort`；保留双方可追溯版本，禁止强推。
5. 集成最低要求为 Node 24、纯代码合成 smoke、授权历史数据可选回归、能读旧版示例、错误绑定拒绝、Gold 缺失时 null、独立目录前后哈希对账、来源和政策批准能追溯。两条分支各自的 PR 和运行结果均验证后再合并。当前 Git 基线的缺数据失败应记录在案；共享 P2 PR 优先把快测与受控历史回归分开。双方先对共享协议、Provider、政策和 SQL 在同一 PR 中确认合并顺序及回滚方式。
