# Master Proposal v3 · P2 工程实施记录

2026-11-24（北京时间）。基线 Git `73621e2`。用户提供的 v3 已原样安装为 `asset_catalog/docs/MASTER_PROPOSAL.md`，现有业务决定和政策草案保留。仓库未发现旧版同名文件。

## M0–M5 增量结论

| 里程碑 | 结果 | 证据与限制 |
|---|---|---|
| M0 基线 | 完成 | 启动前已有 16/16 测试。只读检查主库与历史账本，未发现可重放的历史模型 provider 配置。 |
| M1 版本和隔离 | 已实施，历史曝光待定 | 版本化规则清单、完整绑定和固定 64 位 SHA-256 十六进制摘要。开发、参考、保留分库，CLI/P2 工作台检查用途，原 P1 用于历史重放。发现 30 张保留卡中 3 张与开发集共享 Spec 哈希，需保管人隔离。文件 ACL 需由部署保管人配置；历史访问不可证明。 |
| M2 政策工具 | 已实施并测试 | 4 张待定政策卡，Chrome 保存草稿，临时库测试提交、重开、修订冲突和未授权拒绝。正式审批事件 0。批准复用只按已配置的适用案例 ID；选项的广域约束映射待实际批准后完善。 |
| M3 评估及证据 | 最小功能通过 | 错 Q、无效目标、缺 Spec 栏位、改哈希、缺证据、无关证据和漏去重均用夹具发现。证据存在性、语义支持和业务批准分列。语义支持来自受控证据包的人工判断，不从 URL 推断。未联网重新查验。 |
| M4 Runner | 离线验收通过 | 对真实开发卡 C021 以 Mock 跑通 CLI；另一项测试用 Mock 检查 reviewer、skeptic 独立输入、challenge、arbiter、重试和复跑。真实 HTTP 适配器存在，未验可用端点、预算和线上输出。 |
| M5 总验收 | 工程回归通过，P3 条件未满足 | 19/19 Node/Chrome。独立参考接口已验证拒绝假 Gold；真实独立 Gold 0。主库、历史账本保持原样。 |

## 实施与复用

- `asset_catalog/src/audit-contract.mjs` 和 Active Policy Manifest 选择 P1.2 草案；逐字节核对三套规则。旧版标签和评价入口继续复用原语义，P2 绑定冻结卡片、快照、规则、证据、Spec，并记录模型、提示和运行。工作台新保存附绑定，旧记录可读。生产 B-1 沿用现实现。
- `asset_catalog/src/audit-p2.mjs`、`asset_catalog/data/migrations/audit_p2.sql` 与 `asset_catalog/audit-p2.mjs` 复用审核账本和评估器新增分库、独立参考、版本校验和评估。保留题准备及污染扫描由保管人负责，P2 禁止在保留分区发起模型调用或正式评价。开发与独立参考文件分开；部署权限是文件读隔离的前提。
- `asset_catalog/src/policy-cards.mjs` 与工作台增量实现候选政策的草稿、提交和凭证审批。规则文本、适用域、例外、例子、哈希、旧事件和审批人保存在审核账本。未自动写入历史或生产。工程回归使用隔离库，未模拟负责人批准。
- `asset_catalog/src/audit-runner.mjs` 保存每次调用的输入、角色、请求配置、原文、结构结果和错误。Model Arbiter 在 triple 模式需独立调用 provider，原 P1 的程序聚合仍可单独参考。网络调用失败有一次重试；重开同批次复用已完成角色，同 ID 不同请求被拒绝。当前按单进程使用账本，尚未声明并行执行的跨进程锁。
- `asset_catalog/src/audit-evidence.mjs` 复用现有 Wikidata 查询记录，将实体事实、批准关系及产品声明支持分开。可记录实际查阅时间和证据段落，未验证时保留待证。测试为确定性和隔离夹具，未把它们计入外部验证。

## 执行与对账

具体 CLI、审查权限和所需文件见 `asset_catalog/docs/WORKFLOW.md`。环境为 Windows、VS Code 内置 Node 24 和 Chrome。以 PowerShell 执行：

```powershell
$env:ELECTRON_RUN_AS_NODE='1'
$suite=@(Get-ChildItem asset_catalog/tests -Filter '*.test.mjs' | ForEach-Object FullName)
& 'D:/Microsoft VS Code/Code.exe' --test @suite | Out-String
```

基线 16 通过。首次 P2 回归 18 通过、1 失败，原因是分库 INSERT 给六列写了五个占位符。更正后全量 19 通过。VS Code Runtime 的 Crashpad 提示未影响命令执行。CLI 分别创建 70 张开发审核卡与 70 张开发独立参考卡，运行 dual mock 评价 1 条，版本拒绝 0、有效人工参考 0、参考一致率 null。历史意见 180 行只读盘点，本次真实模型调用 0。

主库只读统计为 1909 分类、135 资产、119 Spec、46 历史审批、0 发布。历史账本为 100 候选、0 标签、180 意见、12 人工事件。主库 SHA-256 `c0c19d1476aea539882b4f0318336df9541e47184f4d654e4c0047d946b4b8f9`，历史账本 SHA-256 `60a72c86db6391e6dd97fb97ed9226c6738f244bf2a7bfef1c5c51878a9bf93c`，与既有审计对账。测试工作产生临时副本，无生产写入。

## P3 启动门槛

批准实际入组的政策并补足适用域。由独立验证人员完成证据和参考，锁定后再评测。保管人隔离三条重复信号及历史曝光不明材料，并独立配置读权限。获得真实 provider、模型/参数及预算授权后，先做开发集真调用冒烟，再对开发样本开始单/多模型对照。当前未执行 P3–P6。
