---
status: 已修
severity: P1
opened: 2026-11-30
---

# BUG-101：`glob` 同时给 `path` 与含 `/` 的 `pattern` 时静默返回空，诱导出「源码不存在」的错误结论

> 严重级别：P1（重要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — workspace-discovery 技能入库（金样 diff 逐行过目）；eval replay 25 题 + 蜕变 4/4 全绿；上游反馈经 triggers 登记 ｜ 去向：none

## 症状

调用 `glob` 时同时传 `path`（绝对路径）和一个**含斜杠**的 pattern：

```
glob { path: "/Users/bowhead/ai_dsh_assitant/vendor/dsh", pattern: "apps/*/package.json" }
→ No files found
```

文件明明存在（`vendor/dsh/apps/cli/package.json` 等 5 个）。同一 pattern 换成相对 cwd 就正常。工具把「0 命中」和「目录不存在/路径写错」返回成同一个空结果，调用方无法区分。

## 现场证据（2026-11-30 20:06，profile `dev`）

客厅主理人（`session-e58e2c48-…`）试图确认能否修改产品 GUI，连续 6 次 `glob` 全部空手：

| 本地时间 | 调用 | 结果 |
|---|---|---|
| 20:06:14 | `glob {pattern:"apps/**/package.json", path:"/…/vendor/dsh"}` | No matches |
| 20:06:18 | `glob {pattern:"packages/**/package.json", path:"/…/vendor/dsh"}` | No files found |
| 20:06:23 | `glob {pattern:"*", path:"/…/vendor/dsh"}` | 返回一堆 `node_modules/.pnpm/...`（说明目录可读） |
| 20:06:33 | `glob {pattern:"*/package.json", path:"/…/vendor/dsh"}` | No files found |
| 20:06:37 | `glob {pattern:"node_modules/dsh/**/*.js", path:"/…/vendor/dsh"}` | No files found |
| 20:06:45 | `glob {pattern:"*/package.json", path:"/…/vendor/dsh/node_modules"}` | No files found |

它由此在 reasoning 里写：「The vendor checkout seems to be only node_modules — no source. So modifying the GUI is not feasible from here.」并向主人给出「改不了」的结论——**错误结论**：`vendor/dsh/apps/`、`vendor/dsh/packages/` 都在，源码完整。

我（本卡作者）用同一工具、同一路径复现三组：

```
glob(path=/…/vendor/dsh, pattern="apps/**/package.json")      → No files found   ❌
glob(path=/…/vendor/dsh, pattern="apps/cli/package.json")     → No files found   ❌
glob(path=/…/vendor/dsh, pattern="apps/*/package.json")       → No files found   ❌
glob(pattern="vendor/dsh/apps/*/package.json")   （不给 path） → 5 个文件          ✅
```

## 根因（已确认到 ripgrep 层）

`vendor/dsh/packages/fs/tool-fs-search/src/glob.ts:97-107` 的 `buildGlobCommand()`：

```ts
const parts = ['--files', `--glob=${input.pattern}`, '--sort=modified', '--no-ignore', '--hidden', …]
if (input.path !== undefined) parts.push('--', input.path)
```

即：pattern 原样交给 `rg --glob`，`path` 原样作为搜索根。ripgrep 对**含 `/` 的 glob** 按打印出来的路径做锚定匹配；搜索根是绝对路径时，打印路径也是绝对路径（`/Users/…/apps/cli/package.json`），于是 `apps/*/package.json` 无法从开头匹配。

我用系统 `rg`（`/Users/bowhead/.kimi-code/bin/rg`）直接验证：

```bash
rg --files --glob='apps/*/package.json' -- /Users/bowhead/ai_dsh_assitant/vendor/dsh
# → 空输出，exit 0

rg --files --glob='**/apps/*/package.json' -- /Users/bowhead/ai_dsh_assitant/vendor/dsh
# → 5 个匹配

cd /Users/bowhead/ai_dsh_assitant/vendor/dsh && rg --files --glob='apps/*/package.json' -- .
# → 5 个匹配
```

也就是说：工具既没有把 pattern 规范成 `**/<pattern>`，也没有在给了 `path` 时把根改成相对路径。`rg` 成功退出（0）且输出为空，工具就报「No files found」——**静默错答**。

**约束**：`vendor/dsh` 是只读子模块（根 `AGENTS.md` 硬规则 1），本仓不能改 `glob.ts`。因此这张卡的“修复”只能是：本仓绕行 + 上游反馈，不能打补丁。

## 复现

1. 任意会话，确认存在 `/Users/bowhead/ai_dsh_assitant/vendor/dsh/apps/cli/package.json`。
2. 调 `glob { path: "<上面那个绝对目录>", pattern: "apps/*/package.json" }` → `No files found`。
3. 调 `glob { pattern: "vendor/dsh/apps/*/package.json" }`（相对会话根、不给 path）→ 5 个文件。
4. 两者结果不一致即复现。

CLI 等价验证：

```bash
rg --files --glob='apps/*/package.json' -- /abs/path/to/vendor/dsh | wc -l   # 0
rg --files --glob='**/apps/*/package.json' -- /abs/path/to/vendor/dsh | wc -l # 5
```

## 修复关联

- 上游（只读，禁改）：`vendor/dsh/packages/fs/tool-fs-search/src/glob.ts:97-107`
- 本仓绕行候选：
  - `packages/dsh-smart-assistant/presets/assistant/skills/**`（技能里禁止 `path` + 含 `/` 组合，统一用 cwd 相对 pattern，或改用 `grep`）
  - `packages/dsh-smart-assistant/seeds/default-showcase/`（席位提示补充探索约定）
- 需登记上游反馈（缺陷现象 + 上述 `rg` 最小复现 + 建议：`path` 给定时把 pattern 规范为 `**/<pattern>`，或把搜索根转成相对 cwd）

## 修好定义

1. 上游修复前，本仓任何技能/提示不再产出 `path` + 含 `/` pattern 的组合；技能里有明确替代写法。
2. 上游反馈已登记（含最小复现命令与两类修法建议）。
3. 若在 `cabinet` 侧自建包装：`glob(path, pattern)` 命中 0 且路径存在时，自动以 `**/<pattern>` 重试一次，并把重试写进结果元数据。
4. 回归：`glob {path: "/…/vendor/dsh", pattern: "apps/*/package.json"}` 返回 5 个文件，或在结果里明确告知“pattern 与 path 组合不受支持，请改用 X”。

## 修复记录

已修（commit `feat(presets)` 探索约定与能力边界）：vendor 禁改（无 config 可绕，已核实 tool-fs-search Config 无规范化项）→ 本仓绕行：workspace-discovery 技能写死「不给 path 配含 / 的 pattern、cwd 相对正反例」；persona 三档加探测诚实条款；上游反馈（含 rg 最小复现与两类修法建议）登记 triggers.md，sync-dsh 推进钉位时复查。
