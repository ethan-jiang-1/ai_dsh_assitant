/**
 * Curated public barrel of `src/core/ifc`: hard guard, taint/cross-seat transfer, tool catalog,
 * ToolPolicy, SSRF, paths, budget, audit, calc, and circuit breaker.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/ifc
 */
export {
  appendIfcAuditEntry,
  readIfcAuditEntries,
} from './audit.ts'
export {
  TurnWriteBudget,
} from './budget.ts'
export {
  runOfflineCalc,
} from './calc.ts'
export {
  DEFAULT_MAX_TURN_STEPS,
  detectSilentMcpFailure,
  DISPATCH_SPILLOVER_INLINE_CHARS,
  formatBoundedDispatchReply,
  normalizeCircuitBreakerTarget,
  serializeCircuitArgsKey,
  SubagentWriteOwnership,
  TurnCircuitBreaker,
} from './circuit-breaker.ts'
export type {
  TurnCircuitBreakerConfig,
} from './circuit-breaker.ts'
export {
  checkHardGuardSync,
  formatThreePartRefusal,
  toSsrfCheckCandidate,
} from './guard.ts'
export type {
  HardGuardContext,
} from './guard.ts'
export {
  assertAllowedExternalRoot,
  expandTildePath,
  extractDeclaredPathArgs,
  extractToolPathArgs,
  extractUnkeyedPathCandidates,
  extractUrlArgs,
  findSymlinkBelowRoot,
  isForbiddenAuthorizedDir,
  isInsideDir,
  looksLikeLocalPath,
  reservedSystemRootOf,
  resolveCanonicalSync,
  scanUnkeyedPathCandidates,
  scanUrlArgs,
  URL_INVISIBLE_CHARS_RE,
} from './paths.ts'
export {
  isPrivateOrReservedIp,
  isUrlCoveredByOutboundProxy,
  parseSsrfUrl,
} from './ssrf.ts'
export {
  evaluateCrossSeatTransfer,
  EXTERNAL_SEND_UNKNOWN_GUIDANCE,
  TAINT_STATE_RELATIVE_PATH,
  TaintTracker,
  wrapUntrustedExternalContent,
} from './taint.ts'
export {
  HEADLESS_CODING_ROWS,
  HOST_OWN_TOOLS,
  isBrowserOrWebTool,
  MCP_RESOURCE_TOOLS,
  READ_TOOLS,
  RECURSIVE_SEARCH_TOOLS,
  RESTRICTABLE_NATIVE_TOOLS_BY_TIER,
  SUBAGENT_CONTROL_TOOLS,
  TIER_FORBIDDEN_PLUGIN_SLUGS,
  TOOL_CATALOG,
  UNTRUSTED_PRODUCER_TOOLS,
  classifyMcpToolName,
  isBrowserMcpTool,
} from './tool-catalog.ts'
export {
  loadHomeToolPolicies,
} from './tool-policy-store.ts'
export {
  BUILTIN_TOOL_POLICY_RULES,
  compileToolPolicySnapshot,
  evaluateToolPolicy,
  hasAnyAllowedMcpResourceServer,
  isMcpResourceServerAllowed,
  isMcpServerVisibleToSeat,
  isToolAllowedInSeatSurface,
  parseAndValidateToolPoliciesYaml,
  validateToolPolicyRuleInput,
} from './tool-policy.ts'
export type {
  CompanionToolPolicySource,
  ResolvedToolPolicyEntry,
  ResolvedToolPolicyTaint,
  ToolPolicyChannelKind,
  ToolPolicyDecision,
  ToolPolicyPathSemantics,
  ToolPolicyRisk,
  ToolPolicyRuleInput,
  ToolPolicySnapshot,
  ToolPolicySourceKind,
  ToolPolicyTaintSpec,
} from './tool-policy.ts'
export {
  WriteApproverState,
} from './write-approver.ts'
