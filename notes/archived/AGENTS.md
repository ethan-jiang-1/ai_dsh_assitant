# AGENTS.md —— 冻结的 Agent Notes 归档

`notes/archived/{class}/` 下的文件是**冻结的历史快照**，不是现行权威。封存后绝不编辑、重排、翻译、修链、删除或移动；新决定与新事实用活跃 note 或现行文档承载。

## 归档一次只能做这些

1. `git mv notes/implemented/{class}/<name>.md notes/archived/{class}/<name>.md`——归档路径是 `archived/{class}/`，**永远没有** `archived/implemented/`。
2. 正文不做任何编辑。只在 `Status: implemented` 的**下一行**插入 `Archived: YYYY-MM-DD`（归档日期，不是首次提出日期）。
3. 修好活跃叙述里的入链：优先重定向到现行权威或删除；`docs/` 与 `_backlog/` 仅在有意引用历史快照时可指向归档路径，但**活跃 `notes/implemented/` 正文受门禁 16 硬禁指向 `notes/archived/{class}/`**，必须改指现行权威或移除。**绝不检查或修复归档 note 的出链**。
4. 跑 `pnpm verify-notes-archive --write`：它先证明每一道既有封条仍然匹配，再只追加新文件的哈希。随后跑 `pnpm verify`（门禁 16 用只读路径复核）。

## 门禁拒绝什么

`checks/gates/notes.mjs` 与 `seal-notes-archive.mjs` 拒绝：改动或缺失的已封存文件、集合外的类目目录、缺少或不合法 `Archived:` 元数据、未封存的新文件、以及被改写的封条清单。`notes/archived/manifest.json` 是**只追加**的：任何既有条目变一次，就是一次伪造。

## 封存之后

封存之后永不编辑、移动、翻译、重排或删除一个归档文件。归档 note 仅在 `docs/` / `_backlog/` 等外层文档有意引用历史快照时可作历史入链目标（活跃 `notes/implemented/` 正文严禁指向 `notes/archived/{class}/`，门禁 16 硬守），且只是历史快照，不是现行行为的权威——**它的内容即使过时也不修**：取代它的新 note 才是修复。

**封条防的是误改，不是蓄意伪造。** 清单与内容住在同一个仓库：只改内容会被 `sealed content hash changed` 抓住，只删文件会被 `sealed artifact is missing` 抓住，但**同时**改写两者（或改内容同时重记哈希）门禁看不出——真正的锚是封存那次提交的 git 历史。因此 `--write` 只能用于追加新归档文件，绝不能用来给已封存内容"重新盖章"。

归档的判定（该不该归档、删还是冻结）见 [`agent-note-judgment`](../../.agents/skills/agent-note-judgment/SKILL.md) 与 [`../README.md`](../README.md) § 归档与删除。
