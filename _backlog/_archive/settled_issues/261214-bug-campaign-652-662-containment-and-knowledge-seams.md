---
status: 待落地
opened: 2026-12-14
---

# 推敲：BUG-652…662 十一张缺陷卡的根因归并与系统性修复

> 立卡：2026-12-14 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：是

## 外部结果三要素

- **触发**：主人在本轮显性点名「系统看看 `_backlog/bugs`，了解 root cause 后系统性修复，把所有 bug 都修了」。
- **用户得到**：11 张活跃缺陷卡（P0×1、P1×9、P2×1）全部按「根因确认 → 修法选定 → 修复落地 → 已修归档」走完，每张留回归测试与可复跑证据；宿主围栏、知识入库与档位切换三处不再留有「被约束方自定义豁免」「静默降级」「两份真相漂移」三类结构性缺口。
- **完成条件**：`_backlog/bugs/` 活跃清单归零（11 卡 `git mv` 进 `_backlog/_archive/fixed_bugs/`，`status: 已修`，状态行含 `审查：` 与 `去向`）；`pnpm check` 绿；`docs/contracts/{security,data-model,presets}.md` 与受影响 `notes/` 已同步为现态。

## 现状

- `pnpm build`（Node 24.23.0）绿；受影响 10 个 spec 文件基线 **86/86 通过**（`tests/core/{ifc-and-calc,tool-catalog,tool-policy,knowledge-and-ifc,document-reader-limits}`、`tests/host/{ifc-taint-hardening,companion-and-mcp-containment,security-tool-matrix,host-fs-gateway,v6-slice2-growth-coordinator}`）。
- 即：这 11 个缺陷**全部没有回归覆盖**，是「已修缺陷的侧门」而非新功能缺口。
- 11 张卡都已带复现探针（`runtime/tmp/scratch/e2e-round3/probe-{a,b,d,e,f,g,h}*.ts`，未入库不放证据）。本轮实测复核：
  - `probe-a` 复现 BUG-653（A2-a…e 全部误拒）、BUG-654（A4-b 只读席位放行越界写）、BUG-655（A5-a/b/c 写动词漏判）；
  - **另发现同根因第二出口**：`probe-a` A8-a `mcp__knowledgeroot__edge_case_reader` 被 `BROWSER_MCP_NAME_RE` 的 `edge` 分段误判成浏览器工具，因而撞 5b 上传围栏被拒 —— 与 BUG-653 同族（MCP 名称关键词分类过宽），并入 BUG-653 修，卡上补记；
  - `probe-g` 复现 BUG-652（G1 五种敏感根全部通过校验、G2 挂载后 `kb_search` 直出宿主文件、G3 `.ssh` 内容经 `read_document` 读出、G4 `advisors/research/topics` 符号链接把根解析到 finance）。

## 四个根因簇（不是 11 个独立 bug）

| 簇 | 缺陷 | 结构性病根 |
|---|---|---|
| **A. 围栏靠「名字黑名单 + 自证豁免」，而不是「权威声明 + fail-closed」** | 652、653、654、655 | 谁能放宽围栏没有来源分级（伴生插件可自行声明 `remote-route`）；「是不是写/是不是外联」靠英文动词与关键词**黑名单**推断，漏一个新动词就漏一条围栏；同一分类事实在 `tool-catalog.ts` 与 `tool-policy.ts` 各算一遍 |
| **B. 知识层没有唯一的「集合解析 / 入库目标」接缝** | 652、657、658、660、661 | 校验侧（`catalog.ts` mount 分支）与解析侧（`authorizedDirs` 走 `isForbiddenAuthorizedDir`）两套口径；入库侧拿「目录字符串」当目标，不解析 `index.yaml` 形态（661）、不做跨来源唯一化（658）、把可信度只当成集合级属性（660）、可信度只从「会话污点」推导而不看作者档位（657） |
| **C. 静默截断没有信号通道** | 656 | `ZipExtractResult` 只有 `lines/corrupt` 两态，丢弃单元格与「列号越界」共用一个 ZIP 损坏文案；上层 `truncated` 通道已经存在（`budgetExceeded`），只是没接到单元格维度 |
| **D. 同一事实有两份实现** | 659（+ A 簇同病） | 客户端手写 `GENERAL_ONLY_NATIVE_TOOLS` / `EXTERNAL_ONLY_NATIVE_TOOLS` 与服务端 `restrictableNativeToolsForPreset` 是两份会漂移的事实；`session_recall` 就是漂移点 |
| （附）**E. 客户端不按状态机渲染** | 662 | 服务端 FSM 已收紧（`BUG-651`），客户端仍对每条记录渲染「忽略」 |

