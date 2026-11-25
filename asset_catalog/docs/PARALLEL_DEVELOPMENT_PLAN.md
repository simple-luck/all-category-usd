# 双人并行开发计划

> 「目录与文件所有权」为当前分工入口。首批任务顺序保留供追溯，当前优先级见[状态页](../../docs/STATUS.md)。

可以按生产 A、独立评估 B 并行。A 已有可运行的主目录 CLI，B 已有静态历史快照、开发卡和本地 P2 工具。生产交付到正式验收仍需要业务审批，B 的正确性结论仍需要独立 Gold。首轮共同目标是小批可复现、两端可分别测试、一个诊断可定位同一份输入。

按提议将项目发起人视为 A，合作者视为 B。长期 A 同时承担覆盖、去重、分配、生成和成本，任务面明显更大。首轮让 A 只做一个已知类目的可追踪小批和配额预案，B 的等量目标为工程验收、分层抽样及参考流程。后续可让 B 额外负责独立覆盖分析与来源/规格核验工具，继续由 A 负责生产应用。把系统按类别各维护一份端到端流程，会让两人都改同一入口和 Schema，并弱化判断独立性；共享平台单独设岗会占去两人中的一人，当前只需指定共享事项的首责。

## 目录与文件所有权

| 实际路径（相对仓库根） | 状态与负责人 | 另一方修改 | 依赖、输入 → 输出、验收 |
| --- | --- | --- | --- |
| `asset_catalog/catalog.mjs`、`src/{tree-audit,tree-migration,q-audit,review,delivery}.mjs`（以下 `src/` 等均在 asset_catalog 下） | A；导入、受控审核和发布已经验证，试产未达正式交付 | 经 A 审查 | 生产 DB、迁移计划、证据、决定、Markdown → 候选、版本、批准、清单；原始记录保留，隔离小批可重跑并对账 |
| `asset_catalog/data/reviews/{tree_review_20261122.json,category_migration.csv,asset_migration.csv,qcode_review.csv,scope_review.csv,duplicate_review.csv}`、`data/migrations/tree_review_20261122.sql` | A；历史输入与审批迁移已存在 | A 审查；历史改案以追加版本表达 | 历史 ID 和审批 → 新分类状态及保留映射；图、保留和 Q 审查通过 |
| `asset_catalog/templates/spec_template.md`、`site/`、`tests/catalog.test.mjs` | A；模板、物化网页和业务回归可用 | A 审查 | 版本化 Markdown 与生产库 → 浏览、验收、发布测试；生成文件按审批范围发布，快照与正文哈希一致 |
| `asset_catalog/audit-workflow.mjs`、`audit-workbench-cases.mjs`、`src/{audit-baseline,audit-gold,audit-agent-intake,audit-dry-run,audit-evaluation,spec-review-features}.mjs` | B；历史重放、采样及 QA 提取已实现 | B 审查 | 只读快照、分层策略与旧标签 → 卡片、历史结果与统计；种子和案例版本可复现，开发与保留分开 |
| `asset_catalog/audit-p2.mjs`、`src/{audit-p2,audit-evidence}.mjs`、`data/migrations/{audit_ledger,audit_p2,audit_workbench}.sql` | B；P1 可追溯，P2 本地验证，保留集正式评分未实现 | B 首责，涉及交换字段或迁移需双方审查 | 卡片、参考或预测 → 独立账本、校验与错误；无 Gold 指标为 null、错误绑定拒绝 |
| `asset_catalog/review-workbench.mjs`、`src/review-workbench.mjs`、`templates/review-workbench.*`、`tests/{audit-workflow,audit-p2,spec-review-features,workbench-browser}.test.mjs` | B；工作台及浏览器回归已验证，正式人工参考仍缺 | B 审查；A 可使用开发工作台 | 快照、分区账本 → 草稿及人工记录；保存、导出、权限和刷新通过 |
| `asset_catalog/src/{legacy,policy,proposals,wikidata}.mjs`、`data/migrations/001.sql` | 共享，A 首责；B 直接导入工具、去重和解析 | 双方审查 | SQL、历史数据、生产预期 → 通用读写、CSV、证据与校验；旧库、干净库、冻结快照均通过 |
| `asset_catalog/src/{audit-contract,audit-runner,vertex-provider,policy-cards}.mjs`、`audit-p3-{smoke,challenge}.mjs`、`run-p3-vertex.ps1`、`tests/vertex-provider.test.mjs`、`package*.json` | 共享，B 首责；已验证离线及历史 Vertex 冒烟，多策略正式评估待做 | 双方审查 | 冻结绑定、角色及 Provider → 可追溯意见；契约兼容，预算和历史回放可查 |
| `asset_catalog/docs/{DECISIONS,REVIEW_POLICY,POLICY_STATUS_MATRIX}.md`、`docs/ACTIVE_POLICY_MANIFEST.json`（asset_catalog 下）、`data/reviews/p2-policy-cards.json`、交换协议、根 `.gitignore` | 共享；业务负责人审批，A 负责生产映射、B 负责评估绑定 | 双方审查，业务规则需负责人确认 | 生效范围、政策版本和来源 → 审核闸门；草案和正式批准可追溯 |
| `asset_catalog/data/catalog.sqlite`、P0/P1 SQLite、`reports/agent-review/**/private/`、保留集与本地凭证 | 运行数据；生产维护人 A、独立参考和保留集保管人另定，B 仅获授权副本 | 按数据权限；Git 禁止合并活动库 | 受控只读快照 → 各自运行库；哈希、授权和生命周期可核对 |

