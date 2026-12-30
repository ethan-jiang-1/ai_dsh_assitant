---
topic: Wave 4 敲打方案（T10 + T11 + T12）：核验绿标诚信、文档解析、例程收件箱与前端防连击原语
intent: 收口最后一波（Track D + Routine/Inbox），对齐核验可信度合同、文档读取不变量与前后端同步契约
---

# Wave 4 敲打定论：核验诚信、文档解析、例程收件箱与交互原语（已拍板 F4=A）

> 状态：设计已拍板（F4=A，已转落地卡实施）｜ 覆盖：T10（`B4-P0-1`、`B4-P1-1`、`B4-P1-2`）+ T11（`B4-P1-3`–`P1-6`、`B1-P1-5`）+ T12（`B4-P1-7`、`B4-P1-8`、`B4-P2-1`）｜ 依据：[B4 核验与前后端同步审计](261230-b4-verify-routines-client-sync-audit.md) · [B1 工作流与生命周期审计](261230-b1-workflow-lifecycle-audit.md)

## 一、T10 · 核验可信度、金融单位容差、多文件回执与源漂移

1. **篡改掩盖无条件封死（`B4-P0-1` 前半，无歧义必改）**：
   - `parseDeliverableVerification`（`src/host/routes/deliverable-routes.ts:329-358`）在 `readMatchingHostVerificationReceipt` 返回 `undefined` 时，必须先查 `readHostVerificationReceiptMeta(dataDir, dir, activeFileName)`；
   - 若该文件存在历史主机回执但 SHA-256 失配，立即 fail-closed 返回 `trust: 'seat-declared'` 并置 `receiptStale: true`（附「正文已变动，原宿主核验回执已失效」），严禁继续回落 `verification.json` 掩盖篡改。
2. **`verification.json` 信任权归属（`B4-P0-1` 后半 · 已拍板 F4=A）**：见下方拍板表。
3. **金融单位/量级与零值容差对齐（`B4-P1-1`）**：
   - `verification-trust.ts` 的 `resolveMagnitudeMultiplier` 统一支持 `%`（`×0.01`）、`‰`（`×0.001`）、`bp`/`bps`（`×0.0001`），与 `arithmetic-gate.ts:110` 保持 100% 一致，消灭 100–10,000x 假阴性与假阳性（并在 `verify_deliverable` description 说明比例/基点按小数口径声明）。
   - 非乘数复合中文单位白名单（`百分点` / `千克` / `千米` / `千瓦` / `千伏` / `千赫` / `千焦` / `千卡` / `千字节` / `兆瓦` / `兆赫` / `兆字节`）置于 `OTHER_CN_MAGNITUDE_RE` 前，修复「20 百分点」「3.5 千克」误丢；`DOCUMENT_NUMBER_SCAN_RE` 严格限制月 `1..12` 与日 `1..31`，避免吞掉「账期：60日」「租期：18月」。
   - `arithmetic-gate.ts` 的 `nearEnough` 改为复用 `numbersMatchWithinTolerance`（严格零值/符号隔离 + `1e-9` 相对容差），消除双容差实现（M8）。
4. **多文件回执、开放 Reader 刷新与源漂移追踪（`B4-P1-2`）**：
   - `verification-receipts.json` 改用复合键 `${relDir}::${fileName}`（向后兼容读旧 `relDir` 键），杜绝同交付包多文件核验互相覆盖。
   - `HostVerificationReceipt` 持久化 `verify_deliverable` 通过时的 `sourceFingerprints`（`{ path, sha256 }`）；`readMatchingHostVerificationReceipt` 复核引用源文件是否仍在且哈希未变，发生漂移即失效并标 `receiptStale: true`（附「底层引用数据源已变动」）。
   - `CabinetReaderTab`（`reader-tab.tsx:173-189`）订阅 `delivMetaSig`（`verified` / `receiptStale` / `updatedAt` / `verificationTrust`），状态变化时立即刷新已打开的阅读器。

## 二、T11 · 文档读取器、Routine 孤儿日程与 Inbox 持久化

1. **`document-reader.ts`（`B4-P1-3`）**：
   - 文本分支捕获不可读错误返回 `{ ok: false, error }`，不再抛未捕获异常（与二进制分支对齐）。
   - 在 `extractXlsxLines` / `extractDocxLines` / `extractPptxLines` / `extractPdfTextFromBlock` 中折叠单元格内 `\r?\n` 为空格，保持逻辑行号 1:1 对齐，消除 `buildSourceLines` 双前缀与高亮错行。
   - `xl/sharedStrings.xml` 超解压预算时 fail-closed 返回错误，绝不把字符串表下标（`0`/`1`/`42`）吐作单元格数值。
   - P2 收口：>262KB 纯文本围绕 `highlightLines` 窗口切片；PDF `endstream` 放宽换行要求并用线性扫描替换可回溯的 `opRe`。
