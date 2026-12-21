---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-753：`localizeAuditDetail` 把不认识的英文详情统一压成一句空话：安全审计表丢掉全部事实（谁被拦、拦了哪条会话/哪个文件）

> 严重级别：P1（所有未命中 9 条正则的英文 detail 都变成「已记录安全与权限检查事件。」；改测试把原详情断言改成这句，反而把信息丢失固化）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r6-localization.spec.ts` 8/8 绿（修前 13/13 红）· `tests/client/cabinet-ui-slots.spec.ts` 30/30 · `chinese-locale-purity` 4/4 绿 ｜ 去向：none

## 抓法

合同定向探索：拿真实审计写入的英文 detail 直接调 `localizeAuditDetail(detail,'zh')`；并看 `tests/client/cabinet-ui-slots.spec.ts` 在 c90f68b 里被改成期待这句空话。

## 现象与现场证据

- 读码 `client/contract/i18n-labels.ts:220-249`：`localizeAuditDetail` 对 zh 只识别 `Frozen conflict on…` / `Lite-IFC confidentialRead gate` / `Lite-IFC downward transfer` / `Sentinel ToolPolicy` / `approval_asked:` / `allowed_once` / `denied` / `SSRF` / `Dispatched "…"` / `Continued "…"` / `maxConsecutiveWakes=`；未命中 → `return '已记录安全与权限检查事件。'`（:249）。`client/panels/cabinet-panel.tsx:1005` 对每一行 detail 都调它。
- 实跑样例（loc-audit probe）：
  ```
  localizeAuditDetail('Blocked cross-session @reference from chief to sess-xyz','zh')
    === '已记录安全与权限检查事件。'
  ```
  同类被抹平的还有 `host/ifc-hooks.ts:659` 的 `Auto-approved multi-root … within authorized read-write directory.`、`:1012` 的 `Blocked cross-session @reference from … to …`。
- c90f68b 把 `tests/client/cabinet-ui-slots.spec.ts:461-462` 的原断言 `toContain('sealed tier blocks external network')` 改成 `toContain('已记录安全与权限检查事件。')` → 测试反而把「详情被抹掉」锁成期望。

## 根因（读码确认）

- 该函数把「用户要的是中文」误解成「任何英文都可替换成一句泛化中文」：安全审计的详情列原本承载被拦对象（席位/目标会话/文件），现在全被同一句无信息量的话覆盖；`docs/contracts/security.md:23` 的审计流水与 `product.md:6` 的「可审计」都依赖能看清被拦了什么。
- 这与 BUG-717/716 的修法（recall meta 要保真）方向相反：这里是在本地化过程中丢事实。

## 复现

1. 读 `client/contract/i18n-labels.ts:220-249` 与 `client/panels/cabinet-panel.tsx:1005`。
2. 最小复现：`node --import tsx/esm -e "…localizeAuditDetail('Blocked cross-session @reference from chief to sess-xyz','zh')"` → `已记录安全与权限检查事件。`
3. 或渲染 auditTail 带该 detail 的 CabinetPanel → 安全记录详情列只剩这句。

## 修复方案（候选，未选定）

- 方案 A：未命中映射时保留原文（英文 detail 作为代码/标识保留），只把可翻译的已知模式换中文；不要用泛化句覆盖（代价：zh 会出现英文 detail）。
- 方案 B：把 host 侧 detail 改为「结构化字段 + 中文模板」写入（在产生 detail 的地方就用中文），客户端只拼装（代价：改多处 host 写入点）。
- 方案 C：新增「详情原文」折叠区/ title 属性保留 raw detail（代价：UI 改动）。

## 修好定义

- 值域：未命中任何中文模式的英文 audit detail → 原样返回（保留被拦对象/会话/文件）；已知模式仍映射中文；中文 detail 仍做 Lite-IFC/SOUL.md/MEMORY.md 词替换。`tests/core/round3-r6-localization.spec.ts` 的 `it('BUG-753 unknown English audit detail keeps its facts instead of a generic sentence')`。
- 表示：不再把任意英文 detail 压成「已记录安全与权限检查事件。」；`cabinet-ui-slots.spec.ts` 的 fixture 期望改回 raw detail。
- 时序：审计表每行 detail 直接渲染，原样保留。
- 相反证据：`chinese-locale-purity` 仍绿（其 audit fixture detail 命中 `Lite-IFC …` 模式 → 中文）；不放松任何安全围栏。

## 修复落地（2026-12-21）

- 变更：`client/contract/i18n-labels.ts` 的 `localizeAuditDetail` 兜底从泛化句改为 `return raw`。
- 回归：新增 `BUG-753` it（修前红 → 修后绿）；`cabinet-ui-slots.spec.ts:461` 的断言改回 raw detail。
