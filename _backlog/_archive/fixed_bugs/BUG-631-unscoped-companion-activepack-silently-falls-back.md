---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-631：无作用域伴生 npm 包名 activePack（"<pkgName>"）被跳过并静默回落到 executive-cabinet（且 registerPackSource 无运行态消费方）

> 严重级别：P1（文档明确承诺支持的无 `@` 伴生包 `activePack: "<pkgName>"` 用法完全不生效且静默错载默认包）｜发现：2026-12-13（Phase 2 `resolveBlueprintPackLocation` 端到端包解析验证）｜状态：已修 ｜ 去向：none ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- [companion-extension-cookbook.md](../../../docs/guides/companion-extension-cookbook.md) 与 [pack.ts](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L158) 明确支持 `activePack: "<pkgName>"` 或 `"<pkgName>:<pack-id>"` 以启用 Day-0 伴生扩展蓝图包。
- 在测试目录创建合法伴生包 `node_modules/my-legal-companion/`（`package.json` 声明 `"cabinet": { "packs": { "legal-pack": "./packs/legal-pack" } }`），分别以 `my-legal-companion` 与 `my-legal-companion:legal-pack` 调用 `resolveBlueprintPackLocation`：

```json
{
  "unscopedRes": {
    "requestedId": "my-legal-companion",
    "resolvedId": "executive-cabinet",
    "packDir": "/Users/bowhead/ai_dsh_assitant/packages/dsh-smart-assistant/packs/executive-cabinet",
    "source": "fallback-default",
    "warning": "activePack \"my-legal-companion\" not found under /Users/bowhead/ai_dsh_assitant/packages/dsh-smart-assistant/packs/my-legal-companion; falling back to default pack \"executive-cabinet\""
  },
  "qualifiedRes": {
    "requestedId": "my-legal-companion:legal-pack",
    "resolvedId": "legal-pack",
    "packDir": ".../node_modules/my-legal-companion/packs/legal-pack",
    "source": "package",
    "packageName": "my-legal-companion"
  }
}
```

- 另审计全仓运行时代码可见：`host.registerPackSource` / `listPackSources`（[service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts#L920) 附近）在路线、CLI、`seed`、诊断和 UI 中均没有任何运行时消费方（仅在测试夹具中调用）。

## 根因（读码确认）
1. [pack.ts](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L172) 使用 `if (!SEAT_ID_RE.test(requestedId))` 作为进入 `parsePackagePackSpec()` 的前置门槛；而无作用域 npm 包名（例如 `my-legal-companion`）完全匹配 `SEAT_ID_RE`（kebab-case），因此直接跳过 npm 包解析路径，仅查 `<dshHome>/packs/<id>` 与 `<packageDir>/packs/<id>` 失败后回落默认 `executive-cabinet`。
2. 同文件 [pack.ts](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L75-L84) 的 `parsePackagePackSpec` 本身也要求名字含 `@` 或 `:`，即使放过 `SEAT_ID_RE` 也会把无 `@` 无 `:` 的包名拒之门外。

## 复现
1. 在搜索目录下准备包含有效 `cabinet.packs` 的无作用域 npm 包 `node_modules/my-legal-companion`。
2. 传入 `activePack: "my-legal-companion"` 调用 `resolveBlueprintPackLocation`（或通过 `cabinetHost.activePack` 启动），观察未解析到该包且静默回落到 `executive-cabinet`。

## 修复方案（候选，未选定）
- 方案 A：调整 `resolveBlueprintPackLocation` 顺序——先查 `<dshHome>/packs/<id>` 与 `<packageDir>/packs/<id>` 本地目录，若均不存在再进入包解析分支（同时放宽 `parsePackagePackSpec` 对合法 npm 包名的支持以接受无作用域无冒号 `<pkgName>`，读取包唯一默认 pack 或与包同名 pack）。（优点：与文档及 `PACKAGE_PACK_SPEC_RE` 原意一致，不破坏本地目录优先顺序；缺点：拼错的普通 packId 也会额外查一次 `node_modules`。）
- 方案 B：在文档与 `pack.ts` 中正式规定包定位符必须显式带 `:`（`<pkgName>:<packId>`）或 `@scope/pkg` 语法，并在校验阶段对似是包名的孤立标识符给出明确报错引导。（优点：消除局部 packId 与包名之间的二义性；缺点：破坏现有文档与 `PACKAGE_PACK_SPEC_RE` 已公开的 `<pkgName>` 约定。）

## 修好定义
- 选用方案 A：`resolveBlueprintPackLocation` 先查 `<dshHome>/packs/<id>` 与 `<packageDir>/packs/<id>`，未命中时对非默认标识符继续尝试 npm 包解析（`parsePackagePackSpec` 支持合法无作用域包名）；
- `diagnostics-command.ts`（`/cabinet-diagnostics status`）消费并展示 `host.listPackSources()` 与伴生注册摘要；
- `tests/core/tool-policy.spec.ts` 与宿主测试证明无作用域包解析与诊断输出均绿。

## 落地结果

- 已在 `pack.ts` 支持无作用域伴生 npm 包名 `activePack`（`resolveBlueprintPackLocation` 本地缺失后回落包解析），并在 `diagnostics-command.ts` 输出 `packSources`、`deliverableVerifiers` 与 `companionToolPolicies` 摘要。经 `tool-policy.spec.ts` 与 `observability.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
