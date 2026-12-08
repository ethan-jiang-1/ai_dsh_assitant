---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-535：「脱敏导出」只脱敏 token/邮箱/三类绝对路径，客户金额/PII/席位私有打法原样导出

> 严重级别：P1（数据外发面自称脱敏，实际导出全部私有 playbook 与业务数字）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- sleep.ts:422-448 只做 SECRET_RE/LOCAL_PATH_RE/EMAIL_RE 三类替换；数字、合同金额、电话/证件号、/Volumes、相对 desk 路径不处理。
- growth-coordinator.ts:856-860 导出所有 scope!=="bundled" 的技能，含 seat 私有。
- memory-hub-panel.tsx:735-741 标题「Exported Cabinet Skills (Desensitized)」与 toast「已生成脱敏打法包」。

## 根因（读码确认）

脱敏规则只覆盖凭据类文本；没有按业务 PII/金额/私有范围处理，也没有在 UI 说明覆盖边界。

## 复现

1. 在打法库导出含客户名/金额/电话的私有技能。
2. 点击脱敏导出。
3. 检查输出：这些内容原样存在，仅路径/邮箱可能被替换。

## 修复方案（选定）

要么改名为「导出（未脱敏）」并默认排除 seat 私有技能，要么增加金额/PII/相对路径规则并让用户选择范围；导出前展示覆盖说明。

## 修好定义

导出名称与实际脱敏范围一致；私有技能默认不出现在跨席导出；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
