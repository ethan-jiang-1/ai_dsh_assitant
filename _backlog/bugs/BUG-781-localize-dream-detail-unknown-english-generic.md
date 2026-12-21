---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-781：`localizeDreamDetail` 对未知英文 lastError 仍回落泛化句：BUG-755 只修枚举串，沿用 BUG-753 已否决的「丢事实」

> 严重级别：P2（DREAM 的 lastError / 自动精简 summary 是自由宿主串；BUG-755 新增的 localizeDreamDetail 只枚举几条英文，未知英文经 localizeDreamReason 回落成「后台整理遇到异常，请稍后重试。」，把失败原因整句丢掉）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

Round-3 中文化修复邻格（BUG-753 为 audit detail 定了「未知英文保留原文」；BUG-755 只覆盖枚举串）：直调 `localizeDreamDetail` / `localizeDreamReason` / `localizeAuditDetail` 对拍。

```
pnpm exec tsx runtime/tmp/scratch/round4/client/probe-dreamdetail.ts
```

## 现象与现场证据

```
"Failed to write shared/MEMORY.md: EACCES" => "无权访问整理记录文件，请检查目录权限。" | audit= "Failed to write shared/MEMORY.md: EACCES"
"Consolidation skipped because model returned malformed JSON" => "后台整理遇到异常，请稍后重试。"
"mystery host detail 42" => "后台整理遇到异常，请稍后重试。"
```

- `i18n-labels.ts:278-296` 的 `localizeDreamDetail` 末行 `return localizeDreamReason(text, 'zh') ?? text`。
- `:185-192` 的 `localizeDreamReason` 无正则命中时固定返回「后台整理遇到异常，请稍后重试。」，所以 `?? text` 永远不生效。
- BUG-753 已把 `localizeAuditDetail` 的未知英文改成 `return raw`（`:247`）；同函数族未跟进。
- `tests/core/round3-r6-localization.spec.ts:40-44` 只断言 3 条枚举英文，没有未知英文保留的断言。

## 根因（读码确认）

- detail 路径复用了 banner 的泛化 fallback（`localizeDreamReason`），未知英文的事实被吞。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/client/probe-dreamdetail.ts`。
2. 看 `mystery host detail 42` 变成泛化句；同串在 `localizeAuditDetail` 下保留原文。
3. Dream 页的 lastError 行会显示丢失细节的泛化句。

## 修复方案（候选，未选定）

- 方案 A：`localizeDreamDetail` 的未知英文直接 `return text`（与 BUG-753 对齐）（代价：zh 界面可能出现英文，事实不丢）。
- 方案 B：`localizeDreamReason` 加「不命中则保留原文」选项，audit 路径用 true，状态 banner 保持泛化（代价：要区分调用点）。
- 方案 C：补更全的正则，不命中原文 + 「（原文）」（代价：枚举追不上宿主）。
