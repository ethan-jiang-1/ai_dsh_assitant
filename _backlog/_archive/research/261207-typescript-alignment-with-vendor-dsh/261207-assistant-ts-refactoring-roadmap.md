---
topic: ai_dsh_assitant 对齐 vendor/dsh TS 纪律的 3 卡重构路线与风险控制
intent: 说明为何在本仓将工程收敛拆为 3 张有序重构卡（ts-01→ts-03）而非 1 张或 4 张、与 ai_dsh_bsimulation 4 卡的精准对比、每卡边界与风险阀，以及两种收口选择
---

# `ai_dsh_assitant` TypeScript 工程对齐重构路线图（3 卡方案）

> 前序审计数据见 [261207-assistant-language-audit.md](261207-assistant-language-audit.md)，原则与 ADR 核查见 [261207-dsh-ts-alignment-principles-and-adr-check.md](261207-dsh-ts-alignment-principles-and-adr-check.md)。

---

## 一、与 `ai_dsh_bsimulation` 四卡对照：为什么本仓只需要 3 张（且核心红利浓缩在第 1 张）？

| `ai_dsh_bsimulation` 的 4 张卡 | `ai_dsh_assitant` 真实对照状态 | 本仓合并 / 裁剪决策 |
|---|---|---|
| **BizSim `ts-01`**（Phase 0：工具链 + 基座 + 门禁解耦） | 缺 `oxlint` 全家桶、`jscpd`、`pre-commit`、6 项上游门禁及零新增 `.mjs` 守卫；另产品包已经是严格 TS 且体量仅 `1,749` 告警/`25` 克隆 | **与产品包清债合并为本仓 [`261207-ts-01`（已结）](../../settled_issues/261207-ts-01-oxlint-gates-and-product-cleanup.md)**（1/3 · ~1.5–2 人日）：单卡一次拿下基座、门禁与全部 103 个产品 TS 文件清零！ |
| **BizSim `ts-02`**（Phase 1：Client 39 `.mjs`→TSX + `lightningcss` + 400L 悬崖替换 + 拆 `whole-client`） | 本仓 `src/client/` 已是 `26 .ts`（0 `var`、无 400L 死悬崖、已有 `assembled-web-boot`），但仍用手写 `ce()`、`55.4 KiB` CSS 字符串、单编译面和 `iife` | **单列本仓 [`261207-ts-02`（已结）](../../settled_issues/261207-ts-02-client-dual-face-tsx-and-css-modules.md)**（2/3 · ~2.5–3.5 人日）：集中一次完成双编译面、`tsdown` `cjs`+`lightningcss`、`26` 文件 `.tsx`、`*.module.css` 与 Gate 7b/8d 演进，把高爆 UI/UX 回归锁在一卡 |
| **BizSim `ts-03`**（Phase 2+3：100 源码 `.mjs`→`.ts` + `lib/` 撤出 Git + `artifact/pack-id` 切点） | 本仓 Host+Core `77` 文件**已是严格 TS**，`<pack>/lib/` **本来就不入 Git**，`NodeNext` `.d.ts` **已实测通过** | **彻底省略（0 人日）**——仅把“清理 `src/index.ts`/`src/roster.ts` 多余导出 + 启用 `verify-node-next-types`/`verify-export-jsdoc`”收进 `ts-01` |
| **BizSim `ts-04`**（Phase 4：110 维护脚本 + 279 `node:test` → Vitest 收口） | 本仓 `tests/` 已 **100% Vitest**（仅剩 17 份 `.test.mjs`/`e2e.mjs` 改后缀），维护脚本 `80 .mjs`（非 110） | **收口为本仓 [`261207-ts-03`（已结）](../../settled_issues/261207-ts-03-scripts-and-checks-ts-convergence.md)**（3/3 · ~2.5–3.5 人日）：3A 切 `checks/`+17 测试 → 3B 切 `tools/`+`probes/`+退役 2 `.d.mts`+核销过渡例外 |

---

## 二、为什么不在本仓强行合并成“1 张巨无霸卡”？

尽管本仓总量只有 BizSim 的 1/3（**~6.5–9 人日 vs 16.5–25 人日**），如果把三件事硬塞进 1 张卡，会同时破坏 3 条关键工程护栏：

