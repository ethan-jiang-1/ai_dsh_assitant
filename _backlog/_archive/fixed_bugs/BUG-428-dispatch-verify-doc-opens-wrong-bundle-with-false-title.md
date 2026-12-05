---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-428：协作记录里「对照核验文档」打开的是同事项另一份交付包——读者标题写 ROI、正文却是研发改造方案

> 严重级别：P1（决策面误导：主人点开「财务 ROI 复核」却读到另一份文档，标题/作者徽章还坚称是 ROI；两份交付物在读者里看起来一样，真实 ROI 包只能在页底交付物卡里打开）｜发现：2026-12-05（CDP 实机 + `dispatches.json` 数据核对）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium 1600×857，事项「研发部门改造与工具投资」（`mtr-01c9eef4-d`）。

1. 「进展与成果」有两条幕僚协作记录：
   - 第 1 行：`财务与数据官 · 研发工具投资成本收敛与ROI口径核算（N=35，三档敏感性）`，按钮「对照核验文档」y=368；
   - 第 2 行：`调研与情报官 · 研发部门改造与工具投资方案（首轮框架+落地路线）`，按钮 y=539。
2. 点第 1 行「对照核验文档」：右栏标签标题为 **「研发工具投资成本收敛与ROI口径核算（N=35，三档敏感性）」**，徽章「财务与数据官起草」；但文件切换器只有 `研发部门改造与工具投资方案-v1.md`，正文是「研发部门改造与研发工具投资方案（首轮框架 + 落地路线） v1.0 / 附录 A：会上的一页纸…」。
3. 点第 2 行：打开的仍是同一套文件（变换后的同一包），即两行按钮实际打开同一份交付包。
4. 数据侧（`GET /api/cabinet.state` + `dispatches.json`）：
   ```json
   {"dispatchId":"dsp-8039a253-7e1","toDisplayName":"财务与数据官",
    "deliverableDir":"deliverables/2026-11-29-rd-transformation-tooling"}
   {"dispatchId":"dsp-7dda6126-630","toDisplayName":"调研与情报官",
    "deliverableDir":"deliverables/2026-11-29-rd-transformation-tooling"}
   ```
   财务席真正产出的 ROI 包 `deliverables/2026-12-03-rd-cost-roi` 并未出现在任何 dispatch 的 `deliverableDir` 上；它只在事项 `deliverableDirs` 里，作为页底第二张交付物卡可打开（且内容正确）。
5. 用户视角：两行看起来是两份不同文档，点开却是同一份；「对照核验」这个动作恰好用于核对数字，读错文档等于核对无效。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/t33/01-wrong-doc.png`（ROI 标题 + 研发改造文件/正文）。
- `runtime/tmp/scratch/r2/evidence/B-matter/b10b.log`、`b10b-cmp1.png`、`b10b-cmp2.png`（两次独立复现，及 `GET /api/cabinet.deliverable?dir=…transformation-tooling` 请求记录）。
- `runtime/harness-home/cabinet/dispatches.json` 与同目录 `matters.json`（上方两条记录可逐字核对）。

## 根因（读码确认 + 待验证假设）

- **已确认（数据/UI）**：dispatch 记录上的 `deliverableDir` 与其席位的实际产出不一致；`对照核验文档` 直接按该字段打开交付包（[`cards.ts`](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) `openSpecialistDeliverable` 一类路径），因此标题（取 dispatch 的产物名）与正文（按 dir 加载）分裂。
- **待验证假设（写路径）**：交付目录是在 tool 事件里通过 `noteDeliverableArgs(sessionId, …)` 观察后，经 `stampDispatchDeliverableDir(sessionId, dirs)` 固化到 **一个 session 只对应一个 active dispatch** 的记录上（[`dispatch-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) `stampDeliverableDir` 用 `activeDispatchBySession.get(sessionId)` + `dirs[0]`）。若子代理的 tool 事件被归到父事项会话、或同一 session 上先后有两个 dispatch，则后到/先到的目录会串写到兄弟 dispatch 上——本例两条记录都指向「调研」的包，符合这一串写形态。细分到具体归属点需要一次带日志的复现来钉死（本卡不猜成定论）。
- 另一处可证伪线索：`deliverableDir` 只存 `dirs[0]`，即使一个 dispatch 观察到了多个目录也只会保留第一个；多文件/多包交付天然容易错配。

