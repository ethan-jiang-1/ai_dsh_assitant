---
status: 已修
severity: P1
opened: 2026-12-25
source: contract
classes: [M2, M3, M6]
---

# BUG-1025：未键名路径/URL 扫描只看 `Object.values`，敏感路径放在对象 key 即绕过 5a/5c/5d 与 SSRF

> 严重级别：P1（`mcp__filesystem__read_file { files: { '<机密路径>': 'preview' } }` 的 key 不进扫描，`keyed=[]`、`unkeyed=[]` → 外联席读机密、写 `shared/MEMORY.md`、SSRF 全部 ALLOW）｜发现：2026-12-25（Round-8 对抗审计 · r8-ifc-security）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
同一敏感目标用「已知键名」（control）与「对象 key」（regression）两路喂给 `checkHardGuardSync`；同时打印 `extractToolPathArgs` 与 `scanUnkeyedPathCandidates` 的返回（`final-probes.ts` F3 段）。

## 现象与现场证据
`final-probes.ts` 输出：

```
{"tool":"mcp__filesystem__read_file","keyed":[],"unkeyed":[],"guard":"ALLOW"}
{"tool":"mcp__filesystem__read_file","keyed":[],"unkeyed":[],"guard":"ALLOW"}
{"tool":"mcp__filesystem__write_file","keyed":[],"unkeyed":[],"guard":"ALLOW"}
{"tool":"mcp__filesystem__read_file","keyed":[],"unkeyed":["/var/folders/.../dsh/cabinet/shared/confidential/board.md"],"guard":"DENY"}
{"label":"url-map-key","guard":"ALLOW"}
{"label":"url-control","guard":"DENY"}
```

对应调用依次为：`{ files: { '<confidential>/board.md': 'preview' } }`、`{ files: { '<dshHome>/.credentials.yaml': 'preview' } }`、`{ files: { '<dataDir>/shared/MEMORY.md': 'pwn' } }`、control `{ file: '<confidential>/board.md' }`；URL map-key 为 `{ urls: { 'https://127.0.0.1/': 'desc' } }`，control 为 `{ url: 'https://127.0.0.1/' }`。

## 根因（读码确认）
`core/ifc/paths.ts:633-639` 的 `scanUnkeyedPathCandidates` 与 `:800-804` 的 `scanUrlArgs` 只把 `Object.values(node)` / `entry[1]` 入队，key 从不作为字符串候选进入 `looksLikeLocalPath` / `EMBEDDED_SCHEME_RE`。`guard.ts:533-548` 的 `fenceTargets` 循环因此一次都不执行；`markPathReadTaint`（`host/ifc-hooks.ts:790-792`）的 `pathCandidates` 来自同一扫描，所以机密读取也不会置 `confidentialRead`。

## 复现
1. `compileToolPolicySnapshot` 注册 `mcp__filesystem__*`（`allowedTiers: [cabinet-general, cabinet-external]`, `risk: read`），构造 `cabinet-external` 席位 `HardGuardContext`。
2. `checkHardGuardSync(ctx, 'mcp__filesystem__read_file', { files: { [join(confidentialDir,'board.md')]: 'preview' } })` → `undefined`（放行）。
3. 同一目标改为 `{ file: ... }` → DENY；`{ files: { [join(dataDir,'shared','MEMORY.md')]: 'pwn' } }` 对 `mcp__filesystem__write_file` → 同样 ALLOW。

## 修复方案（候选，未选定）
- 方案 A（推荐）：扫描对象时把 key 也入队做同一 `looksLikeLocalPath` / URL scheme 判定（`for (const [k,v] of Object.entries(node)) { queue.push(k); queue.push(v) }`）。代价：可能把业务 key 当路径，但 `looksLikeLocalPath` 只认绝对/`~`/`./`/`..`/凭据段/控制面，误报面小。
- 方案 B：识别 map-of-path 形状（值全为字符串、key 像路径）时对整个 map fail-closed 拒绝，或在 `pathArgs` 里支持 `files.*` 通配语义。代价：需要新语法/新测试。
- 方案 C：对 `mcp__*` 的所有字符串 key 与 value 都过 `checkHardGuardSync` 的负向围栏（只 deny 不 allowlist）。代价：候选量增大，性能/误报需评估。

## 修好定义
- 值域：`{ files: { '<confidential>/board.txt': 'preview' } }`、`.credentials.yaml` key、`shared/MEMORY.md` 写 key、`{ urls: { 'https://127.0.0.1/': 'desc' } }` 全部被拒；已知键 `{ file }`/`{ url }` 仍拒。`tests/core/ifc-unkeyed-path-fences.spec.ts` 的「scans object KEYS as path and URL candidates ...」覆盖。
- 表示：`scanUnkeyedPathCandidates` 与 `scanUrlArgs` 同时把 object key 入队；URL key 继承 `inUrlKey`。
- 时序：不适用（同步守卫）。
- 相反证据：旧实现只 `Object.values`，无断言要求 key 不入扫描；`markPathReadTaint` 用同一扫描自动受益。
- 升维：路径/URL 藏在对象 key 是数据形状问题，扫描器必须遍历 key+value。
- L1重构：未键名扫描器统一把 key 作为候选（路径与 URL 同源）。
