---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-287：`verify_deliverable` 传目录时在硬守卫之后拼接 `README.md` 并跟随符号链接，外联席可越界嗅探机密标题与占位符

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`checkHardGuardSync` 放行合法目录后，`verify-tool.ts` 直接对 `<dir>/README.md` 调 `readFileSync` 而未重验符号链接边界）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/verify-tool.ts`））｜状态：排查中

## 现象与现场证据

1. [verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L178-L203) 若 `existsSync(join(canonicalFile, 'README.md'))` 为真即令 `targetFile = join(canonicalFile, 'README.md')` 并直接 `readFileSync(targetFile, 'utf8')`。
2. `checkHardGuardSync` 在进入 `execute` 前仅收到目录 `file_path`，未解析其内部自动拼接的 `README.md` 符号链接。

## 根因（读码确认）

- `verify_deliverable` 自动目录→`README.md` 降落点未做第二次 `resolveCanonicalSync` + `isInsideDir` 与符号链接守卫。

## 复现

1. 在 `<deskDir>/deliverables/b/README.md` 建立指向 `../../../shared/confidential/secret.md`（或 `~/.ssh/config`）的符号链接。
2. 以 `cabinet-external` 席位执行 `verify_deliverable({ file_path: 'deliverables/b', check_memo_structure: true })`，观测 `issues` 泄漏目标文件的标题与内容摘录。

## 修复方案（候选，未选定）

- **方案 A**：对 `targetFile` 执行 `lstatSync` 拒绝符号链接，并用 `resolveCanonicalSync` 验证仍在 `baseWorkspace` / `deskDir` 内。
- **方案 B**：同时在 `ifc-hooks.ts` 对 `verify_deliverable` 传目录的场景展开预设目标 `README.md` 做 `checkHardGuardSync` 复查（代价：保证即便在 `deskDir` 内指向凭证亦受同步拦截）。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
