---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-155：`CabinetHostService` 在读取 `cabinet.yaml` 的 `deskDir` 之前就执行 `bootstrapCabinetHome`，致搬家/自定义工作台缺失 `.cabinet-desk` 与子目录并幽灵重建旧 `desk/`

> 严重级别：P1（自定义工作台缺少 `.cabinet-desk` 边界标记致祖先 `AGENTS.md` 泄漏风险，并破坏 `inbox/` 与 `deliverables/` 就绪保证）｜发现：2026-12-02（RE-03 探索式测试 E5 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[data-model.md](../../docs/contracts/data-model.md) §一与 [architecture.md](../../docs/architecture.md) 明确规定 `<deskDir>` 必须存在 `.cabinet-desk` 边界标记以阻断向上爬搜仓库 `AGENTS.md`，并具备 `deliverables/` 与 `inbox/` 目录。实测表明当用户在 `cabinet.yaml` 配置了自定义 `deskDir`（或工作台搬家后重启）时，宿主不仅从未初始化真实 `deskDir`，还会在每次启动时把已经搬走的默认 `<dataDir>/desk` 幽灵重建出来。

## 现象与现场证据

运行 `TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore/e5-dirty-home-ops/probe1-dirty-corrupt-large-home.ts`（Test 1B），在 `cabinet/cabinet.yaml` 中配置 `deskDir: "<work>/我的 桌面/幕僚 室"` 并启动 `new CabinetHostService(ctx, { dataDir })`，实测落盘结果：

- `host.deskDir` = `.../probe1-work/我的 桌面/幕僚 室`
- `phantom default <dataDir>/desk created?: true`
- `phantom <dataDir>/desk/.cabinet-desk created?: true`
- `ACTUAL relocated deskDir exists?: false`
- `ACTUAL relocated deskDir/.cabinet-desk exists?: false`
- `ACTUAL relocated deskDir/deliverables exists?: false`
- `ACTUAL relocated deskDir/inbox exists?: false`

## 根因（读码确认）

[service.ts:131-148](../../packages/dsh-smart-assistant/src/host/service.ts#L131-L148) 构造顺序颠倒：
- 第 131–137 行在尚未调用 `loadCabinetManifest(this.dataDir)` 之前，就用 `defaultDesk = resolve(config.deskDir ?? join(this.dataDir, 'desk'))` 执行了 `bootstrapCabinetHome({ dataDir: this.dataDir, deskDir: defaultDesk, ... })`；
- 第 139–148 行随后才读取 `cabinet.yaml` 并解析出 `this.activeDeskDir = resolve(config.deskDir ?? this.manifest.deskDir ?? defaultDesk)`，导致真实 `activeDeskDir` 从未经过骨架幂等引导，而废弃默认 `desk/` 每次重启都会被重新建出。

## 复现

1. 在隔离目录创建 `cabinet/cabinet.yaml` 指定自定义 `deskDir`（确保 `<dataDir>/desk` 与自定义目录均不存在）。
2. 执行 `TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore/e5-dirty-home-ops/probe1-dirty-corrupt-large-home.ts`。
3. 观察 Test 1B 输出：`<dataDir>/desk` 被幽灵重建，而 `host.deskDir` 指向的真实目录及其 `.cabinet-desk`、`deliverables/`、`inbox/` 均不存在。

## 修复方案（选定）

- **方案 A（推荐：先读 manifest 再按真实 `activeDeskDir` 引导）**：在 `CabinetHostService` 构造中若 `cabinet.yaml` 已存在，先调用 `loadCabinetManifest(this.dataDir)` 校验并解析出 `activeDeskDir`（若损坏直接报错退出，不先建残余目录），再以 `deskDir: activeDeskDir` 调用 `bootstrapCabinetHome`；仅当 `cabinet.yaml` 不存在时按 `defaultDesk` 首次引导并加载。代价：改动局限在 `service.ts` 构造段，零接口破坏。
- **方案 B（拆分 `bootstrapCabinetData` 与 `ensureDeskSkeleton`）**：先只引导 `dataDir`（不含 `desk/`），加载校验 `cabinet.yaml` 后再对 `activeDeskDir` 幂等补齐 `.cabinet-desk` / `README.md` / `deliverables/` / `inbox/`。优点：职责边界更清晰。

## 修好定义

1. 先读 `cabinet.yaml` 再引导骨架：引导用的是「配置覆盖 → manifest.deskDir → `<cabinetHome>/desk`」解析出的真实工作台。
2. 自定义/搬家后的工作台一定拿到 `.cabinet-desk`、`deliverables/`、`inbox/`；被弃用的默认 `desk/` 不再被重启复活。
3. 数据目录尚不存在时按 `absent` 处理（先引导再读），损坏的 `cabinet.yaml` 仍然拒绝启动。
4. 测试：先建自定义工作台并写进 manifest，删掉默认 `desk/`，再以无 desk 覆盖的配置构造 host → `deskDir` 为自定义值、标记与子目录存在、默认 `desk/` 不存在。

## 验收证据

- 代码：`CabinetHostService` 构造顺序改为「读 manifest → 解析 deskHint → 引导该工作台 → 必要时重读 manifest」；数据目录不存在时按 `absent` 处理，损坏的 `cabinet.yaml` 仍在引导前拒绝。
- 单测：`tests/host/cabinet-bootstrap-order.spec.ts`（自定义工作台写进 manifest、删除默认 `desk/` 后重启 → `deskDir` 仍为自定义值，`.cabinet-desk`/`deliverables/` 在位，默认 `desk/` 未被重建）。
