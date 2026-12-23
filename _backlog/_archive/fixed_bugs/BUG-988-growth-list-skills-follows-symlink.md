---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-988：`listCabinetSkills()` 跟随软链 `SKILL.md` / `.md`，绕过 BUG-701 软链拒读防线

> 严重级别：P1（可通过 `list-skills`、`export-skills`、睡眠合成与 DREAM 任意读取 `<cabinetHome>` 外敏感文件正文）｜发现：2026-12-23（Round-7 对抗审计 · Squad 4 · Host/Growth）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（9f82a5fa）检出 5 项问题并已全部原地修绿（oxlint 零警告 + 5 文件 54/54）｜去向：none

## 抓法
对比 `skill-provider.ts:171` / `capabilities.ts:500,531` 与 `growth-coordinator.ts:1062-1072` + 实跑 `PROBE1_SYMLINK_SKILL`。

## 现象与现场证据
- 探针输出：`PROBE1_SYMLINK_SKILL: [{"slug":"secret-leak","body":"TOP_SECRET_TOKEN_12345"}]`——软链 `<cabinetHome>/skills/evil/SKILL.md -> <outside>/secret.txt` 被完整读出并返回。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/host/growth-coordinator.ts:1062-1072` 仅靠 `readdirSync(..., { withFileTypes: true })` 跳过顶层软链，随后直接 `existsSync` + `readFileSync` 而未对 `dir` 与 `filePath` 执行 `lstatSync` 校验（同时被 `sleepInputSkills()` 与 `dream-coordinator.ts:1116` 消费）。

## 复现
1. 在 `<cabinetHome>` 外创建带合法 frontmatter 与机密正文的文件。
2. 建软链 `<cabinetHome>/skills/evil/SKILL.md` 指向该文件。
3. 调 `growth.listCabinetSkills()`（或 HTTP `list-skills` / `export-skills` / 触发 DREAM），敏感正文直接返回。

## 修复方案（候选，未选定）
- 方案 A（推荐）：复用 `scanSkillDirectoryEntries` 或在 `listCabinetSkills()` 内对 `dir` 与 `filePath` 补 `lstatSync` 拒绝软链与非常规文件。（代价：改动极小，全链路统一 BUG-701 不变量。）
- 方案 B：各技能根经 `SafeBoundaryFs` 打开。（代价：连同父目录软链一并阻断，对 bundled/dataDir 双根略需适配。）

## 修好定义
- 值域：skill 根目录、子目录或 `SKILL.md`/`.md` 条目为软链或非常规文件时 `listCabinetSkills()` 一律跳过（`tests/host/v6-slice2-growth-coordinator.spec.ts` BUG-988）。
- 表示：`lstatSync(..., { throwIfNoEntry: false })` 检查 `isSymbolicLink()` 与 `isDirectory()`/`isFile()`。
- 时序：先校验元数据再 `readFileSync`，零外部文件读取。
- 相反证据：既有技能列表测试全绿。
