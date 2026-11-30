# `checks/gates/` — V2 16 条精兵门禁纯核

> 全集规则、编号与证据层级见 [`docs/policy.md`](../../docs/policy.md)。

| 文件 | 守卫主题 |
|---|---|
| `architecture-boundary.mjs` | 门禁 1–4：核心零硬编码示范席位 ID、`cabinet-core` 零 DSH 依赖、零非闭包实验包硬依赖、生产代码零裸 `node:fs` / 空 `catch` / 裸 `JSON.parse` / `as unknown as`；门禁 2 第 5 条护栏：function 插件入口只具名导出且禁 `export default` |
| `vendor-release.mjs` | 门禁 5 & 6a：`vendor/dsh` pin 簿记一致、git tag 版本对齐（豁免 `archive/*`）与安装手册校验 |
| `resolution.mjs` | 门禁 6b & 元检查：`@deepseek-ai/*` import 与 `tsconfig.tsx.json` 解析入口一致、`verify-checks.mjs` 接线零漏接 |
| `build-freshness.mjs` | 门禁 7：Node + Browser 双端 `tsdown` scratch 字节新鲜度与 classic-script 安全 |
| `composition.mjs` | 门禁 8：`cordis.patch.yml` YAML 合法、预设/宿主闭包、vendor 覆写台账、导出子路径与 headless 禁用 `cabinet-roster` |
| `safety-isolation.mjs` | 门禁 9–10 & 11b：双 home 不碰 `~/.dsh`、临时目录落 `runtime/tmp/`、跟踪内容零宿主机绝对路径与超大体积 |
| `commit-safety.mjs` | 门禁 11a：`.gitignore` 与索引零凭证/运行态/本地环境文件泄漏 |
| `self-containment.mjs` | 门禁 12：发布包源码与 `lib/**/*.{js,d.ts}` 自闭合，零 `vendor/` 越界且零未打包 `cabinet-core` 泄漏 |
| `docs-collab.mjs` | 门禁 13–15 与 16 的技能半边：Markdown 断链、`docs/` 禁回链 `_backlog/`、计划/提案卡索引一致、技能 frontmatter 与策展技能纯英文 |
| `notes.mjs` | 门禁 16 的 Agent Note 半边：`{lifecycle}/{class}/` 封闭树、头部块/状态文法/骨架/强制备选、归档元数据与只追加封条 |
| `shared.mjs` | 跨门禁只读遍历原语 |
