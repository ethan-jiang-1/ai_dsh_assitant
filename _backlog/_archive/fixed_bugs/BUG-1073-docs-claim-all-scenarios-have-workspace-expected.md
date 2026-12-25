---
status: 已修
severity: P2
opened: 2026-12-25
source: contract
classes: [M12]
---

# BUG-1073：docs 宣称 4 条 scenario 都含 `workspace.expected/` 世界核验，实际只有 2/4 有

> 严重级别：P2（`docs/testing.md:71` 把 4 条剧本一起写成「含 `workspace.expected/` 世界核验」；实际 `ifc-hard-deny-and-taint` 与 `open-matter-ask-sealed` 既没有 `workspace.expected/` 目录，`snapshot.yml` 也没有 `workspace:` 段；世界侧只靠转录里的 tool/result 文本间接覆盖）｜发现：2026-12-25（Round-8 对抗审计 · r8-test-oracles）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
列 `tests/fixtures/scenarios/*/` 看 `workspace.expected` 是否存在 + `snapshot.yml` 是否有 `workspace:`；再看 spec 里 `captureExpectedWorkspaceSnapshot` 的出现次数（2）。

## 现象与现场证据
```
$ for d in tests/fixtures/scenarios/*/; do printf '%s workspace.expected=%s ' "$d" "$(test -d "$d/workspace.expected" && echo yes || echo no)"; grep -q '^workspace:' "$d/snapshot.yml" && echo 'snapshot.workspace=yes' || echo 'snapshot.workspace=no'; done
tests/fixtures/scenarios/external-isolation-and-ref-deny/ workspace.expected=yes snapshot.workspace=yes
tests/fixtures/scenarios/ifc-hard-deny-and-taint/ workspace.expected=no snapshot.workspace=no
tests/fixtures/scenarios/open-matter-ask-sealed/ workspace.expected=no snapshot.workspace=no
tests/fixtures/scenarios/timed-question-timeout-resume/ workspace.expected=yes snapshot.workspace=yes
```
```
$ grep -n "captureExpectedWorkspaceSnapshot" tests/host/scenario-transcript.spec.ts
19:import { captureExpectedWorkspaceSnapshot, ... } ...
241:    const expectedDeliverables = await captureExpectedWorkspaceSnapshot(...)
296:    const expectedDeliverables = await captureExpectedWorkspaceSnapshot(...)
```

## 根因（读码确认）
R7 文档在列 4 条剧本时把 `workspace.expected` 当成共同属性写进表格；但只有 `timed-question-timeout-resume` 与 `external-isolation-and-ref-deny` 的 `snapshot.yml` 声明了 `workspace: { final: true }` 并落了 `workspace.expected/`；另 2 条用 in-code 世界断言代替（`tests/host/scenario-transcript.spec.ts:57-145`、`:147-201` 从未调用 `captureExpectedWorkspaceSnapshot`）。

## 复现
运行上面的 for/grep 命令；或读 `docs/testing.md:71` 与 `tests/host/scenario-transcript.spec.ts` 的两段无世界断言测试。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把文档改成事实：写明「2 条有 `workspace.expected/` 世界快照（timed-question-timeout-resume、external-isolation-and-ref-deny），另 2 条用 in-code 世界断言」；或在另 2 条补 `workspace.expected/` + `snapshot.yml` 的 `workspace.final: true`。
- 方案 B：给 `scenario-transcript.spec.ts` 加一个统一的「每个 scenario 要么有 workspace.expected 且被断言，要么在 snapshot.yml 显式声明 `workspace: none` 并写明理由」的元断言。代价：需给 2 条补 manifest 字段。
- 方案 C（最小）：只改 `docs/testing.md:71` 的括注。代价：零风险，但世界覆盖仍只有 2 条。

## 修好定义
- 值域：不适用（纯文档事实更正）；文档改为「2 条有 workspace.expected，另 2 条为 in-code 世界断言」，与 `tests/fixtures/scenarios/*` 实际目录一致。
- 表示：文档文字与磁盘事实对齐（`workspace.expected=yes/no`、`snapshot.workspace=yes/no`）。
- 时序：不适用（文档）。
- 相反证据：`docs/testing.md:71` 原句称 4 条都有 workspace.expected；实际 `ifc-hard-deny-and-taint`、`open-matter-ask-sealed` 无该目录/无 snapshot.workspace。
- 升维：文档与文件集合的漂移没有机械门禁；本次按实际事实改文，不改测试覆盖。
- L1重构：把「哪些 scenario 有 world snapshot」写实到文档（避免把 in-code 断言误报为 workspace.expected）。
