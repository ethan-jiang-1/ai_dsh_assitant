---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-191：`verify_deliverable` 传入无 `README.md` 目录时未捕获 `EISDIR` 崩掉工具调用，且仅传 `totals` 时跳过算术核验

> 严重级别：P1（核验工具未捕获异常与算术门跳过漏洞）｜发现：2026-12-03（Charter c3 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L180-L214) 在处理 `verify_deliverable` 时存在两处逻辑缺口：（1）当 `file_path` 指向缺少 `README.md` 的目录时，`targetFile` 保持为目录路径，`existsSync` 为真后直接调用 `readFileSync(targetFile, 'utf8')` 抛出未处理 `EISDIR` 错误；（2）第 `214` 行仅判定 `if (figures !== undefined && figures.length > 0)`，当调用方只传 `totals`（未传 `figures` 或为空）时完全跳过 `checkArithmetic` 与 `crossCheckDeclaredNumbers`，返回 `VERIFIED OK` 假绿。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c3/repro-host-tools.ts`：

```sh
npx tsx runtime/tmp/explore-c3/repro-host-tools.ts
```

实际输出：

```text
=== 1. verify_deliverable on directory without README.md ===
isError: true content: [{"type":"text","text":"Error: EISDIR: illegal operation on a directory, read"}]

=== 2. verify_deliverable with totals only (no figures) ===
isError: false content: [{"type":"text","text":"VERIFIED OK (.../deliverables/no-readme/01-report.md): no arithmetic figures declared — numbers were NOT recomputed, citations=0 verified, 0 issues."}]
```

传入 `totals: [{ label: '假总计', over: ['不存在的项'], value: 999999, script: '无效散文' }]` 竟然返回 `VERIFIED OK ... 0 issues`。

## 根因（读码确认）

1. [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L180-L192)：解析目录内 `README.md` 时，若 `README.md` 不存在直接保留目录本身作为 `targetFile`，随后 `existsSync(targetFile)` 为真并调用 `readFileSync(targetFile, 'utf8')` 触发 `EISDIR`。
2. [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L214)：算术与回溯块条件写为 `if (figures !== undefined && figures.length > 0)`，漏掉了 `totals !== undefined && totals.length > 0` 的场景。

## 复现

1. 建立不含 `README.md` 的目录 `deliverables/no-readme/01-report.md`。
2. 对目录调用 `verify_deliverable({ file_path: '.../deliverables/no-readme' })` → 返回 `Error: EISDIR: illegal operation on a directory, read`。
3. 对 `01-report.md` 仅传 `totals`（含不存在引用项或非法 `script`）调用 `verify_deliverable` → 返回 `VERIFIED OK ... 0 issues`。

## 修复方案（候选，未选定）

- **方案 A（`statSync().isFile()` 校验 + `figures || totals` 共入算术块）**：
  - 在 `existsSync(targetFile)` 后补充 `statSync(targetFile).isFile()` 检查，若为目录则返回结构化失败信息（提示需含 `README.md` 或指定具体 `.md` 文件路径）；
  - 将第 `214` 行条件改为 `(figures !== undefined && figures.length > 0) || (totals !== undefined && totals.length > 0)`，确保 `totals` 的脚本、公式与正文数字均接受 `checkArithmetic` 与 `crossCheckDeclaredNumbers` 校验。
  - **代价**：最小改动，严格对齐既有结构化错误输出契约。
- **方案 B（目录缺少 `README.md` 时自动回退到目录内首个 `.md` 文件 + 算术块修复）**：
  - **代价**：当目录内存在多个 `.md` 文件时回退顺序具有歧义，可能错验非主文档，不如方案 A 明确拒绝。

## 修好定义

1. 指向无 `README.md` 的目录或不存在路径返回结构化 `VERIFICATION FAILED` 而非未捕获 `EISDIR`；
2. 仅传 `totals` 时仍进入算术核验与 `crossCheckDeclaredNumbers`；`scriptExists` 走 `resolveCanonicalSync`。

## 验收证据

- [verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) · [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts): 增加 `statSync().isFile()` 守卫、以 `figList.length > 0 || totList.length > 0` 触发算术核验并用规范路径校验脚本存在性。
- [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts): 新增 BUG-191 回归用例。
