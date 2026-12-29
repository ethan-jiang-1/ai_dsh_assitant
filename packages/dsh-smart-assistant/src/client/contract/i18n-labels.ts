/**
 * Single-source human-facing localization maps for dynamic runtime values
 * (bundled skills, memory scopes, DREAM triggers/errors, tool names, audit details, verify meta).
 *
 * Model-facing `presets/assistant/skills/*\/SKILL.md` stay pure English (Gate 16);
 * all Chinese display labels live here so `zh-CN` stays native and `en-US` stays CJK-free.
 */
import type { ProductLang } from './i18n'

interface LocalizedPair {
  readonly zh: string
  readonly en: string
}

const CJK_RE = /[\u4e00-\u9fff]/u
const ASCII_WORD_RE = /[A-Za-z]{2,}/u

const BUNDLED_SKILL_ZH: Readonly<Record<string, { readonly title: string; readonly description: string }>> = {
  'action-plan': {
    title: '行动方案拆解',
    description: '把已敲定的拆解转成可执行计划：每项写清负责人、时间、验收标准与止损线',
  },
  'decision-routing': {
    title: '决策分诊与升级',
    description: '判断议题归哪条专业线、哪些可自行拍板、哪些须升级请你定夺',
  },
  'finance-compliance': {
    title: '财务合规筛查',
    description: '涉及付款、开票、报销与入账依据时，核查职责分离、留痕与 AI 数值红线',
  },
  'first-conversation': {
    title: '首次开场引导',
    description: '新幕僚台空档且只有打招呼时，一问定方向，不做连环盘问',
  },
  'management-breakdown': {
    title: '复杂议题拆解',
    description: '将杂乱业务问题拆成观察事实、待证假设、各视角判据与行动项',
  },
  'market-sizing': {
    title: '市场与商机评估',
    description: '用显式假设与双路测算评估市场体量、敏感性与值不值得跟进',
  },
  'memory-hygiene': {
    title: '长期记忆整理',
    description: '判定什么值得记入长期记忆、怎么写得精炼并控制携带预算',
  },
  'morning-brief': {
    title: '晨报与周期复盘',
    description: '创建定时提醒或周复盘，并在触发时结合记忆与承诺输出精炼简报',
  },
  'project-economics': {
    title: '项目经济测算',
    description: '对报价、预算与方案测算回款节奏、人周成本、毛利底线与现金风险',
  },
  'self-reflection': {
    title: '经验复盘沉淀',
    description: '从对话中提炼可复用经验，沉淀进记忆或起草可复用打法',
  },
  'session-recall': {
    title: '历史对话召回',
    description: '在权限边界内检索过往会话原话、决策与关键数字',
  },
  'work-delivery': {
    title: '正式成果交付',
    description: '将需留存或传阅的工作产出整理为带说明、证据与复核结果的交付包',
  },
  'workspace-discovery': {
    title: '工作台文件排查',
    description: '避免空搜误判，规范在工作台内查找、核实文件与目录',
  },
}

const MEMORY_SCOPE_MAP: Readonly<Record<string, LocalizedPair>> = {
  preference: { zh: '个人偏好', en: 'Preference' },
  'standing-rule': { zh: '常驻约定', en: 'Standing rule' },
  rule: { zh: '常驻约定', en: 'Standing rule' },
  project: { zh: '项目背景', en: 'Project' },
  organization: { zh: '组织信息', en: 'Organization' },
  org: { zh: '组织信息', en: 'Organization' },
  decision: { zh: '重要决策', en: 'Decision' },
  constraint: { zh: '约束条件', en: 'Constraint' },
  workflow: { zh: '工作流程', en: 'Workflow' },
  general: { zh: '通用', en: 'General' },
  style: { zh: '表达风格', en: 'Style' },
  communication: { zh: '沟通方式', en: 'Communication' },
}

