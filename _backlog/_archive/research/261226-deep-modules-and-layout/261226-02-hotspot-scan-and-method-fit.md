---
topic: 热点深模块巡检与方法论取舍：0 候选也是一次有效结果
intent: 记录一次 fresh-context 热门路径只读巡检的真实结论（没有可 promote 的浅簇），并给 deepening / hotspot / rule-placement 三类 02 方法划本仓适用边界
---

# M2 · 热点深模块巡检与 02 方法取舍

> 方法对照：外部 02 方法包的 `hotspot-architecture-scan.md`、`deepening.md`、`repo-navigation-and-rules.md`。
> 证据强度：只读静态走读；巡检 subagent 未改任何文件，也未运行测试。所有「无候选」是对当前 head 的判断，不是永久否决。

## 一、扫描范围（第一入口：git 变更热点）

`git log --since 2026-11-20 --name-only -- packages/dsh-smart-assistant/src checks` 按出现次数排出的前十几名，取前 12 个源码热点交给独立 fresh-context subagent：

| 热点（改频） | 当前对应态 |
|---|---|
| `host/roster-bridge.ts` (61) · `host/service.ts` (46) · `host/brain-hooks.ts` (44) | 仍存在，深读 |
| `client/sidebar-slots.ts` (42) · `client/cabinet-panel.ts` (38) · `client/session-views.ts` (36) · `client/chrome/theme.ts` (36) · `client/api.ts` (35) | 旧路径在 2026-12-08 TSX/CSS Modules 迁移后已改名；按 `conversation/sidebar-slots.tsx`、`panels/cabinet-panel.tsx`、`conversation/session-views.tsx`、`contract/theme.ts`、`contract/api.ts` 读当前件 |
| `host/ifc-hooks.ts` (41) · `host/cabinet-routes.ts` (40) · `host/verify-tool.ts` (38) · `host/routes/state-and-seat.ts` (37) | 仍存在，深读 |

巡检先读了 [architecture.md](../../../../docs/architecture.md) 的主权表、[packages/README.md](../../../../packages/README.md) 与两篇架构 note，按既有决定（2026-12-05 四协调器拆分、2026-12-10 单包 barrel、2026-12-08 client 契约镜像）排除了「把已定设计重提一遍」的候选。

## 二、fresh-context 只读巡检：**0 个候选**（唯一推荐：无需动刀）

逐个用 **Deletion Test**（删掉它，复杂度消失还是散回调用方？）与 **Surface Reduction Test**（改造是否真的收小公开 interface，而非搬家？）筛过最可疑的 6 类对象，全部没通过或不是浅簇：

- **`host/roster-bridge.ts` 的 29 条门面转发**（`roster-bridge.ts:403–724` 的 `// Public facade delegations`）：最像「大量单调用 pass-through」，但删掉后 29 个操作不会消失，只会让每个调用方直接认识 4 个协调器 + inboxWatcher 的接线；公开操作数不变（Surface Reduction 不通过）。2026-12-05 note 已把四协调器拆分定为验证过的设计，不重开。
- **`host/cabinet-routes.ts`** 的 19 条单行 handler lambda：本体 66 行里用 `ctx.effect` + `ctx.connection.fetch` 一次收齐认证围栏、`requestBody: 'buffered'` 与 dispose；删掉只会把 connection 注册知识散到各域路由，路由数不变。
- **`host/dispatch-settlement.ts`**（139 行）：只有一个生产调用（`dispatch-coordinator.ts:761`）加两处纯函数测试，是「为单测抽出的纯函数」最强嫌疑；实际它拥有 spill 到 `.cabinet-dispatches`、untrusted 包装、running-decision 计数与 envelope/summary 组装等真实分支（BUG-707、BUG-843 在此修），删回 1,746 行的 coordinator 只是把复杂度和测试接缝丢掉 → 留着。
- **`verify-tool.ts` / `ifc-hooks.ts` / `brain-hooks.ts`**：各自只有一个 installer/handle 公开入口，里面是上千行 closure、per-agent disposer map、条件 tool mount、context hook——小 interface + 厚 implementation，是深 module，不是浅簇；cwd 变化来自 bug fix，不是接口形状失败。
- **`host/routes/state-and-seat.ts`**：两个大 handler（约 330–538、574–936 行）加磁盘 staging/回滚 helpers，是胖路由；把 seat 事务搬进 seat-lifecycle 不会删掉任何一个 HTTP 操作或请求字段，反而是搬家 + 增加 coordinator 公共方法 → Deletion/Surface Reduction 双不通过。
- **client 面**：`CabinetClientStore`（`contract/api.ts:276–592`）拥有 mutationEpoch/refreshSeq/subscribe 状态机；`sidebar-slots`、`session-views`、`cabinet-panel` 是一个个「大实现 + 小公开接口」的工厂；`theme.ts` 在 CSS 迁移后只有 43 行 token/installer，没有可并的浅簇。旧热点路径已迁移，不构成当前候选。

