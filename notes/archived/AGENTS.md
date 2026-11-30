# AGENTS.md —— 冻结的 Agent Notes 归档

`notes/archived/{class}/` 下的文件是**冻结的历史快照**，不是现行权威。封存后绝不编辑、重排、翻译、修链、删除或移动；新决定与新事实用活跃 note 或现行文档承载。

## 归档一次只能做这些

1. `git mv notes/implemented/{class}/<name>.md notes/archived/{class}/<name>.md`——归档路径是 `archived/{class}/`，**永远没有** `archived/implemented/`。
2. 正文不做任何编辑。只在 `Status: implemented` 的**下一行**插入 `Archived: YYYY-MM-DD`（归档日期，不是首次提出日期）。
3. 修好活跃叙述里的入链：重定向到现行权威，或仅在有意引用历史快照时才指向归档路径，或删除。**绝不检查或修复归档 note 的出链**。
4. 跑 `pnpm verify-notes-archive --write`：它先证明每一道既有封条仍然匹配，再只追加新文件的哈希。随后跑 `pnpm verify`（门禁 16 用只读路径复核）。

## 门禁拒绝什么

`checks/gates/notes.mjs` 与 `seal-notes-archive.mjs` 拒绝：改动或缺失的已封存文件、集合外的类目目录、缺少或不合法 `Archived:` 元数据、未封存的新文件、以及被改写的封条清单。`notes/archived/manifest.json` 是**只追加**的：任何既有条目变一次，就是一次伪造。

## 封存之后

封存之后永不编辑、移动、翻译、重排或删除一个归档文件。归档 note 仍是合法的入链目标，但只是历史快照，不是现行行为的权威——**它的内容即使过时也不修**：取代它的新 note 才是修复。

归档的判定（该不该归档、删还是冻结）见 [`agent-note-judgment`](../../.agents/skills/agent-note-judgment/SKILL.md) 与 [`../README.md`](../README.md) § 归档与删除。
