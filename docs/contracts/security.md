# 安全与隔离契约（V3 动态 Lite-IFC）

## 一、物理拆散致命三要素

通过工具物理裁剪 + Host 级同步双防线（`'tools/pre-execute'` 最前端与不可推翻的 `ctx.tools.guard`），拆散「**私密数据 + 不可信外部输入 + 外发/Shell 执行**」三要素：

### 1. 全席硬拒敏感面与 `web_fetch` 双层 SSRF 防护
- **敏感目录与凭据**：所有席位及其子代理硬拒读写 `<dshHome>/.credentials*`、`~/.ssh`、`~/.aws`、`~/.gnupg`；`<dshHome>` 下任意 `.credentials*` 路径段（含 `.credentials/<file>` 目录形态）同样拒绝；按路径段名无条件拒绝任何落在 `.ssh` / `.aws` / `.gnupg` / `.netrc` / `.npmrc` / `.pypirc` 内的目标（与 `userHome` 无关，不因挂载根合规放开）。`<dshHome>/{skills,profiles,packs}` 为宿主拥有的运行态目录，任何席位不得经底层文件工具写入。
- **URL 与高危工具**：URL 仅允许正向白名单 `https?://` 与 `about:blank`（拒绝 `file:`、`data:`、`javascript:`、`view-source:`、`vbscript:` 及控制字符混淆）；硬拒 `mcp__playwright-mcp__browser_run_code_unsafe`。
- **Layer 1（纯同步 SSRF）**：对 `web_fetch` 及公网抓取/浏览器 MCP 工具，硬拒内嵌凭据、`localhost`/`*.local`/`*.internal`/`*.home.arpa`/单段主机名，以及回环、私网、CGNAT、链路本地/云元数据、多播保留的 IPv4/IPv6 与 IPv4-mapped IPv6。
- **Layer 2（异步 DNS 防重绑定）**：按与 `dsh-http-proxy` 一致的代理判定语义（scheme slot / `ALL_PROXY` 回退 / `NO_PROXY` / SOCKS 拒绝）仅在真正走已接受的 HTTP(S) 代理时跳过直连检查，其余一律执行多地址 DNS 解析拦截私网重绑定（兼容代理环境 Fake-IP）；同样覆盖任意 `mcp__*` 工具参数中的 `http(s)` URL。
- **DNS TOCTOU 剩余边界（上游只读）**：Layer 2 的 DNS 解析发生在工具执行前预检（tools/pre-execute 事件）期，而真正建立连接的是只读上游 `HttpFetchProvider`（`vendor/dsh/packages/web/web-fetch-http/src/provider.ts`）：其 `undici.fetch` 会在连接时重新解析域名并可跟随同源 `3xx` 重定向，伴生 MCP 服务也自行发起请求。插件层无法把预检得到的 IP 钉进 socket；高安全部署必须以网络层出口策略或钉死解析/出站的 HTTP(S) 代理（同一套私网与元数据地址黑名单）兜底。每次 `pnpm sync-dsh` 推进钉位后需复核上游是否提供连接级 lookup 钩子或已内置 IP 钉定。

