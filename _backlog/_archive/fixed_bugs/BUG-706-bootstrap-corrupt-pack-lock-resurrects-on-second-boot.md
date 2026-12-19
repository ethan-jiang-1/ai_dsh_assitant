---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-706：损坏的 .pack-lock.json 在第 1 次启动先被隔离再抛错，导致第 2 次启动视为新家并复活已删文件

> 严重级别：P1（防复活保护在连续两次启动后完全失效）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S10 回归 3 绿 · 相关 core suite 83/83 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本初始化家目录、删 `shared/starter.md`、写坏 `.pack-lock.json` 后连续两次调 `bootstrapCabinetHome`，实跑第 2 次启动 `starter.md` 复活。

## 现象与现场证据
- 读码检查 [seed.ts](../../packages/dsh-smart-assistant/src/core/brain/seed.ts#L52-L77) 与 [seed.ts](../../packages/dsh-smart-assistant/src/core/brain/seed.ts#L204-L219)。
- 实跑 PoC（`P21_resurrect`）：初始化后删掉 `shared/starter.md` 并将 `.pack-lock.json` 写坏为 `{corrupt`；第 1 次 `bootstrapCabinetHome` 抛错（`boot1Threw: true`）但已将锁文件改名隔离；第 2 次调用正常通过且 `resurrectedOnBoot2: true`。

## 根因（读码确认）
- `loadPackLock` 在抛错阻止启动前就调用了 `quarantineCorruptFile(lockPath)` 移走锁文件，下次启动因锁文件不存在而按全新家目录补种。

## 复现
1. 初始化家目录 -> 删除 `shared/starter.md` -> 写坏 `.pack-lock.json`。
2. 连续调用两次 `bootstrapCabinetHome`，观察第 2 次成功且 `shared/starter.md` 复活。

## 修复方案（候选，未选定）
- 方案 A：锁文件损坏时不自动移走原文件（保留现场并抛错），或写入哨兵标记拒绝自动重种（代价：需人工或修复命令介入恢复）。
- 方案 B：只要 `dataDir` 已存在 `cabinet.yaml`/`USER.md`/`advisors/` 即视为已初始化家目录，即使缺失 `.pack-lock.json` 也禁止重种（代价：需厘清首次空白骨架判据）。

## 修好定义

1. 损坏的 .pack-lock.json 不自动 quarantine：保留原文件，bootstrapCabinetHome 抛错拒绝 seeding。
2. 连续两次 bootstrap 都抛错且被删文件不复活；回归覆盖。

## 修复落地（2026-12-20）

- 变更：`src/core/brain/seed.ts` `loadPackLock` 损坏时不再 `quarantineCorruptFile`（移除 import），保留原 .pack-lock.json 并返回 corrupt；bootstrap 错误文案改为「文件留在原处待修」。
- 回归：`tests/core/round1-s10-skill-and-lock.spec.ts` BUG-706：删 shared/commitments.md 后写坏锁，连续两次 bootstrap 均抛错、锁内容不变、被删文件不复活；相关 core suite 83/83 绿。