const DREAM_TRIGGER_MAP: Readonly<Record<string, LocalizedPair>> = {
  manual: { zh: '手动触发', en: 'Manual' },
  idle: { zh: '空闲自动', en: 'Idle auto' },
  scheduled: { zh: '定时触发', en: 'Scheduled' },
  archive: { zh: '归档触发', en: 'On archive' },
  'session-archived': { zh: '会话归档', en: 'Session archived' },
  resume: { zh: '断点续跑', en: 'Resume' },
  startup: { zh: '启动整理', en: 'Startup' },
  auto: { zh: '自动触发', en: 'Auto' },
  'new-sessions': { zh: '新会话累积', en: 'New sessions' },
  'post-turn': { zh: '对话后触发', en: 'Post-turn' },
}

const DREAM_REASON_PATTERNS_ZH: ReadonlyArray<readonly [RegExp, string]> = [
  [/corrupt|invalid json|parse/iu, '调度索引文件已损坏或无法解析，请重建索引。'],
  [/disposed|aborted|cancel/iu, '本次整理已取消或中断。'],
  [/no .*model|model.*unavailable|missing.*key|api.?key/iu, '当前没有可用的对话模型，仅保留基础清理。'],
  [/timeout|timed out/iu, '整理等待超时，请稍后重试。'],
  [/rate.?limit|429/iu, '模型服务请求过于频繁，请稍后重试。'],
  [/network|fetch|econn|enotfound/iu, '网络连接异常，请检查后重试。'],
  [/permission|eacces|eperm/iu, '无权访问整理记录文件，请检查目录权限。'],
  [/missing.*checkpoint|staging/iu, '未找到可续跑的断点进度，可重新发起整理。'],
  [/index/iu, '整理索引状态异常，建议点击重建索引恢复。'],
]

const TOOL_NAME_MAP: Readonly<Record<string, LocalizedPair>> = {
  cabinet_ask: { zh: '请托幕僚', en: 'Ask advisor' },
  cabinet_open_matter: { zh: '立项建档', en: 'Open matter' },
  cabinet_calc: { zh: '财务测算', en: 'Calculator' },
  verify_deliverable: { zh: '成果核验', en: 'Verify deliverable' },
  read_document: { zh: '读取文档', en: 'Read document' },
  remember_preference: { zh: '记入偏好', en: 'Remember preference' },
  revise_memory: { zh: '修订记忆', en: 'Revise memory' },
  session_recall: { zh: '召回旧对话', en: 'Session recall' },
  propose_skill: { zh: '起草打法', en: 'Draft playbook' },
  ingest_knowledge: { zh: '收入资料库', en: 'Save to knowledge' },
  kb_search: { zh: '检索资料库', en: 'Search knowledge' },
  web_search: { zh: '公网检索', en: 'Web search' },
  web_fetch: { zh: '读取网页', en: 'Fetch webpage' },
  read: { zh: '读取文件', en: 'Read file' },
  write: { zh: '写入文件', en: 'Write file' },
  fs_write: { zh: '写入文件', en: 'Write file' },
  edit: { zh: '修改文件', en: 'Edit file' },
  apply_patch: { zh: '批量修改', en: 'Patch file' },
  glob: { zh: '查找文件', en: 'Find files' },
  grep: { zh: '搜索内容', en: 'Search text' },
  schedule_create: { zh: '创建日程', en: 'Create schedule' },
  schedule_list: { zh: '查看日程', en: 'List schedules' },
  schedule_delete: { zh: '删除日程', en: 'Delete schedule' },
  present: { zh: '呈现成果', en: 'Present deliverable' },
  ask_user_question: { zh: '向你确认', en: 'Ask user' },
  subagent: { zh: '专席协同', en: 'Specialist' },
  todo_write: { zh: '更新待办', en: 'Update checklist' },
  bash: { zh: '系统命令', en: 'Shell command' },
  pwsh: { zh: '系统命令', en: 'PowerShell command' },
}