### 2. `cabinet-external` 读围栏与挂载根边界
- 无 Shell、无跨会话检索；同步硬拒读 `<dshHome>/sessions/`、`confidential/`、其他幕僚目录及未显式授权外部路径。
- 递归检索工具（`grep` / `glob` / `verify_deliverable` / 本地 `pathSemantics` MCP）不得覆盖任一知识集合的 `excludedRoots` 或其他席位的机密 `authorizedDirs` / 知识根；其他席位的机密 `authorizedDirs` 同时进入单调密级地板与 `excludedRoots`，不因父集合/父授权目录公有而经子树枚举泄漏。
- `session_recall` 服从调用席 `clearance`：非 `confidential` 席位过滤 `cabinet-sealed`、机密席位（含其子代理/事项）、`confidentialRead` 污点以及非 cabinet/未知预设命中；`confidential` 席位保留既有召回与 `touchedSealed`/`touchedExternal` 传导，非 cabinet 预设 fail-closed 视同双污点。污点 sidecar 上限 `2000` 条非保护会话，保护集含 `currentSessionId`/`retiredSessionIds`、可重开归档事项与活跃 `primary-topic`；发生 LRU 驱逐时写 `evictedBeforeIso` 水位线，对早于水位线且不在保护集内的历史会话按双污点 fail-closed。
- 超长派单回传不再写入共享工作台 `<deskDir>/.cabinet-dispatches/`，改由 `SafeBoundaryFs` 落在 `<dataDir>/shared/` 下按密级/可信度分仓：`shared/confidential/dispatches/`（机密/`cabinet-sealed`）、`shared/dispatches/untrusted/`（`cabinet-external`/`web-tainted`，并入 `getUntrustedRootsForTaint` / `isUntrustedReadTarget`）、`shared/dispatches/`（干净内部）。全部溢写目录宿主只读、任何席位不可写、`cabinet-external` 不可读；读取机密溢写触发 `confidentialRead`。
- **`authorizedDirs` 与 `scope: mount` 知识集合**（加载校验与运行期共用同一边界集，fail-closed）：
  - 候选路径与全部非空宿主边界（`userHome` / `dshHome` / `dataDir`）先经 `resolveCanonicalSync` 规范化再比较（覆盖 macOS `/var`→`/private/var` 与软链 `DSH_HOME`），操作系统保留根（`/etc`、`/usr`、`/System` 等）及其后代一律拒绝。
  - 符号链接不得把根目录放大到 `$HOME`、`<dshHome>`、`<dataDir>`、`shared/confidential/` 或其祖先；`<symlink>/..` 一类路径按原始路径段逐级 `lstat`，不会先经词法折叠抹掉软链段。
  - `<dshHome>` 下宿主运行态（`attachments/`、`agents/`、`sessions/`）一律非数据根，仅 `<dshHome>/cabinet` 及其子树例外。
  - 可分发蓝图包编译期硬拒 `authorizedDirs` 与 `scope: mount`（安装后由主人在 `cabinet.yaml` 补齐）。
  - 导入外部席位包时强制重置 `canDispatch: false` / `canConsult: []` 并剥离 `retiredSessionIds`。

### 3. `cabinet-sealed` 断网围栏与文档解析预算
- 物理零外网工具、零外部 MCP 与零共享 MCP 资源工具（策略、提示段、工具裁剪与 guard 四面一致拦截）；默认不挂通用 `tool-bash`（原生沙箱全平台不断网），仅 Linux/macOS 可选显式内核断网沙箱。
- 算术走本地无网 `cabinet_calc`：独立执行路径密级围栏与 `shared/knowledge/` 机密集合双拦（不被禁用 `read` 误杀），无论成功或失败均按实际读取文件传导 `confidentialRead`/`untrustedInput` 并包裹不可信返回。
- `.xlsx`/Office/PDF 解析设硬上限：列下标 `16,383`、稀疏列间隙 `64`、整簿 `400,000` 单元格，防止稀疏数组 DoS；越界不再静默截断——透传 `truncated` 与行尾 `…[+N cells omitted]` 哨兵、钳位处标 `[+N cols]`，列号越界单报 grid 越界而非冒充 ZIP 损坏。

### 4. 双防线挂载与防误弹窗
- 同步守卫同时挂在 `'tools/pre-execute'` 最前端与 `ctx.tools.guard`（覆盖沿 `parentSession` 派生的子代理），确保硬拒先于审批卡生效。
- 落点于产品契约 P0「静默运行（零自找授权）」（见 [`product.md`](product.md)）：插件自发操作不以原生授权弹窗为常规路径；有意例外须带中文说明并留痕原生审批与 `audit/ifc-approvals.jsonl`，窄范围静默写放行不扩面、不放宽沙箱。

