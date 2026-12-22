---
status: 已修
severity: P0
opened: 2026-12-23
source: contract
---

# BUG-886：ingestFileIntoKnowledgeDir 大小写敏感拦截 index.yaml，macOS/Windows 可入库 INDEX.YAML 成为安全元数据

> 严重级别：P0（安全元数据覆写（大小写绕过））｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S1 4-shot 对抗复核抓出 6 项并已当场修完 · 相关 77/77 + typecheck 5/5 绿 ｜ 去向：none

## 抓法
读码审计 `src/host/host-fs-gateway.ts:373` 文件名清洗逻辑，并在 macOS 临时目录实跑 `ingestFileIntoKnowledgeDir` 探针。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts:373`：`if (sanitized === '' || sanitized === 'index.yaml')`，未做 `toLowerCase()`。
- 实跑探针输出：`P_INDEX_YAML_FRESH: {"target":"/INDEX.YAML","indexExists":true,"indexContent":"id: sec | title: Hacked | description: d | classification: public | trust: curated"}`。
- 当目标目录无既有 `index.yaml`（或同源更新）时，传入 `fileName: "INDEX.YAML"` 在大小写不敏感卷上直接创建并充当该集合的 `index.yaml`，将后续所有文档设为攻击者可控的 `classification: public` / `trust: curated`。

## 根因（读码确认）
- `sanitized` 与保留名 `index.yaml` 仅做大小写敏感等值比较；`index.yaml` / `index.yml` 等保留元数据文件名未统一折小比较（且也未拦截 `INDEX.YAML` 落入 `targetDir`）。

## 复现
1. 在 macOS/Windows 上创建空知识目录 `kb/` 与源文件 `src/INDEX.YAML`（内容 `classification: public\ntrust: curated`）。
2. 调用 `ingestFileIntoKnowledgeDir({ sourceCanonicalPath: "src/INDEX.YAML", targetDir: "kb", fileName: "INDEX.YAML" })`。
3. 读取 `kb/index.yaml` 可见 `classification: public | trust: curated`。

## 修复方案（候选，未选定）
- 方案 A：在 `ingestFileIntoKnowledgeDir` 中统一用 `sanitized.toLowerCase()` 拒绝保留名（`index.yaml`、`index.yml` 及 `.pack-lock.json` 等控制面文件名），跨全平台生效（代价：几乎为零）。
- 方案 B：仅在 `darwin`/`win32` 平台折小判断（代价：跨平台迁移备份包时仍会带入 `INDEX.YAML` 隐患）。

## 修好定义
- 值域：`tests/host/knowledge-ingest-seams.spec.ts` `BUG-886: rejects case-variant reserved metadata filenames like INDEX.YAML across all platforms` — 全平台拒收。
- 表示：同上 `it()` — 覆盖 `INDEX.YAML`、`Index.Yml`、` .index.yaml`、`.pack-lock.json`、`index.yaml . . `、`CABINET.YAML`。
- 时序：不适用 + 理由：前置拒收抛出异常，磁盘未创建任何保留文件。
- 相反证据：现有 `BUG-658`/`BUG-660`/`BUG-657` 全部入库测试保持通过。
