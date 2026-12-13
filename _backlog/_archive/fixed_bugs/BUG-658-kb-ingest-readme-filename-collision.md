---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-658：知识入库按原文件名落盘，交付包主文件惯例 `README.md` 导致共享知识库被反复覆盖（后一次入库覆盖前一次内容，旧版只落 `.archive/`）

> 严重级别：P1（数据丢失：连续把两份交付物收入共享知识库时，第二份会以 `README.md` 覆盖第一份，`kb_search` 只剩最新一份；用户无任何提示）｜发现：2026-12-13（真实 Harness HTTP 端到端，`probe-e-host2.ts` E2 / `probe-h-extra.ts` H4）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 59 spec 文件 537/537 + `pnpm verify` 17/17 ｜ 去向：implemented（知识层信任粒度与入库接缝）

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

## 修复方案（选定：同名但不同来源 → 按来源加限定名；同来源 → 真替代）

`ingestFileIntoKnowledgeDir` 不再"按文件名落盘 + 让调用方猜谁该被替代"，而是自己判定三态，依据是**内容哈希 + `index.yaml` 里的来源登记表**：

1. **同名 + 同内容** → 幂等复用（`deduped: true`，不新增提案、不归档）。
2. **同名 + 不同内容 + 登记来源相同** → 真替代：旧版进 `.archive/`，新版写原名。
3. **同名 + 不同内容 + 来源不同** → `<stem>-<来源 slug>.<ext>`（无来源时退化为 `<stem>-<hash6>.<ext>`），绝不覆盖。

来源登记表 `index.yaml` 的 `fileSources: { '<rel-path>': '<slug>' }`（`slug` 取自 `sourceCoordinate`：交付包目录名 / inbox 相对路径）。手写在库里、没有登记的老版本（如 `budget-policy-v1.md` 对 `budget-policy-v2.md`）仍按既有 `normalizeKnowledgeDocStem` 视为旧版替代 —— 这条只在**同 stem 且无登记**时生效，所以两个交付包的 `README.md` 不会互相吞掉。

## 修好定义

- 两个不同交付包（`2026-12-13-kb-a` / `2026-12-13-kb-b`）各含 `README.md` 连续入库：落成两个不同文件，两份内容都可读回，`.archive/` 为空，第二次 `supersededRelPath` 为 `undefined`。
- 同一交付包改稿后再次入库：目标路径不变、产生 `.archive/<ts>-README.md`，正文是新版；字节相同的重复入库直接 `deduped: true` 且不新增归档。
- 普通文件名（`margin-policy.md`）首次入库保持原名，不被无谓加后缀。

## 修复落地

- 代码：[`host-fs-gateway.ts`](../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts) 的 `ingestFileIntoKnowledgeDir` 重写命名与替代判定，读写一次 `index.yaml` 拿到 `fileSources` / `untrustedFiles`；新增输入 `sourceCoordinate`、`supersedeStemSibling`。
- 回归测试：`tests/host/knowledge-ingest-seams.spec.ts`（658 段 3 条）。
- 证据（2026-12-14）：该 spec 9/9；core+host+client 537/537；`pnpm verify` 17/17；lint/dup 干净。
- 残余取舍：知识库里的文件名会带上交付包 slug（`README-2026-12-13-kb-a.md`），比原来长；这是"可追溯"换"不丢数据"的取舍。已有同名老文件保持原样，不会被迁移。