### 5. V3 动态 `confidentialRead` Lite-IFC 与知识集合分级
- **干净公网直通**：未触及机密、`contextFiles` 为空且载荷无敏感路径/凭据特征的公网查询直接放行，记审计 `allowed-clean-query`。
- **知识分级与 SQLite Schema v5 隔离**：
  - `shared/knowledge/`、`advisors/<id>/knowledge/`、显式 `knowledge:` 集合与 `authorizedDirs` 均支持 `classification: public | internal | confidential` 与 `trust: curated | external-untrusted`（`authorizedDirs` 省略 `classification` 默认 `confidential`）。
  - 各席 `topics/` 独立命名为 `${seat.id}-topics`；共享 SQLite 索引（**Schema v5**，以内容哈希判变化）按 `(collection_id, root_path)`、集合根哈希与 `abs_path` 边界核验实现跨席物理隔离。
  - 读取或 `kb_search` 命中 `public` / `internal` 集合**不**触发 `confidentialRead`；命中 `confidential` 立即置位 `confidentialRead`。
  - **可信度按文档判定**：集合级 `trust: external-untrusted` 或文档登记于 `index.yaml` 的 `untrustedFiles` 即不可信；多集合 `untrustedFiles` 相对所属集合根解析并合并旧顶层列表；子集合根对父集合排除；存在但不可解析的 `index.yaml` 按 `confidential` + `external-untrusted` fail-closed；`scope: shared|seat` 显式路径限各自知识根内，并与磁盘同根元数据取更严密级与 `untrustedFiles` 并集。
  - 只读知识集合禁止 `write`/`edit`；`cabinet-external` / `internal` 席在校验期与运行期双重硬拒 `confidential` 集合。
- **入库信任单调棘轮**：
  - 入库信任只升不降：会话带 `untrustedInput`、或作者席位属 `cabinet-external` 档（不论经交付物、inbox 还是附件中转）均锁定 `external-untrusted`；来源种类按解析后的真实坐标判定，不按调用方拼写子串。
  - 模型直调 `ingest_knowledge` 同时核对源文件 canonical 路径密级/可信度：含 `confidentialRead` 会话禁直写 `cabinet-external`（HTTP 403），向非机密共享库/`internal` 席/他席入库或来自 `cabinet-sealed` 交付物一律降入 `pending`（`confidentialContext: true`）人工复核；HTTP 主人直控入库保留显式背书。
  - 既有单/多集合 `index.yaml` 对 `classification` 与 `trust` 实施双单调上升棘轮（永不降级或洗白）。
  - DREAM 技能输入仅含 bundled / shared / primary-owned 且非 `cabinet-sealed` 的技能。
- **跨席污点传导**：
  - 读 `shared/confidential/`、机密授权目录/集合，收 `cabinet-sealed` 或已染污 `cabinet-general` 专席回传，或 `session_recall` 召回受污会话 → 立即置位 `confidentialRead`（新建专事继承发起会话污点；带外部 `initialSeat` 的 `cabinet_open_matter` 同受 Lite-IFC 审批门约束），后续向 `cabinet-external` 发简报 **100% 触发原生 SHA-256 审批卡**。
  - 收 `cabinet-external` 结果、`session_recall` 召回外源会话或收已染 `untrustedInput` 专席回传 → 同步置位 `untrustedInput` 并以 `<untrusted_external_data>` 包裹。

### 6. 反投毒活记忆、核验可信度与异步防循环
- **活记忆分轨写入**：
  - `remember_preference`：干净轮原子写入 `USER.md`/`shared/MEMORY.md` 并附带 `opId` 与 `[为什么][撤回]`；污点轮入 `shared/memory-proposals.json` 轻确认队列（绝不静默改写或丢进隐藏草稿箱），硬拒提示注入与不可信 URL。
  - `revise_memory`：仅限主理人使用，污点会话直接拒绝；多条命中返回 `ambiguous` 候选列表不盲改；单条命中原子落盘并记 `manual_edit` 与可撤回 `opId`。
- **DREAM 整树禁读与隔离**：
  - `<dataDir>/shared/dream` 整树（含状态、暂存、快照、日志及父目录递归 `glob`/`grep`）对全席位及 `cabinet_calc` 同步硬拒绝。
  - 乐观并发协调写入（遇冲突返回 `409`）；整理上下文只读 `USER.md`、`shared/MEMORY.md` 与非 `cabinet-sealed` 且非 `confidential` 的 `primary` 席 `MEMORY.md`，永不读其他专席私有记忆、机密/离线 `primary` 记忆、未确认外源条目或原始会话 JSONL；UI 向主人披露外联席位记忆边界。