2. **`RoutineCoordinator`（`B4-P1-4`、`B4-P1-5`、`B1-P1-5`）**：
   - `runSyncRoutineSchedulesLocked` 改为扫描全部带有 cabinet `[Routine]` 标记的活日程（不再只看当前 `manifest.seats[].currentSessionId`），彻底清理删席/换会话/外部归档遗留的孤儿日程。
   - 跨席转移检查 `tryDeleteSchedule` 返回值，失败即停不建重复日程；`routineScheduleMatchesSpec` 纳入 `title`；`setScheduleActive` 不再吞错返 200。
   - `toggleRoutine` / `createRoutine` 禁止在已停/缺失席位上启用任意触发类型（含 `desk-inbox`）；`findEnabledInboxRoutine()` 跳过不可用席位回退主理人。
   - `RoutinesPanel` 显式展示缺失/停用席位并在编辑态保留原 `seatId` 为禁用 `<option>`；`runRoutineNow` 加同例程防重入 409，`roster-bridge.ts` 的 `agent/disposed` 补调 `this.routines.onSessionDisposed(sid)` 防止 `running` 永久卡死。
3. **`DeskInboxWatcher`（`B4-P1-6`）**：
   - 两段采样（`500ms` + `300ms`）确认 `(size, mtimeMs)` 稳定再产出 `'new'`，`inFlightArrivals` 按规范 `relativePath` 键控，杜绝大文件半截分诊与重复触发。
   - `rawName === null` 触发防抖补扫、`w.on('error')` 指数退避自愈重绑，并在 `!isInboxWatching()` 时由 `handleGetState` 兜底补扫。
   - 持久化已分诊/忽略指纹账本 `<dataDir>/shared/inbox-seen.json`（`SafeBoundaryFs`，LRU `500`），确保未处理收件箱文件跨重启、HMR 与工作台搬家不丢失。

## 三、T12 · 前端防连击原语、批量归档撤销与 API 错误契约

1. **`useBusyLock` 惰性化与 `MatterCard` 稳定 key（`B4-P1-7`）**：
   - `MatterCard.runPending`、`CabinetProgressView.run`、`CabinetAmbientDock.run` 与 `memory-hub-panel.tsx` 全部将参数从急切 `work: Promise` 改为惰性 thunk `work: () => Promise<unknown>`，确保 `lock.current` 在发 RPC 前同步生效（消除双击重复提交与 unhandled rejection）。
   - `<MatterCard>` 的 React `key` 由 `String(i)` 改为稳定 `callId`（或 `matterId`），防止多调用过滤时串状态。
   - 「全部按默认确认」合并为单次批量 `answerMatterPendingItems` 请求，只唤醒一次专事并在提交后清空局部 `answers`。
2. **批量归档 + 撤销 Toast（`B4-P1-8`）**：
   - 记录 `activeMatterId`，仅当该事项自身恢复成功**且**用户仍停在主页时才跳回原视图；存在任何失败项一律用 `toastWarn`。
   - 单主权去重 `archiveSession` 调用（由宿主或客户端单一负责，不再双调）。
3. **`/api/cabinet.*` 错误契约与双拉取修复（`B4-P2-1`）**：
   - `callJson` 兜底读取 `data.error ?? data.reason`（保留 `/api/cabinet.deliverable` 与 `/api/cabinet.source` 诊断详情）；
   - `handleRoutine` 透传 `errorCode`；
   - `handleDeliverable` 按 `escaped`→403 / `invalid`→400 / `missing`→404 映射，且显式 `?file=` 缺失返回 404 不静默回落 `primaryFile`（恢复 `keepBundleOnError` 横幅可达性）；
   - `seats-tab.tsx:61` 改 `.then(...).catch(setErr)`；
   - `api.ts` 的 `memoryItem` 调整 `refresh(true)` 时机，消除必发两次状态请求。

## 四、已拍板分叉点（F4=A）

| 分叉点 | 最终拍板 | 被否决备选 |
|---|---|---|
| **F4 · `verification.json` 信任权归属（`B4-P0-1` 后半）** | **A（已拍板）：单一信任源——仅宿主回执授绿标**（收口合同：只有 `verify_deliverable` 跑完算术/引用/链接/结构/新鲜度/伴生核验器后签发的 `shared/verification-receipts.json` 可授 `host-recomputed`；桌面自写 `verification.json` 永远为 `seat-declared`，仅作行展示与作者元信息。`verify_deliverable` 内允许源常量作输入 figure；同步更新 `docs/contracts/security.md`、`docs/contracts/data-model.md` 与对应单测） | B：无旧主机回执时保留 `verification.json` 复算晋级，但强制算式含运算符且补跑引用/链接核验（保留双轨） |