## 方案：五刀，按风险从高到低

### 刀 1 — 宿主根围栏（BUG-652，P0）

- 抽 `core/ifc/paths.ts`（或 `knowledge/catalog.ts` 内）的共享判据 `assertAllowedExternalRoot(absPath, { userHome, dshHome, dataDir })`：复用 `isForbiddenAuthorizedDir` 的「根/祖先/内部」三档拒绝，再叠加 `SENSITIVE_USER_ENTRIES`（`~/.ssh`、`~/.aws`、`~/.gnupg`、`~/.netrc` 等）。
- **校验期**：`validateKnowledgeCollection` 的 `scope === 'mount'` 分支调用它 → 非法声明直接 `corrupt` 并给出改法。边界参数沿 `validateSeatKnowledge` 传入（`store.ts:351`、`pack.ts:478`、`state-and-seat.ts:624/731` 四处调用点，`store.ts` 内部已有 `userHome/dshHome/dataDir`）。
- **解析期（纵深防御）**：`toExplicitCollection` 不再无条件信任声明，`resolveSeatKnowledgeCollections` 对命中的根直接**剔除并告警**（历史 `cabinet.yaml`、被并发改写的文件、`pack.yaml` 都走这条兜底）。边界参数从 `guard.ts:348`、`service.ts:694`、`brain/snapshot.ts:152`、`pack.ts:878/1142` 五处调用点显式传入。
- **符号链接**：`topics` 分支补 `lstatSync(...).isSymbolicLink()` 拒绝（对齐 `discoverKnowledgeDirectory`）；`mount` 根同样以 `lstat` 复核。
- 拆分：`catalog.ts` 一个纯函数接缝 + 6 个调用点补参，不新增模块。

### 刀 2 — IFC 分类接缝（BUG-653 / 654 / 655）

一处新接缝、三个 bug：

- **`tool-catalog.ts`**：新增 `classifyMcpToolName(toolName)` 返回 `{ browser, web, mutating }`，成为唯一真源；`isBrowserMcpTool` / `isBrowserOrWebTool` / `isMcpMutatingToolName` 变成它的薄读取方，`tool-policy.ts` 不再第二次推断。
  - **653**：`WEB_MCP_NAME_RE` / `BROWSER_MCP_NAME_RE` 从「整名任意分段」收缩为「**服务名段**优先 + action 段整词白名单」：服务名命中 `fetch|browser|chrome|…` 才算浏览器/抓取服务；action 段仅整词等于 `fetch|fetch_url|web_search|http_fetch|navigate|goto` 等才升级。`mcp__crm__search_deals`、`mcp__knowledgeroot__edge_case_reader` 回落业务工具。业务工具仍受「危险 scheme + SSRF」检查，只是不再套公网 URL 白名单与 5b 上传围栏。
  - **655**：判定方向反转成**读动词白名单**（`read|get|list|search|query|find|describe|show|inspect|preview|count|status|diff|log|export|download|fetch|lookup|recall|summary|tree|head|tail|open|resolve|check|view`）→ 只读；**未知动词一律按写处理**（fail-closed）；同时扩充 `hasMcpWriteArg` 的写形键（`files|data|body|sql|script|command|payload|values|records|rows|document|fields|properties`）。
  - **654**：`pathSemantics: 'remote-route'` 在 `clampToPhysicalCeiling` 里按**来源分级**：仅 `sourceKind === 'user'`（主人手写 `tool-policies.yaml`）保留，伴生源与 `mcpServer` 推断一律强制 `local-fs`；guard 的 remote-route 早退分支再加 `!isWrite && policy.risk === 'read'` 双条件，即使将来放宽来源也拿不到写豁免。
- **同一条不变式**：`risk: 'read'` 这类声明只能**收紧不能放宽**（`stricterRisk` 已如此），所以 655 的读白名单不能被伴生声明洗白；唯一合法放宽出口是 `sourceKind === 'user'`。这条写进 `docs/contracts/security.md` §7。

### 刀 3 — 知识入库单一接缝（BUG-657 / 658 / 660 / 661）

新接缝放在 `core/knowledge/`（纯核，零 `@deepseek-ai/*`）：

1. **`resolveKnowledgeIngestTarget({ dataDir, scope, seatId })`** → 解析目标目录的 `index.yaml` 形态，返回 `{ dir, collectionId, layout: 'single' | 'collection', entry? }`：
   - `single`：写集合根（现状）。
   - `collection`（`collections:` 形态）：优先取 `path: '.'` 条目；无 `.` 条目时若**唯一**可选子集合则落该子目录；否则**拒绝**并提示显式 `collectionId`（HTTP 400 带候选列表）→ **661** 不再产生无人索引的孤儿文件。
   - 棘轮目标也改为该条目（`ratchetEntry` 命中 `collectionId` 对应条目，不再只认 `path: '.'`）。