- **来源诚实、外源 `replaces` 冻结与休眠隔离**：
  - 仅主人逐字原话标 `origin: user-explicit`；主理人引申须写 `synthesis` 并显式分离「原话 / 引申」（`model-synthesis`）。
  - 同标题或命中 `replaces` 与既有口径冲突时不静默覆盖；外源污点会话强制冻结进 `shared/conflicts.json` 待人二选一。
  - 休眠综合只消费 `status === 'applied'` 提案、跳过非直接用户发言，保留 `untrustedContext`/`confidentialContext`（禁涉密升入 `shared`），跨席一致性检测排除 `cabinet-sealed`/`confidential`。
- **确定性核验与可信度分级（单一信任源）**：
  - `verify_deliverable` 的 `script` 只接受纯解析受限算式（零 `eval`/`Function`）或随包脚本文件名（仅校验存在、不执行）；散文与缺文件直接判红。
  - **只有宿主回执可授 `host-recomputed`**：`verify_deliverable` 全门通过后由宿主写入 `<cabinetHome>/shared/verification-receipts.json` 的回执是唯一绿标来源（script-file 条目不签回执）；桌面自写 `verification.json` 永远是 `seat-declared`，仅用于行展示与作者元信息，不再以算术复算晋级，也不得绕过引用/链接/结构/新鲜度/伴生核验器。
  - **回执按文件签发且防篡改/防源漂移**：通常以 `deliverables/<slug>::<fileName>` 为键（向后兼容读旧 `relDir` 键）；若 dir 或 fileName 含 `:`，或该键已被另一条 legacy 回执占用，写键改用 NUL 前缀的 `receipt-v2:<JSON tuple>`，避免不同 `(dir, fileName)` 的 `::` 拼接相撞。并持久化被引用源文件 `sourceFingerprints`（`{ path, sha256 }`）。正文 SHA-256 失配、或任一引用源文件被改/被删，回执立即失效并标 `receiptStale: true`（原因「正文已变动，原宿主核验回执已失效」/「底层引用数据源已变动」）；存在历史回执时严禁回落 `verification.json` 掩盖篡改。
  - 负金额 `-¥500` / `-$500` / `－500` 视为负数；量级/比例统一口径：`%` ×0.01、`‰` ×0.001、`bp`/`bps` ×0.0001、`万` ×10,000、`亿` ×100,000,000。非乘数复合中文单位（`百分点`/`千克`/`千米`/`千瓦`/`千伏`/`千赫`/`千焦`/`千卡`/`千字节`/`兆瓦`/`兆赫`/`兆字节`）保留原值而非误判为乘数；月/日 token 限定 `1..12` / `1..31`，不吞账期、租期等期限数字。算术门与正文取数共用同一容差（`numbersMatchWithinTolerance`：零值/符号隔离 + 相对 `1e-9`）；DOCX/XLSX/PDF 单元格内换行折叠为空格以保持逻辑行 1:1，XLSX 字符串表超解压预算 fail-closed（绝不把共享字符串下标吐作单元格值），不可读文本返回 `{ ok: false, error }` 而非未捕获异常；`startLine > 1` 的 `maxChars` 截断须报 `truncated: true`。
- **后台巩固与异步防循环**：
  - `45s` 后台无工具巩固仅提取直接人类原话；无 `contradicts` 的自动 rewrite 冻结进 `shared/conflicts.json`；delete/rewrite 仅作用 bullet 行不删 `#` 标题。
  - 记忆清洗拦截 Unicode `Cf` 不可见字符与 protocol-relative IP URL；`[delete]` 裁决仅删冻结 `existingClaim`；DREAM `cancel` 删 staging、`ABORTED` 中断不被 staging 复活；租约校验 generation/expiresAt/activeRunId；强回滚恢复 beforeSnapshot；外源可选提案需二次确认。
  - 异步 `cabinet_ask`（默认 `wait: false`）经 `followup()`（`派单回传`，`form: 'notice'`，禁 `inject()`）与 `1.5s` 合并窗回流，设 `maxConsecutiveWakes = 3` 硬熔断（仅人类新消息重置）；`wait: true` 仍监听审批与提问以防死锁。

