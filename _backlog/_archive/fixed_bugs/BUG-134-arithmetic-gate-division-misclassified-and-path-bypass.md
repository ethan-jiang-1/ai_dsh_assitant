---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-134：算术核验门将所有除法表达式误判为脚本路径导致合法除法被拒，且 `script="./"` / `"/"` 可完全绕过算术复算

> 严重级别：P1（核验门禁误杀与绕过）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
算术核验门在 BUG-115 升级为真复算之后存在一对互补失效：任何含 `/` 除法运算符的合法算式都被先归类为脚本路径进而报 `missing-script` 失败，而传入 `./`、`/`、`./README.md` 甚至交付目录外任意存在路径却能直接绕过算术复算拿到 `ok: true`。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-01-arithmetic-and-trust.ts` 实测输出：

1. **合法除法算式全被误分类为 `'path'`**：
   - `classifyScript('100/4')` → `'path'`（实际 `evaluateArithmeticExpression('100/4') === 25`）
   - `classifyScript('7500 / 25')` → `'path'`（实际 `evaluateArithmeticExpression('7500 / 25') === 300`）
   - `classifyScript('(1000+200)/3')` → `'path'`（实际 `evaluateArithmeticExpression('(1000+200)/3') === 400`）
   - `classifyScript('N/A')` → `'path'`
2. **真实 `verify_deliverable` 拒绝合法除法**：
   - 传入 `figures: [{ label: '人均成本', value: 300, script: '7500/25' }]` → 返回 `ok: false`，`issues: ['arithmetic[人均成本] (missing-script): 人均成本 指向的脚本 "7500/25" 在交付目录里不存在']`（即使工具说明声明支持 `+ - * / %`）。
3. **无 `scriptExists` 时含 `/` 错数与散文静默放行**：
   - `checkArithmetic([{ label: 'unit_cost', value: 999999, script: '7500/25' }])` 与 `script: 'N/A'` 均返回 `{"kind":"ok","value":{"figures":1,"recomputed":0,"problems":[]}}`。
4. **目录/非脚本/越界路径直接绕过真实 `verify_deliverable` 复算**：
   - 传入 `figures: [{ label: '总计', value: 99999, script: './' }]`（或 `'/'`、`'./README.md'`、`'../../../etc/hosts'`）→ `verify_deliverable` 返回 `ok: true`，`summary: 'figures=1 (0 recomputed from expressions), citations=0 verified, 0 issues.'`。

## 根因（读码确认）

1. [arithmetic-gate.ts:68-78](../../packages/cabinet-core/src/verify/arithmetic-gate.ts#L68-L78)：`SCRIPT_PATH_RE = /[/\\]|\.(?:mjs|cjs|js|ts|py|sh|rb|xlsx?|csv)$/iu` 在 `classifyScript` 中排在 `EXPRESSION_CHARS_RE` 之前且匹配任意单个 `/`，导致所有除法算式和带 `/` 散文全部落入 `'path'` 分支，永不进入 `evaluateArithmeticExpression`。
2. [verify-tool.ts:220-223](../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L220-L223)：宿主传入的 `scriptExists: (scriptPath) => existsSync(isAbsolute(scriptPath) ? scriptPath : join(fileDir, scriptPath))` 只检查路径存在，既未验证 `statSync().isFile()`，也未限制脚本后缀白名单或交付目录边界（允许绝对路径、`..` 穿越与目录 `./`）。

## 复现

1. 在临时交付目录写入含 `人均成本 300 元，总计 99999` 的 `README.md`。
2. 对该文件调用 `verify_deliverable`，传 `figures: [{ label: '人均成本', value: 300, script: '7500/25' }]`，观察报错 `missing-script`（`ok: false`）。
3. 改传 `figures: [{ label: '总计', value: 99999, script: './' }]`（或 `'/'`、`'/etc/hosts'`），观察绕过复算直接返回 `ok: true`、`0 issues`。

## 修复方案（选定）

- **方案 A（推荐）**：在 `classifyScript` 中优先判定 `EXPRESSION_CHARS_RE.test(trimmed) && /\d/u.test(trimmed)` 为 `'expression'`，并将 `SCRIPT_PATH_RE` 收紧为「以合法脚本/数据扩展名结尾、无空白、无 `..` 穿越且非绝对路径的相对路径」；同时在 `verify-tool.ts` 中通过边界路径解析 + `statSync().isFile()` 校验脚本确为交付目录内常规文件。代价：若存在极少数无扩展名的随包脚本路径，需显式带扩展名。
- **方案 B（未选，理由见下）**：保留现有 `SCRIPT_PATH_RE` 位置但要求路径段包含字母且必须以脚本扩展名结尾，同时在 `verify-tool.ts` 补齐 `isFile()` 与目录边界限制。代价：需同时维护两条正则互斥关系，不如先判纯算式直观。

## 修好定义

1. 纯算式（含 `/` 除法）一律判为 `expression` 并真复算；含空白的散文即使带 `/` 也不判为脚本路径。
2. `script` 指向文件时，只有「相对路径 + 落在交付目录内 + 确实是文件」才算存在；绝对路径、`..` 穿越、目录名一律判缺失。
3. 测试：`classifyScript('120 / 3') === 'expression'`、`checkArithmetic` 复算除法成功；`scriptExists` 拒绝越界/目录。

## 验收证据

- 代码：`classifyScript` 表达式判定提前到路径判定之前，且路径必须无空白；`verify-tool` 的 `scriptExists` 只接受「非绝对 + 交付目录内 + `isFile()`」。
- 单测：`tests/core/verify-gates.spec.ts` 断言 `120 / 3`、`(360+120+90)/100` 判 `expression` 且复算成功，`calc.mjs`/`scripts/calc.mjs` 判 `path`，带 `/` 的中文散文判 `prose`。
