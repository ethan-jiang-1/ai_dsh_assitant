---
status: 已结
opened: 2026-12-12
---

# 接手体检黄项整改：把 7 项黄项落到门禁与单一事实源

> 立卡：2026-12-12 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 五片全落地，`pnpm check:ci` 2m56s 全绿

**问题与期望结果：** 2026-12-12 的 L1 接手体检（视角 A · 新人源码接手）给出 29/36、开发就绪 B、`coverage: partial`，7 项黄项分别是：本地地板 ≠ CI 地板（#9/#10）、卸载数据保全只有文档承诺（#4）、入口页两处口径漂移（#7）、装配缺一次真 ACTIVE 证据（#3）、测试面只有结构证据（#11）、资产代谢缺全量接管（#8）、首跑环境前置未进快照（#9）。期望：每一项要么落到可执行门禁/脚本，要么改成单一事实源并留证；目标 12 维回绿、`pnpm check` 全绿。

**当前情况：** 体检证据见本次会话；仓内已有 16 门禁 + wiring、6 条测试车道、`release-smoke`/`pack-parity` 发版地板。已确认的存量事实：`ci.yml:43-70` 比 `pnpm check` 多 6 条阻塞步；`README.md:32` 漏写 `lint`/`dup`；`docs/architecture.md:1` 仍带 “Grok Bot” 品牌词；`release-smoke.ts` 已具备 pack/装/启动，但无卸载后数据保全断言。

**未决问题：** `- id:` 行的 `config` 是深合并还是整块替换（本会话只读未能起 profile 验证）；卸载断言应落在 `release-smoke` 还是独立 release 检查（倾向前者，复用已装 profile）。

**下一步：** 按 `## 切片台账` 顺序推进；S1 先跑通 `pnpm check:ci`，S2 再扩卸载断言，S3 用 `--dump-config` 补 ACTIVE/合并语义证据，S4 修口径，S5 实跑测试车道与资产盘点。

## 已知与未决

- 历史 ADR 与否决边界核对：已顺读 `docs/README.md` 合同直链（`contracts/product.md`、`contracts/data-model.md`、`policy.md`、`testing.md`）、`notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`、`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md` 与 `_backlog/triggers.md`：本次不新建纯文档/台账类元门禁（`policy.md` §二.5 冻结扩张），口径漂移只做人工修正；不引入外部重型包；不改 `vendor/dsh`。
- 体检时 `npm pack --dry-run` 因本机 `~/.npm` 有 root 属主文件报 EPERM，需 `--cache "$(mktemp -d)"` 才能跑；这属本机环境，不入卡。

## 方案与取舍

- **S1 `pnpm check:ci`**：用一条脚本串起 CI 的阻塞步，`ci.yml` 只调它。取舍：不加新门禁、不改既有门禁语义；代价是 CI 输出更聚合（脚本内逐步 echo）。
- **S2 卸载断言**：扩 `checks/release/release-smoke.ts` 而不是新写检查——已装好干净 profile，边际成本最低。取舍：若 `dsh plugin remove` 语义在 0.2.2 不稳定，退化为直接调 CLI 并断言退出码 0。
- **S3 装配证据**：`--dump-config` 导基线与本包 profile 做 diff，结论写回本卡；不改产品代码。
- **S4 口径**：只改文字（README 组成、architecture 标题），不加文档一致性门禁（已被 `policy.md` §二.5 冻结）。
- **S5 测试与资产**：实跑 `test:spec`/`test:checks` 记录墙钟；资产盘点用只读引用计数，结论写卡，不建一次性脚本入库。

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | `pnpm check:ci` 单命令地板 + `ci.yml` 改调 + README/commands 同源 | 已落地 | `package.json` 增 `check:ci`；`ci.yml` 收敛为 `pnpm check:ci`；README/AGENTS/commands/testing 四处同源；`pnpm check:ci` 全量真跑 **2m56s 全绿**（prepare→check→probe:gates→setup→journeys→walk green→pack-parity 53 files→release-smoke passed） |
| S2 | `release-smoke` 增卸载后 `<cabinetHome>` 字节不变断言 | 已落地 | `pnpm release-smoke` → `ok uninstall kept all 26 cabinet files intact and removed the composition row` |
| S3 | `--dump-config` 证 ACTIVE 与 `- id:` 合并语义 | 已落地 | 见下节「装配语义结论」 |
| S4 | README:32 组成修正 · architecture:1 去陈旧品牌词 | 已落地 | `pnpm lint` / `pnpm verify` 绿（Gate 13/15 未报断链） |
| S5 | `test:spec`/`test:checks` 实跑墙钟 + 资产引用盘点 | 已落地 | `test:spec` 470 tests / 54 files / 42.5s；`test:checks` 172 tests / 19 files / 42.8s；引用盘点见下 |