## 五、实施与对抗审查补遗（Wave 4 落地记录）

### 5.1 已落地实现（摘要）

- **T10 / F4=A 核验单一信任源**：`parseDeliverableVerification` 仅在存在完好 host receipt（`shared/verification-receipts.json`）时授 `host-recomputed`；`verification.json` 永远 `seat-declared`（仅行展示/作者元信息，不授 ok 勾）。历史 host receipt 存在但正文 SHA 失配 → `seat-declared` + `receiptStale:true` + `trustReason: '正文已变动，原宿主核验回执已失效'`（即使同时有 verification.json 也不回落晋级）。`DeliverableVerificationWire.receiptStale` 加入；同步更新 `docs/contracts/security.md` 与 `data-model.md`。
- **T10 金融单位/容差/回执**：`resolveMagnitudeMultiplier` 支持 `%`/`‰`/`bp`/`bps`；中文非乘数单位白名单；`DOCUMENT_NUMBER_SCAN_RE` 月 1–12、日 1–31；`nearEnough` 复用 `numbersMatchWithinTolerance`；`verify_deliverable` description 补小数比例口径。receipt key 改 `${relDir}::${fileName}`（兼容读旧 `relDir` 并在同文件写时迁移）；`sourceFingerprints` 持久化并读时检测源漂移/删除 → `receiptStale`；交付列表缓存加入 receipt-source mtime/size 签名。
- **T11 文档读取**：文本分支不可读错误返回 `{ok:false,error}`；DOCX/XLSX/PPTX/PDF 单元格换行折叠为空格保持逻辑行号；`xl/sharedStrings.xml` 预算溢出 fail-closed（不再把字符串表下标吐作值）；>262KB 文本围绕 `highlightLines` 窗口切片；PDF `endstream` 放宽。PDF 正则 O(N²) 回溯 P2 未做（见 5.2）。
- **T11 Routine/Inbox/API**：`runSyncRoutineSchedulesLocked` 扫描全部带 `[Routine]` 标记的活日程（含未知/已轮转/已归档会话）并清理 orphan；跨席删除结果纳入失败判定，title 纳入匹配；禁用/缺失席位上禁止启用（含 desk-inbox），`findEnabledInboxRoutine` 跳过不可用席；`runRoutineNow` 同例程重入 409、`onSessionDisposed` 结算卡死 running；`roster-bridge` 在 `agent/disposed` 调用。`DeskInboxWatcher` 增加纯 `InboxStabilityGate`（500ms+300ms 两段样本）、canonical `inbox/<name>` 键、`<dataDir>/shared/inbox-seen.json` 指纹账本（LRU 500）、`rawName===null` 防抖补扫、错误指数退避重绑、`handleGetState` 在未 watch 时兜底扫描。`handleRoutine` 透传 errorCode；`handleDeliverable` escaped→403/invalid→400/missing→404 且显式缺失 `?file=` 404；`reader.ts` 设 errorCode。新增 `answer-pending {answers?: Record<itemId,string>}` 批量一笔（null-prototype 校验、typed answers + 默认值、未知 id 404、单次 followup wake），保留旧单条路径。
- **T12 客户端**：`useBusyLock` 改惰性 thunk（同步置锁后调用 thunk、sync throw/rejection 释放锁）；`MatterCard` key 改稳定 `callId`（fallback location）；批量“全按默认确认”单次 `answer-pending {answers}` 并仅清已提交事项；archiveSession 由宿主单一负责（客户端移除两处调用，旧 BUG-518/715 客户端断言改为宿主所有权），批量 undo 仅当 activeMatter 恢复且仍在主页才回跳，失败一律 toastWarn；`callJson` fallback `data.error ?? data.reason`；`memoryItem` 等待单次 refresh；seats-tab `.catch(setErr)`；Reader 订阅 `delivMetaSig`（verified/receiptStale/updatedAt/verificationTrust）刷新；RoutinesPanel 明确缺失/停用席指示与编辑态保留原 seatId 的 disabled option。

### 5.2 诚实未竟 / 已知边界

