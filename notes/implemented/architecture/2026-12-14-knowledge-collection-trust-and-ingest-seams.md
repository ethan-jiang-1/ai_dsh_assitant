# Agent Note: 知识层的信任粒度与入库接缝

Status: implemented

## Problem

`BUG-645` 修好「外源文档被洗白成 curated」之后，同一套可信度模型又暴露出三个方向相反的问题，加上一个入库目标解析缺口，共四张缺陷卡（`BUG-657` / `658` / `660` / `661`）指向同一个结构原因：**知识层没有「这次入库到底写进哪个集合、这份文档到底可不可信」的唯一接缝**。

- 可信度只有**集合级**一个字段（`ResolvedKnowledgeCollection.trust`）。`shared/knowledge/` 这类目录同时承载「策展手册」与「临时外源资料」，于是 `ratchetEntry` 的单调升级必然把整个集合判成 `external-untrusted`：一篇外源笔记就让主理人自己的协同规范变成「不可信外源数据」，再叠加 `confidentialRead` 直接触发致命三角硬拒。
- 可信度只从**发起会话的污点**推导（`taint.untrustedInput ? 'external-untrusted' : 'curated'`）。`/api/cabinet.growth` 的 `ingest-deliverable` 不传 `sessionId`，污点恒为 false，于是 `cabinet-external` 席位（其会话按构造必含公网内容）的交付物以 `curated` 身份进入全员共享库。
- 入库目标是一个**目录字符串**，不是解析出来的集合。`discoverKnowledgeDirectory` 遇到 `collections:` 形态时只为 `collections[].path` 子目录生成集合、集合根自身不再是集合；而 `ingestFileIntoKnowledgeDir` 恒写 `join(targetDir, fileName)` —— 于是文件落在根上，谁也不遍历它：`kb_search` 永远 0 命中、可信度棘轮也不生效，界面还给 200 `applied`。
- 落盘按**原文件名**。交付包的主文件惯例是 `README.md`，于是「按同名找旧版并归档」的替代逻辑必然在默认路径上覆盖前一份交付物；同 stem 归一（`-v1`/`-v2`）把「版本更新」与「不同来源撞名」混成了一件事。

## Decision

一个入库接缝 + 一个按文件的可信度判据：

