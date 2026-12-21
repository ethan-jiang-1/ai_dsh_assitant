---
status: 排查中
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-762：宣称的 zh-CN 中文纯度 CDP 巡检并不存在：walk 只在 en 态查纯度，zh 态 allowCjk:true 只查裸 UTC

> 严重级别：P1（issue 卡 `261221-ui-full-chinese-localization` 验收 #6 写「新增 zh-CN 中文纯度单测与 CDP 巡检通过」，但 `webui-ux-walk.ts:1326` 只做 `allowCjk:false` 的 en 检查；zh 路径的 `evaluateLocaleTextPurity(..., {allowCjk:true})` 不会查英文泄漏 → 上述 BUG-753/755/756/759/761 全都能绿）｜发现：2026-12-21（Round-3 对抗审计）｜状态：排查中

## 抓法

读码审计：grep 所有 `evaluateLocaleTextPurity` 调用点与 `allowCjk` 取值；对照 issue 卡验收 #6 与 `webui-ux-walk` 的 zh 审计路径。

## 现象与现场证据

- `probes/cdp/webui-ux-walk.ts:1326` 是唯一的 locale purity 断言：`evaluateLocaleTextPurity(combinedChrome, { allowCjk: false })` —— 只在切换到 English 后。
- zh 走 `auditCurrentPage(activeBrowser(), { allowCjk: walkLang !== 'en', … })`（:410），`allowCjk: true` 时 `evaluateLocaleTextPurity` 只查 `RAW_ISO_UTC_RE`，不查英文词（`probes/cdp/geometry-invariants.ts:382-403`）。
- issue 卡 `_backlog/issues/261221-ui-full-chinese-localization.md:118` 的 S5 证据写「新增 zh-CN 中文纯度单测与 CDP 巡检」；实际只有 `tests/client/chinese-locale-purity.spec.ts` 的 happy-dom 单测（窄 fixture + 19 条 BANNED 正则）。
- 后果实测：BUG-753/755/756/759/761 的英文泄漏都在 `walk:dirty` 全绿下存活。

## 根因（读码确认）

- 单测是 happy-dom + 手写 state（不是真实 seed 的 activePack、needsAttention、auto_clean summary），且只查 19 条正则；真正的浏览器 zh 态巡检缺位，验收 #6 的「CDP 巡检通过」没有对应代码。
- 这和 Round-1/2 的 gate false-green 一类：宣称的门禁并不存在。

## 复现

1. `grep -rn "evaluateLocaleTextPurity" probes/cdp/webui-ux-walk.ts` → 只有 :1326 的 en 调用。
2. 读 `evaluateLocaleTextPurity(..., {allowCjk:true})` 的返回：`ok = rawUtcSamples.length===0 && !hasCjk`，而 `hasCjk = !allowCjk && …` → 恒 false。
3. 看 `_backlog/issues/261221-ui-full-chinese-localization.md:118` 的验收声明。

## 修复方案（候选，未选定）

- 方案 A：在 zh 态补一个真正的纯度巡检（如给 `evaluateLocaleTextPurity` 加「英文词白名单」模式，扫 visible text + title/aria-label）（代价：要维护白名单）。
- 方案 B：把 zh 纯度收口到「可见文本里出现 `[A-Za-z]{2,}` 且不在白名单」并接进 `walk:dirty` 的 zh 段（代价：误报治理）。
- 方案 C：至少把 issue 卡验收 #6 的声明改成实际做的（代价：不修泄漏，但诚实）。
