---
status: 已结
opened: 2026-12-07
---

# 重构：[2/3 · Phase 2] 拆建 Host/Client 双编译面、`src/client/` 26 文件迁 TSX + `lightningcss` CSS Modules 与 Gate 7b 升级

> 立卡：2026-12-07 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent ｜ 可关闭：是
> 来源与授权：**本卡源自定性调研 [261207-typescript-alignment-with-vendor-dsh](../../research/261207-typescript-alignment-with-vendor-dsh/README.md)（[原则与 ADR 核查](../../research/261207-typescript-alignment-with-vendor-dsh/261207-dsh-ts-alignment-principles-and-adr-check.md)、[实盘语言审计](../../research/261207-typescript-alignment-with-vendor-dsh/261207-assistant-language-audit.md)、[三卡重构路线图](../../research/261207-typescript-alignment-with-vendor-dsh/261207-assistant-ts-refactoring-roadmap.md)）；`待落地` 不代表实施授权，须待用户点名授权且前置卡完成后方可推进。**
> **硬前置依赖**：**[ts-01]((./261207-ts-01-oxlint-gates-and-product-cleanup.md)** 已结归档（`oxlint`、`jscpd`、`verify-client-domain-graph`、`pre-commit` 与 `specs: ['.spec.ts', '.spec.tsx', ...]` 均已就位）。
> 计划持久化去向：就地更新 [`docs/architecture.md`](../../../docs/architecture.md)、[`docs/policy.md`](../../../docs/policy.md)、[`.agents/skills/client-ui-contribution/SKILL.md`](../../../.agents/skills/client-ui-contribution/SKILL.md)，并演进更新 [`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 的 Gate 7b 与样式分离条款。

## 外部结果三要素

- **触发**：人类维护者点名授权，且 [ts-01]((./261207-ts-01-oxlint-gates-and-product-cleanup.md) 已完成归档。
- **用户与维护者得到**：`packages/dsh-smart-assistant` 彻底对齐 `vendor/dsh` UI 插件架构——Host（`node`）与 Client（浏览器无 `@types/node`）物理拆分成双编译面、`src/client/` 26 个模块升级为原生 `.tsx`（直连 DSH `PLATFORM_MODULES` `react/jsx-runtime`，删掉 `342` 处 `ce()`/`createElement()` 与 `clientRequire('react')` 胶水）、`55.4 KiB` JS 样式字符串物理拆入 `*.module.css`（经 `lightningcss` 编译注入 `<style data-plugin="dsh-smart-assistant" data-plugin-css="...">` 并接入 DSH HMR `removeOwnedStyles` 自动回收），并用结构门禁正式取代旧 340,000 字符帽——且**全部 UI/UX 交互、8 国语言、`--dsw-*` 主题与 DOM 行为 100% 等价保持**。
- **完成条件**：`pnpm build && pnpm typecheck && pnpm lint && pnpm dup && pnpm test && pnpm verify && pnpm check:ui && pnpm release-smoke` 全绿，`git -C vendor/dsh status --short` 为空。

---

## 当前情况与核心缺口（基线 `2e4dcc2` 实测）

1. **单编译面混编与手写契约镜像**：
   - [`packages/dsh-smart-assistant/tsconfig.json`](../../../packages/dsh-smart-assistant/tsconfig.json) 当前用一个 Program 同时编译 `src/index.ts`、`src/roster.ts`、`src/host/` 与 `src/client/`（共用 `types: ["node"]`），未按 [`vendor/dsh/tsconfig.json`](../../../vendor/dsh/tsconfig.json) 拆开 Host 与 Client 编译叶；
   - [`src/client/chrome/contracts.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/contracts.ts) 用 `74L` 手写接口镜像上游 client 服务，未直接消费 `@deepseek-ai/*` client `.d.ts` 与 Cordis 声明合并。
2. **Client 仍为 `.ts` + 手写 `ce()` 胶水 + `55.4 KiB` CSS-in-JS + `iife` 打包**：
   - `packages/dsh-smart-assistant/src/client/` `26` 个 `.ts`（`7,438L`）含 **`342` 处 `ce()`/`createElement()`**，依赖 [`chrome/runtime.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/runtime.ts) 的 `clientRequire('react')` 代理，而非像 `vendor/dsh/packages/client/*` 那样直接以 `jsx: "react-jsx"` 消费 `PLATFORM_MODULES` 内置的 `react/jsx-runtime`；
   - [`chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 把 **`2,766L / 55,446B`** 的 CSS 规则以模板字符串塞在 TS 文件里，由 [`chrome/theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L24-L41) 在运行时正则压缩并手动 `document.head.appendChild`；
   - [`packages/dsh-smart-assistant/tsdown.config.ts`](../../../packages/dsh-smart-assistant/tsdown.config.ts) 当前采用 `format: 'iife'`（尚未对齐 [`vendor/dsh/packages/client/tsdown.client.ts`](../../../vendor/dsh/packages/client/tsdown.client.ts) 的 `format: 'cjs'` + `window.__ModuleLoader__.load(...)` 工厂包裹 + `lightningcss` CSS Modules 编译管线）。
3. **测试与门禁耦合在旧客户端形态上**：
   - [`checks/gates/build-freshness.mjs`](../../../checks/gates/build-freshness.mjs#L114-L326)（Gate 7b）假定样式只住 `theme-styles.ts` / `*.styles.ts`、强制禁一切非相对非类型导入（会拦截 `import ... from 'react'` / `react/jsx-runtime`）并硬算 `<= 340,000` 非空白字符；
   - [`checks/gates/composition.mjs`](../../../checks/gates/composition.mjs#L586-L619)（Gate 8d `clientStyleTokenProblems`）尚未纳管 `*.css` / `*.module.css` 文件；
   - [`tests/client/slot-runtime-integration.spec.ts`](../../../tests/client/slot-runtime-integration.spec.ts#L44-L47) 的 `loadBuiltClientPlugin` 的 `require` stub 只识别 `'react'`，尚未提供 `'react/jsx-runtime'`；[`tests/client/assembled-web-boot.spec.ts`](../../../tests/client/assembled-web-boot.spec.ts#L46) 断言固定 `style#dsha-theme-vars` 选择器，需同步适配为 `style[data-plugin="dsh-smart-assistant"]`（多段样式标签）。

---

## 已知与未决

- **ADR 三步核查结论**：
  - 严守 [`notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) 与 [`docs/policy.md` Gate 3](../../../docs/policy.md#L11)：**零新增平行 UI 壳，零 UI/UX 交互变更，保留原生 `ui-sidebar` 与全部 `data-testid` / `--dsw-*` / 8 国语言契约**；
  - 严守 [`notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md`](../../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md)：不得踩回 `tsdown` `dts: { eager: true }` 4GB OOM 陷阱，且保持 Gate 12 `lib/` 零残留 `cabinet-core` 导入与 `dependencies` 零新增；
  - 就地演进 [`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) Gate 7b 条款：只有当 `verify-client-domain-graph`（0 跨域债务）、`@stylistic/max-len: 140`、`*.module.css` 物理抽离与 `jscpd` 0 克隆全部就位后，才升级并废除 Gate 7b 的 `340,000` 字符帽（先立后废）。
- **已拍板关键细节**：
  - 所有新建外部 `tsconfig.{host,client}.json` 必须显式置 `"paths": {}`（或仅映射 `cabinet-core` 到纯共享/纯核）以免拖入 `vendor/dsh/*/src`；
  - 若引入前后端共享 DTO/常量（例如 `api.ts` 与 `routes/*` 共享 Projection 类型），应放在零 `node:*`、零 `@deepseek-ai/*` 宿主的纯共享路径（如 `cabinet-core` 或 `packages/dsh-smart-assistant/src/shared/`），保证 Host（`types: ["node"]`）与 Client（`types: []`）双叶均零报错编译；
  - 浏览器产物输出路径保持 `packages/dsh-smart-assistant/lib/client/index.js` 不变（不破坏 `package.json#exports["./client"]` 与外部消费）。

---

## 详细实施步骤与细则

### Step 1 · 补齐依赖与拆分 `packages/dsh-smart-assistant` 双编译面 `tsconfig`
1. 在根 [`package.json`](../../../package.json) `devDependencies` 对齐 [`vendor/dsh/package.json`](../../../vendor/dsh/package.json) 补充：
   - `"lightningcss": "^1.33.0"`
   - `"vite-tsconfig-paths": "^6.1.1"`
   （`packages/dsh-smart-assistant/package.json` `dependencies` 保持仅 `yaml`；`lightningcss` 只在构建期 `tsdown` 使用。）
2. 将 `packages/dsh-smart-assistant/tsconfig.json` 改造为 **Solution Root**：
   ```json
   {
     "extends": "../../tsconfig.base.json",
     "files": [],
     "references": [
       { "path": "./tsconfig.host.json" },
       { "path": "./tsconfig.client.json" }
     ]
   }
   ```
   将 `packages/dsh-smart-assistant/package.json` 的 `typecheck` 脚本更新为 `tsc -b --noEmit`（或逐叶 `tsc --noEmit -p tsconfig.host.json && tsc --noEmit -p tsconfig.client.json`，满足 Gate 6 `--noEmit` 守卫且**严禁空跑 `tsc -p tsconfig.json`**）。
3. 创建 `packages/dsh-smart-assistant/tsconfig.host.json`：
   - `extends: "../../vendor/dsh/tsconfig.base.json"`（或基于本仓同严格参数），显式覆盖 `"paths": { "cabinet-core": ["../cabinet-core/src/index.ts"] }`（或依赖 `cabinet-core/lib`；关键是不把 `@deepseek-ai/*` 指向 `vendor/dsh/*/src`，消费 `node_modules/@deepseek-ai/*/lib/types`），`types: ["node"]`，`include: ["src/index.ts", "src/roster.ts", "src/host/**/*.ts", "src/shared/**/*.ts"]`（不含 `src/client/**`）。
4. 创建 `packages/dsh-smart-assistant/tsconfig.client.json`：
   - `extends: "../../vendor/dsh/tsconfig.base.client.json"`，**显式覆盖 `"paths": {}` 清零**（若引用 `src/shared/` 则为同包相对路径，**禁引入 `node:*`**），覆盖本仓相对于包根的 `typeRoots` 与 `types`（移除仅限 `vendor/dsh` 内部的硬编码 `client-build-environment` / `client-assets` 相对路径，引入 `src/client/css-modules.d.ts`：`declare module '*.module.css' { const classes: Record<string, string>; export default classes }`），设 `jsx: "react-jsx"`，`include: ["src/client/**/*.ts", "src/client/**/*.tsx", "src/client/css-modules.d.ts", "src/shared/**/*.ts"]`。
5. 同步更新根 `tsconfig.json` `references` 与 [`tsconfig.test.json`](../../../tsconfig.test.json) / [`vitest.config.ts`](../../../vitest.config.ts)（必要时接入 `vite-tsconfig-paths` 统一测试别名解析，并实测 `tsc` 对 [`tests/client/`](../../../tests/client/) 的 JSX 支持）。

### Step 2 · 升级 [`tsdown.config.ts`](../../../packages/dsh-smart-assistant/tsdown.config.ts) 为 `cjs` + `lightningcss` CSS Modules 管线
1. 精确复刻 [`vendor/dsh/packages/client/tsdown.client.ts`](../../../vendor/dsh/packages/client/tsdown.client.ts) 的双核心契约，编写本仓独立的零跨仓依赖插件（注意 Gate 12 严禁源码引用 `vendor/`）：
   - `format: 'cjs'`、`platform: 'browser'`、`target: 'es2024'`、`minify: false`、`sourcemap: false`；
   - 通过 `banner` / `footer`（或 rolldown virtual wrapper）包成标准工厂模块：
     ```js
     window.__ModuleLoader__.load({
       id: 'dsh-smart-assistant',
       factory: (require) => { var module = { exports: {} }; var exports = module.exports; ... return module.exports; }
     });
     ```
     确保整个产物 `lib/client/index.js` **零顶层 `import`/`export`**，且仍通过 `new Function(bundle)` classic-script 检验；
   - `external` 严格锁死为 `PLATFORM_MODULES` 闭集（`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-ui-dockkit`）；
   - 集成 `lightningcss.transform()` 处理 `*.module.css`（产生作用域类名哈希映射 + 生成 `<style data-plugin="dsh-smart-assistant" data-plugin-css="...">` 幂等注入模块）及 `*.css?inline`（如有全局 `--dsw-*` / 原生槽位结构覆盖样式，通过 `ctx.effect` 挂载 `style[data-plugin="dsh-smart-assistant"]` 并在卸载时随 [`entry-lifecycle.ts`](../../../vendor/dsh/packages/client/modules/src/client/entry-lifecycle.ts) `removeOwnedStyles('dsh-smart-assistant')` 完整回收）。
2. 检查 [`checks/gates/build-freshness.mjs`](../../../checks/gates/build-freshness.mjs) Gate 7a scratch 对比构建：确保 `lightningcss` 输出的类名哈希 **100% 确定性**（无随机盐或绝对路径依赖），否则 Gate 7a 逐字节比对会抖动红灯！

### Step 3 · 规范化三层拓扑 & 26 文件全迁 TSX + 补强 `react-hooks` Lint
1. 在 `packages/dsh-smart-assistant/src/client/` 建立严格三层目录：
   - **Layer 0 `contract/`**（由 `chrome/` 重整/合流）：统一放共享 UI 契约、i18n、原生 `primitives` 包装、可选服务读取（如 `readOptionalService`）、共享卡片渲染、通用错误处理；逐步将 [`chrome/contracts.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/contracts.ts) 中能在 `@deepseek-ai/dsh-client-*` `.d.ts` 直接得到的类型替换为真 `import type`（删掉飘移风险）；
   - **Layer 1 `<domain>/`**：按正交功能域组织（如 `home/`、`hub/`、`cabinet/`、`matters/`、`routines/`、`reader/`、`sidebar/` 等），**严格禁止跨兄弟域互相 `import`**；
   - **Layer 2 `index.ts`**（及可选 `apply.ts`）：唯一跨层装配入口，只向外导出 `{ inject, apply }`（`apply` 内完成各域注册与 `store` 轮询）。
2. 将 `src/client/` 中所有渲染 UI 组件的文件迁为 `.tsx`（纯逻辑/Store/契约保持 `.ts`）：
   - 启用 `jsx: "react-jsx"`，把全部 **`342` 处 `ce()` / `createElement()`** 改写为清晰可读的 JSX（保留全部 `data-testid`、ARIA 属性与无障碍键盘交互）；
   - 通过标准 `import { useState, useEffect, useRef } from 'react'` 替代 `reactSurface()`；从 `@deepseek-ai/dsh-client-ui-primitives` 等真实外置包导入组件或保留原生降级，删除手写 `bindClientRequire` / `createElement` 胶水；
   - 在 `.oxlintrc.json` 对 `packages/dsh-smart-assistant/src/client/**/*.{ts,tsx}` 额外开启 `react-hooks/rules-of-hooks` 与 `react-hooks/exhaustive-deps`（对齐跨仓宪法 R5 插件仓补丁，并验证零新 Hooks 违例）。

### Step 4 · 物理拆离 `55.4 KiB` [`chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 为 `*.module.css` + 全局 Token
1. 把 `theme-styles.ts`（`2,766L / 55,446B`）拆分归位：
   - **组件私有样式**（`dsha-cab-*`、`dsha-matter-*`、`dsha-reader-*`、`dsha-hub-*`、`dsha-routine-*`、`dsha-dock-*` 等）按组件迁入对应 `*.module.css`（多行格式化，保留 `--dsw-*` CSS 变量与既有圆角/0.5px 边框尺度）；
   - **极少量全局宿主交互/主题微调样式**（如 `data-dsha-surface` 暖纸双境、Hero 原生标题结构锚点隐藏规则等必须作用于宿主根或全局选择器的样式）保留为独立的 `theme-surface.css?inline`（通过 `ctx.effect` 注入带 `data-plugin="dsh-smart-assistant"` 的 `<style>` 并在 `dispose()` 时移除），保持 `GROK_BOT_DSW_TOKENS` `ctx.theme.overrideTokens` 不变；
   - **独立 `style:` 提交**：大量样式文件搬移与 JSX 改写按格式/逻辑拆开 commit，并更新 `.git-blame-ignore-revs`。
2. **HMR 回收校验**：核实 `dispose()` 与 DSH `removeOwnedStyles('dsh-smart-assistant')` 执行后，所有 `style[data-plugin="dsh-smart-assistant"]`（含 CSS Modules 注入与主题样式）全部卸载，重复挂载不累积重复 `<style>` 标签。

### Step 5 · 适配客户端测试夹具与门禁 8d
1. [`tests/client/slot-runtime-integration.spec.ts`](../../../tests/client/slot-runtime-integration.spec.ts)：`loadBuiltClientPlugin` 注入 `require` 表按真实 `PLATFORM_MODULES` 补全 `'react/jsx-runtime'`、`react-dom` 等；补充验证 `*.module.css` 在挂载后向 `document.head` 注入 `style[data-plugin="dsh-smart-assistant"]` 且卸载/`removeOwnedStyles` 后归零。
2. [`tests/client/assembled-web-boot.spec.ts`](../../../tests/client/assembled-web-boot.spec.ts)：保持真实 `AppWebEntry` + 66 份上游 built `client.js` + `lib/client/index.js` + `RemoteMock` + 8 国语言测试，更新主题样式标签断言以匹配 `style[data-plugin="dsh-smart-assistant"]` 集合（含 `--dsha-` / `--dsw-*` tokens）。
3. [`checks/gates/composition.mjs`](../../../checks/gates/composition.mjs) Gate 8d `clientStyleTokenProblems`：把扫描语料从仅 `src/client/**/*.{ts,tsx}` 扩展为同时扫描 `src/client/**/*.css`（`.module.css` 与全局 `.css`），继续严检所有 `--dsw-*` 变量在 `vendor/dsh` 存在、并禁止新 `[class*="..."]` 脆弱选择器；同步确保 Gate 8c `clientSlotTargetProblems` 对 `.tsx` 文件 AST 解析绿灯。

### Step 6 · 先立后废 Gate 7b 字符帽，升级为 `PLATFORM_MODULES` 纯度与 CSS 卫生门禁
1. **前置核查（必须全绿才能废旧帽）**：
   - `verify-client-domain-graph` 在严格 `Set(['contract'])`（即仅 `contract/` 目录可被域共享）下通过，**0 跨域边**；
   - Client 26+ 文件 100% 通过 `oxlint`（含 `typeAware: true` + `react-hooks` + `sonarjs` + `@stylistic/max-len: 140`）；
   - `.jscpd.json` Client 克隆保持 `0`；
   - `theme-styles.ts` 已完全删除，所有 CSS 住进 `*.module.css` / `*.css`。
2. **升级 [`checks/gates/build-freshness.mjs`](../../../checks/gates/build-freshness.mjs)（Gate 7b）**：
   - 废除不再需要的 `maxClientNonWsChars = 340,000` 字符帽、`220` 行宽棘轮和 `theme-styles.ts` / `*.styles.ts` 特判；
   - 替换为精确的结构与打包纯度守卫：
     - **浏览器产物外部依赖纯度**：扫描 `lib/client/index.js` 中所有 `require('...')` 调用，**只允许出现 `PLATFORM_MODULES` 闭集**（如出现 `node:*`、非平台三方包或 `cabinet-core` 直接判红）；
     - **Client 源码导入纯度**：`src/client/**/*.{ts,tsx}` 只允许相对路径、`*.module.css` / `*.css?inline` 与 `PLATFORM_MODULES`（或 `import type`）；
     - **CSS 卫生守卫**：扫描所有 `src/client/**/*.css`——单行 `<= 320` 字符、`!important = 0`、`[class*=] = 0`（核实旧豁免 `brand-and-home.ts` 是否已可退役或仅留唯一最小受控条目）；
     - **Entry 包装校验**：`lib/client/index.js` 仍通过 `new Function()` 且注册 `window.__ModuleLoader__.load({ id: 'dsh-smart-assistant', ... })` 且零顶层 `import`/`export`。
3. 同步更新 [`tests/composition/v2-bundle.spec.ts`](../../../tests/composition/v2-bundle.spec.ts)、[`tests/checks/v2-gates.test.mjs`](../../../tests/checks/v2-gates.test.mjs)（含 Gate 7b 新规则的先红后绿负例）及 [`packages/dsh-smart-assistant/src/client/index.ts`](../../../packages/dsh-smart-assistant/src/client/index.ts) 头注释。

### Step 7 · 文档演进与全链五重 UI/UX 验收
1. 更新 [`docs/architecture.md`](../../../docs/architecture.md)（更新 `src/client/` 为三层 `.tsx` + `*.module.css`）、[`docs/policy.md`](../../../docs/policy.md)（Gate 7b 与 Gate 8d 新口径）、[`.agents/skills/client-ui-contribution/SKILL.md`](../../../.agents/skills/client-ui-contribution/SKILL.md)（6 刀检查清单对齐 TSX + CSS Modules），并就地更新 [`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md)（标明 Gate 7b 字符帽由本卡结构门禁与 `lightningcss` CSS Modules 演进取代）。
2. 全量执行验证地板：
   ```sh
   pnpm build && pnpm typecheck && pnpm lint && pnpm dup && pnpm test && pnpm verify && pnpm check:ui && pnpm release-smoke
   git -C vendor/dsh status --short
   ```
   （确保 `pnpm check:ui` 覆盖 `cdp:journeys` J1–J12 与 `walk:dirty` 5 视口无任何视觉/几何/英文纯净度回归。）

---

## 方案与取舍

- **为什么保留 `src/client/` 产物路径仍为 `lib/client/index.js`，不另改路径？**
  与 [`packages/dsh-smart-assistant/package.json`](../../../packages/dsh-smart-assistant/package.json#L46-L48) `"exports": { "./client": { "default": "./lib/client/index.js" } }` 及所有测试/发布烟测契约 100% 一致，零对外破坏。
- **为什么必须在 `verify-client-domain-graph` 严格化 + `max-len: 140` + `*.module.css` 全落地后才废 `340,000` 字符帽？**
  防止在废掉旧预算和落地新防线之间留下空白窗口期，严防平行 UI 壳回潮（[`2026-12-03` 否决 Note](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)）。
- **如何避免重构 Client 时 `tsdown` `lightningcss` 产物哈希每次变动炸掉 Gate 7a？**
  实测验证 `lightningcss` CSS Modules 在相同相对路径与文件内容下产生完全确定性的短哈希；若涉及工作目录绝对路径影响哈希，需显式配置固定的 `projectRoot`（相对包根），确保任何机器/scratch 目录 `tsdown` 重打字节 100% 一致。

---

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | Host / Client 双编译面物理隔离且零 `"paths"` 泄入上游源码 | Deterministic logic | `tsconfig.{json,host.json,client.json}` | `tsc -b --noEmit` 0 错；Client 尝试 `import fs from 'node:fs'` 立即报类型错；不把 `vendor/dsh/*/src` 拖入编译 | 负控：在某 Client 文件写 `import 'node:path'` 与在 `tsconfig.json` 误跑 `tsc -p` 的反面识别 | `pnpm typecheck` · `checks/gates/vendor-release.mjs` | none |
| **AC2** | Client 26 文件全迁 TSX（`jsx: "react-jsx"`）且零手写 `ce()`/`clientRequire('react')` | Deterministic logic | `packages/dsh-smart-assistant/src/client/**/*.{ts,tsx}` | `ce()` 与 `createElement` 胶水归零；`oxlint`（含 `react-hooks` + `sonarjs` + `max-len: 140`）0 报错；`jscpd` 0 克隆 | 负控：故意写违反 `rules-of-hooks` 的条件 Hook，`pnpm lint` 必红；恢复后绿 | `pnpm lint` · `pnpm dup` · `tests/client/` | none |
| **AC3** | `55.4 KiB` CSS-in-JS 物理抽入 `*.module.css` + `lightningcss` 确定性打包与 HMR 回收 | Deterministic logic + Orchestration | `tsdown.config.ts`、`*.module.css`、`lib/client/index.js` | `theme-styles.ts` 彻底删除；`tsdown` 在两处独立 scratch 目录产出逐字节相等的 `lib/client/index.js`；挂载注入 `style[data-plugin="dsh-smart-assistant"]` 且 `dispose()` 后归零 | `slot-runtime-integration.spec.ts` 验证重复挂载/卸载后 `<style data-plugin>` 不泄漏、旧样式规则清除 | `pnpm verify`（Gate 7a）· `tests/client/slot-runtime-integration.spec.ts` | none |
| **AC4** | `verify-client-domain-graph`（`contract/` 0 债务）+ Gate 7b/8d 升级过负例 | Deterministic logic | `src/client/`、`build-freshness.mjs`、`composition.mjs` | `verify-client-domain-graph` 在仅认 `contract/` 下 0 违例；`lib/client/index.js` 所有 `require()` 落入 `PLATFORM_MODULES`；Gate 8d 校验 `.css` `--dsw-*` | 负控：引入跨兄弟域 `import`、非平台 `require('lodash')`、未知 `--dsw-fake` 或 `!important`，对应门禁均红 | `tests/checks/v2-gates.test.mjs` · `tests/composition/v2-bundle.spec.ts` | none |
| **AC5** | 五重真实 UI/UX、组装 Web 启动与隔离安装发包等价绿灯 | Orchestration | 全量构建产物 + 真实 `dsh-web-app` + 真实 Chrome CDP | `pnpm test`、`pnpm check:ui`（`cdp:journeys` J1–J12 + `walk:dirty` 5 视口）与 `pnpm release-smoke` 全绿，零 `web boot: warning`，零中文泄漏 `en` 态 | 任何视图遮挡、`--dsw-*` 失效或样式丢失在 `walk:dirty` / `cdp:journeys` 必红 | `pnpm check:ui` · `pnpm release-smoke` | 人工抽检视觉走查截图（如改到样式呈现与双境对比） |
| **AC6** | 现行文档、Skill 与 Note 演进同步更新 + `vendor/dsh` 零改动 | Orchestration | `docs/`、`.agents/skills/`、`notes/implemented/` | Gate 5/13/14/15/16 全绿；`git -C vendor/dsh status` 为空 | 存在过期 `theme-styles.ts` 引用或 `docs/` 回链 `_backlog/` 时 `pnpm verify` 报错 | `pnpm verify` | none |

---

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 双编译面 tsconfig 与 lightningcss 管线** | Step 1–2：依赖补齐、`tsconfig.{json,host,client}`、`tsdown.config.ts`（`cjs` + `lightningcss`）且 Gate 7a 字节确定性通过 | 已验收 | `pnpm build`（Node 751ms + Client 235ms，452.96 kB）+ `pnpm typecheck` 全叶 0 错 + Gate 7a scratch 逐字节一致 + 虚拟模块相对 ID 零本机路径泄漏 |
| **S2 · Client 三层目录、26 文件 TSX 与 CSS Modules** | Step 3–4：`contract/` ← `<domain>/` ← `index.ts`、342 处 `ce()` 迁 TSX、`theme-styles.ts` 拆 `*.module.css`、`react-hooks` lint | 已验收 | `src/client/` 收敛为 Layer 0 `contract/` + Layer 1 `board/` `reader/` `panels/` `conversation/` + Layer 2 纯 ESM `index.ts`；7 份 `*.module.css` + `theme-surface.css`；`oxlint --type-aware` 0 错、`jscpd` 0 克隆 |
| **S3 · 测试夹具与 Gate 7b/8d 先立后废升级** | Step 5–6：`slot-runtime-integration` / `assembled-web-boot`、`build-freshness.mjs` / `composition.mjs` 升级 + 负例单测 | 已验收 | `tests/client/`（115/115）与 `tests/composition/v2-bundle.spec.ts` 通过；Gate 2/7b/8d 升级（11 项 `CLIENT_PLATFORM_MODULES` 纯度、CSS Modules 卫生与纯 ESM 入口）及 `v2-gates.test.mjs` / `geometry-invariants.test.mjs` 负控与 `probe:gates` 18/18 全绿 |
| **S4 · 文档演进与全链 UI/UX/发包回归** | Step 7：文档/Skill/Note 同步更新、`pnpm check && pnpm check:ui && pnpm release-smoke` 全绿 | 已验收 | `docs/{architecture,policy}.md`、`docs/guides/dev-loop.md`、`checks/gates/README.md`、`packages/dsh-smart-assistant/AGENTS.md`、`.agents/skills/client-ui-contribution/SKILL.md` 与 5 篇 `notes/implemented/` 事实同步；`pnpm test`（68 文件 583/583）、`pnpm verify`（17/17）、`pnpm probe:gates`（18/18）、`pnpm check:ui`（`cdp:journeys` 12/12 + `walk:dirty` 全绿含 5+1 视口/暗色/en-US）与 `pnpm release-smoke` 全绿，`vendor/dsh` 洁净 |

---

## 关闭条件

全部 AC1–AC6 验证通过、全部切片台账行状态为 `已验收`、[`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 与 `docs/` 同步就绪后，翻 `可关闭：是` 与 `status: 已结` 并同变更 `git mv` 迁入 `_archive/settled_issues/`。
