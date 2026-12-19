---
status: 已修
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-688：ingestFileIntoKnowledgeDir 未转义 YAML 特殊字符且 discoverKnowledgeDirectory 解析失败后 fail-open 降级为 internal/curated

> 严重级别：P0（含特殊字符的文件名即可抹除 confidential 密级与 external-untrusted 标记）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S2 回归 6/6 绿 · 相关 knowledge/ingest 7 文件 35/35 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本以 `fileName: '{q4-secret.md'` 调用 `ingestFileIntoKnowledgeDir`，实跑生成未转义 `index.yaml` 并让 `discoverKnowledgeDirectory` fail-open 返回默认 `internal`/`curated`。

## 现象与现场证据
- 读码检查 [host-fs-gateway.ts](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L508)（手工拼接 `` `  - ${finalRel}` ``）与 [catalog.ts](../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L272)。
- 实跑 PoC（`P4_yaml_failopen`）：以 `fileName: "{q4-secret.md"`、`classification: "confidential"`、`trust: "external-untrusted"` 入库后，落盘 `index.yaml` 含未加引号的 `  - {q4-secret.md`；随后 `discoverKnowledgeDirectory` 吞掉解析异常，返回 `[{ id: "kb4", cls: undefined, trust: undefined, untrusted: [] }]`（运行态按默认 `internal`/`curated` 放行）。

## 根因（读码确认）
- 写入侧用字符串模板拼接 YAML 列表项而非 `yaml.stringify`；读取侧在 `index.yaml` 存在但损坏时 fail-open 回退为默认 `internal`/`curated` 而非 fail-closed。

## 复现
1. 调用 `ingestFileIntoKnowledgeDir` 传入 `fileName: "{q4-secret.md"`、`classification: "confidential"`、`trust: "external-untrusted"`。
2. 调用 `discoverKnowledgeDirectory`，观察 `classification`、`trust`、`untrustedFiles` 全部丢失。

## 修复方案（候选，未选定）
- 方案 A：`ingestFileIntoKnowledgeDir` 全面改用 `yaml.stringify` 序列化 `index.yaml`，`discoverKnowledgeDirectory` 遇到已存在但解析失败的 `index.yaml` 时 fail-closed（按 `confidential` + `external-untrusted` 锁定或拒绝暴露）（代价：损坏的旧 `index.yaml` 会阻断外联访问直至修复）。
- 方案 B：同时在文件名清洗阶段剥离 YAML 结构字符并在写盘前执行 `parseYaml` 往返自检（代价：微调含特殊符号文件名的落盘名）。

## 修好定义

1. 新 index.yaml 用 yaml stringify 序列化，文件名含 YAML 特殊字符也能写后读回。
2. 已存在但解析失败的 index.yaml → discoverKnowledgeDirectory 返回 fail-closed 的 confidential + external-untrusted（无文档则 []），不再降级为 internal/curated。
3. 回归覆盖 PoC4 场景。

## 修复落地（2026-12-20）

- 变更：`src/host/host-fs-gateway.ts` 新 index 改用 `stringifyYaml(newDoc)`（不再字符串拼 YAML）；`src/core/knowledge/catalog.ts` discover 对存在但不可解析/畸形 `index.yaml` 走 `lockedDown()`（confidential + external-untrusted；无文档则 []），不再回退 internal/curated。
- 回归：`tests/core/knowledge-round1-s2.spec.ts` BUG-688：`{q4-secret.md` 写入后 discover 仍为 confidential/external-untrusted；损坏 index 仍锁定。
