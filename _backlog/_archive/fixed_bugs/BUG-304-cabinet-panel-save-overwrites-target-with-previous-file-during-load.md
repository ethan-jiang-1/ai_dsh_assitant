---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-304：`CabinetMainPanel` 切换文件后在 `readFile` 在途或失败期间未锁编辑器，点「保存文件」直接用旧文件内容覆写新文件

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（切选另一份配置时组件仅更新了 `fileKey` 而保留上一份文件的 `fileText` 直到新请求返回，在慢网络或 403/500 报错时一按保存即张冠李戴覆写磁盘）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`））｜状态：排查中

## 现象与现场证据

1. [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L44-L66,L225-L227) `useEffect([tab, fileKey])` 不置 `loadingFile` 标志且不先清空旧文本；保存按钮亦无加载/失败禁用态，第 227 行直接用当前 `fileKey` + 旧 `fileText` 调用 `store.saveFile(saveKey, saveContent)`。

## 根因（读码确认）

- `fileKey` 切换与 `fileText` 异步加载之间缺少「加载中 / 读取失败」禁用锁。

## 复现

1. 在「档案与冲突」加载 `USER.md` 后，将下拉框切到 `shared/MEMORY.md` 并让该次 `readFile` 失败或延迟返回。
2. 立即点击「保存文件」：`POST /api/cabinet.file` 以 `key: 'shared/MEMORY.md'` 提交原 `USER.md` 全文并覆写 `shared/MEMORY.md`。

## 修复方案（候选，未选定）

- **方案 A**：增加 `fileLoadState: 'loading' | 'ready' | 'error'` 追踪已加载完成的 `loadedKey`，在 `fileLoadState !== 'ready' || loadedKey !== fileKey`（且非切入恢复草稿态）时禁用文本区与「保存文件」按钮。
- **方案 B**：切文件时立即先清 `fileText`/`savedText` 并置保存钮禁用直到读盘或草稿命中就绪（代价：同 A）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
