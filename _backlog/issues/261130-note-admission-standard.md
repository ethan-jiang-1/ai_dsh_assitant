---
status: 待落地
opened: 2026-11-30
---

# 把 note 的准入门槛换回上游原文：RFC 是定义，不是门槛

> 立卡：2026-11-30 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：否

**问题与期望结果：** 用户提出「note 过线的铁律就是它能不能成为一个 RFC」，并要求「DSH 的标准是什么，我们就写什么」。核对 `vendor/dsh` 后，结论是：**RFC 是上游对「这是什么」的定义，不是「该不该写」的门槛**；而本仓的准入节把上游原文与一套自创判据混在了一起。期望：准入节回到上游原文的骨架与句子，删掉没有出处的那套，使「什么进 note」只剩一套可查的判据。

## 判定

| 命题 | 上游原文 | 判定 |
|---|---|---|
| note 的身份是 RFC | `vendor/dsh/.agents/notes/AGENTS.md:3`：**"Agent Notes are effectively RFCs written by agents: durable proposals and decision records that preserve rationale, alternatives, consequences, and required verification."** | **对**。注意 `effectively`（"实际上"是让步语气）与四个内容；RFC 是容器名 |
| 「能不能成为 RFC」是过线铁律 | 上游没有这句话。准入写在 `vendor/dsh/.agents/notes/README.md` § When to write one：**"Add or update an Agent Note in the same PR only for lasting decision rationale that code, tests, and existing documentation do not explain."** | **不对**。这是一条**自证条件**——任何东西都能写成 RFC 的样子，包括不该记的局部 UI 改动；上游的门槛是**他证条件**，判据指向仓库的另外三样东西（代码、测试、现有文档能不能解释） |

一句话：**RFC 回答「它是哪种文档」，"三样东西解释不了"回答「要不要写」。** 两者都在上游，但位置不同；把前者说成后者，规则会滑向「写不出内容也要凑一个大纲」。

## 当前情况

`notes/README.md` 的「何时写一条 note」现在是两套东西叠在一起：

- **忠实的部分**：一句准入（代码、测试、现行文档解释不了的持久理由）、`proposed/` 与 `implemented/` 的分流、就地更新不重复、机械与局部改动豁免、不得编辑成另一个决定、合并与删除规则。
- **自创的部分**：**「留存四判据」**（走回死路 / 编造动机 / 说不清的约束 / 翻 git 历史）与一句「判断口诀」。四判据在 `vendor/dsh`、`_digested/`、`_faq_on_digested/` 三份语料里 grep 零命中；它来自本仓采纳上游之前的旧 `notes/`（采纳 note 的 Problem 第 7 行自己写着「一份『留存四判据』，此外全靠自觉」）。采纳 note 同时声明「整体照搬上游……不为本仓发明变体」——两句话互相矛盾。

同一节里还留着一处定义偏差：`notes/AGENTS.md` 把定义译成「代理写的 RFC：持久的提案与决定记录，保存理由、备选、后果与验证义务」，四个内容齐了，但没落下 `effectively` 的让步语气，也没说清 `required verification` 在哪个小节里兑现（本仓的居所是 `## Testing`）。

## 方案与取舍

- **采：以上游 § When to write one 为骨架逐句重写该节。** 四段顺序照上游：① 一句准入 + `proposed/`/`implemented/` 分流 + 选 class；② 就地更新即满足、豁免范围、不得改成另一个决定；③ 完全取代时的合并规则；④ feature 被删除时的负向证明。
- **采：四判据退场。** 它的四条其实是「未来会犯的错」的举例，已被上游那一句覆盖；留着它就是让两套判据并存，而更具体、更无出处的那套必然被优先读。**不保留、不改写成"读法"**——保留即复活。
- **采：本地的 `_backlog` 路由单独成表并标明是本地层。** `_backlog` 是本仓独有的层，上游没有对应的东西；这一层必须留，但它是「写到哪儿」而非「要不要写」，不能混进准入门槛。
- **采：`notes/AGENTS.md` 的定义句向原文靠拢**（保留 `effectively` 的让步语气，点名 `## Testing` 是 `required verification` 的居所）。
- **否：把「能不能成为 RFC」写成门槛。** 自证条件拦不住任何人；上游也从未这么写。
- **否：新增「强制小节非空」门禁。** 上游的格式门禁只查标题存在，质量靠评审；加一条上游没有的机械面，等于在「照写标准」之外自创执行层——与本卡的目的相反。
- **缓：下游 FAQ 的两条自检**（「半年后维护者会不会踩坑」「会不会刚合入就该归档」）确有价值，但它是 `_faq_on_digested` 的解读，不是标准；若要引用，必须写明来源与「非标准」身份。

## 验收标准

| # | 标准 | 证据 |
|---|---|---|
| AC-1 | 准入节与上游逐句可对：同一骨架、同一顺序、同一豁免范围；本地只多出标明为本地层的 `_backlog` 路由表 | 逐句对照表（左：上游原文；右：本仓译文），每段一对一 |
| AC-2 | 「留存四判据」与口诀不再出现在准入判据里 | 全仓 grep 四判据的关键词零命中（历史归档与卡除外） |
| AC-3 | RFC 定义句与原文一致，四个内容齐全，`required verification` 有明确居所 | `notes/AGENTS.md` 定义句 + `## Testing` 的定位说明 |
| AC-4 | 三处同口径：`notes/README.md` · `notes/AGENTS.md` · `agent-note-judgment` §1 | 三处对照，无第二套判据 |
| AC-5 | 采纳 note 不再自称「整体照搬」而无保留 | 采纳 note 就地补一句本节的偏差与本次修订 |
| AC-6 | 机械地板绿，且不新增门禁 | `node checks/verify/run.mjs --fast` 16/16；`git diff --stat checks/` 为空 |

## 下一步

用户点名后执行。第一步是**只读对照表**（S1）：把上游 § When to write one 的四段与我们的五段并排，标出「原文有 / 我们加 / 我们删」三档；对照表贴在本卡，不新建文件。看过表再动文字，避免改出第三套。
