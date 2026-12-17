# Agent Note: 跨库任务在目标库的 workspace 里开会话——写根是会话 header.cwd

Status: implemented

## Problem

要审的代码在另一个仓库（下称 `<target-repo>`），会话却开在本仓（下称 `<session-repo>`）。读一切正常，写全部被拒，于是每一次落盘都要申请一次 `danger-full-access`。

这件事的真正代价不在审批噪音，而在**授权的爆炸半径**：为了改一份报告、写一条 note，把写权限从「这个仓库」扩大到「整台机器」。而更常发生的是相反的选择——不申请，改成把分析结果复制到会话自己的 workspace 里，交付物留在库外，人工再搬一次。两条路都错，但错法不同：一条用过多权限换方便，一条用人工搬运换安全。

第一反应几乎总是「是不是工具挂得不够」。这个方向救不了，理由见下。

## Decision

**写根是会话创建时固定的 `header.cwd`，不是进程 cwd，不是工具参数，也不随子 agent 改变。**

- `dsh-sandbox-policy` 的 `resolve()` 以 `session?.header.cwd ?? workspaceRoot` 作为 `workspace-write` 根；没有会话时才回落到部署配置的根。
- `dsh-api-session-controller` 对 `header.cwd !== request.cwd` 直接抛 `ApiSessionCwdConflict` —— 会话内改不了。
- 落盘目录按 cwd 编码：`~/.dsh/sessions/--Users-<user>-<repo>--/`，会话属于哪个 workspace 一目了然。

因此：**跨库任务必须在目标库对应的 workspace 下开会话。** 目标库应当已经是注册 workspace（`~/.dsh/storages/workspace.json` 的 `tables.workspaces` 里有 `path` 与 `sessionIds`）；没有就先登记，再开会话。

这条写根事实是产品契约 P0「静默运行（零自找授权）」的技术底座：产品原则、例外边界与机械守卫见 [静默运行铁律](../feature/2026-12-17-quiet-runtime-no-self-inflicted-approval.md)。

判断顺序是「先确认会话根，再决定怎么干」——不是「先干，被拒了再想办法」。后者一定在落盘那一刻才发现，返工最贵。

## Alternatives considered

**申请 `danger-full-access`** —— 否决。它把「写这个仓库」和「写整台机器」绑成一个开关。为一条 note 或一个补丁交出全盘写权，是把工具的默认值当成可谈判的；而它每次都只解决这一次，不改变下一次的开局。

**多挂 DSH 原生工具** —— 否决。枚举过全部可调用工具：具写能力的只有 `write`、`edit`、`bash`、`plugin_manager`，四者走同一个 filesystem backend、同一套策略，参数里没有任何用于覆盖根的入口。**工具数量不改变写根**，这不是工具不够的问题。

**在工作区内建软链接指过去** —— 否决。`bash` 与原生 `write` 都会先把真实路径解出来再判，链接被穿透，仍然拒。

**开子 agent 并把 `cwd` 指到目标库** —— 否决。子 agent 继承会话写根：它的 `pwd` 是对的，写入照样被拒。子 agent 能换的是上下文，不是根。

**改 `~/.dsh` 里的 profile 放宽策略** —— 否决。`~/.dsh` 本身就在写根之外；且放宽全局策略等价于把 danger-full-access 设成默认值，把一次授权变成永久姿态。

## Consequences

跨库审查从「一次会话办完」变成「在目标库开一次会话」。代价是一次重开会话；收益是这条路不产生任何升级审批，也不会留下一个比任务需要更大的写权。

在不能重开会话的场合，仍然有一条可用但**不该成为常态**的绕行：全部读操作照做，分析与修复在库外工作副本里完成，产出可 `patch -p1` 应用的补丁，交由目标库会话落地。它是绕行，不是修法——它把「写」这一步推给了别人，而推给别人的那一步正是最容易丢信息的一步。

一个副作用值得记住：任何「读在 A、写在 B」的任务，都会**在落盘那一刻**才暴露根不一致。所以越早确认会话根，返工越少；等到写完十页报告才发现，损失是整轮。

## Testing

只读验证，全部实跑，未修改任何被审库文件：

- `bash` 直写目标库 → `Operation not permitted`；经工作区软链接写 → 同样拒绝。
- 原生 `write` 经软链接写 → `[sandbox: file access denied under workspace-write mode]`。
- 子 agent（`cwd` = 目标库）→ `pwd` 正确，写入仍被拒，错误同一句。
- 全部可调用工具枚举 → 仅上列四个写能力工具，无根覆盖入口。
- `~/.dsh` 写探针 → `Operation not permitted`，故 profile 侧无法自助。
- 结论可在已发布的 `dsh-sandbox-policy` 与 `dsh-api-session-controller` 实现里逐行复核。

没有门禁覆盖这条规则：它约束的是「任务在哪开会话」，机械检查看不见。判据只能落在这一篇。
