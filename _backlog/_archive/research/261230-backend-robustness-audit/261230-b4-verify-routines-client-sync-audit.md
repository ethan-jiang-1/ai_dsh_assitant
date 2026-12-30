---
topic: 边界 4 审计：核验可信度、文档解析、收件箱/例程与 Client↔Host 同步
intent: 敲打核验绿标诚信、文档解析边界、收件箱与例程稳定性、前端防连击与接口错误契约
---

# 边界 4 审计报告：核验、文档读取、例程与前后端同步

> 审计范围：`packages/dsh-smart-assistant/src/host/{verify-tool,inbox-watcher,routine-coordinator,schedule-helpers,cabinet-routes}.ts`、`src/host/tools/verify-deliverable-tool.ts`、`src/host/routes/{deliverable-routes,state-route,request-schema,workflow-routes}.ts`、`src/core/verify/*`、`src/core/roster/{deliverable-contract,routines}.ts`、`src/shared/cabinet-routes-contract.ts` 与 `src/client/{contract,board,conversation,panels,reader}/*`。

## P0 缺陷

### B4-P0-1 · 席位可写的 `verification.json` 可掩盖已篡改的主机回执，且纯常量 `script: "100"` 可绕过全套核验伪造 `host-recomputed` 绿标
- **错误类**：M2 / M8
- **位置**：`src/host/routes/deliverable-routes.ts:122-135, 310-454`（`parseDeliverableVerification`、`resolveDeliverableAttribution`）；`src/host/host-fs-gateway.ts:440-506`；`src/core/verify/arithmetic-gate.ts:52, 108, 172`
- **用户故事与触发路径**：
  1. **掩盖正文篡改**：交付包先经 `verify_deliverable` 通过并签发主机回执（SHA-256 = `H1`），同时包内有席位自写 `verification.json`（仅含子集算式 `500+500`）。事后席位修改正文（如把利润改 `9999` 或插入 `TBD`、搞坏引用），`readMatchingHostVerificationReceipt` 检测到哈希不符返回 `undefined`，但 `parseDeliverableVerification` **不检查 `readHostVerificationReceiptMeta` 判定回执已失效**，反而继续回落解析 `verification.json` 并返回 `trust: 'host-recomputed'`。结果 `receiptStale` 变为 `false`，掩盖了篡改警告。
  2. **零运算伪造与绕过其他核验门**：不调用 `verify_deliverable`，直接往桌面写入 `{ figures: [{ label: "X", value: 100, script: "100" }] }` 的 `verification.json`。`EXPRESSION_CHARS_RE` 放行纯字面量，`evaluateArithmeticExpression("100")` 算出 `100` 且 `recomputed += 1`，直接晋级 `host-recomputed` 绿标并彻底绕过引用、链接、备忘录、源文件新鲜度与伴生核验器。
- **L1 方向**：`host-recomputed` 只能由未失效的 `<cabinetHome>/shared/verification-receipts.json` 主机回执授予（`verification.json` 永不自证为 `host-recomputed`，且一旦存在同文件旧回执但哈希失配必须强制标 `receiptStale: true`）；算式核验禁止纯数字字面量充当可复算公式。

## P1 缺陷

### B4-P1-1 · 金融量级/单位（`%`/`‰`/`bp`/`bps`）100–10,000x 错配、中文单位漏检与零值容差漏洞
- **错误类**：M5 / M6
- **位置**：`src/core/verify/verification-trust.ts:43-44, 69-70, 126-142, 153-180`；`src/core/verify/arithmetic-gate.ts:110, 121-126`
- **触发路径**：
  1. `arithmetic-gate.ts:110` 把 `%` 乘 `0.01`，而 `resolveMagnitudeMultiplier` 完全不识别 `%`、`‰`、`bp`/`bps`（一律返 `1`），造成合法 `0.125` 对 `12.5%` **假阴性报错**，以及错误声明 `12.5` 对 `12.5%`（差 100 倍）、`50` 对 `50bps`（差 10,000 倍）**假阳性放行**。
  2. `OTHER_CN_MAGNITUDE_RE = /^[兆千百十]/u` 误伤「`20 百分点`」「`3.5 千克`」「`500 千瓦`」「`300 千元`」；日期正则未约束月 `1..12` / 日 `1..31`，吞掉「`账期：60日`」「`租期：18月`」。
  3. `arithmetic-gate.ts:121-126` 的 `toleranceFor` 用绝对下限 `1e-9`，缺符号/零值隔离，使 `0` 匹配 `1e-21`、`-1e-10` 匹配 `+1e-10`。