2. **`deriveIngestTrust({ sessionTaint, authorSeat, sourceKind, requested })`**（单一信任推导，单调只升）：
   - 调用会话 `untrustedInput` → `external-untrusted`（现状保留）；
   - **作者档位**（`sourceKind === 'deliverable' && authorSeat.preset === 'cabinet-external'`）→ `external-untrusted` → **657**；
   - `requested` 只能升高不能降低。
   - `resolveProposal` 的 confirm 分支同样走这条推导（它现在用 `target.trust ?? 'curated'`）。
3. **文档级可信度而不是集合级棘轮**（660）：`index.yaml` 增加可选 `untrustedFiles: [<相对路径>]`；`ResolvedKnowledgeCollection` 增 `untrustedFiles`；`matchKnowledgeCollectionPath` 与 `index-engine` 命中时按文件判 `trust`（导出 `fileTrustForCollection(collection, absPath)` 一处判据，两处消费）。入库外源文档只登记**该文件**进 `untrustedFiles`，不再改写集合级 `trust`；显式 `trust: external-untrusted` 的整集合语义保留（向后兼容）。`shared/knowledge/` 的策展手册不再被一篇外源笔记拖成「不可信外源数据」。
4. **跨来源唯一化**（658）：`ingestFileIntoKnowledgeDir` 接收 `sourceRef`，落盘前做三态判决——内容哈希相同 → 幂等复用（不新增提案、不归档）；同 `sourceRef` 内容变化 → 走既有 `.archive/` 替代；**不同 `sourceRef` 同名** → `<stem>-<sourceSlug|日期>-<短哈希>.<ext>`。`findSupersededKnowledgeFile` 的「同名即替代」语义随之被这条判决取代。
   - 连带：`growth-routes` 的 `ingest-deliverable` 透传 `collectionId`（可选 body 字段），`ingest-inbox` 同理。

### 刀 4 — 文档提取诚实化（BUG-656）

- `ZipExtractResult` 增 `omittedCells?: number` 与 `columnOverflow?: { ref: string; limit: number }`；`DocumentLinesResult.ok` 增 `omittedCells`。
- 列号越界不再 `corrupt: true`：单独返回 `Column reference "ZZZZZZ1" exceeds OOXML limit (XFD = 16,384)`，与 ZIP 损坏文案分开。
- `MAX_XLSX_CELLS_PER_ROW` 提到 `MAX_XLSX_COL_INDEX + 1`（16,384，即 OOXML 上限）；输出体积改由既有字节/行预算约束，而不是静默丢数据。
- 丢弃发生时：行尾哨兵 `…[+N cells omitted]` + `read_document` / `formatDocumentLineWindow` 的 `truncated: true` 与结构化字段双通道；`MAX_XLSX_COL_GAP` 钳位改为输出 `[+N cols]` 标记而非无声少 tab。
- 消费点：`host/verify-tool.ts`（read_document 文案）、`core/verify/reader.ts`、`core/knowledge/index-engine.ts`。

### 刀 5 — 客户端与服务端同源（BUG-659 / 662）

- **659（双保险，删掉漂移源）**：
  - 服务端：`handlePostSeat` 在 **`preset` 发生变化**时，对传入 `capabilities.tools.disableNativeTools` 里 `unsupportedNativeToolNames(...)` 判定不可继承的条目做**幂等剔除**（仅剔除、不新增、不报 400），并把收敛结果写回 + 在响应里回传；`preset` 未变时保持「显式非法 400」的严格契约。
  - 客户端：删除 `GENERAL_ONLY_NATIVE_TOOLS` / `EXTERNAL_ONLY_NATIVE_TOOLS` 两套手写常量，`buildSeatToolsCapabilities` 只做非列表项裁剪（`calc` / `sessionRecall`），切档时的合法化交给服务端唯一真源。
- **662**：`memory-hub-panel.tsx` 与 `ambient-dock.tsx` 按 `gp.status` 分支渲染——`pending` → 批准/忽略；`applied` → 只给「撤回」+ 生效时间；`dismissed`/`reverted` 不给动作。`selectActiveGrowthProposals` 的 10 分钟回执窗口语义不变。

## 风险与不做