1. **`resolveKnowledgeIngestTarget`（[`core/knowledge/ingest-target.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/ingest-target.ts)）决定写哪儿**。它读目标目录的 `index.yaml`：单集合形态写集合根；`collections:` 形态优先 `path: '.'` 条目，无根条目但只有一个子集合则落该子目录，**多个子集合且无根条目则拒绝（HTTP 400 + 候选 id）**。入库层收 `indexDir`（`index.yaml` 所在容器）与 `indexEntryId`（归属条目），棘轮与登记都作用到真实条目上。显式 `collectionId` 由 HTTP body 透传（`ingest-deliverable` / `ingest-inbox`）。
2. **`deriveIngestTrust` 决定有多可信**，单调只升：`requested` 只能升高；会话 `untrustedInput` → `external-untrusted`；**作者档位** `sourceKind === 'deliverable' && authorPreset === 'cabinet-external'` → `external-untrusted`。`cabinet-general` / `cabinet-sealed` 作者不因档位自动降级（它们不能抓公网）。提案的 `untrustedContext` 同步为真，面板显示「外源上下文 · 须二次核对」。
3. **可信度按文件落地**：`index.yaml` 增可选 `untrustedFiles: [<index 相对路径>]`；`fileTrustForCollection(collection, canonicalPath)` 是唯一判据，`matchKnowledgeCollectionPath`、`kb_search`（SQLite 与纯 JS 回退两条路径）、`isUntrustedReadTarget` 都经它。入库外源文档只登记自己，**不改写集合级 `trust`**；显式 `trust: external-untrusted` 的整集合语义保留（整集合每篇都不可信）。分类（`classification`）仍在集合/条目层单调上升 —— `BUG-645` 的那一半语义不回退。
4. **文件名由来源决定**：`index.yaml` 增 `fileSources: { '<rel-path>': '<slug>' }` 来源登记表。三态判定 —— 同名同内容 → 幂等复用；同名 + 同登记来源 → 真替代（旧版进 `.archive/`）；同名 + 不同来源 → `<stem>-<slug>.<ext>`（无来源时 `<stem>-<hash6>.<ext>`），绝不覆盖。手写在库、无登记的老版本仍按 `normalizeKnowledgeDocStem` 视为旧版替代，但这条**只对无登记的同 stem 文件**生效，因此两个交付包的 `README.md` 不会互相吞掉。

## Consequences

- **收益**：一篇外源笔记不再污染整个策展集合；外部档交付物进共享库即带外源语义；「收入资料库」在多集合容器下要么落到正确集合、要么明确报错并给候选，不再产生不可见的孤儿文件；两份交付物同名不再互相覆盖，知识库文件名本身带来源线索。
- **维护约束**：任何新消费方要判「这份文档可不可信」必须调 `fileTrustForCollection`，不得直接读 `collection.trust` —— `trust` 现在只是集合默认值，不是最终答案。新增入库路径必须走 `resolveKnowledgeIngestTarget` + `deriveIngestTrust`，不得再自己拼 `<scope>/knowledge`。
- **迁移**：已有集合的 `trust: external-untrusted` 保持原语义（整集合不可信），不会被自动"修复"成文档级；这是安全的单向选择。已有知识库文件名不变，只有新入库开始带来源限定。
- **代价**：`index.yaml` 多了两个可选字段；多集合容器失去了"默认随便塞一个"的便利；知识库文件名变长。

## Alternatives considered

- **外源文档分流到 `<collectionRoot>/external/` 独立子集合（`BUG-645`/`660` 卡里的方案 B）**：否决，两次评估后同样结论。`path: '.'` 的集合会递归覆盖子目录，要再给 `walkKnowledgeDirectoryTree` 加「跳过嵌套集合根」的规则，否则外源文档会同时属于两个集合（`matchKnowledgeCollectionPath` 靠最长前缀能挡住访问，但 `kb_search` 的集合归属会串）；迁移已有目录 + 目录语义变化，成本与外溢风险都高于"文档级登记一列路径"。
- **入库后校验「写入路径是否被任一集合 root 覆盖」，未覆盖则 422 回滚（`661` 卡方案 B）**：只把静默失败换成显式失败，多集合目录仍然无法入库；而 A 的成本与 B 相当（都要把解析结果传进入库层），所以选 A 并保留 400 分支作为兜底。
- **按作者档位把共享库拆成 `shared/knowledge/external/`（`657` 卡方案 B）**：与 660 的方案 B 同病（目录分流 + 迁移），且作者档位是**文档属性**不是目录属性 —— 同一个交付包里可能既有外源调研也有原创分析。
- **给 `untrustedFiles` 之外再加时间戳目录或每次入库新建子目录**：会让 `docCount`、去重与用户手工整理的平铺文件全部失效；来源限定名只用改名解决同一问题，不动目录结构。

## Testing

- `pnpm exec tsx checks/test/run.ts --lane spec tests/host/knowledge-ingest-seams.spec.ts` —— 9/9：容器形态解析与 400 候选、落到真实集合后可被解析（661）；两份 `README.md` 不互相覆盖 / 同源替代 / 幂等复用 / 普通名不加后缀（658）；外源笔记只登记自己、集合保持 `curated`、整集合声明仍生效（660）；`deriveIngestTrust` 矩阵 + 真实 Harness 端到端外部档交付物 `external-untrusted`（657）。
- `pnpm exec tsx checks/test/run.ts --lane spec tests/core tests/host tests/client` —— 59 文件 537/537（含同步改正的两处旧断言：`tests/host/host-fs-gateway.spec.ts`、`tests/host/v6-slice2-growth-coordinator.spec.ts`）。
- `pnpm verify` —— 17 检查全绿；`pnpm lint` 0 error；`pnpm dup` 0 clones。
