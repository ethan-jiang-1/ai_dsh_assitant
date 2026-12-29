---
topic: Round 4 垂直切片实施蓝图（Wave A-E）、设计树 Frontier 拍板项与预约定 Seam
intent: 将前四份取证收敛为可直接晋升为 Issue 与 /goal 宪章的可判定工程方案
---

# 05 · Round 4 垂直切片实施蓝图与设计树 Frontier

> 对应思想：`mattpocock-skills/_for_coding_agents/06-what-and-eval-not-how/what-to-build.md`（Frontier 清空、预约定公开 Seam、垂直 Tracer Bullets 与显式 `Out of Scope`）。

## 一、设计树 Frontier 待拍板 4 题（开工前由主人一次拍板）

事实已全部由源码与实测查清，以下 4 题属于策略与边界决定（答「全按推荐」即可直接 `/goal` 开跑）：

| 编号 | 待拍板问题 | 事实依据与备选 | 推荐 |
|---|---|---|---|
| **Q1** | 是否对 `role === 'lobby'` 物理隐藏 `cabinet_ask`？ | `matter` 已物理隐藏 `cabinet_open_matter`（L1 护住 `AB-11`）；客厅仍暴露 `cabinet_ask` 靠 9 条雷区与提示词祈祷。备选 A：物理隐藏（保留 `topic` 与 `matter` 派单权）；备选 B：维持现状靠 prompt。 | **推荐 A（物理隐藏）**，把 `AB-7` 升维为 L1 不变量 |
| **Q2** | 是否把 `pins.prompt_sha` 改为模型可见产物确定性内容哈希并支持 `--clause`/`--suite` 分级 live 门禁？ | 48 文件手工表 + git SHA 导致 `suite.yaml` 30 次 churn，并诱使 `ba426b4` 故意延期修 `verify-deliverable-tool.ts:199` 现网谎言。备选 A：内容哈希 + 分级 live（局部改动跑受影响条款，发版/跨簇跑全量 `50×3`）；备选 B：维持 48 文件 git SHA。 | **推荐 A** |
| **Q3** | 是否淘汰 `checks/eval/` 的 `engine: sdk` 重复评测轨道，10 例统一迁至真契约 `cabinet-host` 栈？ | `engine: sdk` 维护独立 `SDK_ROOT_PLANE_DISABLED_IDS` 影子表与 `runSdkTrial`，与 `cabinet-host` 重复且不测真宿主路由。备选 A：统一至 `cabinet-host`，SDK 组合装配留 `tests/composition/` 1 条确定性单测；备选 B：保留双轨。 | **推荐 A** |
| **Q4** | Wave C 纯状态核抽离是否严格限定为 `dispatch-coordinator` / `matter-coordinator` / `seat-lifecycle` 三座缺陷工厂？ | 严守 `CODING_STANDARDS.md` Deletion Test：`dream-coordinator`、`ifc-hooks`、`memory-write-facade` 为高内聚深模块，盲拆会净增行且不收窄接口。备选 A：仅抽离上述 3 处；备选 B：全量 8 个 `>1,100` 行文件按行数强拆。 | **推荐 A** |

## 二、预约定测试 Seam（附 1 行权衡）

| Wave / 切片 | 公开 Seam | 能抓什么错 / 会漏什么错 / 耗时 |
|---|---|---|
| Wave A（快道 + 假桩 + 谎言修复） | `pnpm tdd` CLI + `verify_deliverable` 工具 + 同源真契约 harness | 抓慢环回退、假顶层字段漂移、工具描述与 `headings.ts` 矛盾；不证真模型语义；core/client `<4s`、host `<6s` |
| Wave B（19 路由契约 + 客户端并发） | `src/shared/cabinet-routes-contract.ts` + `CabinetClientStore` + 乱序 Promise 测试组件 | 抓跨端字段/动作/错误码漂移、旧响应覆盖新响应、卸载写状态与局部错误外溢；不证真实浏览器布局；`<4s` |
| Wave C（宿主纯核 + core 导出收缩） | `src/core/{roster,ifc,...}/index.ts` 状态转移纯函数 + 现有 `RealCabinetHarness` / `bootRealWebStack` | 抓并发/取消/回滚/重启终态与公开面泄漏；不证外部网络；纯核 `<2s`、真栈 `~10s` |
| Wave D（AI 质量层 + `eval:sample`） | `checks/eval/run.ts` + 模型可见内容哈希 + `--mode live`（缺 Key 显式 `BLOCKED`） | 抓提示词真实漂移、多席位闭环/错恢/§十缺口与 `dispatchId` 外泄；模拟不顶替真模型；回放秒级、live 按条款分级 |
| Wave E（双轴审查 + 全量门禁 + 归档） | 全局 `code-review` 双轴 + `commit-adversarial-review` 4 枪 + `pnpm check` / `pnpm check:ci` | 抓规格遗漏、坏味道、安全/并发回归与收口漏项；不证长期业务价值 |