/** Localize bundled curated skill display title/description without touching Gate 16 English SKILL.md. */
export function localizeSkill(
  sk: { readonly slug: string; readonly title: string; readonly description: string; readonly scope?: string },
  lang: ProductLang,
): { readonly title: string; readonly description: string } {
  if (lang === 'en') return { title: sk.title, description: sk.description }
  const mapped = BUNDLED_SKILL_ZH[sk.slug]
  if (mapped !== undefined && (sk.scope === undefined || sk.scope === 'bundled')) {
    return mapped
  }
  return { title: sk.title, description: sk.description }
}

/** Localize a skill slug shown inside turn attribution pills. */
export function localizeSkillName(slug: string, lang: ProductLang): string {
  if (lang === 'zh') {
    const mapped = BUNDLED_SKILL_ZH[slug]
    if (mapped !== undefined) return mapped.title
  }
  return slug
}

/** Localize a memory proposal `scope` enum for display. */
export function localizeMemoryScope(scope: string, lang: ProductLang): string {
  const key = scope.trim().toLowerCase()
  const hit = MEMORY_SCOPE_MAP[key]
  if (hit !== undefined) return lang === 'en' ? hit.en : hit.zh
  // BUG-763: unknown scope is free text (not an enum) — keep it verbatim instead of erasing it.
  return scope
}

/** Localize a DREAM run trigger label. */
export function localizeDreamTrigger(trigger: string, lang: ProductLang): string {
  const key = trigger.trim().toLowerCase()
  const hit = DREAM_TRIGGER_MAP[key]
  if (hit !== undefined) return lang === 'en' ? hit.en : hit.zh
  if (lang === 'zh' && !CJK_RE.test(trigger) && ASCII_WORD_RE.test(trigger)) return '后台触发'
  return trigger
}

function matchDreamReasonZh(raw: string): string | undefined {
  for (const [re, zh] of DREAM_REASON_PATTERNS_ZH) {
    if (re.test(raw)) return zh
  }
  return undefined
}

/** Localize DREAM error or index-corrupt reason strings. */
export function localizeDreamReason(raw: string | undefined, lang: ProductLang): string | undefined {
  if (raw === undefined || raw.trim() === '') return undefined
  if (lang === 'en') return CJK_RE.test(raw) ? 'Background organize encountered an error.' : raw
  if (CJK_RE.test(raw)) return raw
  return matchDreamReasonZh(raw) ?? '后台整理遇到异常，请稍后重试。'
}

/** Localize internal tool identifiers in the Security & Approval table. */
export function localizeToolName(toolName: string, lang: ProductLang): string {
  if (typeof toolName !== 'string') return ''
  const clean = toolName.trim()
  const hit = TOOL_NAME_MAP[clean]
  if (hit !== undefined) return lang === 'en' ? hit.en : hit.zh
  if (clean.startsWith('mcp__')) {
    return lang === 'zh' ? '外部扩展工具' : 'External integration'
  }
  if (lang === 'zh' && !CJK_RE.test(clean) && ASCII_WORD_RE.test(clean)) return '其他工具'
  return clean
}

/** Resolve a seat ID to its display name when available. */
export function localizeSeatDisplayName(
  seatId: string,
  seats: readonly { readonly id: string; readonly displayName: string }[],
  lang: ProductLang,
): string {
  const found = seats.find(s => s.id === seatId)
  if (found !== undefined) return found.displayName
  if (lang === 'zh' && !CJK_RE.test(seatId) && ASCII_WORD_RE.test(seatId)) return '已移出幕僚'
  return seatId
}

