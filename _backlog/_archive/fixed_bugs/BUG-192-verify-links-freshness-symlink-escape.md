---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-192：`links.ts` 与 `freshness.ts` 仅用词法 `path.resolve`，可通过工作台内符号链接逃逸核验与快照范围

> 严重级别：P1（交付核验工作区边界绕过）｜发现：2026-12-03（Charter c3 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`links.ts`](../../../packages/cabinet-core/src/verify/links.ts#L64-L66) 的 `checkRelativeLinks` 与 [`freshness.ts`](../../../packages/cabinet-core/src/verify/freshness.ts#L36-L40) 的 `resolveTarget` 均仅依赖词法 `path.resolve(root, target)` 判断是否越界，未通过 `realpathSync` / `SafeBoundaryFs` 解析符号链接真实落点，使交付包内的符号链接可指向工作区外任意文件（或目录），绕过 `BUG-139` 既定边界并参与链接通过或 `snapshotSourceFiles` / `checkSourceFreshness` 哈希指纹计算。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c3/repro-links-freshness.ts`：

```sh
npx tsx runtime/tmp/explore-c3/repro-links-freshness.ts
```

实际输出：

```text
=== checkRelativeLinks symlink escape & directory ===
{
  "problems": []
}

=== snapshotSourceFiles symlink escape ===
[
  {
    "path": "01-escape.md",
    "mtimeMs": 1796242978325,
    "sha256": "0c08971c73e6a522c85f5d5a98a3e27539b88e83cc70eee728e26facca82e346"
  }
]

=== checkSourceFreshness symlink escape ===
{
  "checked": 1,
  "staleCount": 1,
  "entries": [
    {
      "path": "01-escape.md",
      "status": "modified",
      "currentSha256": "897e331dc7ad96c5af8aede07d8872f029efeb60ce1984633a6cc4042914f58f"
    }
  ]
}
```

## 根因（读码确认）

1. [`links.ts`](../../../packages/cabinet-core/src/verify/links.ts#L64-L66)：仅以 `resolve(root, target)` 检查字符串前缀与 `existsSync(resolved)`，未验证真实路径是否仍在 `realpath(root)` 之内，也未验证目标是普通文件（故指向目录 `02-subdir` 的 Markdown 链接也被放行）。
2. [`freshness.ts`](../../../packages/cabinet-core/src/verify/freshness.ts#L36-L40)：`resolveTarget` 仅做 `resolve(root, filePath)` 字符串前缀校验，未对存在目标做 `realpathSync` 核验。

## 复现

1. 在工作区 `ws` 中建符号链接 `01-escape.md -> ../outside/secret.md` 与空目录 `02-subdir/`。
2. 对 `'- [01-外泄](01-escape.md)\n- [02-目录](02-subdir)\n'` 调用 `checkRelativeLinks(md, ws)` → 返回 `problems: []`。
3. 对 `['01-escape.md']` 调用 `snapshotSourceFiles(ws, ...)` 与 `checkSourceFreshness`，观察其直接读取并散列工作区外文件 `../outside/secret.md`。

## 修复方案（候选，未选定）

- **方案 A（统一改用 `SafeBoundaryFs` 或 `resolveCanonicalSync` + `isFile()` 校验）**：
  - 在 `links.ts` 与 `freshness.ts` 对 `root` 与目标路径调用 `resolveCanonicalSync` 并校验 `isInsideDir(realTarget, realRoot)`（或直接拒绝全部符号链接以对齐 `citations.ts` / `reader.ts` 的 `SafeBoundaryFs` 策略），同时要求 `stat.isFile()`。
  - **代价**：实现简单且与 `citations.ts` 一致；若团队希望允许指向目录的链接，可在 `links.ts` 显式区分目录与文件。
- **方案 B（仅阻止跳出 `realRoot` 的符号链接，允许工作区内内部符号链接）**：
  - **代价**：保留内部符号链接便利，但与 `SafeBoundaryFs` 的「零符号链接」策略略微不统一。

## 修好定义

1. 指向工作区外部目标的相对链接（包括符号链接）在链接门与新鲜度门中均判定越界失败，不产生误放行；
2. 合法目录内相对引用及 URI 编码中文路径继续通过。

## 验收证据

- [links.ts](../../../packages/cabinet-core/src/verify/links.ts) · [freshness.ts](../../../packages/cabinet-core/src/verify/freshness.ts): 统一走规范路径与目录包含校验。
- [verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts): 新增 BUG-192 符号链接逃逸拒止测试。
