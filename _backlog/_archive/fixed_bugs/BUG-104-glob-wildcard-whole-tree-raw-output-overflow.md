---
status: 已修
severity: P2
opened: 2026-11-30
---

# BUG-104：`glob` 用无分隔符的 `*` 在大树根上触发 20MB 原始输出溢出，错误信息不指向可用解法

> 严重级别：P2（次要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — 同 BUG-101：技能写明裸 * 是全树匹配并给替代写法；错误文案属上游（禁改）经 triggers 反馈 ｜ 去向：none

## 症状

在仓库根（含 `node_modules`）执行 `glob { path: "/Users/bowhead/ai_dsh_assitant", pattern: "*" }` 时工具直接失败：

```
Error: glob produced more raw output than the subprocess seam retained within the 20000000-byte cap;
narrow pattern, path, or include and retry
```

调用方（模型）通常把 `*` 当"列这一层目录"，结果被当成"全树所有文件"扫了 `node_modules`，然后拿到一条**只说不许、不说怎么改**的报错。

## 现场证据（2026-11-30 20:07:08，profile `dev`）

客厅主理人（`session-e58e2c48-…`）在尝试理解仓库结构时调用：

```
glob { path: "/Users/bowhead/ai_dsh_assitant", pattern: "*" }
→ Error: glob produced more raw output than the subprocess seam retained within the 20000000-byte cap;
  narrow pattern, path, or include and retry
```

本卡作者 2026-11-30 20:3x 在同一路径、同一参数复现，错误文本一致。

## 根因（已确认）

- `glob` 的 pattern 直接交给 `rg --glob`：`vendor/dsh/packages/fs/tool-fs-search/src/glob.ts:97-107`。
- ripgrep 对**不含 `/` 的 glob** 按「任意深度的 basename」匹配（工具 description 也这么写：「A pattern with no "/" matches the basename at any depth」）。所以 `*` = 所有文件，不是"当前层"。
- 搜索默认带 `--no-ignore --hidden`（同上 `:99-101`），`node_modules` 全量进入候选。
- 结果序列化后超过 20MB 上限（`RAW_OUTPUT_MAX_BYTES` / `rawOutputMaxBytes`，见 `vendor/dsh/packages/fs/tool-fs-search/src/index.ts:86-104`），seam 直接报错。
- 报错文案只给「narrow pattern, path, or include and retry」，没有指出「`*` 本来就是全树匹配」，也没建议 `maxDepth`/`--max-depth` 或去掉 `--no-ignore`。

## 复现

1. 在含 `node_modules` 的仓库根执行 `glob { path: "<repo>", pattern: "*" }`。
2. 观察 20MB 溢出错误。
3. 对照：`glob { path: "<repo>/packages", pattern: "package.json" }` 正常返回（但同样会走到任意深度，见 [BUG-101](BUG-101-glob-path-plus-slashed-pattern-returns-empty.md)）。

## 修复关联

- 上游（只读，禁改）：`vendor/dsh/packages/fs/tool-fs-search/src/glob.ts:97-107`、`src/index.ts:86-104`
- 本仓绕行候选：`packages/dsh-smart-assistant/presets/assistant/skills/**`（探索约定：列目录用 `ls`/`read`，不用 `glob "*"`）
- 需登记上游反馈（建议：无分隔符 pattern 默认加深度上限；或错误信息里给出可直接粘贴的修正参数）

## 修好定义

1. 上游修复前，本仓技能/提示不再建议用 `glob "*"` 列目录，改给可用替代（`ls`、`read`、带分隔符的 pattern）。
2. 上游反馈已登记（含本卡最小复现与两条修法建议）。
3. 若自建包装：对无分隔符 pattern 默认限深（如 1–3 层），并在结果元数据里写明实际深度与是否截断。
4. 回归：同一调用要么返回"当前层条目"，要么在错误里直接给出可用参数示例，而不是只报「太大」。

## 修复记录

已修（同上 commit）：workspace-discovery 技能写明无分隔符 pattern 按任意深度 basename 匹配、裸 * 会扫 node_modules 并可撞 20MB 上限，给出「列一层用 <dir>/* cwd 相对」替代；两连空必换手段；上游错误文案改进建议随 BUG-101 一并登记 triggers。
