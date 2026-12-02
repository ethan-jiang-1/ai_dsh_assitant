---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-133：端到端 CDP 探针工具缺口——`cdp-driver.mjs` 异步 `evaluate` 静默返回 `{}` 且不抓网络错误，缺多页面交互巡检闭环

> 严重级别：P2（端到端验证工具链级）｜发现：2026-12-01（实际基于 `probes/cdp/` 做端到端巡检时触发）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
本次用本仓自有端到端工具（`probes/cdp/cdp-driver.mjs` + `pnpm shots`）做真实用户巡检时，暴露出工具链自身的两类缺口，解释了为什么历史多轮修完单测全绿、用户一上去点还是处处踩坑。

## 现象与现场证据

1. **`cdp-driver.mjs` 的 `evaluate()` 静默吞掉 Promise**：
   - 在 `runtime/tmp/ux-e2e-walk/walk.mjs` 中调用 `browser.evaluate('(async () => { const r = await fetch("/api/cabinet.state"); return r.json(); })()')`，不报错但返回值恒为空对象 **`{}`**（日志：`[WALK] 01b-api-state: {}`）；
   - 原因是 [cdp-driver.mjs:143](../../probes/cdp/cdp-driver.mjs#L143) 调用 `Runtime.evaluate` 时未传 `awaitPromise: true`，导致所有异步探针代码都静默拿回 Promise 壳。
2. **`cdp-driver.mjs` 未捕获 HTTP 4xx/5xx 网络失败**：
   - [cdp-driver.mjs:107-122](../../probes/cdp/cdp-driver.mjs#L107-L122) 只监听了 `Runtime.consoleAPICalled` 和 `Runtime.exceptionThrown`，没有启用 `Network` / `Log` 域记录 `/api/cabinet.*` 或静态资源失败。
3. **缺覆盖核心路径的交互式端到端视觉/DOM 巡检脚本**：
   - `pnpm shots`（[webui-shots.mjs](../../probes/cdp/webui-shots.mjs)）虽支持 `--dom` / `--scheme dark` / `--eval`，但默认只拍一张静态首屏图；全仓没有任何常驻探针会自动依次点开「进展与成果」「TA 记得的」「记忆与成果」「常规流程」「自动化任务」「我的幕僚」「专事」「右栏阅读器」「空白专席」并断言 `scrollTop === 0`、无未定义 `dsha-*` 类、无 `session-` 截断、无遮挡，导致 `BUG-125`～`BUG-131` 全部逃过自动化门禁。

## 根因（读码确认）

1. [cdp-driver.mjs:142-148](../../probes/cdp/cdp-driver.mjs#L142-L148)：`send('Runtime.evaluate', { expression, returnByValue: true })` 缺少 `awaitPromise: true`；
2. [cdp-driver.mjs:107-140](../../probes/cdp/cdp-driver.mjs#L107-L140)：未调用 `Network.enable` / `Log.enable` 收集失败请求与浏览器日志；
3. 现有 `probes/cdp/webui-frozen-journeys.mjs` 面向冻结回放断言功能点，缺少对真实运行态 WebUI 全部主面板的「以用户视角走一圈 + 截屏 + 布局/滚动/CSS 健康检查」探针入口。

## 复现

1. 使用 `probes/cdp/cdp-driver.mjs` 的 `launchCdpBrowser` 连接 `pnpm start` 启动的 URL，执行 `await browser.evaluate('Promise.resolve({ ok: 1 })')`；
2. 实际返回 `{}` 而非 `{ ok: 1 }`；
3. 运行 `pnpm shots <url>`，观察仅输出单张首屏截图，不覆盖伴随页签、一级面板、专席空窗与滚动位置检查。

## 修复方案（选定）

- **方案 A（选定）**（修 `cdp-driver.mjs` + 补 `pnpm walk` / `probes/cdp/webui-ux-walk.mjs` 端到端巡检探针 + CSS 类覆写门禁）：在 `cdp-driver.mjs` 中默认支持 `awaitPromise: true` 并增加 `failedRequests` 采集；在 `probes/cdp/` 沉淀一条可复用的多屏交互走查探针（输出全屏截图集 + 滚动/遮挡/截断/报错体检报告）；并在单测或静态门禁中校验 JSX 引用的 `dsha-*` 类都在 `theme.ts` 有定义。代价：需保持巡检脚本只读无副作用、遵循 `probes/` 边界（不碰 `vendor/dsh/`）。
- **方案 B（未选，理由见下）**（仅修 `cdp-driver.mjs` 的 `awaitPromise` 与网络日志）：先补齐底层驱动缺口，交互走查继续按需手写临时脚本放 `runtime/tmp/`。代价：后续每次发版/改 UI 仍易重复漏检 `scrollTop` 贴底、CSS 遗漏与视觉破版。

## 修好定义

1. `evaluate` 对已 settle 的 Promise 返回真实值：`await browser.evaluate('Promise.resolve({ ok: 1 })')` 得到 `{ ok: 1 }`，不再是 `{}`；超时仍以 `{ error }` 显式失败，不静默。
2. 驱动 handle 暴露 `failedRequests`（HTTP ≥ 400 与网络失败，含 URL、状态码/错误原因），Console error/warning 与未捕获异常采集保持不变。
3. `pnpm walk <url>` 在一次运行内依次走查：客厅首屏 → `进展与成果` → `TA 记得的` → `记忆与成果` → `常规流程` → `自动化任务` → `我的幕僚` → 空白专席 → 专事 → 右栏阅读器，输出截图集 + 体检 JSON（只落 `runtime/tmp/`）。
4. 每屏体检至少覆盖：页签切换后 `scrollTop === 0`、渲染出的 `dsha-*` 类都能在已安装样式表命中、可见文本无 `session-` 裸截断、正文末元素未被悬浮输入卡遮挡、console error/异常/失败请求为空。
5. **riding：验证随 BUG-126/127/130/131 的修复走**——在 `pnpm start` 起的实例上实跑，对修复前的缺陷报红并指出屏位，这批卡落地后同一命令转绿、退出码 0，报告落盘路径可复述。

## 验收证据

- 驱动（`probes/cdp/cdp-driver.mjs`）：`await browser.evaluate('Promise.resolve({ ok: 1 })')` 返回 `{ ok: 1 }`（修前为 `{}`）；异步 `fetch('/api/cabinet.state')` 探针取回 `matters = 7`；健康 boot `failedRequests = 0`。一次性对照脚本在 `runtime/tmp/driver-check/`，不入库。
- 新增 `pnpm walk <url>`（`probes/cdp/webui-ux-walk.mjs`）：一次运行走完 10 屏并落 10 张截图 + `report.json`。
- 修前基线红（`runtime/tmp/ux-walk/run-baseline-5/report.json`，`1200x760`）：`进展与成果 scrollTop 2847/2847`、`TA 记得的 scrollTop 461/461`、`记忆与成果` 缺 `dsha-mem-prov` 且出现 `来源会话 session-`、`我的幕僚` 缺 `dsha-adv-details`、专事页签 `scrollTop 375/375`。
- 探针自身的一条已知噪声已分诊：`/api/changes.summary` 404（重启后原生日程摘要已失效）以 `warnings` 呈现、不参与红绿，避免真实故障混在里面。
