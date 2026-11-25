# 多 Agent 审核 P0 与 P1

> P0/P1 历史重放入口。当前 P2 评估命令和隔离边界见[操作手册](WORKFLOW.md)。

生产审批沿用现有 `reviews`、`q_mappings`、`duplicate_decisions` 和 `publications`。审核案例、独立意见和人工标签保存在独立 `review.sqlite`。P1 工具把生产库和一致性快照以只读方式打开。

## 日常入口

先阅读[规则草案与负责人审批事项](REVIEW_POLICY.md)，再打开[开发集卡片](../reports/agent-review/p1/cards.html)。卡片显示来源、关联记录和待判问题，Agent 意见独立保存在运行报告中。负责盲测保管的人使用 `holdout/` 下的 30 张卡；调参和开发评估只使用开发集。目录分离是工作流程隔离，本地文件权限由项目负责人管理。

每条人工标签用真实审查者 ID，`role` 为 `labeler` 或 `adjudicator`。填写 `action`、`rule_ids`、卡片中的 `evidence_ids`、`reason` 和 `dispute_kind`（`none`、`policy`、`fact`）。改挂或合并还需给 `target_category_id`。同一身份对同一案例只记一份标签。争议项以及 Q 或去重案例需要独立双标，分歧由第三位裁决者记录结论。

```powershell
node asset_catalog/audit-workflow.mjs schema-inspect --out asset_catalog/reports/agent-review/p0/live-schema.json
node asset_catalog/audit-workflow.mjs context --db asset_catalog/reports/agent-review/p0/catalog.sqlite --type spec --id ruler_triangular_scale@1
node asset_catalog/audit-workflow.mjs build-cases
node asset_catalog/audit-workflow.mjs label-import --input human-labels.json
node asset_catalog/audit-workflow.mjs gold-export
node asset_catalog/audit-workflow.mjs dry-run --count 20 --evidence asset_catalog/reports/agent-review/p1/wikidata-evidence.json --out asset_catalog/reports/agent-review/p1/dry-run.json
node asset_catalog/audit-workflow.mjs evaluate --input asset_catalog/reports/agent-review/p1/dry-run.json --out asset_catalog/reports/agent-review/p1/evaluation.json
```

负责人批准规则后提供含 `policy_version`、`policy_sha256`、`reviewer`、`reviewed_at` 和 `decision: "approved"` 的 JSON 给 `gold-export --policy-approval`。规则版本和字节哈希必须匹配。获准的病例标签仍独立于生产审批。规则草案、证据缺失、分歧及无人标注的案例均保留相应状态。

## 执行与重放

快照命令使用 SQLite Backup API。新快照指定新的 `--out` 目录。构建病例时用 `--db` 指向快照，用 `--manifest` 指向它的清单。使用新的独立 `--ledger` 保存不同快照或规则版本的审核。机械预演逐条提交，按版本复用已保存结果，Wikidata 在线查证可显式使用 `--online true`，沿用现有有界重试工具。独立 AI 意见由 `agent-import --input 文件A,文件B --run agent-p1-批次名` 导入。汇总保留来源、反证、影响范围和未解决问题。

P1 只生成建议和评估。全量任务编排、持续派发模型、全局限流与生产应用门槛将在人工校准后接入。