## 三、Wave A–E 垂直切片依赖 DAG

```text
Wave A（先立快尺与止血）
  S-A1 (pnpm tdd client-fast + host-fast) ─────────────────────┐
  S-A2 (修复 verify-deliverable-tool.ts:199 + 去掉 dispatchId   │
        render 诱饵 + 统一 eval/host 同源契约桩，清假 agentPreset)│
                                                               ▼
Wave B（堵住 M8 与客户端并发漏口）          Wave C（堵住 M7/M9 与公开面泄漏）
  S-B1 (19 路由共享判别联合 contract) ◄──┐    S-C1 (3 协调器纯状态核下沉)
  S-B2 (useVersionedAsync +             ├──► S-C2 (core 30 死导出清零 +
        useKeyedSingleFlight 迁清 5 面板)     test-only 压降 ≥50% +
                                              adversarial corpus 扩至 ≥4 消费者)
                   │                                    │
                   └─────────────────┬──────────────────┘
                                     ▼
Wave D（AI 质量范式升级）
  S-D1 (Q1: lobby 隐藏 cabinet_ask，视拍板执行)
  S-D2 (Q2: 模型可见内容哈希 prompt_sha + --clause/--suite 分级 live)
  S-D3 (Q3: 淘汰 engine: sdk 重复轨 + 补 5 类端到端/错恢/§十缺口用例)
  S-D4 (pnpm eval:sample + 按条件执行 Track C 非劣效消融)
                                     │
                                     ▼
Wave E（审查收口与归档）
  S-E1 (双轴审查 + 高危 4 枪 + pnpm check / check:ci + docs 同步 + 归档)
```

## 四、效果度量与止损条件（Kill Criteria）

- **开发反馈环门槛**：`pnpm tdd` 实测 `core` `≤3s`、`client-fast` `≤4s`、`host-fast` `≤6s`（相较基线 `6.17s / >40s / 52.65s`）。
- **静态结构门槛**：19/19 路由端到端强类型覆盖（`CabinetClientStore` 零 `Record<string, unknown>` 隧道）；`src/core/` 外部零消费导出 `30 → 0`、test-only 导出 `119 → ≤59`；`harness-adapter.ts` 零顶层假 `agentPreset`。
- **后继审计窗口效果验真（挂既有 `triggers.md` R8–R10 审计节奏）**：下一轮审计中 `M8` / `M9` / `M1` / `M12` 四类合计新发占比须显著回落（若连续两轮审计无改善，按 [`_backlog/ledgers/mistake-classes.md`](../../ledgers/mistake-classes.md) 熔断重新审视 L1 架构假设，绝不再堆外围词法门禁）。
- **Track C 止损**：若无可用 API Key，显式标 `BLOCKED` 并交付一键可跑命令，**严禁**跳过消融直接删减运行态提示词或用 `--mode replay` 冒充通过。

## 五、Out of Scope

- 不触碰 `vendor/dsh/` 任何文件或钉位。
- 不新增 Gate 1–4 或 Gate 13–16 词法扩容门禁（守 [`docs/policy.md`](../../../docs/policy.md) §二.5）。
- 不引入重型外部 Eval 框架、行覆盖率 KPI、测试 `retry` 或 VLM PR 阻断门。
- 不拆 `pnpm test` 探针表车道（仅加速 `pnpm tdd` 单文件开发快道）。
- 不剥离源码 `BUG-NNN` 注释，不将注释审查塞入高危 4-Shot 复核，不恢复 Gate 11d 或 `Class-Premise:` 样板尾注。
- 不盲拆高内聚真深模块（`dream-coordinator`、`ifc-hooks`、`memory-write-facade`）。
