---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M8, M9]
---

# BUG-1113：编辑任意席位并保存会把 routing.cannotHandle / typicalOutputs 静默删掉

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 静态审计（2026-12-27）：读 `client/panels/cabinet-panel.tsx:527,556,674` 的 routing 构造与发送；对照 `host/routes/state-and-seat.ts:752-766,841` 与 `parseRoutingContract`。合同：`docs/contracts/data-model.md` §二 seat 的 `routing` 三字段；packs/executive-cabinet 4 席都带 cannotHandle、多数带 typicalOutputs。

## 最早可拦截层
- 层：client happy-dom（断言编辑席位保存 payload 里的 routing 保留既有 cannotHandle/typicalOutputs）＋ host update 保真 spec（用含完整 routing 的 seat 更新一个无关字段后 route 响应仍有三字段）。纯 host 单测看不出 client 只送了一个字段；纯 client 单测看不出 host 是整块替换。

## 现象与现场证据
- 客户端 `cabinet-panel.tsx:674` 草稿只载入 `whenToConsult`；保存时 `:527` 只按它重建 `const routing = draft.whenToConsult.trim() !== '' ? { whenToConsult } : undefined`；`:556` 无条件发 `routing: routing ?? {}`。
- host `state-and-seat.ts:766` `nextRouting = 'routing' in body ? parseRoutingContract(body.routing) : existingRouting`，`:841` `...(nextRouting !== undefined ? { routing: nextRouting } : {})`——整块替换，不 merge。`parseRoutingContract` 只返回出现过的字段。
- 后果：任何「我的幕僚 → 编辑席位 → 保存」（哪怕只改显示名）都会把该席 `routing.cannotHandle` / `typicalOutputs` 从 `cabinet.yaml`/`seat.yaml` 永久抹掉；UI 无字段可恢复。默认 4 席都中招。

## 根因（读码确认 / 假设）
`routing` 在编辑保存时被客户端从「只有 whenToConsult 的草稿」整块重建并发送，host 又整块替换；其余两个声明字段没有任何 UI 载体。

## 复现
1. 我的幕僚 → 财务与数据官 → 更多操作 → 编辑席位（只改显示名或职责）。
2. 点保存 → 读 `/api/cabinet.state` 的 manifest 或 advisors/finance/seat.yaml：`routing` 只剩 `{whenToConsult}`；`cannotHandle`、`typicalOutputs` 已消失。
3. 期望：未被 UI 编辑的 routing 字段原样保留。

## 修复方案（候选，未选定）
- 方案 A（client）：草稿保存时从 `state.manifest.seats.find(id).routing` 取原值，仅覆盖 whenToConsult（其余原样带上）。
- 方案 B（host，更稳）：`parseRoutingContract` 的 partial 与 existingRouting 做 merge；并规定 undefined 不清空字段。
- 两处都做最安全；再加一条 back-compat 字段保真 test。

## 修好定义
- 值域：已有 routing 三字段齐全 / 只有 whenToConsult / routing undefined；`whenToConsult` 清空、改值、仅改显示名；保存后 `cannotHandle` / `typicalOutputs` 原样保留，`whenToConsult` 为空只删该字段，全部为空才清 routing；新建 / 克隆不受影响。
- 表示：routing 仍按 data-model 的 `{whenToConsult, cannotHandle, typicalOutputs}` 整块声明；客户端编辑草稿从原席复制完整 routing 再覆盖唯一可编辑字段，host 整块替换语义不变。
- 时序：编辑打开 → 改 `whenToConsult` / 其它字段 → 保存 → 再次打开读取 manifest / `seat.yaml` 仍有三字段；409 重载后的最新 routing 基线随草稿同步。
- 相反证据：`tests/client/cabinet-ui-slots.spec.ts` P4 thin UI 只断言 whenToConsult 值，保留；host `postSeat` 既有 create / update 断言保留；新增 `seat edit payload preserves routing.cannotHandle and routing.typicalOutputs when whenToConsult changes or clears (BUG-1113)` 与 `seat update preserves the full routing contract and explicit empty routing clears it (BUG-1113)`。
- 升维：UI 不暴露的字段不能在提交时被重建为空；以草稿 / 基线的完整 routing 为单一载荷来源，host 继续校验并整块替换，避免双端字段漂移。
- L1重构：`seatDraftFromSeat` 统一复制完整 routing（含未暴露字段），提交只改 `whenToConsult`；移除只从 `whenToConsult` 重建 routing 的路径。

## 修复关联
- 改动：`src/client/panels/cabinet-panel.tsx` 提交时从当前席位复制完整 routing，仅覆盖 / 删除 `whenToConsult`；`seatDraftFromSeat` 统一 edit 草稿构造。
- 红：`pnpm exec tsx checks/test/run.ts tests/client/ui-risk-and-concurrency-invariants.spec.ts` → 新增用例失败（payload.routing 仅 `{whenToConsult}`，丢失 `cannotHandle` / `typicalOutputs`）。
- 绿：同命令 → 23 passed，含 `seat edit payload preserves routing.cannotHandle and routing.typicalOutputs when whenToConsult changes or clears (BUG-1113)`；`tests/host/seat-routes.spec.ts` → 6 passed，含 `seat update preserves the full routing contract and explicit empty routing clears it (BUG-1113)`。
- 兄弟面：全仓 routing 三字段读写只在 client 编辑载荷与 host `parseRoutingContract`；host 整块替换 / 显式 `{}` 清空语义保持不变，create / clone 路径未改。
