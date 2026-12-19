---
status: 修复就绪
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-692：assertAllowedExternalRoot 仅精确匹配顶级系统目录，放行 /private/etc、/etc/ssl 与 /Library/Keychains

> 严重级别：P1（系统敏感子目录可被挂载为授权根或知识源）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S1 回归 9/9 绿 · 相关 core/host 12 文件 107/107 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本直调 `assertAllowedExternalRoot('/private/etc')`、`('/etc/ssl')`、`('/Library/Keychains')`，实跑均返回 `undefined`。

## 现象与现场证据
- 读码检查 [paths.ts](../../packages/dsh-smart-assistant/src/core/ifc/paths.ts#L229-L269)。
- 实跑 PoC（`P7_ext_root`）：`assertAllowedExternalRoot("/private/etc")`、`assertAllowedExternalRoot("/etc/ssl")`、`assertAllowedExternalRoot("/Library/Keychains")` 均返回 `undefined`（放行）；仅 `/root/.ssh` 被拦截。

## 根因（读码确认）
- 系统禁区列表仅做字符串精确相等而非子树前缀判定（`isInsideDir`），且遗漏了 macOS `/private/etc`、`/Library/Keychains` 及 `/proc`/`/sys` 等子目录。

## 复现
1. 依次调用 `assertAllowedExternalRoot("/private/etc")`、`assertAllowedExternalRoot("/etc/ssl")`、`assertAllowedExternalRoot("/Library/Keychains")`，观察全部返回 `undefined`。

## 修复方案（候选，未选定）
- 方案 A：将系统敏感目录校验升级为基于规范路径的子树 `isInsideDir`（涵盖 `/etc`、`/private/etc`、`/System`、`/Library/Keychains`、`/proc`、`/sys`、`/dev`、`/root` 及 Windows `C:\Windows`）（代价：极少数非标路径可能被拒）。
- 方案 B：在子树黑名单外提供显式环境开关白名单（代价：引入配置复杂度，不推荐用于安全红线）。

## 修好定义

1. assertAllowedExternalRoot 对系统敏感目录按子树判定，/private/etc、/etc/ssl、/Library/Keychains、/proc/...、/sys/... 等全部拒绝；
2. 合法自定义数据目录不受影响；
3. 回归测试覆盖前缀目录与子目录。

## 修复落地（2026-12-20）

- 变更：`src/core/ifc/paths.ts` 的 `RESERVED_SYSTEM_ROOTS` 加 `/private/etc`，新增 `reservedSystemRootOf` 子树匹配；`assertAllowedExternalRoot` 两处等值比较改为子树拒绝。
- 回归：`tests/core/ifc-round1-s1-path-fences.spec.ts` BUG-692：`/private/etc`、`/etc/ssl`、`/Library/Keychains` 被拒；合法目录放行。
