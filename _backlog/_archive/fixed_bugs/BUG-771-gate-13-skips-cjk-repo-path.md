---
status: 已修
severity: P2
opened: 2026-12-21
source: gate
---

# BUG-771：Gate 13 的 REPO_PATH_RE 只认 ASCII：唯一带中文的已跟踪路径 `_dist/安装手册.md` 永远不会被校验

> 严重级别：P2（`checks/gates/docs-collab.ts:26-31` 的字符类是 `[A-Za-z0-9_./-]+`，`_dist/安装手册.md` 不匹配 → 文件丢失/改名时 docs 里的反引号路径不会红）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/checks/round3-r7-gates.test.ts` 2/2 绿（修前 2/2 红） ｜ 去向：none

## 抓法

门禁负例：把 REPO_PATH_RE 的同一个正则抽出来测 `_dist/安装手册.md` 与 ASCII 对照。探针：`runtime/tmp/scratch/round3/security-audit/probe.ts` 第 5 段。

## 现象与现场证据

- 实跑：
  ```
  _dist/安装手册.md -> false
  packages/dsh-smart-assistant/README.md -> true
  ```
- 读码 `checks/gates/docs-collab.ts:26-31` 的 `REPO_PATH_RE` 字符集 `[A-Za-z0-9_./-]+`，`docs/guides/dev-loop.md:22` 与 `docs/policy.md:19` 反引号引用 `_dist/安装手册.md`。
- Gate 11d 对「安装手册」的 mustTrack 检查在文件缺失时也返回 []（security-audit 观察），所以该已跟踪文件丢失可以一路绿。

## 根因（读码确认）

- Gate 13 的「docs 反引号仓内路径全部存在」承诺在唯一的非 ASCII 路径上完全失效；删掉/改掉 `_dist/安装手册.md` 不会被任何门禁拦。

## 复现

1. 读 `checks/gates/docs-collab.ts:26-31` 的 `REPO_PATH_RE`。
2. 在 node 里 `new RegExp(REPO_PATH_RE).test('_dist/安装手册.md')` → false。
3. 对照 docs 里的反引号引用（`docs/guides/dev-loop.md:22`、`docs/policy.md:19`）。

## 修复方案（候选，未选定）

- 方案 A：把正则字符类扩为 Unicode 路径（如 `\p{L}\p{N}_./-` + u flag）（代价：小）。
- 方案 B：不再用正则猜「像路径的文本」，改为对 docs 反引号内容做 existence probe（代价：要处理非路径反引号）。
- 方案 C：显式白名单登记非 ASCII 路径并单独校验（代价：要维护）。

## 修好定义

- 值域：`REPO_PATH_RE` 现在匹配 `_dist/安装手册.md` 等含 Unicode 字母/数字的仓内路径；缺失时 Gate 13 报 `does not exist`，存在时通过。`tests/checks/round3-r7-gates.test.ts` 的 `it('BUG-771 Gate 13 sees the CJK tracked path _dist/安装手册.md')`。
- 表示：正则字符类 `[A-Za-z0-9_./-]+` → `[\p{L}\p{N}_./-]+`（u flag）。
- 时序：docs 反引号路径巡检立即生效。
- 相反证据：`tests/checks/geometry-invariants.test.ts` 等既有 Gate 13 测试绿。

## 修复落地（2026-12-21）

- 变更：`checks/gates/docs-collab.ts` 的 REPO_PATH_RE 改 Unicode 字符类 + u flag。
- 回归：新增 BUG-771 it（修前红 → 修后绿）。
