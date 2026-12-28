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
  DEFAULT_CONSECUTIVE_FAILURE_LIMIT,
  DEFAULT_MAX_TURN_STEPS,
  DEFAULT_REPEAT_TARGET_LIMIT,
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
  extractDeclaredPathArgs,
  extractToolPathArgs,
  extractUnkeyedPathCandidates,
  extractUrlArgs,
  findSymlinkBelowRoot,
  isForbiddenAuthorizedDir,
  isInsideDir,
  looksLikeLocalPath,
  resolveCanonicalSync,
  scanApplyPatchPaths,
  scanUnkeyedPathCandidates,
  scanUrlArgs,
  URL_INVISIBLE_CHARS_RE,
} from './paths.ts'
export {
  checkWebUrlSsrfSync,
  isPrivateOrReservedIp,
  isUrlCoveredByOutboundProxy,
  parseSsrfUrl,
} from './ssrf.ts'
export {
  detectSensitiveBriefPayload,
  evaluateCrossSeatTransfer,
  EXTERNAL_SEND_UNKNOWN_GUIDANCE,
  TAINT_STATE_RELATIVE_PATH,
  TaintTracker,
  wrapUntrustedExternalContent,
} from './taint.ts'
export {
  BASE_EFFECTIVE_TOOLS_ALL_TIERS,
  BOUND_ONLY_HOST_TOOLS,
  classifyMcpToolName,
  COMMON_RESTRICTABLE_NATIVE_TOOLS,
  EXTERNAL_WEB_TOOLS,
  HEADLESS_CODING_ROWS,
  HOST_OWN_TOOLS,
  isBrowserMcpTool,
  isBrowserOrWebTool,
  isMcpMutatingToolName,
  MCP_RESOURCE_TOOLS,
  READ_TOOLS,
  RECURSIVE_SEARCH_TOOLS,
  RESTRICTABLE_NATIVE_TOOLS_BY_TIER,
  SHELL_TOOLS,
  splitMcpToolName,
  TIER_EXTRA_NATIVE_TOOLS,
  TIER_FORBIDDEN_PLUGIN_SLUGS,
  tierIncludes,
  TOOL_CATALOG,
  UNSAFE_MCP_TOOLS,
  UNTRUSTED_PRODUCER_TOOLS,
  VERIFY_TOOLS,
  WORKFLOW_TOOLS,
  WRITE_TOOLS,
} from './tool-catalog.ts'
export {
  loadHomeToolPolicies,
} from './tool-policy-store.ts'
export {
  BUILTIN_TOOL_POLICY_RULES,
  compileToolPolicySnapshot,
  DEFAULT_TOOL_POLICY_SNAPSHOT,
  evaluateToolPolicy,
  hasAnyAllowedMcpResourceServer,
  isMcpResourceServerAllowed,
  isMcpServerVisibleToSeat,
  isToolAllowedInSeatSurface,
  parseAndValidateToolPoliciesYaml,
  TOOL_POLICIES_FILE,
  validateToolPolicyRuleInput,
} from './tool-policy.ts'
export type {
  CompanionToolPolicySource,
  ResolvedToolPolicyEntry,
  ResolvedToolPolicyTaint,
  SeatToolPolicyTarget,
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
