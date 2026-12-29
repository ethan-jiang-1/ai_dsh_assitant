---
status: 已结
opened: 2026-12-30
---

# 收口：全表面 UI/UX 缺陷清零与防复发门禁棘轮

> 立卡：2026-12-30 ｜ 结案：2026-12-30 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent（fresh-context 4-shot adversarial review，抓获并原地修绿 5×P1 + 9×P2）｜ 去向：none ｜ 可关闭：是

## 外部结果三要素

- **触发**：用户确认两轮共 116 屏全表面 UI/UX 扫描的全部 **40 项实证问题**（P1 13 项、P2 21 项、UX 打磨 6 项）必须全部修复并落防复发门禁，要求自主静默推进落地。
- **用户得到**：消除全部低级视觉/功能/响应式/ARIA/i18n 错误（轮转/停用确认按钮、DREAM 语义色、审计表自适应与中文详情、阅读器对齐/ARIA/核验主文件选择、移动端与 1024px 排版、流式与空闲 `tok/s` 及专席 `medium/high` 净化、`/routine` 双语等），提升表单与浮层人机工学，并在 Gate 7b / CDP 门禁中锁定防回退棘轮。
- **完成条件**：Wave 1–4 全部落地，`pnpm check`、`pnpm check:ui`、`pnpm test:checks && pnpm probe:gates` 全绿，隔离浏览器视觉复拍核验无回归，fresh-context 4-shot 对抗审查无未决缺陷，随后按 `backlog-closeout` 归档本卡与源调研题并刷新本地 dev 实例。

## 验收标准

- [x] Wave 1（`F-01`–`F-13`）13 项 P1 缺陷全部修复并有对应单测/门禁证据。
- [x] Wave 2（`F-14`–`F-34`）21 项 P2 视觉/暗色/i18n/A11y/一致性缺陷全部修复。
- [x] Wave 3（`U-01`–`U-06`）6 项 UX 体验提升落地（含例行编辑与定时创建、可咨询席位多选化、披露箭头、AmbientDock 降噪与回执留存、移动端返回按钮、阅读器加载防闪）。
- [x] Wave 4 防复发棘轮落地：Gate 7b CSS Module 键名存在性检查（含 `tests/checks/v2-gates.test.ts` 红→绿负例）、悬空 `aria-controls`/`aria-labelledby`/`aria-describedby` 检查、扩展 `webui-ux-walk.ts` 与 `webui-frozen-journeys.ts`。
- [x] 全量门禁全绿：`pnpm check`（`build`、`typecheck` 5/5、`lint` 0 warnings、`dup` 0 clones、220/220 测试文件覆盖；单跑复核最后 3 份 host spec 43/43）、`pnpm test:checks`（50/50）、`pnpm probe:gates`（36/36）、`pnpm verify`（17/17）、`pnpm check:ui`（client spec + `verify:fast` + J1–J12 + 6 视口 `walk:dirty` green）。
- [x] 隔离浏览器关键截图目视复验通过（期间抓出并修绿 390px 例行卡灰色触发标签溢出），`vendor/dsh` 零改动，fresh-context 4-shot 对抗审查发现的 5×P1 + 9×P2 已全部原地修绿并强化负控断言。

## 已知与未决

- 源调研台账：[261230-ui-ux-findings-ledger.md](../research/261230-ui-ux-full-audit/261230-ui-ux-findings-ledger.md) · 覆盖矩阵：[261230-surface-inventory-and-methodology.md](../research/261230-ui-ux-full-audit/261230-surface-inventory-and-methodology.md)
- 历史 ADR 与否决边界核对：严守 `docs/contracts/product.md`、`notes/rejected/`（保持原生 `ui-sidebar`、禁双聊天框抽屉）与 `_backlog/triggers.md`（保留 `Ctrl+Alt+K` Web 提示、原生输入占位符与页签后缀边界）。
- 上游边界：`en` 模式下右栏 `开始` 页签未实时切换源自 `vendor/dsh/packages/client/ui-sidebar-right/src/client/tabs/guide/definition.ts:25`，按硬规则 1 不碰 `vendor/dsh`。
- `F-11` 核查：已确认 `vendor/dsh/packages/client/ui-commands/src/client/service.ts` 仅对 `builtinRowFace` 应用本地化、且 `decorate` 不覆写 `label`/`description`；已通过 `src/roster.ts` 注入可选 `settings` 读取 `locale.preference` 并监听 `settings/document-updated` 实时重注册 `/routine` 双语描述（缺 `settings` 时保持英文，兼容 BUG-484 单测）。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | Wave 1：`F-01`–`F-13`（13 项 P1 止血） | 已结 | 全量 `build`/`typecheck`/`lint`/`dup` + `cabinet-ui-slots`、`host-fs-gateway`、`cabinet-host-hmr-safety` 绿；实拍确认 `F-01`/`F-02`/`F-03`/`F-06`/`F-07`/`F-08`/`F-09`/`F-11`/`F-12`/`F-13` 生效 |
| S2 | Wave 2：`F-14`–`F-34`（21 项 P2 打磨） | 已结 | 补齐 `seatInk`/`cls` 导入与 React `key`，`chinese-locale-purity` 严格全等断言绿，实拍确认 `F-14`/`F-19`/`F-27`/`F-29`/`F-31`/`F-32`/`F-34` 及 `unlabeledMemory: []` |
| S3 | Wave 3：`U-01`–`U-06`（6 项 UX 提升） | 已结 | 全栈 `updateRoutine`（含 `routines:sync`/`routines:all` 锁、回滚重对账、保留 `cron`/`timeZone`/秒数、`seatId: ''` 清空迁回主理人）、披露箭头、AmbientDock 降噪与独立定时器、冲突对比卡、窄屏折叠返回与可咨询席位多选化 |
| S4 | Wave 4：CSS Module 键名门禁、悬空 ARIA 检查、E2E/Walk 扩展 | 已结 | `checks/gates/build-freshness.ts`（支持嵌套 `@media`/`@container`/`@supports`/`@layer`、剥离注释/字符串/属性选择器、跳过遮蔽局部变量）+ `v2-gates.test.ts` + `DANGLING_ARIA_COLLECTOR_JS`（含 `aria-describedby` 与负控）+ `webui-ux-walk.ts`/`webui-frozen-journeys.ts` 绿 |
| S5 | 全量门禁、隔离视觉复拍、4-shot 对抗审查、收口归档与 dev 重启 | 已结 | 独立 4-shot 审查 `b061737c` 抓出并修绿 5×P1 + 9×P2；`task-1180` 217/220 + `task-1187` 3/3 (43/43) + `task-1191` (`docs:atlas`、`verify` 17/17、`test:checks` 50/50、`probe:gates` 36/36、`check:ui` green)；`vendor/dsh` 零改动；随本变更归档并刷新 dev 服务 |

## 仍未取

- 无（按执行台账逐片销项）。
