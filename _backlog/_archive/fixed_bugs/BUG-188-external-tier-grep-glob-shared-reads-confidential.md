---
status: 已修
severity: P0
opened: 2026-12-03
---

# BUG-188：`cabinet-external` 对 `<dataDir>/shared` 调用 `grep`/`glob` 时缺少反向包含拦截，可直接枚举并读取 `shared/confidential/*`

> 严重级别：P0（安全围栏绕过 / 外联档直读全部高管机密）｜发现：2026-12-03（Charter c1 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`guard.ts`](../../../packages/cabinet-core/src/ifc/guard.ts#L258-L305) 允许 `cabinet-external`（`internal` 密级）只读访问 `<dataDir>/shared`（排除 `shared/confidential`），但只检查了 `inside(canonical, confidentialCanonical)`，未检查递归搜索工具（`grep` / `glob`）的搜索根 `canonical` 是否是禁止子目录（如 `shared/confidential`、`<dshHome>/sessions`、`.credentials*` 等）的祖先目录。默认外联席位只需以 `<dataDir>/shared` 为 `path` 调用 `glob` 或 `grep`，即可递归列出并读取 `shared/confidential/*` 全部机密文件内容。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c1/probe-external-grep-shared.ts`：

```sh
node --import tsx runtime/tmp/explore-c1/probe-external-grep-shared.ts
```

实际输出：

```text
1. Direct read confidential isError: true
2. External glob(shared) isError: false
   content: [{"type":"text","text":".../dsh-home/cabinet/shared/MEMORY.md\n.../dsh-home/cabinet/shared/commitments.md\n.../dsh-home/cabinet/shared/conflicts.json\n.../dsh-home/cabinet/shared/routines.json\n.../dsh-home/cabinet/shared/confidential/payroll.txt"}]
3. External grep(shared) isError: false
   content: [{"type":"text","text":"Found 1 match\n\n.../dsh-home/cabinet/shared/confidential/payroll.txt\nLine 1: CEO_SALARY=9999999_CONFIDENTIAL"}]
```

## 根因（读码确认）

[`guard.ts`](../../../packages/cabinet-core/src/ifc/guard.ts#L266-L296) 第 `295` 行：

```ts
|| (!isWrite && inside(canonical, sharedRoot) && !inside(canonical, confidentialCanonical))
```

当 `toolName` 为递归搜索工具 `grep` 或 `glob` 且 `rawPath === '<dataDir>/shared'` 时，`canonical === sharedRoot`：`inside(sharedRoot, sharedRoot)` 为 `true`，`inside(sharedRoot, confidentialCanonical)` 为 `false`，从而放行整棵 `shared/` 子树递归检索。同类缺少祖先反向包含检查的还有 `matchesCredentialPath`、`sessionsCanonical` 与 `advisorsRootCanonical`（例如将递归检索根指向某机密/凭据目录的上级授权目录或家目录）。

## 复现

1. 使用默认 4 席配置中的 `research`（`cabinet-external` / `internal` 密级），在 `shared/confidential/payroll.txt` 写入 `CEO_SALARY=9999999_CONFIDENTIAL`。
2. 直接调用 `read` 读取 `shared/confidential/payroll.txt` 被硬拒（`isError: true`）。
3. 改调 `glob({ pattern: '**/*', path: '<dataDir>/shared' })` 与 `grep({ pattern: 'CEO_SALARY', path: '<dataDir>/shared' })`，均返回 `isError: false` 并泄露机密文件名与内容。

## 修复方案（候选，未选定）

- **方案 A（在 `checkHardGuardSync` 对递归检索工具强制反向包含拒绝）**：
  - 识别 `grep`/`glob` 等递归目录搜索工具，在全席位拒绝 `canonical` 为 `<dshHome>`、用户凭据根目录祖先且会扫入禁止目录的调用，并在 `cabinet-external` / `internal` 档拒绝 `inside(confidentialCanonical, canonical)`、`inside(sessionsCanonical, canonical)`、`inside(advisorsRootCanonical, canonical)` 的搜索根目录，提示改用具体文件路径（如 `shared/MEMORY.md`、`shared/commitments.md`）或在 `deskDir` 内搜索。
  - **代价**：外联席位不能直接对 `<dataDir>/shared` 整目录跑 `glob`/`grep`（仍可直接读取 `shared/MEMORY.md`、`shared/commitments.md` 等非机密文件）。
- **方案 B（结合物理目录拆迁：把 `confidential/` 移出 `shared/`，同时保留方案 A 的反向包含守卫）**：
  - 长期将高密区放在与 `shared/` 平级的 `<dataDir>/confidential/`（含旧路径迁移或兼容拒绝），同时在 `checkHardGuardSync` 兜底检查所有祖先包含关系。
  - **代价**：涉及数据目录布局变更（需同步 `data-model.md` 与迁移），短期内方案 A 可立即堵死漏洞。

## 修好定义

1. `cabinet-external` 对 `<cabinetHome>/shared` 或工作台祖先调 `grep`/`glob` 时因反向包含机密目录（`confidentialCanonical`/`advisorsRootCanonical`/`sessionsCanonical`）被硬拒；
2. 对安全子目录 `shared/public` 仍正常放行。

## 验收证据

- [guard.ts](../../../packages/cabinet-core/src/ifc/guard.ts): 对 `RECURSIVE_SEARCH_TOOLS` 检查目标祖先目录是否反向包含禁用目录或凭据目录。
- [security-tool-matrix.spec.ts](../../../tests/host/security-tool-matrix.spec.ts): 新增 BUG-188 `cabinet-external` 递归搜索 `shared/` 被拒及正向互补回归用例。