## 装配语义结论（2026-12-12）

- **脚本命名坑**：地板脚本**不能叫 `ci`**——`pnpm ci` 是 pnpm 内建（`clean-install`，跑 18s 的 frozen install 后静默退出 0），CI 里写 `run: pnpm ci` 会“绿着什么都不做”。已改名为 `pnpm check:ci`，并在 `docs/reference/commands.md` 保留一句告警防止复发。

- **ACTIVE 证据**：`pnpm release-smoke`（干净 profile 装 tarball 后真起 Web）→ `live web profile ACTIVE (/api/cabinet.state ok=true, seats=4)`。
- **`- id:` 覆盖语义实测为整块替换 `config`（不是深合并）**：临时 home 建 `m` profile，只写 `- id: webserver / config: {compressionThresholdBytes: 2048}`，dump 后原 `host` / `port` / `tls` / `compression` / `compressionLevel` 全部消失，只剩被写的那一个键。证据文件落在 gitignored 的 `runtime/tmp/diagnosis/`，未入库。
- **对本仓的含义**：现有裸覆盖目前都未丢键（`session-query-sqlite` 同覆盖 `path`+`openAt`、`tool-fs` 单键、`agent-preset-registry` 单键）；但上游一旦给这些行新增键，本仓会静默吞掉。结论：裸覆盖必须自带上游全部键，否则应把「上游键集 ⊆ 本仓键集」做成 Gate 8 断言（待评估，避免无负控的门禁扩张）。

## 验收标准

- [x] `pnpm check:ci` 存在，且其展开与 `.github/workflows/ci.yml` 的阻塞步一一对应（无遗漏、无第二份手写清单）。
- [x] `release-smoke` 在装包→写入 `<cabinetHome>/USER.md` + `<deskDir>/` 文件→`dsh plugin remove` 后，断言两处文件字节不变且 profile 可重启；手工删断言能让它红。
- [x] 本卡记录 `--dump-config` 的 ACTIVE 证据与 `- id:` 合并语义结论。
- [x] `README.md` 的 `pnpm check` 组成与 `package.json`、`docs/reference/commands.md` 三处一致；`docs/architecture.md` 标题不再出现无活组件的 “Grok Bot”。
- [x] `pnpm test:spec`、`pnpm test:checks`、`pnpm verify` 在本机 Node 24 下全绿，墙钟记入台账。
- [x] 最终 `pnpm check` 全绿（含在 `check:ci` 2m56s 真跑内）。

## 关闭条件

验收标准全勾 + `审查：agent` 记录 + `可关闭：是` 与归档同改动（本卡结论默认 `去向：none`，不新建 note）。

## 仍未取

- **`- id:` 覆盖键集守卫**：把「上游键集 ⊆ 本仓键集」做成 Gate 8 断言需要按 composition 解析 bundle 链（`tool-fs` 在 `base` 与 `sdk-minimal` 的键集不同，朴素全库 union 会误报），本卡未实现。触发条件：升级 `vendor/dsh` 后对 `session-query-sqlite` / `tool-fs` / `agent-preset-registry` / `locale` / `ui-chat` 跑 `--dump-config`，出现本仓覆盖里未声明的新键。
