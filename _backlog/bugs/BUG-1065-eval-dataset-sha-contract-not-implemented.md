---
status: 排查中
severity: P2
opened: 2026-12-25
source: gate
classes: [M8, M1]
---

# BUG-1065：`docs/testing.md` 的 L4 契约要求 `eval_dataset_sha` 三重钉，但 `suite.yaml` 与 `checks/eval` 完全没有数据集哈希

> 严重级别：P2（「防尺子自身撒谎」的契约项未实现：`checks/eval/cases/*.yaml` 的题面/断言可被任意修改，`pins` 仍是「新鲜」）｜发现：2026-12-25（Round-8 对抗审计 · r8-toolchain-probes）｜状态：排查中

## 抓法
grep 契约字段是否在任何实现出现；列 `suite.yaml` pins；在 `checks/eval` 搜哈希。

## 现象与现场证据
```
$ git grep -n "eval_dataset_sha" -- ':!vendor'
docs/testing.md:38: ... 三重钉死 model_snapshot_id + harness_git_sha + eval_dataset_sha ...

$ cat checks/eval/suite.yaml | head -8
version: 1
cache: false
pins:
  code_sha: 5ccaf320...
  prompt_sha: 5ccaf320...
  model_id: deepseek-flash

$ grep -rn "createHash\|sha256" checks/eval   # (无输出)
```

## 根因（读码确认）
`docs/testing.md:38` 的三重钉契约在 `checks/eval/suite.yaml:3-6` 只有 `code_sha`/`prompt_sha`/`model_id`；`checks/eval` 全目录无 `createHash`/`sha256`。S6 的 pin staleness 只盯 `prompt_sha`（且只 watch 5 条路径，见 BUG-1063）；`auditEvalCases` 只做结构预检，不做内容摘要；契约里的 dataset 钉从未落地。

## 复现
上表 grep；或改任一 `checks/eval/cases/*.yaml` 的断言再跑 `--audit-only`——没有任何 pin 会过期（`prompt_sha` 也不 watch `checks/eval/`）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `suite.yaml` 增 `pins.dataset_sha`，由运行期代码对 `cases/*.yaml` + `suite.yaml` 排序后做 sha256，与 pin 比较；过期就 fail（可 `--allow-stale-pins`）。代价：小-中。
- 方案 B：若决定不做 dataset 钉，就把 `docs/testing.md:38` 的三重钉改成实际存在的三项（`code_sha`/`prompt_sha`/`model_id`），并记录决策。代价：一行，但削弱契约。
