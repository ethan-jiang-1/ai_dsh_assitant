---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-764：`localizeVerifyMetaZh` 只换动词不换字段名：zh 里仍有「checks 字段格式非法」「totals 字段格式非法」

> 严重级别：P2（`localizeVerifyMetaZh` 的 replaceAll 列表没有 `checks` / `totals` / `figures` / `JSON` 等字段名；`deliverable-routes` 的降级理由仍带英文）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r6-localization.spec.ts` 8/8 绿（修前 13/13 红） ｜ 去向：none

## 抓法

合同定向探索：把 host 的 trustReason 原文喂给 `localizeVerifyMetaZh`（直接 node 调用）。

## 现象与现场证据

- 实跑：`localizeVerifyMetaZh('verification.json checks 字段格式非法，已降级为席位自报')` → `核验记录checks 字段格式非法，已降级为幕僚自报`（英文 `checks` 还在，且 `核验记录checks` 无空格）。
- 读码 `client/contract/i18n-labels.ts:253-267` 的 replaceAll 只覆盖 `verification.json` / `机械核验` / `机械复核` / `席位自报` / `宿主` / `verify_deliverable` / `（非合法 JSON）` / `JSON 损坏或被截断` / `非 JSON 对象` / `（仅校验存在性，未系统复算）`；没有 `checks`/`totals`/`figures`/`JSON` 等。
- 来源：`host/routes/deliverable-routes.ts:209` `checks 字段格式非法…`、`:245` `totals 字段格式非法…`、`:263` `figures 字段格式非法…`。

## 根因（读码确认）

- acceptance #3 要求 zh 核心视图不出现未经白名单的英文枚举/字段名；这是本地化映射表没列全的漏项（也是 753 那类「泛化/半吊子」问题的一个具体面）。

## 复现

1. `node --import tsx/esm -e "import('./packages/dsh-smart-assistant/src/client/contract/i18n-labels.ts').then(m=>console.log(m.localizeVerifyMetaZh('verification.json checks 字段格式非法，已降级为席位自报')))"`。
2. 或在 reader 的 trustReason 里放 `verification.json checks 字段格式非法…` 渲染 zh reader → 看到 `checks`。

## 修复方案（候选，未选定）

- 方案 A：把这些字段名加进 replaceAll 词表（checks→核对项、totals→合计、figures→数字项…），并补空格（代价：小）。
- 方案 B：host 侧直接产出中文 trustReason（把英文模板改掉）（代价：改 host 多处字符串）。
- 方案 C：把 trustReason 改成结构化 code + params，客户端本地化（代价：改数据形状）。

## 修好定义

- 值域：`localizeVerifyMetaZh` 现在把 `checks`→核对项、`totals`→合计、`figures`→数字项、`JSON`→数据，并给 `verification.json` 后补空格；zh trustReason 不再出现这些字段名。`tests/core/round3-r6-localization.spec.ts` 的 `it('BUG-764 verify meta zh leaves no English field names')`。
- 表示：`核验记录 checks 字段格式非法` → `核验记录 核对项 字段格式非法`。
- 时序：reader 渲染 trustReason 时即生效。
- 相反证据：`reader` 相关测试绿。

## 修复落地（2026-12-21）

- 变更：`client/contract/i18n-labels.ts` 的 `localizeVerifyMetaZh` 增加 4 个字段名替换与空格修正。
- 回归：新增 BUG-764 it（修前红 → 修后绿）。