唯一记下的结构观察（不构成候选）：29 条门面转发是结构性重复，但它是四协调器拆分的既定接口层，拿掉只会扩散调用方知识面。巡检也顺带指出 `roster-bridge.ts:720–722` 的 `interruptOpenDispatchesForMatter` 在 src/tests 无外部调用点，是单个死出口，不是簇。

**结论**：这批热点里不存在通过双重过滤、真正收小公开操作集合的浅簇。按 02 的防虚报刹车——「如果扫出来全是 Speculative，就坦承无需动刀并收工」——本轮不产生任何重构候选，不拿架构洁癖去动冷代码或稳定设计。

## 三、02 其余方法的适用边界

| 方法 | 本仓判断 |
|---|---|
| 深模块词表（Module / Interface / Depth / Seam / Adapter / Leverage / Locality） | 概念本仓早已在用（归档的两包接缝审计已讨论过 core 作为深模块）。不必新增 `GLOSSARY.md` 或重抄一份中文章程；按 [docs/AGENTS.md](../../../../docs/AGENTS.md) 的文档落位纪律，现有 owner 文档足够。 |
| `deepening.md` 的 4 类依赖（in-process / local-substitutable / remote-owned / true-external）与 SDK-style Port | 只在真有候选、跨不可控边界时拿来用。本轮热点巡检 0 候选，没有可适用对象；不为它提前造 Port 或新建抽象层。 |
| `design-it-twice.md` | 已对「core 的公开 interface 应是什么形状」做了一次 fresh-context 三案实验，见 [M3](261226-03-design-it-twice-core-interface.md)；结论是**维持现状 + 只收紧测试入口**，不做激进重切。 |
| `repo-navigation-and-rules.md`（反 Cache、规则落位、1 跳 pointer） | 本仓已有自己的落位法：[docs/AGENTS.md](../../../../docs/AGENTS.md) 管 docs 写作宪法、[docs/README.md](../../../../docs/README.md) 是唯一路由、各包/目录 README 就近共置、Gate 13/16 锁链接与 owner 入链。根 [AGENTS.md](../../../../AGENTS.md) 是 owner 归属表 + 不可从环境查到的流程规则（如双 home、vendor 只读、临时区），不是可删的「目录树 cache」。没有足够证据为借这条去改根入口；不借。 |
| `hotspot-architecture-scan.md` | 值得作为「大改动前 / 有人点名痛点时」的一次性只读方法（fresh context + 双重过滤 + 一个 Top recommendation + 零代码 diff）。本轮 0 候选恰好演示其防虚报刹车；不建议把它变成常驻门禁或日程任务（没有观察到的复发痛点）。 |

## 四、留给下一步的判据

1. 若未来有明确 Spec 或用户点名痛点：先按 hotspot 扫描「怎样让这次改动变容易」，有候选才开 issue；无候选直接坦承不动刀。
2. 热点巡检的 0 候选**不是**否决「所有深模块深化」的长期结论；它只是当前 head 的静态走读结果。
3. 真正可 promote 的只有 M1 的 P1（测试入口收紧）与 M3 的题目（core interface 三选一/不选），都不需要改 host/client 的现有接口形状。
