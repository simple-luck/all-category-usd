# 日常物品资产目录

日常维护入口为 `catalog.mjs`，主数据存于 [catalog.sqlite](data/catalog.sqlite)。用 `render-site` 重建[分类网页](site/index.html)。项目原网页和原始归档供追溯。运行环境为 Node.js 24+，SQLite 使用 `node:sqlite`，无需安装 npm 依赖。

在目录网页点击「浏览已有规格」，展开某条款式，再点击「查看规格正文」。阅读页显示 SQLite 中的当前完整规格版本，并提供原始 Markdown。数据库表 `category_nodes` 存分类，`assets` 存款式，`spec_versions` 按款式和版本保存 Markdown。

- [执行与重跑记录](../WORKLOG.md)
- [业务规则和待审决定](docs/DECISIONS.md)
- [候选登记、审核与交付命令](docs/WORKFLOW.md)

生成的网页含内部来源和型号，用于项目审查。对外交付使用发布目录中的规格与清单。
