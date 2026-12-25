---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M8, M1]
---

# BUG-1065：`docs/testing.md` 的 L4 契约要求 `eval_dataset_sha` 三重钉，但 `suite.yaml` 与 `checks/eval` 完全没有数据集哈希

> 严重级别：P2（「防尺子自身撒谎」的契约项未实现：`checks/eval/cases/*.yaml` 的题面/断言可被任意修改，`pins` 仍是「新鲜」）｜发现：2026-12-25（Round-8 对抗审计 · r8-toolchain-probes）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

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

## 修好定义
- 值域：`pins.dataset_sha` 缺失/非 64 hex → config audit 报错；与 `checks/eval/cases/*.yaml` 排序后 sha256 不一致 → pin staleness 报错；一致 → 通过。`tests/checks/eval-harness.test.ts` 的「watches every model-visible surface and pins the eval dataset digest」覆盖。
- 表示：digest 为文件名+内容+分隔符的 sha256（`computeEvalDatasetSha`），与 `pins.dataset_sha` 精确比较。
- 时序：改任一 case 后未刷新 pin 即 stale（新增/删除/改内容都会改变 digest）。
- 相反证据：`docs/testing.md:38` 原就要求三重钉但实现无 dataset 哈希；`suite.yaml` 原只有 code/prompt/model 三 pin。新测试锁 dataset 缺失/不一致。
- 升维：没有内容摘要就没有新鲜度；只能由 run.ts 读文件算 digest 后与 pin 比较。
- L1重构：`evalDatasetShaProblems` + `computeEvalDatasetSha` 单一实现，config audit 校验字段格式、run.ts 校验值。