/** Localize recurring host audit detail strings for human-facing display. */
export function localizeAuditDetail(detail: string, lang: ProductLang): string {
  if (typeof detail !== 'string') return ''
  const raw = detail.trim()
  if (raw === '') return ''
  if (lang === 'en') {
    return CJK_RE.test(raw) ? 'Security policy event recorded.' : raw
  }
  const conflictMatch = /^Frozen conflict on ([^:]+):/iu.exec(raw)
  if (conflictMatch !== null) {
    const file = conflictMatch[1]?.trim() === 'USER.md' ? '关于你' : '一起记得的事'
    return `发现记忆冲突（${file}），已暂存等待你确认。`
  }
  if (/^Lite-IFC confidentialRead gate/iu.test(raw)) return '涉及机密读取后的对外操作，已请求确认。'
  if (/^Lite-IFC downward transfer/iu.test(raw)) return '涉及跨密级内容转交，已请求确认。'
  if (/^Sentinel ToolPolicy/iu.test(raw)) return '触发安全策略规则，已请求确认。'
  if (/^approval_asked:/iu.test(raw)) return '已发起操作确认。'
  if (/^allowed_once$|^allow_once$/iu.test(raw)) return '已单次放行。'
  if (/^denied$|^deny$/iu.test(raw)) return '已拦截拒绝。'
  if (/^SSRF/iu.test(raw)) return '目标地址属于本机或内网，已安全拦截。'
  const dispatched = /^Dispatched\s+"([^"]+)"/iu.exec(raw)
  if (dispatched !== null) return `已分派任务「${dispatched[1]}」。`
  const continued = /^Continued\s+"([^"]+)"/iu.exec(raw)
  if (continued !== null) return `已续办任务「${continued[1]}」。`
  if (/^maxConsecutiveWakes=/iu.test(raw)) return '已达到单轮连续唤醒上限，暂缓继续派发。'
  const autoMulti = /^Auto-approved multi-root\s+(.+?)\s+within authorized read-write directory\.?$/iu.exec(raw)
  if (autoMulti !== null) return `已自动放行受授权读写目录内的 ${localizeToolName(autoMulti[1] ?? '', 'zh')} 操作。`
  const appliedOp = /^Applied\s+(\S+)\s+on\s+(.+)$/iu.exec(raw)
  if (appliedOp !== null) return `已在 ${appliedOp[2]} 执行 ${appliedOp[1]}。`
  const revertedOp = /^Reverted\s+(\S+)\s+on\s+(.+)$/iu.exec(raw)
  if (revertedOp !== null) return `已回滚 ${revertedOp[2]} 上的变更（${revertedOp[1]}）。`
  const resolvedKeep = /^Principal resolved\s+(\S+)\s+by keeping current disk content\.?$/iu.exec(raw)
  if (resolvedKeep !== null) return `已确认保留磁盘现有内容（${resolvedKeep[1]}）。`
  const resolvedRev = /^Principal resolved\s+(\S+)\s+by force-reverting to the pre-edit snapshot\.?$/iu.exec(raw)
  if (resolvedRev !== null) return `已强制回滚至修改前快照（${resolvedRev[1]}）。`
  const resolvedReapply = /^Principal resolved\s+(\S+)\s+by reapplying intended memory change\.?$/iu.exec(raw)
  if (resolvedReapply !== null) return `已重新应用预期记忆变更（${resolvedReapply[1]}）。`
  const crashUntouched = /^Crash recovery verified\s+(\S+)\s+untouched/iu.exec(raw)
  if (crashUntouched !== null) return `崩溃恢复核验 ${crashUntouched[1]} 未被修改，已标记回滚。`
  const crashFinal = /^Crash recovery verified\s+(\S+)\s+matched afterHash/iu.exec(raw)
  if (crashFinal !== null) return `崩溃恢复核验 ${crashFinal[1]} 已匹配目标版本，已定稿提交。`
  const crashEsc = /^Crash recovery found\s+(\S+)\s+matched neither/iu.exec(raw)
  if (crashEsc !== null) return `崩溃恢复发现 ${crashEsc[1]} 已被外部改写，已升级为待人工核对。`
  const unableRead = /^Unable to read\s+(\S+)\s+during boot recovery:\s*(.+)$/iu.exec(raw)
  if (unableRead !== null) return `启动恢复期间无法读取 ${unableRead[1]}：${unableRead[2]}`
  const dismissedRun = /^Dismissed\s+(\d+)\s+pending optional suggestion\(s\)\s+from run\s+(\S+)/iu.exec(raw)
  if (dismissedRun !== null) return `已忽略本轮（${dismissedRun[2]}）的 ${dismissedRun[1]} 条可选建议（90 天内不再提示）。`
  const dreamStart = /^Started DREAM\s*\(([^,]+),\s*reason=([^)]+)\)\.?$/iu.exec(raw)
  if (dreamStart !== null) return `已启动后台整理（${localizeDreamTrigger(dreamStart[1] ?? '', 'zh')}，原因：${dreamStart[2]}）。`
  if (/^Resumed interrupted DREAM run/iu.test(raw)) return '已从暂存计划续跑上次中断的后台整理。'
  if (/^Cancelled queued\/active DREAM run\.?$/iu.test(raw)) return '已取消排队中或进行中的后台整理。'
  const dreamDoneRe = new RegExp(
    '^DREAM\\s+(\\S+)\\s+\\(degraded=([^,]+),\\s*autoClean=(\\d+),\\s*'
    + 'memoryOps=(\\d+),\\s*growthOps=(\\d+),\\s*conflicts=(\\d+)\\)\\.?$',
    'iu',
  )
  const dreamDone = dreamDoneRe.exec(raw)
  if (dreamDone !== null) {
    const mode = dreamDone[2] === 'true' ? '基础模式' : '完整模式'
    return `后台整理完成（${mode}，精简 ${dreamDone[3]} · 记忆 ${dreamDone[4]} · 能力 ${dreamDone[5]} · 冲突 ${dreamDone[6]}）。`
  }
  const dreamErr = /^DREAM\s+(\S+)\s+\(([^)]+)\):\s*(.+)$/iu.exec(raw)
  if (dreamErr !== null) return `后台整理${dreamErr[1] === 'failed' ? '失败' : dreamErr[1]}（${dreamErr[2]}）：${dreamErr[3]}`
  const hostRecomp = /^Host recomputed\s+(\d+)\s+arithmetic(?:\s+checks?)?\.?$/iu.exec(raw)
  if (hostRecomp !== null) return `系统已完成 ${hostRecomp[1]} 项算术复算。`
  const roExtWrite = /^Read-only external seat(?:\s+attempted write to\s+(.+))?\.?$/iu.exec(raw)
  if (roExtWrite !== null) {
    return roExtWrite[1] ? `已拦截只读外联席位越权写入：${roExtWrite[1]}` : '已拦截只读外联席位越权写入。'
  }
  const blockedExt = /^Blocked external access(?:\s+to\s+(.+))?\.?$/iu.exec(raw)
  if (blockedExt !== null) {
    return blockedExt[1] ? `已拦截外联越权访问：${blockedExt[1]}` : '已拦截外联越权访问。'
  }
  const detOffline = /^Deterministic offline(?:\s+(.+))?\.?$/iu.exec(raw)
  if (detOffline !== null) {
    const rest = (detOffline[1] ?? '').trim()
    return rest === '' || !/[A-Za-z]/u.test(rest)
      ? '已执行离线确定性核算。'
      : `已执行离线确定性核算（${rest}）。`
  }
  if (/^from=(.+)$/iu.test(raw)) return `会话轮转自 ${raw.slice(5)}。`
  if (raw === 'fresh') return '新建初始会话。'
  if (CJK_RE.test(raw)) {
    return raw
      .replaceAll('Lite-IFC', '安全隔离')
      .replaceAll('SOUL.md', '角色设定')
      .replaceAll('MEMORY.md', '记忆文件')
  }
  // BUG-753: unknown English details must keep their facts (who/what was blocked); a generic
  // sentence erased the whole security audit trail.
  return raw
}

