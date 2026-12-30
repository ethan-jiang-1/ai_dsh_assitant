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