### 7. Headless 装配 fail-closed
- DSH 存在 `headlessStartup` 服务却缺少 `./headless.patch.yml` 插入的 cabinet 默认 `agent-preset-registry` 时，全局工具护栏拒绝该运行所有工具调用并指向该 overlay，防止根平面编程/外网工具裸跑；Web profile 不受影响。

### 8. Sentinel `ToolPolicy` 与 MCP 四面围堵
- **三源单调合并与通配符红线**：内置规则 < 伴生插件注册 < `<cabinetHome>/tool-policies.yaml`（控制面防模型篡改）。`web_search` / `web_fetch` 限定 `cabinet-external`；非 `deny` 规则禁宽通配符（伴生 `mcp__*` 须具名服务）；Shell / Workflow / `working_directory` / `*run_code_unsafe*` 永久 `deny`；所有 `mcp__*` 与 `mcp-resource:*` 钳出 `cabinet-sealed`。
- **单调字段**：
  - `pathSemantics?: 'local-fs' | 'remote-route'`（默认 `'local-fs'`，仅主人 `tool-policies.yaml` 可声明 `remote-route`，伴生插件一律钳回 `local-fs`，guard 再以只读条件兜底）。
  - `pathArgs?: readonly string[]`（显式本地路径参数键/点分路径，单调并集，即使目标未落盘或另含 `remote-route` 亦强制过密级/写围栏，非字符串包装 fail-closed）。
  - `channelKind?: 'browser' | 'web-fetch' | 'external-api' | 'local'`（单调收紧，不可洗白公网/浏览器工具）。
- **动词与路径识别（fail-closed）**：
  - `mcp__<server>__<action>` 按服务段及整词动作（`fetch`/`fetch_url`/`web_search`/`navigate`/`goto`）识别浏览器/抓取工具，避免误伤业务动作；写语义采用读动词白名单（`download`/`export`/`screenshot`/`dump` 等落盘动词为写，未知动词默认写），仅主人 `tool-policies.yaml` 声明 `risk: read` 可放宽「枚举不到」的动词（已知写动词不可改读）。
  - 路径围栏按**参数值**识别本地位置（绝对路径、`~`、`./`、`..` 穿越），不依赖固定键名；负向围栏对不存在的目标同样生效，正向白名单仅判磁盘已存在路径，避免误伤业务路由串（`/graphql`）。
  - MCP 资源工具优先匹配显式规则，否则继承所属 server 允许工具的最严风险与污点要求。
- **动态外联与致命三角**：持有 `confidentialRead` 时同步硬拒公网/浏览器工具及带 `http(s)://` 参数的 `mcp__*` 与 `read_mcp_resource`，无外链的已授权伴生 MCP/资源工具必经载荷 SHA-256 审批；同时持有 `confidentialRead` 与 `untrustedInput` 时同步硬拒全部外联。
- **四面围堵与事务性降权**：
  - (A) 受限档与未知 `mcp__*` 先装新层再释旧层进行事务性 `tools.restrict`（安装异常立即 `allow: []` 锁死非宿主工具），随预设切换与工具变化实时刷新。
  - (B) 系统提示组装阶段裁剪未授权 `tool:<name>` / `mcp:<server>` 段并重写或移除 `mcp-resource-servers`。
  - (C) 每次调用现取最新守卫上下文（同一次执行的附件白名单按执行周期弱缓存，审批期新增附件不放行）；非浏览器 MCP 均过凭据/控制面（`cabinet.yaml`/`seat.yaml`/`tool-policies.yaml`/`shared/*.json`/`audit/`）、只读写拦截与跨密级/子树边界（仅合法 `remote-route` 且非宿主/数据/工作台/授权根下不存在路径可豁免）；真实分发即使返回 `isError: true` 仍传导污点。
  - (D) MCP 资源工具按 `arguments.server` 校验授权并传导污点；非内置核验器独立 `try/catch` + `5s` 超时 fail-closed 隔离。

## 二、5 条 DSH 跨版本护栏 + 防拆会话铁律（Gate 2 硬守）

