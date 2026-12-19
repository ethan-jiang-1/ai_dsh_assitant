---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-689：多集合子目录入库重名冲突时丢失子目录前缀写到知识库根，且 slugifyIngestSource 对 README.md 碰撞

> 严重级别：P1（文档落盘位置逃出目标集合目录并引发错误归档）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S2 回归 6/6 绿 · 相关 knowledge/ingest 7 文件 35/35 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本向多集合子目录 `market/` 连续两次入库同名文件，实跑第二次落盘到 `<kb>/README-...md`（逃出 `market/`），并读码确认 `slugifyIngestSource` 仅取末段。

## 现象与现场证据
- 读码检查 [host-fs-gateway.ts](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L443)（`finalRel = candidate`）与 [ingest-target.ts](../../packages/dsh-smart-assistant/src/core/knowledge/ingest-target.ts#L185)（`slugifyIngestSource`）。
- 实跑 PoC（`PoC3`）：向多集合子目录 `market/` 连续入库同名文件，第二次冲突落盘路径 `ing2.targetAbsPath` 落在 `<kb>/README-2026-12-19-b.md`（`inside marketDir? false`）。

## 根因（读码确认）
- 重名退避循环生成的 `candidate` 仅含叶文件名，直接覆盖了原本带子目录前缀的 `finalRel`；`slugifyIngestSource` 仅取路径最后一段（`.pop()`），导致不同交付物的 `README.md` 全部碰撞为 `readme`。

## 复现
1. 在多集合知识库的子集合目录 `market/` 连续两次调用 `ingestFileIntoKnowledgeDir` 传入同名文件。
2. 观察第二次写入到父级 `<kb>/` 根目录而非 `market/`。

## 修复方案（候选，未选定）
- 方案 A：区分 `targetDir` 与叶文件名 `candidate`，`finalRel` 统一由 `relative(indexDir, targetAbsPath)` 计算，并对 `README.md` 拼入父目录名生成 slug（代价：调整同名文件默认命名）。
- 方案 B：保持 `README.md` 文件名不变，仅修正 `finalRel` 计算并断言落盘路径位于 `targetDir` 内（代价：不解决多个交付物 `README.md` 共享 stem 误归档）。

## 修好定义

1. 多集合子目录重名冲突时 finalRel 保持子集合相对路径（仍在 targetDir 内），不逃到知识库根。
2. slugifyIngestSource 对 README.md 带上父目录名（两个交付物的 README 生成不同 slug）。
3. 回归覆盖上述两条。

## 修复落地（2026-12-20）

- 变更：`src/host/host-fs-gateway.ts` 重名退避分支 `finalRel = relOf(join(input.targetDir, candidate))`（保留子集合相对路径）；`src/core/knowledge/ingest-target.ts` `slugifyIngestSource` 对 README 叶名带上父目录段。
- 回归：`tests/core/knowledge-round1-s2.spec.ts` BUG-689：两次 multi-collection README 落盘都留在 `market/` 下；两个交付物 README slug 不同。
