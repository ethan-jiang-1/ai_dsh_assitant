---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-657：`cabinet-external` 席位产出的交付物经 `ingest-deliverable` 进共享知识库时被标为 `trust: curated`，外源内容洗白进入全员可信集合

> 严重级别：P1（可信度洗白：外部档产出（其会话必含外源 web 内容）进入 `shared/knowledge/` 后仍是 `curated`，后续任何席位读取/检索都不触发 `untrustedInput` 污点，`BUG-645` 只在「会话污点」维度修好，未覆盖「作者档位」维度）｜发现：2026-12-13（真实 Harness `handleGrowth` HTTP 端到端，`probe-d-host.ts` D6）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 59 spec 文件 537/537 + `pnpm verify` 17/17 ｜ 去向：implemented（知识层信任粒度与入库接缝）

## 现象与现场证据

- 运行 `runtime/tmp/scratch/e2e-round3/probe-d-host.ts` 的 `D6` 段：由 `cabinet-external` 席位（`research`）呈递的交付物，经**主人在 UI 侧**点「收入资料库」的等价请求：

  ```json
  // POST /api/cabinet.growth { action: 'ingest-deliverable', actionUrl, scope: 'shared', confirm: true }
  "httpStatus": 200,
  "body": {
    "ok": true, "status": "applied",
    "proposal": {
      "kind": "knowledge", "origin": "deliverable-distill",
      "targetScope": "shared",
      "untrustedContext": false,
      "confidentialContext": false,
      "classification": "internal",
      "trust": "curated",                       // ← 外联席位产出被标成可信
      "writtenRelPath": "shared/knowledge/README.md"
    }
  },
  "sharedIndexYaml": "... id: cabinet-handbook ... classification: internal\ntrust: curated\n"
  ```

  之后以 `cabinet-general` 席位检索 `shared/knowledge` 命中的 hit 形态为：

  ```json
  "- [cabinet-handbook] ok.md:L1-L2 (text | internal/curated)"
  ```

  即不会置位 `untrustedInput`，也不会被 `<untrusted_external_data>` 包裹。

- 同一探针 `D7` 对照：同一份外源性质内容若由**持 `confidentialRead` 的会话**投递到 `cabinet-external` 席位知识库，则被正确 403 拦截（`Confidential-tainted sessions cannot ingest knowledge into a cabinet-external seat.`），说明修复只覆盖了「调用会话污点」。

- 相关对照（`probe-f-host3.ts` `F6`）：**受污染会话**投递的可信度升级路径是有效的（`untrustedInput` → `external-untrusted`，`index.yaml` 会升级），所以问题集中在**没有会话上下文的 HTTP 控制面路径**：`/api/cabinet.growth` 的 `ingest-deliverable` / `distill-deliverable` / `ingest-inbox` 都不传 `sessionId`，`taint` 恒为 false。

## 根因（读码确认）

- [`growth-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L631-L634) 的 `effectiveTrust = input.trust ?? (taint.untrustedInput ? 'external-untrusted' : 'curated')`：可信度只来自「发起会话污点」，**完全不看内容作者席位的档位/密级**。
- HTTP 路由 [`growth-routes.ts`](../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts#L81-L118) 的 `ingest-deliverable` 用 `resolveDeliverableSeat` 得到作者席位，但只把它当 `callerSeat` 传入，不把「作者是 `cabinet-external`（内容必含外源）→ 应标 `external-untrusted`」的语义带进去；`ingest-inbox`（[`growth-routes.ts`](../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts#L140-L175)）同理不区分 inbox 文件来源。
- `distill-deliverable`（[`growth-routes.ts`](../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts#L120-L138)）把作者席位的 `sessionId` 传给 `proposeSkill`（那里正确读了 taint），但知识入库路径没有等价处理。

## 复现

1. 用 `cabinet-external` 席位（默认蓝图 `research`）在干净工作台产出一个交付包 `deliverables/<date>-xxx/README.md`，并在该席位会话里触发 `present`（写入 `deliverables/presented` 事件）。
2. 以主人身份调用 `POST /api/cabinet.growth`：
   ```json
   { "action": "ingest-deliverable", "actionUrl": "api/present.open?sessionId=<research-sid>&seq=<seq>&index=0", "scope": "shared", "confirm": true }
   ```
3. 观察响应 `status: "applied"`、`trust: "curated"`，且 `<cabinetHome>/shared/knowledge/index.yaml` 的 `trust` 仍为 `curated`；随后以任意席位 `kb_search` 命中该文档，`trust` 为 `curated` 且不置位 `untrustedInput`。
4. 或跑 `pnpm exec tsx runtime/tmp/scratch/e2e-round3/probe-d-host.ts` 看 `D6`。

## 修复方案（选定：方案 A —— 作者档位进入同一个信任推导函数）

- 新增 [`deriveIngestTrust`](../../../packages/dsh-smart-assistant/src/core/knowledge/ingest-target.ts)：`requested` 只能**升高**；`sessionUntrusted` → `external-untrusted`；`sourceKind === 'deliverable' && authorPreset === 'cabinet-external'` → `external-untrusted`。`cabinet-general` / `cabinet-sealed` 作者的产出不因档位自动降级（它们不能抓公网，`cabinet-sealed` 另有 confidential 维度）。
- `ingestKnowledgeFile` 与 `resolveProposal`（知识 confirm 分支）都改走这一函数；提案记录补 `targetCollectionId`，`untrustedContext` 在由作者档位推导时也为 `true`（面板既能显示「外源上下文 · 须二次核对」，也不会再静默把外源内容标成可信）。
- 不选方案 B（外源子目录分流）：目录语义与迁移成本更高，且 660 已用文档级 `untrustedFiles` 解决粒度问题，见 [知识层信任粒度与入库接缝](../../../notes/implemented/architecture/2026-12-14-knowledge-collection-trust-and-ingest-seams.md)。

## 修好定义

- `deriveIngestTrust` 的矩阵成立：无污点 + `inbox` → `curated`；`untrustedInput` → `external-untrusted`；`deliverable` + `cabinet-external` 作者 + 干净会话 → `external-untrusted`；`requested: 'external-untrusted'` 永远生效且不被任何组合降回 `curated`。
- 真实 Harness 端到端：`cabinet-external` 席产出 `deliverables/<date>-x/README.md` 经 `ingestKnowledgeFile({sourceKind: 'deliverable', confirm: true, principalInitiated: true})` 入库后 proposal `trust === 'external-untrusted'`、`untrustedContext === true`，`kb_search` 命中 `trust === 'external-untrusted'`。

## 修复落地

- 代码：[`ingest-target.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/ingest-target.ts) 新增 `deriveIngestTrust`；[`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts) 的 `ingestKnowledgeFile` 与知识 confirm 分支改为调用它，提案写 `targetCollectionId`。
- 回归测试：`tests/host/knowledge-ingest-seams.spec.ts`（657 段 2 条，含一条真实 Harness 端到端）。
- 证据（2026-12-14）：`pnpm exec tsx checks/test/run.ts --lane spec tests/host/knowledge-ingest-seams.spec.ts` → 9/9；core+host+client 59 文件 **537/537**；`pnpm verify` 17/17；`pnpm lint` 0 error、`pnpm dup` 0 clones。
- 残余取舍：外联席位的调研成果进共享库后会被标为不可信，读取时会置 `untrustedInput` 并包裹 `<untrusted_external_data>` —— 这是外源内容的正确语义，但会让外部档知识在共享库中「不好用」，属预期。