- PDF `extractPdfTextFromBlock` 仍用正则 `opRe`；极端畸形括号输入 O(N²) 回溯的 P2 线性扫描未实现（endstream 放宽/大文本窗口已做）。
- `fs.watch` 错误退避与 `rawName===null` 补扫实现未直接被 watcher 级测试覆盖（沙箱无 fs.watch 事件）；稳定性状态机单测覆盖。
- `assessSeatVerification` 保留为数值交叉校验 helper（供旧 corpus/core 测试），不再是信任源；仅其 downgrade reason 被使用（JSDoc 已注明）。
- 客户端 `uiWorkspace.unarchiveSession` 仍在 `reopenMatter` 前被调用、host 也 unarchive（本波只按决定去重 `archiveSession`，unarchive double-call 未改）。
- 本波 `T10.3` 新 `receiptStale` 语义与 `sourceFingerprints` 的兼容行为、旧 receipt 读取迁移、client 与新文字不上报路径未逐一覆盖的全部交互（见后续审查修复记录）。

### 5.3 两路 fresh-context 对抗审查与修复（2026-12-31）

- **审查**：`wave4-review-backend`（T10/T11）与 `wave4-review-client`（T12）各跑 4 枪（同厂 deepseek-v4.1-flash fresh context；非跨厂），初判均 FAIL。
- **已修复**：
  - 客户端审查 P1：宿主 sole-owner 后 `closeAndArchiveMatter` 把 `archiveSession` 失败只记日志并返回 `ok:true`，客户端仍弹绿成功且无重试路径 → host 捕获错误并在返回的 MatterRecord 上带 transient `archiveWarning`（永不落盘，解析不入盘），客户端单条与批量均在 `archiveWarning` 时 `toastWarn`（单条返回 false 且保留 Undo；批量计入失败数并警示）；补 host `archiveWarning` 回归与 client `archiveWarning` 测试（旧 uiWorkspace stub 测试已改为响应带 warning）。
  - 客户端审查 P2：`stillOnHome` 在 `ctx.layout` 缺失时把 `undefined !== null` 判成不在主页 → 改 `!= null`。
  - 后端审查 P1-1：`runRoutineNow` 重入检查与首次 await/登记之间存在并发窗口 → 新增同步 `startingRoutineIds` reservation，`routineIsRunning` 同时判它；整个执行体 try/finally 释放；测试改 `Promise.allSettled` 同 tick 双调（恰一 fulfilled、一 409）。
  - 后端审查 P1-2：`sourceFingerprints` 授权目录工作区（非 desk）落盘后被读路径按 desk 解析 → 每指纹加可选 `workspaceRoot`（由 `verify_deliverable` 以 `baseCanonical` 写入，receipt builder 保留），`hasSourceDrift` 按指纹各自 root 校验，列表缓存签名同 root 解析；补 `wave4-receipt-workspace-root.spec.ts`（desk 外源保持 fresh、改动后 stale）。
  - 后端审查 P1-3：生产 `scanNow` / `scheduleRescan` 绕过稳定门 → `DeskInboxWatcher.scanNow(markAsInitialBaseline=false, immediate=true)`；生产入口（`CabinetRosterService.scanInboxNow()` 默认、routes/state fallback、bindWatcher、reschedule）传入 `immediate=false`（两段稳定门），仅单测通过 explicit immediate 保留同步语义；`wave4-routines-inbox-routes.spec.ts` 补 production `scanInboxNow` 首扫不出/稳定后出的回归并调整 watcher 初始化测试等待稳定。
  - 后端审查 P2：`verification.json` 损坏/软链/无行时 `receiptStale` 被早期返回吞掉 → 所有 seat-declared early return 统一合并 `staleFields`（staleReason 优先）；legacy 无 `fileName` receipt 仅允许 README 作为 activeFile（不再外借给任意 sibling）。
- **仍未修/保留**：composite receipt key `${relDir}::${fileName}` 的 `::` 碰撞（`deliverables/a` + `b::c.md` 与 `deliverables/a::b` + `c.md`）未改（仅丢绿标、不跨 bundle 授信）；legacy 无 fileName + 非 README 的 explicit sibling 会得到 receiptStale 误报（安全方向）；PDF `opRe` 线性扫描、fs.watch 真实事件路径未实测；`assessSeatVerification` 仍可返回 `host-recomputed` 作为纯 helper（无显示消费者，JSDoc 已注明）；列表缓存用 mtime+size 而非哈希（巡检可能沿用旧绿标直到细查）；client `unarchiveSession` 双调未改；`DeliverableVerificationWire.receiptStale` 客户端读取的是 attribution 字段（wire 字段当前未消费）；同 tick 双 `resolveProposal` 等未覆盖。
- **验证**：最终以 issue 切片台账及实际 `pnpm check`/`verify:fast` 为准。
