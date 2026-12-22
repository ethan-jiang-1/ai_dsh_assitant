---
status: 已修
severity: P2
opened: 2026-12-22
source: contract
---

# BUG-849：会计括号内带单位字（`(500元)`）不被当作负数：负声明永远对不上，正声明反被证明

> 严重级别：P2（`(500元)` 仍按 +500 入账，负声明判不通过、正声明被判 host-recomputed）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s2-verify-trust.spec.ts + tests/host/round5-s2-verify-receipt-formatter.spec.ts 20/20 绿（修前 11 红），fresh-context 对抗复核 PASS（残余歧义已记录） ｜ 去向：none

## 抓法

Round-5 值域/表示差分：对 `documentPrintsNumber` 喂会计括号变体（`(500元)`、`(500万元)`、`(¥1,200元)`），与 BUG-801 已钉住的 `(500) 万元` 行为对照。

```
node --import tsx/esm runtime/tmp/scratch/round5/verify/probe-number-edges.ts
```

## 现象与现场证据

```
DIFF paren+元 -500: text="亏损 (500元)" value=-500 actual=false expected=true
DIFF paren+万元 -5000000: text="亏损 (500万元)" value=-5000000 actual=false expected=true
DIFF paren+元 500 (positive must not match): text="亏损 (500元)" value=500 actual=true expected=false
DIFF paren+currency+元 -1200: text="亏损 (¥1,200元)" value=-1200 actual=false expected=true
```

- 源码：`packages/dsh-smart-assistant/src/core/verify/verification-trust.ts:70-73` 的会计括号归一化只接受可选货币符号 + 数字 + `[万亿兆千百十]` 单位类，**不接受 `元/圆/块/人民币/美元` 等字**；`(500元)` 原样落回数字分支，被当作 +500。
- 既有不变量：`tests/core/round4-r4-verify-numbers.spec.ts:125` 断言 `documentPrintsNumber('亏损 (500) 万元', -5_000_000) === true`，`:135` 断言同文本对 +500 为 false（BUG-801「括号是负数，两个方向都成立」）。模块注释 `verification-trust.ts:70` 同句。

## 根因（读码确认）

括号归一化正则的括号内单位字符类只列了中文量级字，没有普通货币单位字。带「元」的括号数字既不变成 `-500`，也不被屏蔽为正数；扫描器把 `500` 当普通正数。

## 复现

1. `documentPrintsNumber('亏损 (500元)', -500)` → `false`（期望 `true`）；`documentPrintsNumber('亏损 (500元)', 500)` → `true`（期望 `false`）。
2. 写 `README.md` = `亏损 (500元)。`、`verification.json` 声明 `{label:'亏损', value:500, script:'500'}` → `parseDeliverableVerification` 给 `host-recomputed`。
3. 反过来如实声明 `-500` 的交付反而被降为 `seat-declared`。

## 修复方案（候选，未选定）

- 方案 A：把常见货币/单位字（`元|圆|块|人民币|美元|港元|欧元`）加进 `verification-trust.ts:72` 括号内的单位交替。代价：清单维护，未知字仍漏。
- 方案 B：对「可选货币 + 数字 + 可选单位词」的括号组统一归一化为 `-` 前缀并丢弃右括号。代价：要避免把 `(见 500 页)` 这类散文括号当负数。
- 方案 C：抽一个小 tokenizer 读括号内数字表达式（尾部单位按白名单），同一 tokenizer 可顺带修 BUG-848。代价：代码量更大。

## 修好定义

- 值域：括号内带 `元/圆/块/万元/人民币/美元/港元/欧元` 的数字按负数解析；`(500元)` 对 -500 为 true、对 +500 为 false；`(500万元)` → -5,000,000；`(¥1,200元)` → -1200。`it('BUG-849 值域: 括号内带单位仍按负数')`
- 表示：括号内单位（元/万元/人民币）与括号外单位（`(500) 万元`）同判。`it('BUG-849 表示: 括号内外单位写法同判')`
- 时序：`crossCheckDeclaredNumbers` 对负声明给 verified、对正声明给 mismatch。`it('BUG-849 时序: 括号带单位的负声明可被 host-recomputed 接受')`
- 相反证据：`tests/core/round4-r4-verify-numbers.spec.ts:125/135` 的 BUG-801 不变量保留并扩展，不改旧断言。
