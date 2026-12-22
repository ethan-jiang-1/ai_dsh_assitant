---
status: 已修
severity: P1
opened: 2026-12-22
source: toolchain
---

# BUG-868：`cabinet:export-seat` 复用旧 outDir 时静默合并陈旧文件：别的席位私有 skill 泄进本次「已剥离」的导出包

> 严重级别：P1（先导出 A 再导出 B 到同一目录：seat-package 说 seatId=B、includesSkills=false，但 A 的私有 skill 仍在包里并被 import 到 B 的克隆席）｜发现：2026-12-22（Round-5 工具链自测）｜状态：已修 ｜ 审查：agent — tests/core/round5-s1-knowledge-isolation.spec.ts 15/15 绿（修前 12 红→修后 15），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 工具链自测：bootstrap 两席，给 secretary 放一个私有 skill → 导出 secretary 到 `out/` → 再把 finance 导出到同一 `out/` → 检查残留并用 importSeatPackage 导入。

```
node --import tsx/esm runtime/tmp/scratch/round5/toolchain/probe-export-stale.ts
```

## 现象与现场证据

```
first export: ok includesSkills=true files=4
second export: ok includesSkills=false files=["seat-package.yaml","seat.yaml","SOUL.md"]
second export manifest seatId = "seatId: finance"
stale secretary skill still in finance export? exists= true
stale content marker present= true
import: ok files=4 hasStaleSkill=true
imported stale skill exists= true
```

- 源码：`packages/dsh-smart-assistant/src/core/roster/portability.ts:193` `mkdirSync(outDir, {recursive:true})` 后直接写 `seat.yaml`、`SOUL.md`、`skills/`（`:211`）与 `knowledge/`，不拒绝非空目录、不清理旧包；`written`/`includesSkills`（`:194`、`:212`）只反映本次调用。
- 合同：`docs/contracts/data-model.md`「安全克隆、导入与原生选择器锁定红线」的「强制剥离…私有 MEMORY.md/topics/…」；`docs/reference/commands.md:66`「安全导出可移植席位包（剥离 MEMORY.md、会话 ID、本机挂载与机密知识库）」。

## 根因（读码确认）

导出写进既有目录是 merge 语义，旧包的文件不会被新包清单覆盖或清掉；manifest 只描述本次写的文件，于是残留的旧 skill 在「无 skill 的席位包」里被当成本包内容导入。

## 复现

1. 导出一个有席私有 skill 的席位到 `<out>`。
2. 把**另一个**没有席私有 skill 的席位（finance）导出到同一 `<out>`；`seat-package.yaml` 现为 `seatId: finance`、`includesSkills: false`。
3. `ls <out>/skills` 仍见第一个席的 skill；`importSeatPackage` 把它拷进新席 `advisors/finance-clone/skills/secret-skill/`。

## 修复方案（候选，未选定）

- 方案 A：outDir 非空即 `corrupt`，除非显式 `force`；`force` 只清包拥有的路径。代价：新 flag + 行为变化，必须避免误删任意用户目录。
- 方案 B：staging 目录构建完再原子替换（outDir 必须为空或不存在）。代价：跨设备 rename 等。
- 相关（未单列）：`importSeatPackage` 不检查 `advisors/<id>/` 在 manifest 外是否已有孤儿目录，也会 merge。

## 修好定义

- 值域：outDir 不存在 → ok；空目录 → ok；非空目录（含文件或子目录）→ corrupt 且不写任何文件；outDir 指向普通文件 → corrupt。`it('BUG-868 值域: 非空 outDir 拒绝导出')`
- 表示：同一 outDir 连续 export 两次 → 第二次 corrupt（不再 merge）；换新 outDir 正常。`it('BUG-868 表示: 复用 outDir 不再静默合并')`
- 时序：先导出含私有 skill 的 A，再导出无 skill 的 B 到同目录 → corrupt，A 的 skill 不在 B 包内、import 不进 B 克隆席；outDir 逐字节不变。`it('BUG-868 时序: 拒绝导出且旧包不被新包污染')`
- 相反证据：`docs/contracts/data-model.md` 安全克隆「强制剥离」合同赢；`tests/core/portability.spec.ts` 等现有用例都用全新目录，无需改。