### B4-P1-2 · 开放态 Reader 不响应失效、源文件事后漂移未记录、同目录多文件回执互相覆盖
- **错误类**：M8 / M9
- **位置**：`src/client/reader/reader-tab.tsx:167-189`；`src/host/host-fs-gateway.ts:238-246, 440-476, 493-495`；`src/host/tools/verify-deliverable-tool.ts:360-396`
- **触发路径**：
  1. 用户开着阅读器时正文被改，轮询已把 `state.deliverables` 标为 `verified: false` / `receiptStale: true`，但 `CabinetReaderTab` effect 依赖不含 `delivMeta`，继续常驻旧正文与绿标。
  2. `HostVerificationReceipt` 不持久化 `sourceFingerprints`，事后改掉/删掉被引用 CSV 仍永久显示 `verified: true`。
  3. `verification-receipts.json` 只以 `relDir` 为键，同交付包核验 `02-valuation.md` 会覆盖 `01-financials.md` 的回执并让前者丢绿标。

### B4-P1-3 · 文档读取器：不可读文本抛未捕获异常、多行 Office/PDF 单元格错位、`sharedStrings` 超限吐原始下标
- **错误类**：M4 / M6 / M10
- **位置**：`src/core/verify/document-reader.ts:159-163, 288-294, 307-312, 353-422, 426-447, 544-553`；`src/host/tools/read-document-tool.ts:52`；`src/core/verify/reader.ts:378-413`；`src/client/reader/reader-model.ts:183-191`
- **触发路径**：
  1. 文本分支（`544-547`）无 `try/catch`，遇 `chmod 000` 的 `.csv`/`.txt`/`.md` 直接抛未捕获异常（与二进制分支不一致）。
  2. `.xlsx`/`.docx`/`.pptx`/`.pdf` 含换行（Alt+Enter / `&#10;`）未折叠，导致 `L2:` 后接多行、`buildSourceLines` 全篇行号顺延并双前缀 `L4: L3:`，引用高亮错行。
  3. `xl/sharedStrings.xml` 超解压预算时只置 `budget.exceeded = true` 仍继续解析 `sheet1.xml`，`sharedStrings[Number(raw)] ?? raw` 把字符串索引数字（`0`/`1`/`42`）当真实数据输出。
  4. **P2 子项**：>262KB 纯文本不围绕 `highlightLines` 滑动窗口（`:L6000` 无法高亮定位）；PDF `endstream` 正则要求换行且 `opRe` 对畸形括号有 O(N²) 回溯风险。

### B4-P1-4 · 例程在删席/替换归档会话/跨席删除失败时遗留孤儿或重复原生日程（与 B1-P1-5 互证）
- **错误类**：M8 / M9
- **位置**：`src/host/routine-coordinator.ts:267-285, 353-369, 425-469`；`src/host/seat-lifecycle.ts:518-531`；`src/core/roster/routines.ts:242-261`
- **补充发现**：跨席转移启用例程（`353-361`）忽略 `tryDeleteSchedule` 失败返回值继续在新席创建重复日程；`routineScheduleMatchesSpec` 不检 `title` 导致改名不同步；`setScheduleActive` 吞错并无条件返 HTTP 200。

### B4-P1-5 · 停用/删除席位拖垮全局收件箱分诊与 `RoutinesPanel` 表单状态；重叠 `/routine` 无互斥且 `agent/disposed` 漏清
- **错误类**：M7 / M9 / M11
- **位置**：`src/host/routine-coordinator.ts:127-189, 204, 211-227, 541-552, 615-652, 859-951`；`src/host/roster-bridge.ts:303-313`；`src/host/routes/workflow-routes.ts:78-100`；`src/client/panels/routines-panel.tsx:167, 285-288, 385-388`；`src/client/contract/cards.tsx:284-290`
- **触发路径**：
  1. `findEnabledInboxRoutine` 不检查负责席位是否启用/存在，导致点任何收件箱分诊都 409 报废（UI 仍显示发给停用席）。
  2. `RoutinesPanel` 对已删席位显示主理人假象，且 `openEdit` 把已停/已删 `seatId` 留作 state 却被 `<select>` 过滤掉（UI 示「默认主理人」实际发旧 ID 报错）。
  3. `runRoutineNow` 允许同例程重叠跑且第 1 次结束就置 `'ok'`；`roster-bridge.ts` 的 `agent/disposed` 漏调 `this.routines` 清理，中途销毁会话会永久卡 `running`。

