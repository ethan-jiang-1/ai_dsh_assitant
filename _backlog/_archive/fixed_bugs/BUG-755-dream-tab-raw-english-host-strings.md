---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-755：后台整理记录与恢复仍直出英文宿主串：`lastError` 与自动精简 `summary` 未本地化，纯度测试 fixture 没覆盖到

> 严重级别：P1（`dream-tab.tsx:290` 直接渲染 `item.record.lastError`、`:343` 渲染 `ap.summary`；host 产出是英文（`Target file modified externally during crash window.`、`USER.md: removed 1 duplicate line(s)`））｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r6-localization.spec.ts` 8/8 绿（修前 13/13 红）· `chinese-locale-purity` 4/4 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `dream-tab` 的 needsAttention / autoCleanApplies 渲染；用 loc-audit 的 zh 渲染探针把这两段数据喂进去，输出英文。

## 现象与现场证据

- 读码 `client/panels/dream-tab.tsx:290`：`{item.record.lastError != null ? <div …>{item.record.lastError}</div> : null}`；`:343`：`{ap.summary != null ? ` · ${ap.summary}` : ''}`。
- host 产出（英文）：`host/memory-write-facade.ts:367` `lastError: 'Target file modified externally during crash window.'`；`core/dream/clean-and-patch.ts:125` `summary: `${targetFile}: removed ${duplicateCount} duplicate line(s)``。
- loc-audit 探针输出（zh 渲染）：`关于你外部已修改Target file modified externally during crash window.` / `关于你 · USER.md: append memory item`。
- 为什么纯度测试绿：`tests/client/chinese-locale-purity.spec.ts:117-123` 的 `dreamStatus` 没给 needsAttention，`:183-198` 的 dream 响应里 `needsAttention: []`、无 `recentApplies` → 这两个分支从未被渲染；`BANNED_ZH_PATTERNS` 也没有对应正则。

## 根因（读码确认）

- c90f68b 只对 `indexCorruptReason`、`trigger`、`last.error.message` 做了 `localizeDreamReason`/`localizeDreamTrigger`，漏了 `lastError` 与 auto-clean `summary` 两处同样是 host 英文的字段。
- 违反 acceptance #3（zh-CN 核心视图不出现未经白名单豁免的英文枚举/英文报错）。

## 复现

1. 构造 `state.dreamStatus.needsAttentionCount > 0` 或 dream details 的 `needsAttention` 带 `lastError: 'Target file modified externally during crash window.'`；`recentApplies` 带 `sourceKind:'auto_clean'`、`summary:'USER.md: removed 1 duplicate line(s)'`。
2. 渲染 `DreamRecoveryTab`（或直接读 dream-tab:290/343）→ 文案为英文。
3. 对照 `chinese-locale-purity.spec.ts` 的 fixture 没有这些字段 → 绿。

## 修复方案（候选，未选定）

- 方案 A：给 `lastError` / `summary` 加 `localizeDreamReason` 或专门的映射函数（代价：需要覆盖各 host 英文模板）。
- 方案 B：host 的 `lastError`/`summary` 改写成结构化 code + 参数，客户端本地化（代价：改 host 数据形状，老数据兼容）。
- 方案 C：至少把这两处包进 `localizeDreamReason` 兜底（代价：会变成泛化句，见 BUG-753 的权衡）。

## 修好定义

- 值域：`lastError`（如 `Target file modified externally during crash window.`）与 auto-clean `summary`（`USER.md: removed 2 duplicate line(s)`）在 zh 都输出中文；未知英文回退到 `localizeDreamReason` 中文；en 原样。`tests/core/round3-r6-localization.spec.ts` 的 `it('BUG-755 dream lastError/summary details are localized in zh')`。
- 表示：数值/文件名保留（如 `USER.md`、`2 条重复行`），英文模板不保留。
- 时序：渲染时按 `lang` 本地化，不写回 host 数据。
- 相反证据：`tests/client/chinese-locale-purity.spec.ts` 4/4 仍绿；en-US 不出现中文（en 分支原样返回）。

## 修复落地（2026-12-21）

- 变更：`client/contract/i18n-labels.ts` 新增 `localizeDreamDetail`；`dream-tab.tsx:290,343` 改用它渲染 `lastError` 与 `ap.summary`。
- 回归：新增 BUG-755 it（修前红 → 修后绿）。
