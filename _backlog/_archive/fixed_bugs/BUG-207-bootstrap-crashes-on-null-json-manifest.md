---
status: 已修
severity: P2
opened: 2026-12-03
---

# BUG-207：`bootstrap.mjs` 遇到值为 `null` 或原始类型的有效 JSON profile `package.json` 时抛未捕获 `TypeError` 崩溃

> 严重级别：P2（安装引导自愈路径崩溃）｜发现：2026-12-03（Charter c5 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`bootstrap.mjs`](../../../packages/dsh-smart-assistant/bootstrap.mjs#L483-L494) 设计了在 `<home>/profiles/<profile>/package.json` 损坏时自动删除并重建 profile（同时保留数据目录）的自愈路径；但第 `489` 行仅判断 `if (manifest === undefined)`。当文件是合法 JSON 却非对象（例如截断写入或误写为 `null`、数字、字符串或数组）时，`JSON.parse` 不抛异常，执行流直接掉进第 `494` 行读取 `manifest.dependencies?.['dsh-smart-assistant']` 触发 `TypeError: Cannot read properties of null` 崩溃。

## 现象与现场证据

2026-12-03 实跑（隔离 `--home` 与 `--package`）：

```sh
rm -rf runtime/tmp/explore-c5-verify/boot && mkdir -p runtime/tmp/explore-c5-verify/boot/pkg runtime/tmp/explore-c5-verify/boot/home/profiles/assistant && printf '{}' > runtime/tmp/explore-c5-verify/boot/pkg/package.json && printf 'null\n' > runtime/tmp/explore-c5-verify/boot/home/profiles/assistant/package.json && node packages/dsh-smart-assistant/bootstrap.mjs --package runtime/tmp/explore-c5-verify/boot/pkg --home runtime/tmp/explore-c5-verify/boot/home --product --no-start
```

实际输出：

```text
file:///Users/bowhead/ai_dsh_assitant/packages/dsh-smart-assistant/bootstrap.mjs:494
    const recorded = manifest.dependencies?.['dsh-smart-assistant']
                              ^

TypeError: Cannot read properties of null (reading 'dependencies')
    at main (file:///Users/bowhead/ai_dsh_assitant/packages/dsh-smart-assistant/bootstrap.mjs:494:31)
exit=1
```

## 根因（读码确认）

[`bootstrap.mjs`](../../../packages/dsh-smart-assistant/bootstrap.mjs#L483-L494)：

```js
  try {
    manifest = JSON.parse(readFileSync(profileManifestPath, 'utf8'))
  } catch {
    manifest = undefined
  }
  if (manifest === undefined) {
    ...
  } else {
    const recorded = manifest.dependencies?.['dsh-smart-assistant']
```

`JSON.parse('null')` 返回 `null`（同理 `'123'`、`'[]'`、`'"x"'` 也不抛错），`manifest === undefined` 为 `false`，随即在 `manifest.dependencies`（`null`）或第 `506-509` 行二次读取时失败。

## 复现

1. 向 `<home>/profiles/assistant/package.json` 写入 `null\n`。
2. 执行 `node packages/dsh-smart-assistant/bootstrap.mjs --package <pkg> --home <home> --product --no-start`。
3. 观察未捕获 `TypeError: Cannot read properties of null (reading 'dependencies')` 并以退出码 `1` 中断。

## 修复方案（候选，未选定）

- **方案 A（收紧第 `489` 行判定为非 plain-object 即按损坏重建）**：
  - 改为 `if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest))` 走自愈重建分支。
  - **代价**：1 行改动，无兼容风险。
- **方案 B（方案 A 叠加第 `506` 行复用已校验 `manifest` 而非重复读盘解析）**：
  - **代价**：减少一次磁盘读与 `JSON.parse`，并确保第 `507-509` 行的类型安全。

## 修好定义

1. 当 profile `package.json` 为 `null`、`[]` 或数值等 JSON 原始值时安全进入损坏重建分支而不抛 `TypeError`；
2. 无主归属的第三方 profile 仍被显式拒绝。

## 验收证据

- [bootstrap.mjs](../../../packages/dsh-smart-assistant/bootstrap.mjs): 新增 `inspectProfileManifest` 判断对象类型与所有权并消除二次 `JSON.parse`。
- [bootstrap-and-release.test.mjs](../../../tests/checks/bootstrap-and-release.test.mjs): 新增 `null`/`[]`/`123`/缺包/归属全矩阵测试。
