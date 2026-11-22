# 日常物品资产目录

日常维护入口为 `catalog.mjs`，主数据存于 [catalog.sqlite](data/catalog.sqlite)。用 `render-site` 重建[分类网页](site/index.html)。项目原网页和原始归档供追溯。运行环境为 Node.js 24+，SQLite 使用 `node:sqlite`，无需安装 npm 依赖。

- [执行与重跑记录](../WORKLOG.md)
- [业务规则和待审决定](docs/DECISIONS.md)
- [候选登记、审核与交付命令](docs/WORKFLOW.md)

生成的网页含内部来源和型号，用于项目审查。对外交付使用发布目录中的规格与清单。
