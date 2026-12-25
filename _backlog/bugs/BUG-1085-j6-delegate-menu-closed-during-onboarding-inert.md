---
status: 排查中
severity: P1
opened: 2026-12-25
source: e2e
classes: [M12]
---

# BUG-1085：J6 委派菜单在 onboarding 退出期被 inert 关闭，默认 nice 下 pnpm e2e 高频失败

> 严重级别：P1（CI 阻塞的冻结旅程在默认 nice 下高频红）｜发现：2026-12-25（e2e）｜状态：排查中

## 抓法

`pnpm e2e`（`build` + `cdp:journeys`）在 J6 超时：

```
CDP timeout waiting for "J6 specialist menu populated" after 10000ms
```

随后 `pnpm cdp:journeys` 复跑同样失败。默认 nice 下本轮共 12 次运行，9 次失败、3 次通过，失败点都在 J6；`ASSISTANT_TEST_NICE=0 pnpm cdp:journeys` 一次 12/12 绿（单次对照，不是稳定性证明）。

HEAD `a54a59f`；macOS arm64，Chrome 159.0.8154.113，Node 24.23.0。远端最后一次 CI 绿在 `ee91433`（本地领先 74 个 commit，之后没有 CI run）。

## 现象与现场证据

- 失败在 `probes/cdp/webui-frozen-journeys.ts` 的 J6：`await page.waitFor(..., 'J6 specialist menu populated', 10_000)`。
- 失败时 dom diag：`aria-expanded="false"`、`menuItems: []`；`consoleProblems=0`、`exceptions=0`、`failedRequests=0`。截图显示 composer 正常、菜单未展开。
- 临时插桩（已还原）：对 `[data-testid="dsha-input-delegate-select"]` 调 `.click()` 后，`aria-expanded` 在 3–20ms 内 `true → false`；click 事件计数 1；无 pointerdown / keydown / blur；portal 菜单插入 BODY 后被移除。
- 同一次插桩在点击前检查祖先：`d.closest('[inert]')` 为真，`d.closest('[hidden]')` 为假；`ASSISTANT_TEST_NICE=0` 的运行点击前没有 inert。
- 失败现场（本机，未入库）：`runtime/e2e/runs/cdp-journeys-20261225060057-avb767/failure-evidence/{diagnostics.json,failure-screenshot.png}`；后续失败运行也各自留有 failure-evidence。
- `git diff ee91433..HEAD` 里 J6 这段等待没有改动；`composer-controls.tsx` 只删了一个 `as never`。`5aac6c9`（2026-12-24）给 `webui-frozen-journeys.ts` 加了 `lowerProcessPriority()`（默认 nice=10），时间窗口改变后才暴露。

## 根因（读码确认）

- `vendor/dsh/packages/client/ui-primitives/src/client/Menu.tsx` 的锚点可见性 observer：菜单打开后，如果 `anchor.closest('[inert], [hidden]') !== null` 就调 `onClose()`。`aria-expanded` 的 true→false 与该路径一致。
- onboarding 的「预览版说明」浮层（`OnboardingSurface`）挂载期间对 `#root` 调 `acquireOverlayInert`；点「继续」后还有 180ms 的 `exiting` 退场，退场结束才释放 inert。旅程点完「继续」只 `delay(250)` 就继续，没有等 inert 释放。
- 默认 nice=10 拖长退场/调度的完成时间：J6 的 `waitFor(depth=deep && 按钮未 disabled)` 在这个窗口里已成立（depth 是乐观更新），接着 `delay(300)` 后 `el.click()` 能派发，但锚点仍处在 inert 的 `#root` 内，菜单一打开就被 observer 关掉，10 秒后超时。
- 对照：临时在旅程里加「等 `#root` 的 inert 释放」后，默认 nice 下 12/12 绿（已还原，不是修复证据）；`ASSISTANT_TEST_NICE=0` 下不出现 inert，因此也绿。

## 复现

1. `pnpm build`（或直接 `pnpm e2e`）
2. `pnpm cdp:journeys` → 默认 nice=10 下高频在 `J6 specialist menu populated` 超时；失败时 `aria-expanded=false` 且 `menuItems=[]`
3. `ASSISTANT_TEST_NICE=0 pnpm cdp:journeys` → 本轮 12/12 绿
4. 临时等待 `!document.getElementById('root').hasAttribute('inert')` 后默认 nice 下绿（只做了一次，用于定位）

## 修复方案（候选，未选定）

- 方案 A（改测试等待）：点「继续」后等待 onboarding 退场完成、`#root` 不再 inert 再进入 J6；或让 J6 的「可点」判据包含 `!closest('[inert]')`。去掉对 300ms 的依赖。代价：要确认等待信号稳定，不给别处加裸 sleep/retry。
- 方案 B（改产品/原语）：如果认为退场期 `inert` 时不应接受程序化交互，需产品侧决定是否提前释放 inert 或阻止锚点失活关菜单。代价：`vendor/dsh` 只读，只能适配层绕行；真实用户也无法在 inert 区域点按钮，优先级低。
- 方案 C（回退 nice 默认）：不推荐；只是把竞态藏回去，不解决等待缺失。若最后走这条，留负知识 note。
