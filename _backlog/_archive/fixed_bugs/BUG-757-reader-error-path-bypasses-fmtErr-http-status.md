---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-757：阅读器错误路径绕过 fmtErr：源文件读取失败时 zh 界面显示裸 `HTTP 422`，不是中文原因

> 严重级别：P1（`reader-tab.tsx` 把 `err.message` 直接塞进 sourceLines / error；`handleSource` 失败响应只有 errorCode+reason（无 error 字段）→ CabinetApiError.message 变成 `HTTP 422`，绕过了 fmtErr 的中文映射）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/client/round3-r6-zh-render.spec.ts` 4/4 绿（修前红）· `tests/core/round3-r6-localization.spec.ts` 8/8 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `deliverable-routes.ts:355-373`（handleSource 失败返回 `cited` 的 errorCode/reason，无 error 字段）→ `api.ts:162` 的 `data.error ?? `HTTP ${res.status}`` → `reader-tab.tsx:118-119,164-168` 直接 `err.message`。

## 现象与现场证据

- 读码 `client/reader/reader-tab.tsx:164-170`：
  ```
  const m = err instanceof Error ? err.message : String(err)
  const missing = err instanceof CabinetApiError && (err.errorCode === 'not_found' || err.status === 404)
  … sourceLines: [{ text: missing ? t(`未找到引用的原文文件：${citation}`, …) : m }]
  ```
  非 404 的失败（422 不可读、400 invalid、403 escaped）直接把 `m`（`HTTP 422` 等）显示为源文件行。
- `:118-119` 的 `loadDeliverable` 失败同样 `error: err instanceof Error ? err.message : String(err)`，之后 `reader-model.ts:237/267` 作为 `fallbackMarkdown` 渲染。
- `host/routes/deliverable-routes.ts:373`：`return jsonRes(cited, status)`；`cited` 是 `{ok:false, errorCode:'unreadable'|'invalid'|'escaped', reason}`（`core/verify/reader.ts:244-296`）没有 `error` 字段 → `api.ts:162` 的 `data.error ?? `HTTP ${res.status}`` → message 正是 `HTTP 422`。
- `fmtErr(new Error('HTTP 422'),'zh')` 会返回 `提交内容有误，请检查后重试。`（i18n.ts:126-148），但这条路径没调 fmtErr。

## 根因（读码确认）

- acceptance #4 要求「宿主常见业务与校验错误通过结构化 errorCode 经客户端 fmtErr() 输出地道中文；未知错误给出友好中文兜底」；阅读器的两条错误路径直接绕开了 fmtErr，用户看到 `HTTP 422` 这类技术串。
- 这是本地化 commit 没有覆盖到的旧路径（不是新引入），但正是 acceptance #3/#4 要清的。

## 复现

1. 在 zh 界面打开一个不可预览的引用（binary 或 invalid citation），或直接调 `reader-tab` 的 loadSource 错误分支。
2. 看到 sourceLines 里是 `HTTP 422`。
3. 读 `deliverable-routes.ts:373` 的响应体：`{ok:false,errorCode:'unreadable',reason:'…'}` 无 `error`。

## 修复方案（候选，未选定）

- 方案 A：`reader-tab` 的两处错误显示改走 `fmtErr(err, lang)`（它现在有 errorCode 映射；`unreadable` 已有标签）（代价：小）。
- 方案 B：`handleSource` 失败响应补 `error` 字段（中文 reason），客户端直接展示（代价：改 host 响应）。
- 方案 C：在 `callJson` 里对无 error 字段的响应使用 `data.reason` 作为 message（代价：改所有调用方语义）。

## 修好定义

- 值域：source/deliverable 读取失败（422 unreadable / 400 invalid / 403 escaped / 500）→ zh 显示 fmtErr 的中文（如「目标文件无法读取或暂不支持预览。」），不再显示 `HTTP 422`；404 仍走「未找到引用的原文文件」专用文案。`tests/client/round3-r6-zh-render.spec.ts` 的 `it('BUG-757 reader source error uses fmtErr Chinese text, not raw HTTP 422')`。
- 表示：`reader-tab.tsx` 的 `error` 与 `sourceLines` 错误文本都走 `fmtErr(err, lang)`。
- 时序：读失败发生在点击事实/引文之后，界面即时显示中文。
- 相反证据：`tests/client/round1-s5-reader.spec.ts` 的 trust 断言不变；`reader-and-markdown` 绿。

## 修复落地（2026-12-21）

- 变更：`client/reader/reader-tab.tsx` 的 loadDeliverable / loadSource 错误分支改用 `fmtErr(err, lang)`。
- 回归：新增 BUG-757 it（修前红 → 修后绿）。
