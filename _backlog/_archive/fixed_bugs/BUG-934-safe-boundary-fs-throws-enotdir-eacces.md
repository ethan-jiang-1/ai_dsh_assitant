---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-934：SafeBoundaryFs 在 ENOTDIR/EACCES 下直接抛未捕获异常，违背全类型化 ReadResult 契约

> 严重级别：P1（异常逃逸 / 契约违背）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S5 4-shot 对抗复核抓出 #1–#10（未索引同级机密目录、目标 skills/knowledge 软链与 boundaries、routines/matters 软链与 EACCES、telemetry 恶意字段形状、散文隔开缩进父子与重复 Undo 定位、标点噪声与 4 字中文证据、DREAM_JOURNAL_LIMIT 死常量、假绿测试加固）已当场修齐；#10（addDreamSuppression 调用顺序）纳入紧邻的 S6 统一前置守卫 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/safety/fs.ts:142,157,177`。

## 现象与现场证据
- 源码 `fs.ts:142`（`remove`）、`:157`（`list`）与 `:177`（`resolveInside`）直接调用 `lstatSync(walked, { throwIfNoEntry: false })`，未包 `try/catch`。
- `throwIfNoEntry: false` 只抑制 `ENOENT`，不抑制 `ENOTDIR`（父路径段是普通文件）或 `EACCES`。

## 根因（读码确认）
- 依赖 `throwIfNoEntry: false` 而误以为 `lstatSync` 永不抛错，破坏了模块头“所有失败均返回类型化 ReadResult”的不变量。

## 复现
1. 将 `advisors/<seat>/topics` 创建为普通文件而非目录（或置为 `chmod 000`），调用 `SafeBoundaryFs.readText` / `list` / `resolveRegularFile`，观察抛出未捕获 `ENOTDIR` / `EACCES`。

## 修复方案（候选，未选定）
- 方案 A：在 `resolveInside`/`remove`/`list` 中统一用 `try/catch` 捕获文件系统错误并转为 `unreadable` `ReadResult`（代价：极小）。
- 方案 B：要求每个上游调用点自行 `try/catch`（代价：违背 `SafeBoundaryFs` 自身契约且易遗漏）。

## 修好定义
- 值域：`tests/core/safety-fs.spec.ts` `BUG-934` — 以普通文件充当父路径触发 ENOTDIR，验证 readText/list/remove 均返回 `unreadable` 不抛异常。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：纯边界防护。
- 相反证据：既有 `safety-fs.spec.ts` 与 `safety-chaos.spec.ts` 全绿。