/** Normalize host-supplied verification metadata strings into natural Chinese executive wording. */
export function localizeVerifyMetaZh(raw: string): string {
  const passed = /^(\d+)\/(\d+)\s*算术核验通过$/u.exec(raw.trim())
  if (passed !== null) return `${passed[1]}/${passed[2]} 项算术复算通过`
  return raw
    .replace(/verification\.json\s*/giu, '核验记录 ')
    .replaceAll('机械核验', '系统复算')
    .replaceAll('机械复核', '系统复算')
    .replaceAll('席位自报', '幕僚自报')
    .replaceAll('宿主', '系统')
    .replaceAll('verify_deliverable', '系统核验工具')
    .replaceAll('（非合法 JSON）', '（格式损坏）')
    .replaceAll('JSON 损坏或被截断', '内容损坏或被截断')
    .replaceAll('非 JSON 对象', '结构不合法')
    .replaceAll('（仅校验存在性，未系统复算）', '（仅确认文件存在，未复算）')
    .replace(/\bchecks\b/giu, '核对项')
    .replace(/\btotals\b/giu, '合计')
    .replace(/\bfigures\b/giu, '数字项')
    .replace(/\bJSON\b/gu, '数据')
}

/** Localize DREAM apply summaries / lastError details (BUG-755). */
export function localizeDreamDetail(raw: string | undefined, lang: ProductLang): string | undefined {
  if (raw === undefined) return undefined
  const text = raw.trim()
  if (text === '') return undefined
  if (lang === 'en') return text
  if (CJK_RE.test(text)) return text
  if (text === 'No changes needed.') return '无需改动。'
  if (text === 'No duplicates or starter placeholders found.') return '未发现重复项或起始占位行。'
  if (text === 'Retained placeholder because file has no other content.') return '文件没有其他内容，已保留占位行。'
  if (text === 'Aborted before disk write during crash recovery.') return '崩溃恢复时在写入磁盘前中止。'
  if (text === 'Target file modified externally during crash window.') return '文件在崩溃恢复窗口内被外部修改，请核对后重试。'
  const clean = /^(.*?): removed (\d+) duplicate line\(s\)(?:, removed (\d+) starter placeholder\(s\))?$/u.exec(text)
  if (clean !== null) {
    const parts = [`已移除 ${clean[2]} 条重复行`]
    if (clean[3] !== undefined) parts.push(`已移除 ${clean[3]} 条起始占位行`)
    return `${clean[1]}：${parts.join('，')}。`
  }
  // BUG-781: an unknown host detail is free text; keep its facts instead of a generic sentence
  // (parity with BUG-753's audit detail). The status banner still uses the generic reason above.
  return matchDreamReasonZh(text) ?? text
}