## 复现

1. 打开事项「研发部门改造与工具投资」→「进展与成果」。
2. 点第一条（财务与数据官 · ROI 核算）的「对照核验文档」。
3. 观察右栏：标签标题是 ROI，但文件标签/正文是「研发部门改造与工具投资方案」；再点第二条按钮，内容不变。
4. 对照 `dispatches.json`：两条 dispatch 的 `deliverableDir` 都是 `deliverables/2026-11-29-rd-transformation-tooling`。

## 修复方案（候选，未选定）

- 方案 A：`deliverableDir` 记录改为按 dispatch 自身 childSessionId 归属（tool 事件只在该 child 的 active dispatch 上盖章），并在多目录时保留数组而非 `dirs[0]`；打开时按 dispatchId 精确取包。（代价：改写入点 + 数据迁移；需覆盖并发兄弟派单的回归。）
- 方案 B：读取端不信任 dispatch 的单一 `deliverableDir`，改为用 dispatch.childSessionId 去 `sessionDeliverableDirs` 反查，匹配不到则退回事项交付物列表并让用户选。（代价：读路径更稳，但旧 dispatch 仍缺正确映射，历史事项可能仍错。）
- 方案 C：读者在标题/正文不一致时做硬校验（标题声明的交付包 ≠ 实际 dir 时拒绝渲染并提示），至少不再“假标题真内容”。（代价：只止血不修根因，可作为 A/B 的兜底。）

## 修复方案（选定）

采用方案 A 的写路径归属 + 方案 C 的读取端硬校验，不做历史数据迁移：

1. `DispatchCoordinator.stampDeliverableDir` 只按该 dispatch **自身**的 `toSessionId` / `childSessionId` 定位记录（`activeDispatchBySession` 仅在记录确实包含该会话时才采信），首个观察到的真实目录盖章后不再被后续目录覆盖；已被兄弟 dispatch 盖章的目录不再重复分配。
2. `MatterCoordinator.noteDeliverableArgs` 只把 desk 内真实存在且非空的目录交给 dispatch 与 matter，堵住 404/幽灵目录来源。
3. 客户端「对照核验文档」按钮只在 `state.deliverables` 中存在该 dir、且交付物作者席位（若已记录）与本 dispatch 的目标席位一致时渲染；否则不渲染错误按钮，避免「标题 ROI、正文研发方案」。
4. 新增回归：两个 dispatch 各自子会话写不同目录时 `deliverableDir` 不串写；作者不匹配的旧 dispatch 不渲染打开按钮。

## 修好定义

1. 新产生的 dispatch：`deliverableDir` 必须来自该 dispatch 自身 `childSessionId`/`toSessionId` 观察到的真实目录；同一 matter 的两个兄弟 dispatch 各自写入不同目录时，两条记录的 `deliverableDir` 不同。
2. 对历史上 `deliverableDir` 指向兄弟交付包且作者席位不匹配的 dispatch，界面不渲染「对照核验文档」按钮（或点击后明确提示该派单产物未定位），绝不打开另一份包并顶假标题。
3. 作者未记录但目录真实存在时保持可打开（不误伤旧数据）。
4. 回归测试覆盖「兄弟 dispatch 不串写」「作者不符不渲染」两态并先红后绿。

## 验收证据

- `pnpm test:spec -- cabinet-host-and-roster`：新增「两个兄弟 dispatch 各自子会话写不同目录，`deliverableDir` 不串写」回归。
- `pnpm test:spec -- action-board-and-native-ux`：新增 `canOpenDispatchDeliverable`「作者席位不符 / 目录不存在 / 缺 dir 均不渲染」回归。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
