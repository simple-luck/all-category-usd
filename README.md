# 全品类 USD

本仓库维护日常物品分类、款式资产、Spec 和审核记录。[业务需求](<docs/bulk-asset-spec-requirements(1).md>)定义收录与验收范围。[方案 B 工作记录](WORKLOG.md)记录每阶段的结果和执行命令。

## 双人开发

- A 负责分类、款式、配额及 Spec 生产。[生产启动 Prompt](asset_catalog/docs/SPEC_PIPELINE_START_PROMPT.md)
- B 负责抽样、独立人工参考、自动评估及回归。[评估启动 Prompt](asset_catalog/docs/EVALUATION_PIPELINE_START_PROMPT.md)
- 双方从同一版 main 开发，共同审查政策、协议和迁移。[分工](asset_catalog/docs/PARALLEL_DEVELOPMENT_PLAN.md) · [交换协议](asset_catalog/docs/PIPELINE_INTERFACE_CONTRACT.md) · [Git 启动命令](asset_catalog/docs/GIT_COLLABORATION_GUIDE.md)
- Node.js 24 下运行 `npm --prefix asset_catalog test` 即可验证新克隆。配发受控历史文件及 Chrome 后，运行 `npm --prefix asset_catalog run test:history` 执行完整回归。[架构审计](asset_catalog/docs/PROJECT_ARCHITECTURE_AUDIT.md) · [验证记录](asset_catalog/docs/PARALLEL_READINESS_REPORT.md)


## 从哪里开始

| 目的 | 入口 |
| --- | --- |
| 运行分类库、校验和生成网页 | [资产目录说明](asset_catalog/README.md) |
| 浏览分类与已有 Spec | [分类网页](asset_catalog/site/index.html) |
| 启动审核工作台 | [工作台说明](asset_catalog/docs/P1.1_WORKBENCH.md) |
| 了解当前人工审核计划 | [P1.3 人工审核减量方案](asset_catalog/docs/P1.3_GOLD_REVIEW_PLAN.md) |
| 查数据库快照与历史对账 | [P0 基线报告](asset_catalog/reports/agent-review/p0/P0.md) |

## 目录和数据归属

| 路径 | 保存内容 |
| --- | --- |
| [docs/](docs/) | 业务要求、实施规范、历史分类输入。 |
| [asset_catalog/](asset_catalog/) | 当前项目代码、数据库、审核规则和测试。主数据在 `data/catalog.sqlite`，历史输入在 `data/raw/`。 |
| [asset_catalog/reports/agent-review/](asset_catalog/reports/agent-review/) | 多 Agent 审核基线和成果。P0 快照用于复现旧案例，P1 的 `review.sqlite` 保存人工标注与 Agent 意见。路径虽在 reports 下，两份数据库都是运行依赖。 |
| [asset_catalog/site/](asset_catalog/site/) | SQLite 生成的浏览页、网页数据和逐款 Spec 阅读页。 |
| [taxonomy/](taxonomy/) | Git 已跟踪的早期分类树、导出和协作记录。 |
| [furniture-pilot/](furniture-pilot/) | 家具小试点、样本输入及 8 份 Spec。 |
| [furniture-delivery-100/](furniture-delivery-100/) | 家具 100 款批次的调研、输入、生成脚本和 Spec。该批次与当前主库的正式发布计数分别记录。 |
| [furniture-research/](furniture-research/) | 家具研究证据，包括目录索引、提取文本和原始商品页。 |
| [outputs/scope-planning/](outputs/scope-planning/) | 范围盘点表、人工审查记录和合并脚本。脚本引用该目录的固定路径。 |

## 清理候选

给合作者提交的内容见 [GitHub 协作提交清单](docs/GITHUB_HANDOFF.md)。

2026-11-24 盘点。Git 已忽略根目录运行日志 `debug.log`。其他条目按用途核对后再归档或移除。

| 候选 | 核对与处理方案 |
| --- | --- |
| `furniture-delivery-100/furniture_specs_100.zip` | ZIP 的 100 个文件与同目录 `specs/` 逐项 SHA-256 一致。若 ZIP 已用作交付留档，移入交付归档。若只用于下载，可以从现有正文重新打包。 |
| `asset_catalog/reports/agent-review/p0/recovered.sqlite` | P0 的恢复演练副本。可考虑归档该副本，保留演练报告和工作台依赖的 `p0/catalog.sqlite`。 |
| `asset_catalog/site/` | 可用 `node asset_catalog/catalog.mjs render-site` 重建。其中入口与快照已在 Git 跟踪中，应先确定是否继续提供无需启动服务即可查看的页面，再调整生成文件的提交策略。 |
| `furniture-research/` | 约 429.54 MiB，其中 393 份 HTML 约占 429.06 MiB。优先做带文件清单、SHA-256 和来源映射的独立证据归档，确认可读、可恢复后再收缩工作区。索引与提取文本留在仓库内。 |

两批家具 Spec 可按批次归档。小试点的 8 个文件名均未在 100 款包中找到同名项，需另做内容与来源对账后才考虑合并。范围盘点包含人工输入，归档时须保留表单、代码和运行入口。主库、原始归档、迁移快照、工作台账本和人工决定都需保留。