### B4-P1-6 · `DeskInboxWatcher` 缺写入稳定判据、`fs.watch` 报错后静默死亡、重启/HMR/搬家丢失待处理收件箱文件
- **错误类**：M7 / M9
- **位置**：`src/host/inbox-watcher.ts:42-52, 74, 192-202, 232-267, 271-319`；`src/host/routes/state-route.ts:62-63`；`src/host/seat-lifecycle.ts:986`
- **触发路径**：
  1. 复制大文件停顿 >500ms 即产出 `'new'`，半截文件被分诊；复制完成生成新 hash `id`，绕过按 `id` 键控的 `inFlightArrivals` 产生重复条目。
  2. `w.on('error')` 清空 `this.watcher` 无重试，`rawName === null` 被丢弃，`handleGetState` 不补扫，监听挂掉后永久漏件。
  3. `arrivals` 纯内存，`constructor`/`rebind` 均以 `baselineOnly = true` 扫盘，重启/HMR/搬家后所有未处理收件箱文件从 UI 消失。

### B4-P1-7 · 急切求值 `Promise` 击穿 `useBusyLock` 同步防连击保护，`MatterCard` 用索引 key 串状态
- **错误类**：M7 / M9 / M11
- **位置**：`src/client/contract/primitives.tsx:223-246`；`src/client/conversation/matter-cards.tsx:183, 206, 293, 361, 379-388`；`src/client/contract/cards.tsx:177-189, 214`；`src/client/conversation/session-views.tsx:177-182`；`src/client/conversation/ambient-dock.tsx:113-121`；`src/client/panels/memory-hub-panel.tsx:535, 537, 1138`
- **触发路径**：`runPending(work: Promise)` / `run(work: Promise)` 在传入 `lock(...)` **之前**已经发出 RPC，双击瞬间连发两次 `remoteUq.answer`、`answerMatterPendingItems`、`inboxOp`、`resolveConflict`、`resolveMemoryProposal`、`growthOp`，且第 2 次未挂 `.catch()` 产生 unhandled rejection。`MatterCard` 用 `key={String(i)}` 在同轮多调用过滤掉 `needs_choice` 后会让卡片串用上一张卡的勾选/输入状态。「全部按默认确认」会串行发 N+1 次 `followup` 且不清旧输入。

### B4-P1-8 · 批量归档 + 撤销 Toast 在部分失败时打开仍归档会话、抢跳当前视图、显示绿色成功色并双调 `archiveSession`
- **错误类**：M9 / M11
- **位置**：`src/client/contract/cards.tsx:355-391, 419-481`；`src/host/matter-coordinator.ts:1301-1306`
- **触发路径**：撤销时只判 `restoredCount > 0` 而非 `activeSid` 本身是否恢复成功；在 Toast 窗口内切去别的事项仍强行跳回旧 `activeSid`；有失败项仍弹绿色 `toastOk`；前后端重复调两次 `archiveSession`。

## P2 缺陷

### B4-P2-1 · `/api/cabinet.*` 错误契约分裂、200 静默回落与双拉取
- **错误类**：M8 / M11
- **位置与详项**：
  1. `src/client/contract/api.ts:163` 只读 `data.error`，丢弃 `/api/cabinet.deliverable` 与 `/api/cabinet.source` 返回的 `data.reason` 诊断详情。
  2. `src/host/routes/workflow-routes.ts:258, 289, 312` 在 `handleRoutine` 映射后抹掉了 `errorCode`。
  3. `deliverable-routes.ts:524` 对 `escaped`/`invalid` 硬编码 404，且 `readDeliverableBundle`（`reader.ts:144`）在子文件被删后静默回落主文件返回 HTTP 200，导致 `keepBundleOnError` 横幅不可达。
  4. `src/client/panels/cabinet-tabs/seats-tab.tsx:61` 把 `setErr` 写在 `.then(onFulfilled, setErr)`，漏接 `openSession` 拒绝。
  5. `src/client/contract/api.ts:449-464` 的 `memoryItem` 在 `trackMutation` 内先 `refresh(true)` 再 bump `mutationEpoch`，必发两次状态请求。

## 已加固良好（须保留）

- ZIP/Flate 20MB 共享解压预算与无 DTD XML 解码（防炸弹与 XXE），OOXML XFD 与 400k 单元格封顶。
- `SafeBoundaryFs`、`resolveAndReadFencedDeliverableTarget` 与 `verification-receipts.json` / `deliverable-provenance.json` 原型污染与损坏拒绝。
- `request-schema.ts` 全 POST 路由严格类型与未知键检查。
- `DeskInboxWatcher` 卸载/重绑清理句柄与 `RoutineCoordinator` 同步节流/cron 规范化。
- `useVersionedAsync` / `useKeyedSingleFlight` 并发原语与 `CabinetPanel` 多标签页 `expectedRevision` 保护。