1. **爆炸半径不可控**：`ts-01` 仅修补工具链、门禁与零行为变更的代码卫生（零改动 `tsdown` 浏览器打包格式与 CSS 注入机理）；而 `ts-02` 会重写 26 个客户端文件为 JSX、`tsdown` 从 `iife` 切到 `cjs` + `lightningcss` `<style data-plugin>`、拆 `tsconfig.{host,client}.json`，必须过完整 `pnpm check:ui`（`cdp:journeys` J1–J12 + `walk:dirty` 5 视口）与 `release-smoke`；`ts-03` 则改写 80 份 `checks/`/`tools/`/`probes/`（动 43 条 `package.json` scripts 与控制面自举）。混在一起一旦回归红灯，根本无法定位是 linter 修复、Client 构建管线还是 `checks/` 迁 `.ts` 引起的。
2. **先立停血线，不必等全仓翻完**：`ts-01` 第一天就把「零新增 `.mjs` 守卫」「`oxlint --type-aware`」「`pre-commit` 秒级 lint」「`jscpd`」与「6 项结构门禁」全部拉上线——哪怕后两张卡排期延后，全仓也已经停止继续产生任何新 `.mjs`、新隐式 `any` 逃逸、新 `no-floating-promises`、新入口导出膨胀或新克隆。
3. **支持“两种干净收口点”灵活决策**：
   - **轻量收口点（只授权落地 `ts-01` · ~1.5–2 人日）**：拿下 ~80% 工程红利（完整 `oxlint`+`jscpd`+`pre-commit`+6 项结构门禁+产品包清零克隆/冗余/入口债+当天停血），保留稳定运转的 Client `iife` 构建与 80 份 `.mjs` 脚本过渡台账；
   - **完整 Tier A 闭环（依次落地 `ts-01` → `ts-02` → `ts-03` · ~6.5–9 人日）**：再依次实现 Client 原生 TSX + CSS Modules 物理分离、双编译面绝对隔离，以及 `checks/`/`tools/`/`probes/`/`tests/` 100% 收敛 `.ts` 并核销全部过渡例外。

---

## 三、三卡串联依赖与推进纪律

```text
261207-ts-01（基座 + Oxlint/jscpd + pre-commit + 6 项守卫 + 产品包清债）
      │
      ├──► 261207-ts-02（双编译面 tsconfig + Client 26 文件迁 TSX + lightningcss CSS Modules + Gate 7b/8d 演进）
      │          │
      └──────────┴──► 261207-ts-03（3A checks/ 41 + tests/ 17 迁 .ts → 3B tools/ 24 + probes/ 15 迁 .ts + 核销过渡例外）
```

### 全局共享施工纪律（三张卡共同遵守）
1. **格式化与语义拆提交 + `.git-blame-ignore-revs`**：执行 `oxlint --fix` 批量调整缩进/引号/分号/`member-delimiter-style` 等纯格式改动时，**必须单独落一条 `style:` commit** 并把该 SHA 追加进仓根 `.git-blame-ignore-revs`，与修复 `no-deprecated` / `matter-cards.ts` 死分支 / 消除 `jscpd` 克隆 / 拆 CSS Modules 的逻辑提交物理分离，保护 `git blame` 可考古性。
2. **先红后绿反证**：每条新增机械门禁和每处既定规则升级（`ts-01` Step 5/6、`ts-02` Step 6、`ts-03` Step 6）必须在 `tests/checks/` 配齐真实负例并亲自观测红灯→绿灯（遵循 [`docs/testing.md` §七](../../../../docs/testing.md#L108)）。
3. **跨层回归地板不可降级**：
   - `ts-01` 收尾地板：`pnpm typecheck && pnpm lint && pnpm dup && pnpm test && pnpm verify && pnpm cdp:journeys`；
   - `ts-02` 收尾地板：`pnpm build && pnpm typecheck && pnpm lint && pnpm dup && pnpm test && pnpm verify && pnpm check:ui && pnpm release-smoke`；
   - `ts-03` 收尾地板：`pnpm check && pnpm lint && pnpm dup && pnpm probe:gates && pnpm cdp:journeys && pnpm release-smoke`；
   - 全程每次收尾必核 `git -C vendor/dsh status --short` 为空。
4. **文档与 ADR 同步原则**：`docs/` 只写现态（严禁回链 `_backlog/`，守 Gate 14）；需要演进历史决定时（如 `ts-02` 替换 Gate 7b 字符帽规则）就地更新 [`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`](../../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 与 [`docs/policy.md`](../../../../docs/policy.md)，不另立第二本规则手册。
