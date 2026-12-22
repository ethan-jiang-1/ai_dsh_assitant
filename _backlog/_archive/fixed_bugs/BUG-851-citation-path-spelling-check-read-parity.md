---
status: 已修
severity: P2
opened: 2026-12-22
source: contract
---

# BUG-851：`checkCitations` 接受 `./a.md` / `sub/../a.md` / 绝对路径 / `//` / 反斜杠，`readCitedSource` 一律 `invalid`

> 严重级别：P2（引用检查通过但溯源阅读器打不开同一条引用：双路差分对拍破裂）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s2-verify-trust.spec.ts + tests/host/round5-s2-verify-receipt-formatter.spec.ts 20/20 绿（修前 11 红），fresh-context 对抗复核 PASS（残余歧义已记录） ｜ 去向：none

## 抓法

Round-5 差分对拍：对同一组路径拼写分别调 `checkCitations` 与 `readCitedSource`，看接受/拒绝是否一致（`docs/testing.md:120` 指定的永久双路对拍）。

```
node --import tsx/esm runtime/tmp/scratch/round5/verify/probe-citation-parity.ts
```

## 现象与现场证据

```
same  target="plain.md" checkCitations.ok=true readCitedSource.ok=true read.errorCode=-
DIFF  target="./plain.md" checkCitations.ok=true readCitedSource.ok=false read.errorCode=invalid
DIFF  target="sub/../plain.md" checkCitations.ok=true readCitedSource.ok=false read.errorCode=invalid
DIFF  target="sub/./inner.md" checkCitations.ok=true readCitedSource.ok=false read.errorCode=invalid
DIFF  target="/var/folders/.../plain.md" checkCitations.ok=true readCitedSource.ok=false read.errorCode=invalid
DIFF  target="sub//inner.md" checkCitations.ok=true readCitedSource.ok=false read.errorCode=invalid
DIFF  target="sub\inner.md" checkCitations.ok=true readCitedSource.ok=false read.errorCode=invalid
```

- 源码：`packages/dsh-smart-assistant/src/core/verify/citations.ts:182-188` 先用 `isAbsolute ? candidate : join(workspace, candidate)` 再 `relative()` + `asRelativePath`，node 的 `join/relative` 会把 `./`、`..`、`//` 归一到合法相对路径；`packages/dsh-smart-assistant/src/core/verify/reader.ts:276` 对**原始** candidate 调 `asRelativePath`，`.`/`..` 段、空段、绝对路径、反斜杠都被拒。
- 相反证据：`tests/core/verify-invariants.spec.ts:145` 有「maintains exact accept/refuse differential parity between checkCitations and readCitedSource」测试，但只枚举了规范拼写。

## 根因（读码确认）

两条入口对「引用路径的拼写」采用不同归一化：checkCitations 走 node path 归一再 `asRelativePath`；readCitedSource 直接 `asRelativePath(raw)`。同一目标出现「引用检查 PASS、阅读器 invalid」的分裂。

## 复现

1. 临时 workspace 建 `plain.md` 与 `sub/inner.md`。
2. `checkCitations(ws, [{target:'./plain.md', claim:'x'}])` → `ok`、`problems: []`。
3. `readCitedSource(ws, './plain.md')` → `{ok:false, errorCode:'invalid'}`。溯源阅读器打不开检查器刚放过的引用。

## 修复方案（候选，未选定）

- 方案 A：`readCitedSource` 共用 checkCitations 的词法归一化（`resolve(workspace, candidate)` → `relative` → `asRelativePath`），保留 SafeBoundaryFs 围栏。代价：阅读器接受更宽的拼写。
- 方案 B：`checkCitations` 先要求 `asRelativePath(locator.filePath)` 成功（与 reader 同判），拒绝非规范拼写。代价：当前可过的 `./x.md`、绝对路径引用变 invalid。
- 方案 C：抽唯一 `resolveCitationPath(workspace, target)`，checkCitations / readCitedSource / verify-tool 的路径计算三处共用。代价：重构面稍大但 SSOT。

## 修好定义

- 值域：`./plain.md`、`sub/../plain.md`、`sub/./inner.md`、workspace 内绝对路径、`sub//inner.md`、`sub\inner.md` 六种拼写：`checkCitations` 与 `readCitedSource` 同判接受。`it('BUG-851 值域: 六种拼写两路同判接受')`
- 表示：越界 `../x`、不存在文件、空串两路同判拒绝；规范拼写行为不变。`it('BUG-851 表示: 越界与缺失两路同判拒绝')`
- 时序：阅读器能打开检查器放过的引用（readCitedSource 成功并返回内容）。`it('BUG-851 时序: 检查器通过的拼写阅读器可打开')`
- 相反证据：`tests/core/verify-invariants.spec.ts:145` 的双路差分合同与 `docs/testing.md:120` 合同赢；旧规范拼写断言不改。