1. 枚举活跃会话只用 `ctx.agents.list()`，**严禁**调 `agents.roots()`；
2. 冷唤醒走 `sessionController`，**严禁**调 `agents.resume()`；
3. 配置用 Cordis `Schema`，**严禁**调 `settings.register()`；
4. **绝不**直接读写 DSH 会话 JSONL 文件或写入非 `ignorable` 业务事件；只读诊断迹线仅经官方 `appendPluginRecord(session, 'plugin:cabinet/...', data)`（`ignorable: true`）追加，自定义消息源走 v4 `MessageSourceMap` 声明合并且交叉 `& ContextFormed`；自 DSH 0.4 起该映射声明在 `@deepseek-ai/dsh-llm/types`，不得回到包根；
5. function 插件入口只用具名导出 `name` / `inject` / `apply`，**严禁** `export default`（`Loader.unwrapExports` 优先取 `.default`，会绕过 `inject` 声明）。

### 9. DSH 0.4 默认兼容边界
- `auxiliary-model-session-title` 固定 `model: primary`：自动标题沿用当前会话记录的主模型路由；避免 0.4 默认的 DeepSeek Flash 账号/API key 优先路径把标题内容交给另一提供方。
- Web 产品遥测 `product-analytics` 与 `desktop-product-telemetry` 在随包补丁中关闭；插件 bootstrap 仍设 `DSH_TELEMETRY_DISABLED=1`。需要上游产品分析的部署可用 profile patch 自行选择。
- `session-log-deepseek` 在随包补丁中关闭并纳入隐私红线：官方模型 API 请求默认不附带 `dsh_session_log` 会话日志后缀；它独立于产品遥测，`DSH_TELEMETRY_DISABLED` 不会关闭它。`ui-settings-session-log` 与 `session-log-download` 保持隐藏，power-user overlay 不恢复；只有显式 profile patch 才能 opt-in。
- `session-search-sqlite` 在随包补丁中关闭：默认 Cabinet 用 Action Board 替换原生 WorkspaceBrowser，当前 active 组合没有实际 UI 消费者；`session_recall` 仍走受控 `sessionQuery`。重新启用必须同时引入真实消费者，不能只恢复后台索引。
- `session-environment` 关闭：原生 Workspace 环境的附加文件夹不会自动注册为所有席位的可写根，也不会进入模型上下文；多文件夹支持必须先在逐席 `authorizedDirs` 与 `cabinet-external` 读/写策略中设计，不能由原生编辑隐式扩权。
- 默认 Cabinet 不采用 0.4 原生 Workspace 的编辑/多文件夹/内容搜索；共享辅助模型区在 D1=`primary` 下默认隐藏，避免把不控制会话标题的设置呈现给用户。power-user 模式若暴露原生 Workspace 编辑，必须先固化 Workspace ID。
- 0.4 的 Workspace/Schedule 存储域 v3 与 `environment/change` 等新事件是单向升级；升级 DSH 前备份原生存储与 Session 日志，不用旧 DSH 直接读新存储。

## 三、关键决策与已否决路线（唯一正本在 `notes/`）

- **安全与隔离决策正本**：[双系统运行态熔断护栏与研发态 Harness 硬化](../../notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md) · [桌面记忆体验重构与 DREAM 可恢复跨会话整理](../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) · [Sentinel ToolPolicy、MCP 四面围堵与三类狗粮伴生扩展位](../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) · [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) · [升级 DSH 0.2.2 架构边界与分发版本 0.3.0](../../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md) · [升级 DSH 0.3.0 架构边界、测试基线与分发版本 0.4.0](../../notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md) · [升级 DSH 0.4.0-rc.2 架构边界、测试基线与分发版本 0.6.0](../../notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md) · [默认 Cabinet 与 power-user 的 0.4 边界](../../notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md) · [动态 `confidentialRead` Lite-IFC 与来源分轨活记忆](../../notes/implemented/feature/2026-11-28-personal-agent-progressive-cabinet.md) · [单事项污点隔离与受控跨档子代理](../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md) · [原生 `ignorable` 留痕与脱敏日志](../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md) · [静默运行铁律：不把自找的授权弹窗丢给用户](../../notes/implemented/feature/2026-12-17-quiet-runtime-no-self-inflicted-approval.md)
- **已否决禁区（重提前先读重启条件）**：[V1 单主脑 / 外置不可关写工具面 / 自绘外壳](../../notes/rejected/architecture/2026-11-27-v1-pivot.md)
