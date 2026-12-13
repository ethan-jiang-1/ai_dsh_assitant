---
status: 排查中
severity: P1
opened: 2026-12-13
---

# BUG-658：知识入库按原文件名落盘，交付包主文件惯例 `README.md` 导致共享知识库被反复覆盖（后一次入库覆盖前一次内容，旧版只落 `.archive/`）

> 严重级别：P1（数据丢失：连续把两份交付物收入共享知识库时，第二份会以 `README.md` 覆盖第一份，`kb_search` 只剩最新一份；用户无任何提示）｜发现：2026-12-13（真实 Harness HTTP 端到端，`probe-e-host2.ts` E2 / `probe-h-extra.ts` H4）｜状态：排查中

## 现象与现场证据

- 运行 `runtime/tmp/scratch/e2e-round3/probe-e-host2.ts` 的 `E2` 段：先后把两个不同交付包（`2026-12-13-kb-a` / `2026-12-13-kb-b`）经 `POST /api/cabinet.growth { action: 'ingest-deliverable', scope: 'shared', confirm: true }` 收入共享库：

  ```json
  "E2": {
    "aStatus": 200, "bStatus": 200,
    "aWrittenRelPath": "shared/knowledge/README.md",
    "bWrittenRelPath": "shared/knowledge/README.md",
    "afterA": "# KB Alpha\n\nalpha unique payload\n",
    "afterB": "# KB Beta\n\nbeta unique payload\n",
    "betaOverwroteAlpha": true,
    "archiveDir": ["2026-12-13T15-48-44-816Z-README.md"]
  }
  ```

  即 `alpha` 内容已被覆盖，只剩 `.archive/` 里的一份时间戳快照（用户检索不到）。

- 重复入库同一份交付物（`probe-h-extra.ts` H4）每次都会新建一条 `applied` 提案，并再次 `supersededRelPath: "README.md"` + `archivedRelPath: "shared/knowledge/.archive/<ts>-README.md"`：

  ```json
  "H4": { "firstStatus": 200, "secondStatus": 200,
    "secondBody": { "status": "applied",
      "proposal": { "trust": "curated", "supersededRelPath": "README.md",
        "archivedRelPath": "shared/knowledge/.archive/2026-12-13T15-52-42-131Z-README.md" } } }
  ```

  同时 `growthProposals` 里已累积两条同源 `applied` 记录。

- 由于 `present` / 交付包惯例以 `README.md` 为主文件（`resolveDeliverableCoordinate` 取 `resolved.fileName`），这不是偶发冲突而是**默认路径上的必然覆盖**。

## 根因（读码确认）

- [`host-fs-gateway.ts`](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L346-L369) 的 `ingestFileIntoKnowledgeDir` 直接以 `safeBase = fileName` 落盘到 `targetDir`：

  ```ts
  const safeBase = input.fileName.replace(/[/\\:\0]/gu, '_').replace(/^\.+/u, '').trim()
  ...
  const targetAbsPath = join(input.targetDir, safeBase)
  ```

  没有「同名但来源不同 → 加唯一后缀 / 按来源建子目录」的策略；`supersedeFileName` 只对**同一交付物自身**的旧版归档（[`host-fs-gateway.ts`](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L337-L346)）。
- 调用方 [`growth-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L800-L830) 的知识 `confirm` 分支与 `ingestKnowledgeFile`（[`growth-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L760-L800)）都把 `fileName` / `supersededRelPath` 直接用交付包文件名，没有做跨来源唯一化。

## 复现

1. 用两个交付包（各含 `README.md`，内容不同）分别在会话中 `present`。
2. 依次调用 `/api/cabinet.growth` `ingest-deliverable`（`scope: 'shared'`, `confirm: true`）。
3. 两次响应都是 `status: "applied"`、`writtenRelPath: "shared/knowledge/README.md"`；读取该文件只剩第二份内容，`.archive/` 下多一份第一份快照；`kb_search('alpha')` 无命中、`kb_search('beta')` 命中。
4. 或跑 `pnpm exec tsx runtime/tmp/scratch/e2e-round3/probe-e-h-extra.ts`（E2 / H4 段）。

## 修复方案（候选，未选定）

- **方案 A**：入库时做**跨来源唯一化**：`fileName` 已被占用且内容哈希不同 → 落 `README.<deliverableDir-slug>.md`（或 `<标题>-<日期>.md`），并把原文件名写进 proposal `sourceFileName`；同名同内容则直接复用（幂等，不新增 proposal）。（代价：知识库文件名变长；需要更新 `.archive/` 命名与检索展示。）
- **方案 B**：按交付物目录建子目录（`shared/knowledge/<YYYY-MM-DD>-<slug>/README.md`），集合根仍是 `shared/knowledge`，`discoverKnowledgeDirectory` 已支持子目录遍历。（代价：集合目录结构变深，`docCount` 与去重逻辑需要跟着改；用户手工整理的平铺文件与派生子目录混存。）

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