## 首批分工与依赖（历史）

1. **共享初始约定**。认领分支与负责人，确认政策草案及生产门槛的不同身份，约定 [交换字段](PIPELINE_INTERFACE_CONTRACT.md) 和一个公开的合成样例。A、B 先在不同运行目录开工。现有数据允许重用时，优先以当前已核对的历史 Spec 和 P0 哈希作为复现基准。
2. **A 首批独立任务**。用实际批准的 C492 类型、授权历史快照或合成目录跑候选登记、来源核对、去重、Markdown 更新、校验和发布预演。输出一个带稳定 ID、正文哈希、证据引用及缺口的样本包，以及类别评分、计划量、可核查来源容量和未分配余额表。角色测试可用合成批准；真实批准保持待审。验收为候选、待审、可验收、发布各计数分开，整批重跑不重复计数，B 可按对象键定位 Spec。
3. **B 首批独立任务**。从公开开发卡或自制夹具跑版本冻结、Mock single/dual 和 P2 错误注入；无真实参考输出 null。产出开发抽样说明、去重分组清单、盲标任务包格式、指标表与至少一条可定位错误反馈。提供无需历史私有库的可跑测试；真实样本只由保管人按权限提供。
4. **双方最小接缝**。A 使用只读导出侧做兼容投影；B 只消费冻结包或固定 P0 上下文。约定散列及拒绝错误版本的行为，通过同一公开 fixture 交换。共享代码先走小 PR，新增字段先可选，评估器和生产工具独立回归。现有库可用快照替代往返调用；只有 ABI 或语义变化才共同升级。
5. **首次集成**。B 回传案例键、原始生产键、版本和错误类别。A 提交相应策略改动或人工待审项，生成新 run，再由 B 按固定集合和指标重放。Gold 到位后才开放正式效果比较。配额升级依赖通过审查的物品类型、现实款式供给和优先级。正式试产依赖来源、范围、Q 和当前版本批准。留出正式盲测依赖独立读权限和新增保留评测入口。

需要人工提供的任务集中在政策审批、独立标注、保管权限、数据授权和正式发布。A、B 各自无需等待这些事项即可完成首批工程成果。 [独立验证和人工任务](PARALLEL_READINESS_REPORT.md)
