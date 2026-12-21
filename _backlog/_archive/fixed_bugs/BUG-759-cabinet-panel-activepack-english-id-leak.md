---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-759：「我的幕僚」页直出内部蓝图 id：`· 蓝图: executive-cabinet`（zh 纯度 fixture 没设 activePack）

> 严重级别：P1（`cabinet-panel.tsx:703` 把 `state.manifest.activePack` 原样拼进可见文案；默认蓝图 `executive-cabinet` 就命中 acceptance #3 的「内部路径/文件名」）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/client/round3-r6-zh-render.spec.ts` 4/4 绿（修前红）· `tests/client/cabinet-ui-slots.spec.ts` 30/30 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `cabinet-panel.tsx:703` 的 activePack 渲染；对照 zh 纯度 fixture 的 manifest 没有 activePack 字段（所以绿）。

## 现象与现场证据

- 读码 `client/panels/cabinet-panel.tsx:703`：
  `{state.manifest.activePack ? <span data-testid="dsha-active-pack">{` · ${t('蓝图', 'Pack')}: ${state.manifest.activePack}`}</span> : null}`
- 默认/seed 的 cabinet.yaml 有 `activePack: executive-cabinet`（`packs/executive-cabinet/pack.yaml` 的 id 也是这个）→ zh 界面可见 `· 蓝图: executive-cabinet`。
- loc-audit 渲染探针输出：` · 蓝图: executive-cabinet`。
- `tests/client/chinese-locale-purity.spec.ts:59-74` 的 manifest 没有 `activePack` → 该分支从未被渲染，测试绿。

## 根因（读码确认）

- acceptance #3：zh-CN 核心视图不得出现内部路径/文件名/英文枚举。`activePack` 是内部包 id（英文 slug），不是给用户看的显示名。
- c90f68b 的术语清理没有覆盖它，纯度 fixture 又漏了这个字段。

## 复现

1. 用 `chinese-locale-purity.spec.ts` 的 `makeZhState()` 给 `manifest` 加 `activePack: 'executive-cabinet'`，渲染 `CabinetPanel`（我的幕僚）→ 文本含 `蓝图: executive-cabinet`。
2. 或直接读 `cabinet-panel.tsx:703` 的模板。

## 修复方案（候选，未选定）

- 方案 A：显示包的人读名（如 `pack.yaml` 的 `name`）而不是 id；没有显示名时省略（代价：要给 state 带 pack 名）。
- 方案 B：把 `activePack` 从用户界面移除，只留管理/诊断视图（代价：少一处信息）。
- 方案 C：只对 zh 隐藏 id 或用「自定义蓝图」等泛称（代价：信息略少）。

## 修好定义

- 值域：zh/en 的 CabinetPanel 不再显示内部 slug `executive-cabinet`/`legal-ops`，只显示「已启用蓝图」/`Pack active`。`tests/client/round3-r6-zh-render.spec.ts` 的 `it('BUG-759 / BUG-761 cabinet panel hides the activePack id and localizes the tool-policy-ask kind')`。
- 表示：内部 id 从用户界面移除（仍留在 state/诊断中）。
- 时序：panel 渲染即生效。
- 相反证据：`cabinet-ui-slots.spec.ts:3724` 的 activePack 断言同步改为「已启用蓝图」且不含 legal-ops；host 的 activePack 逻辑不变。

## 修复落地（2026-12-21）

- 变更：`client/panels/cabinet-panel.tsx:703` 的 activePack span 改为「已启用蓝图」/`Pack active`，不输出 id。
- 回归：新增 BUG-759 it（修前红 → 修后绿）；旧断言更新。