- **不做**：不改 `vendor/dsh`；不引入第三方依赖；不重写 `ToolPolicy` 三源合并模型（只在来源分级上补一条不变式）；不做 `shared/knowledge/` 的目录迁移（660 选文档级 `untrustedFiles`，不选「外源子目录」方案 B，理由：`path: '.'` 集合会递归覆盖子目录，需再给 `walkKnowledgeDirectoryTree` 加「跳过嵌套集合根」的规则，迁移成本与外溢风险都更高）。
- **风险 1（655 误杀）**：未知动词按写处理会让未按规范命名的三方读工具在只读席位被拦。缓解：读动词白名单覆盖常见动词 + 只读席位误拦的正确修法是 `risk: 'read'`（伴生不能放宽、主人可以），并在拒绝文案里点名这条出口。
- **风险 2（652 存量用户）**：把 `~` 当知识库的用户会在校验期被拒。缓解：错误文案给出改法（改为具体子目录或 `authorizedDirs`），并在 `docs/contracts/data-model.md` 记这条口径变更。
- **风险 3（660 判据扩散）**：`untrustedFiles` 会进 `matchKnowledgeCollectionPath`、`kb_search` 命中、`isUntrustedReadTarget` 三处。缓解：判据只写一个导出函数，三处都调它，测试直接钉那一个函数 + 两条端到端。
- **风险 4（660 的幂等）**：`index.yaml` 被反复写入需保持稳定键序与去重；以既有原子写 + `yaml` 序列化为准，加一条「重复入库不改变文件字节」的断言。

## 验收标准

1. 11 张缺陷卡各自的 `## 修好定义` 全部满足，卡上留回归测试文件与实测证据（真跑命令，不写「应该」）。
2. 每簇至少一条**攻击面回归测试**（不是正向用例）：
   - 刀 1：`/etc`、`$HOME`、`~/.ssh`、`<dshHome>` 四类 mount 声明被拒 + 已落盘的历史声明在解析期被剔除 + topics 符号链接被拒；
   - 刀 2：`probe-a` 的 A2-*（业务 MCP 放行）、A4-b/A5-a/A5-b/A5-c（写围栏拒绝）、A8-a（业务工具不再当浏览器）全部翻绿；
   - 刀 3：两套交付包连续入库不再互相覆盖、外源文档只污名自己、`collections:` 形态入库可被 `kb_search` 命中、外联席位产出默认 `external-untrusted`；
   - 刀 4：5000 单元格宽表返回 `truncated` + 哨兵、列越界单独文案、ZIP 真损坏仍是损坏；
   - 刀 5：`secretary` 带 `disableNativeTools: [session_recall]` 可切档成功、面板对 `applied` 提案只给撤回。
3. `pnpm check`（build → typecheck → lint → dup → test → verify）全绿；受影响 10 个 spec 文件的 86 条基线用例不得回退。
4. 现态文档同变更同步：`docs/contracts/security.md`（§7 来源分级与读白名单）、`docs/contracts/data-model.md`（`untrustedFiles`、入库唯一化、mount 围栏）、`docs/contracts/presets.md`（如需）、`notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md`（就地更新）+ 一篇新的知识层信任粒度 note。
5. Gate 15（活跃清单双向一致、severity 闭集、归档守卫）与 Gate 16（note 入链）绿。

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S0 | 基线：build + 受影响 spec 86 条绿；探针复核 652/653/654/655 | 完成 | `pnpm build` 绿；spec 86/86；`probe-a` FAIL 清单 8 条、`probe-g` G1/G2/G3/G4 |
| S1 | 刀 1：BUG-652 宿主根围栏 + topics 符号链接 | 完成 | 判据下沉 `core/ifc/paths.ts`（`assertAllowedExternalRoot`/`credentialSegmentOf`）；`tests/core/knowledge-mount-fences.spec.ts` 10/10；core+host+client 57 文件 512/512；`pnpm verify` 17/17；卡归档 `fixed_bugs/BUG-652` |
| S2 | 刀 2：BUG-653 / 654 / 655 分类接缝与来源分级 | 完成 | `classifyMcpToolName` 单一真源 + `remote-route` 仅 user 层 + 读动词白名单 + `readOnlyIntent`；`tests/core/ifc-mcp-classification.spec.ts` 16/16；`probe-a` 36/36（此前 8 FAIL）；core+host+client 58 文件 528/528；`pnpm verify` 17/17；三卡归档 |
| S3 | 刀 3：BUG-661 / 657 / 660 / 658 入库接缝 | 完成 | `resolveKnowledgeIngestTarget` + `deriveIngestTrust` + 文档级 `untrustedFiles` + `fileSources` 三态命名；`tests/host/knowledge-ingest-seams.spec.ts` 9/9；59 文件 537/537；`pnpm verify` 17/17；四卡归档；note 落 `notes/implemented/architecture/2026-12-14-knowledge-collection-trust-and-ingest-seams.md` |
| S4 | 刀 4：BUG-656 提取诚实化 | 完成 | `omittedCells` / `columnOverflow` 通道 + 整簿单元格预算 + 间隙标记；`document-reader-limits.spec.ts` 17/17；59 文件 541/541；`pnpm verify` 17/17；卡归档 |
| S5 | 刀 5：BUG-659 / 662 同源与状态机渲染 | 完成 | 服务端切档幂等收敛 + `convergedDisableNativeTools`；客户端删两套常量并按 `status` 渲染回执；`tests/host/cabinet-routes.spec.ts` 与 `tests/client/v6-growth-slots.spec.ts` 各加回归；59 文件 542/542；`pnpm verify` 17/17；两卡归档 |
| S6 | 收口：docs 合同 + notes + 11 卡归档 + `pnpm check` | 完成 | 11 卡全部归档 `_backlog/_archive/fixed_bugs/`、活跃清单归零；`docs/contracts/security.md` / `data-model.md` 同步现态；note 落 `notes/implemented/architecture/2026-12-14-knowledge-collection-trust-and-ingest-seams.md` 并就地修订 Sentinel note；**`pnpm check` 全绿：90 文件 762/762 测试（checks=27 spec=60 e2e=2 live=1）+ 17/17 门禁**；`pnpm cdp:journeys` 12/12 冻结旅程全绿（console/exception/failedRequest 三项 0）|

