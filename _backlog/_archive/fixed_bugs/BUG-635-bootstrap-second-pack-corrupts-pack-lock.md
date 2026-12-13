---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-635：在已初始化 cabinetHome 切换 activePack 引导新包时污染旧 .pack-lock.json 并永久锁死新包席位

> 严重级别：P1（换用新蓝图包启动同一 `<cabinetHome>` 时新包席位未落地却被写入旧锁文件，后续再也无法自动生成）｜发现：2026-12-13（Phase 2 `bootstrapCabinetHome` 跨包切换复现）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 先以默认 `executive-cabinet` 调用 `bootstrapCabinetHome` 初始化 `<cabinetHome>`，随后在同一 `<cabinetHome>` 换用第二套蓝图包 `legal-pack`（含唯一席位 `leader`）再次调用 `bootstrapCabinetHome`：
- 运行返回 `createdFiles: []`，磁盘未生成 `advisors/leader/`，但 `.pack-lock.json` **仍保留 `"packId": "executive-cabinet"`** 且把 `advisors/leader/seat.yaml` 与 `advisors/leader/SOUL.md` 写入 `entries` 登记簿：

```json
{
  "seeded2": {
    "createdFiles": [],
    "skippedExisting": [ ".../advisors/leader/SOUL.md", ".../advisors/leader/seat.yaml", "..." ]
  },
  "leaderDirExists": false,
  "cabinetHasLeader": false,
  "lockAfterSecondPack": {
    "packId": "executive-cabinet",
    "entries": {
      "...": "...",
      "advisors/leader/SOUL.md": { "sha256": "...", "seatId": "leader" },
      "advisors/leader/seat.yaml": { "sha256": "...", "seatId": "leader" }
    }
  }
}
```

## 根因（读码确认）
[seed.ts](../../../packages/dsh-smart-assistant/src/core/brain/seed.ts#L54-L90) 在引导已初始化的 `cabinetHome`（`homeAlreadyInitialized === true`）时，仅凭目标文件在磁盘不存在就一刀切视作「用户主动删掉的席位」跳过创建（不校验 `pack.id === lock.packId`），同时后续却仍无条件把新包的模板哈希合并进旧 `lock.entries`（并保留旧 `lock.packId`）。换包启动时新包席位既不会创建、又被登记成已锁状态。

## 复现
1. 调用 `bootstrapCabinetHome` 以 `executive-cabinet` 初始化干净目录 `dataDir`。
2. 随后对同一 `dataDir` 改传第二个蓝图包目录 `legal-pack`（含 `leader` 席位）再调一次 `bootstrapCabinetHome`。
3. 检查 `advisors/leader` 不存在、`cabinet.yaml` 未收录 `leader`，而 `.pack-lock.json` 已混入 `advisors/leader/*` 记录。

## 修复方案（候选，未选定）
- 方案 A：在 `bootstrapCabinetHome` 检测到 `existed && lock.packId !== compiled.pack.id` 时明确按“跨包切换”处理：拒绝静默混写旧 `.pack-lock.json`（打警告跳过越包覆写，或提供显式迁移策略仅追加未冲突新包文件并单独更新/记录多包来源）。（优点：保护用户已有数据和原锁语义，防止跨包污染；缺点：需确定切换 `activePack` 对已有用户席位时产品期望是「保留旧席不删+补齐新席」还是「提示迁移/仅新建空目录可用」。）
- 方案 B：若产品禁止在同一已初始化家目录隐式切换 `activePack`，当 `existed && lock.packId !== compiled.pack.id` 时直接跳过二次 seeding 并输出清晰 warning（绝不写入新包的 `entries` 到 `.pack-lock.json`）。（优点：改动极其安全干净、零污染风险；缺点：切换 `activePack` 仅对新目录或显式迁移生效，需在文档说明。）

## 修好定义
- 选用方案 B：`seed.ts:bootstrapCabinetHome` 检测到已初始化目录的原 `packId` 与目标 `packId` 不一致时直接短路跳过 seeding、绝不修改 `.pack-lock.json` 并返回明确 `warning`（`service.ts` 打宿主 warn 日志）；
- 同步补充 `docs/contracts/data-model.md`；`tests/core/roster-and-rotation.spec.ts` 验证换包调用后 `.pack-lock.json` 逐字节不变且无交叉席位写入。

## 落地结果

- 按选定保护口径：在 `seed.ts` 检测到 `.pack-lock.json` 已存在且 `packId` 不同时跳过一切播种且绝不改写 `.pack-lock.json`，返回 `warning` 并由 `service.ts` 记 warn 日志。经 `roster-and-rotation.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