const REVIEW_TRIGGER_ZH: Readonly<Record<string, string>> = {
  quarter: '每季度', quarterly: '每季度', monthly: '每月', weekly: '每周', yearly: '每年', annual: '每年',
  daily: '每日', 'half-yearly': '每半年', biannual: '每半年', never: '不再复审', 'on-demand': '按需复审',
}

const REVIEW_TRIGGER_EN: Readonly<Record<string, string>> = {
  quarter: 'Quarterly', quarterly: 'Quarterly', monthly: 'Monthly', weekly: 'Weekly', yearly: 'Yearly', annual: 'Annual',
  daily: 'Daily', 'half-yearly': 'Half-yearly', biannual: 'Biannual', never: 'Never', 'on-demand': 'On demand',
}

/** Localize a free-text `reviewTrigger` for display (BUG-756). */
export function localizeReviewTrigger(raw: string, lang: ProductLang): string {
  if (lang === 'en') return REVIEW_TRIGGER_EN[raw.trim().toLowerCase()] ?? raw
  if (CJK_RE.test(raw)) return raw
  const hit = REVIEW_TRIGGER_ZH[raw.trim().toLowerCase()]
  // BUG-775: reviewTrigger is free text (core/types.ts) — unknown values stay verbatim
  // instead of collapsing into the generic 「按计划复审」 sentence.
  return hit ?? raw
}