## 结论

- 11 张缺陷卡（P0×1、P1×9、P2×1）全部 `已修` 归档。归并后的五个结构性缺口逐一合上：
  1. **围栏来源分级**：`remote-route` 只有主人能放宽，写语义反转为读动词白名单（未知按写），名称分类收口到 `classifyMcpToolName`；
  2. **知识入库单一接缝**：`resolveKnowledgeIngestTarget` 决定写哪儿、`deriveIngestTrust` 决定多可信、`fileTrustForCollection` 决定这一篇算不算可信、内容哈希 + 来源登记决定叫什么名字；
  3. **宿主根围栏**：判据下沉到 `core/ifc/paths.ts` 的 `assertAllowedExternalRoot`，校验期与解析期双重执行，蓝图不得声明 mount；
  4. **提取诚实化**：单元格预算/列越界/间隙钳位三处截断都有自报通道，不再冒充 ZIP 损坏；
  5. **同一事实一份实现**：客户端删掉两套手写工具集合，切档合法化交给服务端的 `restrictableNativeToolsForPreset`。
- 复发的 `BUG-580` 给了本轮最重要的一条教训：**围栏要打在接缝上，不是打在调用点上**。已写进 [知识层信任粒度与入库接缝](../../notes/implemented/architecture/2026-12-14-knowledge-collection-trust-and-ingest-seams.md) 与 [Sentinel note](../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) 的维护约束。
- **审查**：agent — `pnpm check` 90 文件 762/762 + 17/17 门禁；`pnpm cdp:journeys` 12/12；`pnpm lint` 0 error；`pnpm dup` 0 clones；`probe-a` 36/36、`probe-g` 敏感根四类转 `corrupt`。
- **去向**：implemented（知识层接缝 → 新 note；IFC 来源分级 → 就地更新 Sentinel note；两份 `docs/contracts/` 同步现态）。

## 已知与未决

- **ADR 三步已过**：受影响域为 IFC（`docs/contracts/security.md` §一.7 与 §五 决策链）、知识层（`docs/contracts/data-model.md` §一 与 §五）、档位（`docs/contracts/presets.md`）；扫 `notes/rejected/` 与 `_backlog/triggers.md` 未见与本五刀冲突的现行否决；刀 3 的「集合级 trust」不构成新否决，`BUG-645` 卡记录的方案 B（外源子目录）本轮**再次被评估并否决**，理由见 `## 风险与不做`，将在收口 note 里落为负知识。
- **P0 授权**：BUG-652 按 [bug README](../../_backlog/bugs/README.md) 的例外清单本应走 `等人拍板`；本轮主人已显性点名「把所有 bug 都修了」，该指示即为授权，卡上补记。
- **未决（不阻塞）**：`docs/contracts/security.md` 目前把 `MAX_XLSX_CELLS_PER_ROW = 4_096` 写成现态；刀 4 落地后需改口径，属同变更内更新，不留悬空。
