/**
 * Zero-network deterministic local arithmetic & tabular calculation sandbox (`cabinet_calc`)
 * for `cabinet-sealed` advisors (P0-1).
 *
 * Hard containment (BUG-137 + BUG-176). User code runs in a **fresh `node:vm` realm inside a
 * disposable `node:worker_threads` Worker per call** that holds no reference to any host-realm
 * object and isolates the VM's Promise rejection checkpoint from the host process:
 *
 * 1. The read helpers (`readText` / `readCsv`) are defined *inside* the realm and reach the
 *    Worker bridge only through a closure over a private `hostBridge(kind, arg)` function, which
 *    proxies string-only JSON envelopes back to the host over a synchronous `Atomics` +
 *    `MessageChannel` bridge. No host function, constructor, prototype, or error object ever
 *    crosses into the realm. Injected helpers are frozen. `readCsv` therefore parses RFC 4180 CSV
 *    in-realm from the raw text (BUG-165) instead of asking the host for parsed rows.
 * 2. The realm's own intrinsics are hardened before user code runs: every reachable `constructor`
 *    is removed, intrinsic prototypes/constructors and the `__proto__` accessor are neutralized,
 *    and every global binding is made non-writable/non-configurable. Only the realm's own
 *    intrinsic objects therefore exist behind any user-visible value.
 * 3. `codeGeneration` stays `{ strings: false, wasm: false }`, so `eval`, `Function`, generator /
 *    async constructors and `Reflect.construct(Function, …)` are all blocked at the engine level;
 *    strict mode removes `this` and `arguments.callee`.
 * 4. Dynamic `import()` is refused *before* compilation. It is the one JS construct whose
 *    rejection reason is a host-realm `TypeError` (handing user code a host `constructor` chain),
 *    and `node:vm` cannot intercept it without `--experimental-vm-modules`. The `import` keyword
 *    cannot be escaped or spelled through an identifier, so the raw-token refusal below is sound.
 * 5. Unhandled Promise rejections (BUG-176) are contained inside the disposable Worker thread:
 *    Node emits `unhandledRejection` at the event-loop tick checkpoint after `vm.runInContext`
 *    returns, which would trigger DSH's `installFailLoud` `exit(1)` if run on the host thread.
 *    Running the VM inside a per-call Worker and draining `setImmediate` with a Worker-local
 *    `unhandledRejection` listener downgrades any unhandled rejection to `ok: false` before the
 *    Worker is terminated — the host `process` never sees it.
 *
 * @module src/core/ifc/calc
 */
import { join, resolve } from 'node:path'
import { MessageChannel, Worker } from 'node:worker_threads'
import { discoverKnowledgeDirectory, matchKnowledgeCollectionPath } from '../knowledge/catalog.ts'
import { openFileParentBoundary, statAbsolutePathNoFollow } from '../safety/fs.ts'
import { describeFailure } from '../safety/result.ts'
import { matchesCredentialPath } from './guard.ts'
import { findSymlinkBelowRoot, isInsideDir, resolveCanonicalSync } from './paths.ts'

export interface OfflineCalcResult {
  readonly ok: boolean
  readonly result?: unknown
  readonly error?: string
  readonly filesRead: readonly string[]
}

const MAX_READ_BYTES = 2 * 1024 * 1024
const MAX_RESULT_BYTES = 4 * 1024 * 1024
const MAX_ERROR_CHARS = 500
const WORKER_OVERHEAD_MS = 5_000
const WORKER_WAIT_IDLE = 0
const WORKER_WAIT_READY = 1
// Node/V8 quirk: process-wide `--max-old-space-size` (e.g. via `NODE_OPTIONS`) overrides Worker
// `maxOldGenerationSizeMb`, so clean-env verification must clear `NODE_OPTIONS`.
const WORKER_RESOURCE_LIMITS = {
  maxOldGenerationSizeMb: 64,
  maxYoungGenerationSizeMb: 16,
  codeRangeSizeMb: 16,
  stackSizeMb: 2,
} as const
/** Host-side fallback when Node/V8 ignores Worker `resourceLimits` under an inherited `--max-old-space-size`. */
const WORKER_RSS_WATCHDOG_BYTES = 512 * 1024 * 1024
const WORKER_RSS_POLL_MS = 100

/**
 * Refuse dynamic `import(...)` in the calculation body (BUG-137 + BUG-177). `node:vm` evaluates
 * the rejection of an un-intercepted dynamic import in the *Worker/host* realm, so a caught
 * rejection would hand user code `TypeError.constructor.constructor` — a full escape. Keywords
 * cannot contain unicode escapes in ECMAScript and `import` is never a valid free identifier in
 * Script mode, while `\r` / `\u2028` / `\u2029` and Annex B HTML comments (`<!--` / `-->`) can
 * separate `import` from `(`. Refusing any `\bimport\b` token is immune to comment/string tricks
 * and fails safe.
 */
const DYNAMIC_IMPORT_PATTERN = /\bimport\b/u

/**
 * Bootstrap evaluated inside the fresh realm. It builds the helper bridge and the runner,
 * then severs every prototype/constructor path that could otherwise be walked back to the host.
 * It receives exactly one host value: the string-in/string-out bridge (kept in a closure and
 * never exposed). It returns the realm's never-settling promise (used to neutralize dynamic
 * import when Node runs with `--experimental-vm-modules`) and the runner installer.
 */
const CALC_BOOTSTRAP = `(function install(hostBridge) {
  'use strict';
  var ErrorCtor = Error;
  var ObjectCtor = Object;
  var freeze = Object.freeze;
  var define = Object.defineProperty;
  var getProto = Object.getPrototypeOf;
  var ownNames = Object.getOwnPropertyNames;
  var ownDescriptor = Object.getOwnPropertyDescriptor;
  var stringify = JSON.stringify;
  var parse = JSON.parse;
  var StringCtor = String;

  var makeReadHelper = (kind) => (arg) => {
    if (typeof arg !== 'string' || arg.trim() === '') {
      throw new ErrorCtor(kind + ' requires a single non-empty file path argument');
    }
    var envelope;
    try {
      envelope = parse(hostBridge('readText', arg));
    } catch (_err) {
      throw new ErrorCtor(kind + ' failed');
    }
    if (envelope === null || envelope.ok !== true) {
      throw new ErrorCtor(envelope !== null && typeof envelope.error === 'string' ? envelope.error : kind + ' failed');
    }
    return envelope.value;
  };
  var round = (n, digits) => {
    var places = digits === undefined ? 2 : digits;
    var factor = Math.pow(10, places);
    return Math.round((n + Number.EPSILON) * factor) / factor;
  };
  var sum = (values) => {
    var total = 0;
    for (var i = 0; i < values.length; i += 1) total += values[i];
    return total;
  };
  var mean = (values) => {
    return values.length === 0 ? 0 : sum(values) / values.length;
  };

  // RFC 4180 CSV parsing lives HERE, inside the realm (BUG-165): the bridge only ever hands over one
  // string, so no host helper (and no host object) is needed to turn a quoted, multi-line cell into
  // records. Only a comma or a line break OUTSIDE a quoted field is structural; inside a quoted field
  // a newline is content and a doubled quote is one literal quote.
  var CSV_LF = StringCtor.fromCharCode(10);
  var CSV_LF_CODE = 10;
  var CSV_SPACE = 32;
  var CSV_TAB = 9;
  var CSV_CR = 13;
  var CSV_QUOTE = 34;
  var CSV_COMMA = 44;

  var parseCsvRows = (text) => {
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var quotedField = false;
    var afterQuote = false;
    var index = 0;
    var length = text.length;

    var endField = () => {
      row.push(quotedField ? field : field.trim());
      field = '';
      quotedField = false;
      afterQuote = false;
    };
    var endRow = () => {
      endField();
      // A physically blank line stays a non-record, exactly like the previous line-based reader.
      if (!(row.length === 1 && row[0] === '')) rows.push(row);
      row = [];
    };

    while (index < length) {
      var code = text.charCodeAt(index);
      if (inQuotes) {
        if (code === CSV_QUOTE) {
          if (text.charCodeAt(index + 1) === CSV_QUOTE) { field += '"'; index += 2; continue; }
          inQuotes = false;
          afterQuote = true;
          index += 1;
          continue;
        }
        if (code === CSV_CR) {
          field += CSV_LF;
          index += text.charCodeAt(index + 1) === CSV_LF_CODE ? 2 : 1;
          continue;
        }
        if (code === CSV_LF_CODE) { field += CSV_LF; index += 1; continue; }
        field += text.charAt(index);
        index += 1;
        continue;
      }
      if (code === CSV_QUOTE) {
        // Only a field that opens with a quote starts quoted data, so 5" NPS keeps its inch mark.
        if (!quotedField && field.trim() === '') {
          quotedField = true;
          inQuotes = true;
          field = '';
          index += 1;
          continue;
        }
        field += '"';
        index += 1;
        continue;
      }
      if (code === CSV_COMMA) { endField(); index += 1; continue; }
      if (code === CSV_CR || code === CSV_LF_CODE) {
        endRow();
        index += code === CSV_CR && text.charCodeAt(index + 1) === CSV_LF_CODE ? 2 : 1;
        continue;
      }
      // Whitespace between a closing quote and the delimiter is formatting, not data.
      if (afterQuote && (code === CSV_SPACE || code === CSV_TAB)) { index += 1; continue; }
      field += text.charAt(index);
      index += 1;
    }
    if (inQuotes) {
      throw new ErrorCtor('unterminated quoted field in the CSV data — the file does not follow RFC 4180 quoting');
    }
    if (field !== '' || row.length > 0) endRow();
    return rows;
  };

  var csvRecords = (text) => {
    var rows = parseCsvRows(text);
    if (rows.length < 2) return [];
    var headers = rows[0];
    var records = [];
    for (var r = 1; r < rows.length; r += 1) {
      var record = {};
      for (var c = 0; c < headers.length; c += 1) {
        var cell = rows[r][c];
        record[headers[c]] = cell === undefined ? '' : cell;
      }
      records.push(record);
    }
    return records;
  };

  var readCsvText = makeReadHelper('readCsv');
  var helpers = {
    readText: freeze(makeReadHelper('readText')),
    readCsv: freeze((arg) => csvRecords(readCsvText(arg))),
    round: freeze(round),
    sum: freeze(sum),
    mean: freeze(mean),
  };
  var helperNames = ObjectCtor.keys(helpers);
  for (var h = 0; h < helperNames.length; h += 1) {
    define(globalThis, helperNames[h], {
      value: helpers[helperNames[h]],
      writable: false,
      enumerable: true,
      configurable: false,
    });
  }

  var installRunner = (userFunction) => {
    var run = () => {
      try {
        var value = userFunction();
        return stringify({ ok: true, result: value === undefined ? null : value });
      } catch (error) {
        var message;
        try {
          message = error !== null && error !== undefined && typeof error.message === 'string'
            ? error.message
            : StringCtor(error);
        } catch (nested) {
          message = 'calculation failed with an unprintable error';
        }
        return stringify({ ok: false, error: StringCtor(message).slice(0, ${MAX_ERROR_CHARS}) });
      }
    };
    define(globalThis, '__runCalc', { value: freeze(run), writable: false, enumerable: false, configurable: false });
  };

  // Sever every prototype path back to a constructor, then freeze the realm's intrinsics.
  try { delete ObjectCtor.prototype.__proto__; } catch (e) {}
  try { delete ObjectCtor.prototype.__defineGetter__; } catch (e) {}
  try { delete ObjectCtor.prototype.__defineSetter__; } catch (e) {}
  try { delete ObjectCtor.prototype.__lookupGetter__; } catch (e) {}
  try { delete ObjectCtor.prototype.__lookupSetter__; } catch (e) {}
  var prototypes = [
    getProto(globalThis), ObjectCtor.prototype, Function.prototype, Array.prototype,
    String.prototype, Number.prototype, Boolean.prototype, Date.prototype, RegExp.prototype,
    Error.prototype, EvalError.prototype, RangeError.prototype, ReferenceError.prototype,
    SyntaxError.prototype, TypeError.prototype, URIError.prototype, AggregateError.prototype,
    Map.prototype, Set.prototype, WeakMap.prototype, WeakSet.prototype, Promise.prototype,
    Symbol.prototype, BigInt.prototype,
    getProto(function* () {}), getProto(async function () {}), getProto(async function* () {}),
  ];
  for (var p = 0; p < prototypes.length; p += 1) {
    try { delete prototypes[p].constructor; } catch (e) {}
    try { freeze(prototypes[p]); } catch (e) {}
  }
  var intrinsics = [
    ObjectCtor, Function, Array, String, Number, Boolean, Date, RegExp, Error, EvalError,
    RangeError, ReferenceError, SyntaxError, TypeError, URIError, AggregateError, Map, Set,
    WeakMap, WeakSet, Promise, Symbol, Math, JSON, Reflect, BigInt, ArrayBuffer, DataView,
    Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array,
    Float32Array, Float64Array, BigInt64Array, BigUint64Array,
  ];
  for (var k = 0; k < intrinsics.length; k += 1) {
    try { freeze(intrinsics[k]); } catch (e) {}
    try {
      var intrinsicPrototype = intrinsics[k].prototype;
      if (intrinsicPrototype) {
        try { delete intrinsicPrototype.constructor; } catch (e) {}
        freeze(intrinsicPrototype);
      }
    } catch (e) {}
  }
  // vm contexts cannot be made non-extensible, so pin every existing global binding instead.
  var globalNames = ownNames(globalThis);
  for (var g = 0; g < globalNames.length; g += 1) {
    var descriptor;
    try { descriptor = ownDescriptor(globalThis, globalNames[g]); } catch (e) { continue; }
    if (descriptor === undefined || descriptor.configurable !== true || !('value' in descriptor)) continue;
    try {
      define(globalThis, globalNames[g], {
        value: descriptor.value,
        writable: false,
        enumerable: descriptor.enumerable,
        configurable: false,
      });
    } catch (e) {}
  }

  return freeze({
    never: new Promise(function () {}),
    installRunner: freeze(installRunner),
  });
})`

/** JSON envelope used on BOTH sides of the bridge — primitives only, never objects. */
function envelope(payload: Record<string, unknown>): string {
  return JSON.stringify(payload)
}

/**
 * Extract a printable message from a failure without ever stringifying an unknown object.
 * Node's script-timeout error is created inside the sandbox realm, so a host `instanceof Error`
 * check would drop it; only the `message` data property is read (never a user-facing coercion).
 */
function describeError(error: unknown): string {
  if (typeof error === 'string') return error.slice(0, MAX_ERROR_CHARS)
  if (error !== null && typeof error === 'object') {
    try {
      const message = (error as { message?: unknown }).message
      if (typeof message === 'string') return message.slice(0, MAX_ERROR_CHARS)
    } catch {
      // A throwing message getter is not printable; fall through to the generic message.
    }
  }
  return 'calculation failed'
}

/**
 * Self-contained Worker entry evaluated via `new Worker(..., { eval: true })` so it works
 * identically across TypeScript source (`tsx`/Vitest), bare Node ESM, and `tsdown` bundles.
 * Runs the hardened `node:vm` realm inside the Worker and drains its `unhandledRejection`
 * checkpoint via `setImmediate` before signalling completion back to the host.
 */
const CALC_WORKER_SOURCE = `'use strict';
const vm = require('node:vm');
const { receiveMessageOnPort, workerData } = require('node:worker_threads');

const {
  code,
  timeoutMs,
  maxErrorChars,
  maxResultBytes,
  bootstrapSource,
  port,
  ctrlBuffer,
} = workerData;

const ctrl = new Int32Array(ctrlBuffer);
const startTime = Date.now();
const atomicsStore = Atomics.store;
const atomicsLoad = Atomics.load;
const atomicsWait = Atomics.wait;
const dateNow = Date.now;
const mathMax = Math.max;
const postMsg = port.postMessage.bind(port);
const recvMsg = receiveMessageOnPort;
const BRIDGE_ERR_JSON = '{"ok":false,"error":"calculation bridge error"}';
const BRIDGE_REQ_ERR_JSON = '{"ok":false,"error":"invalid calculation bridge request"}';
const BRIDGE_TIMEOUT_JSON = '{"ok":false,"error":"calculation bridge timed out"}';
const BRIDGE_FAIL_JSON = '{"ok":false,"error":"calculation bridge failed"}';

function safeDescribeReason(reason) {
  if (typeof reason === 'string') return reason.slice(0, maxErrorChars);
  if (
    typeof reason === 'number'
    || typeof reason === 'boolean'
    || typeof reason === 'bigint'
    || reason === undefined
    || reason === null
  ) {
    return String(reason).slice(0, maxErrorChars);
  }
  if (typeof reason === 'symbol') return 'Symbol';
  if (typeof reason === 'object' || typeof reason === 'function') {
    // Only inspect own data properties so a throwing or infinite-looping getter
    // (e.g. \`{ get message() { while (true) {} } }\`) cannot run outside the VM timeout.
    try {
      const msgDesc = Object.getOwnPropertyDescriptor(reason, 'message');
      if (msgDesc && 'value' in msgDesc && typeof msgDesc.value === 'string') {
        return msgDesc.value.slice(0, maxErrorChars);
      }
      const nameDesc = Object.getOwnPropertyDescriptor(reason, 'name');
      if (nameDesc && 'value' in nameDesc && typeof nameDesc.value === 'string') {
        return nameDesc.value.slice(0, maxErrorChars);
      }
    } catch {}
    return 'non-printable rejection reason';
  }
  return 'calculation failed';
}

let finished = false;
function finish(outcome) {
  if (finished) return;
  finished = true;
  try {
    postMsg({ type: 'done', outcome });
  } catch {
    try {
      postMsg({ type: 'done', outcome: { ok: false, error: 'calculation result could not be transferred' } });
    } catch {}
  }
}

let hasUnhandledRejection = false;
let firstUnhandledRejection = '';
process.on('unhandledRejection', (reason) => {
  if (!hasUnhandledRejection) {
    hasUnhandledRejection = true;
    firstUnhandledRejection = safeDescribeReason(reason);
  }
});
process.on('uncaughtException', (error) => {
  finish({ ok: false, error: safeDescribeReason(error) });
});

function hostBridge(kind, arg) {
  try {
    if (typeof kind !== 'string' || typeof arg !== 'string') {
      return BRIDGE_REQ_ERR_JSON;
    }
    const remaining = mathMax(timeoutMs - (dateNow() - startTime), 50);
    atomicsStore(ctrl, 0, ${WORKER_WAIT_IDLE});
    postMsg({ type: 'read', kind, arg });
    const waitRes = atomicsWait(ctrl, 0, ${WORKER_WAIT_IDLE}, remaining + ${WORKER_OVERHEAD_MS});
    if (waitRes === 'timed-out' && atomicsLoad(ctrl, 0) === ${WORKER_WAIT_IDLE}) {
      return BRIDGE_TIMEOUT_JSON;
    }
    const msg = recvMsg(port);
    if (!msg || typeof msg.message !== 'string') {
      return BRIDGE_FAIL_JSON;
    }
    return msg.message;
  } catch {
    return BRIDGE_ERR_JSON;
  }
}

let outcome;
try {
  const context = vm.createContext(Object.create(null), {
    codeGeneration: { strings: false, wasm: false },
    microtaskMode: 'afterEvaluate',
  });
  const installer = new vm.Script(bootstrapSource, { filename: 'cabinet-calc.bootstrap.js' })
    .runInContext(context, { timeout: timeoutMs });
  const realm = installer(hostBridge);
  const userFunction = vm.compileFunction('"use strict";\\n' + code, [], {
    parsingContext: context,
    filename: 'cabinet-calc.vm.js',
    importModuleDynamically: () => realm.never,
  });
  realm.installRunner(userFunction);
  const raw = new vm.Script('"use strict"; __runCalc()', { filename: 'cabinet-calc.runner.js' })
    .runInContext(context, { timeout: timeoutMs });

  if (typeof raw !== 'string') {
    outcome = { ok: false, error: 'calculation produced no readable result' };
  } else if (Buffer.byteLength(raw, 'utf8') > maxResultBytes) {
    outcome = { ok: false, error: 'calculation result exceeds the serialized result limit' };
  } else {
    outcome = { ok: true, raw };
  }
} catch (error) {
  outcome = { ok: false, error: safeDescribeReason(error) };
}

// Wait one event-loop checkpoint so Node processes all pending unhandledRejection events
// inside this Worker before we report back and terminate the Worker.
setImmediate(() => {
  if (hasUnhandledRejection) {
    if (outcome && outcome.ok === true) {
      try {
        const parsed = JSON.parse(outcome.raw);
        if (parsed && parsed.ok === false && typeof parsed.error === 'string') {
          finish({ ok: false, error: parsed.error });
          return;
        }
      } catch {}
    }
    if (outcome && outcome.ok === false) {
      finish(outcome);
      return;
    }
    const detail = firstUnhandledRejection || 'rejected';
    finish({
      ok: false,
      error: ('unhandled promise rejection: ' + detail).slice(0, maxErrorChars),
    });
    return;
  }
  finish(outcome);
});
`

interface WorkerOutcome {
  readonly ok: boolean
  readonly raw?: string
  readonly error?: string
}

/**
 * Run deterministic JS arithmetic inside a freshly created, hardened, zero-network `node:vm`
 * realm isolated in a disposable `node:worker_threads` Worker. All file reads are fenced via
 * `resolveCanonicalSync` against `allowedReadRoots` and reject credential paths. Runs as a single
 * non-blocking async implementation on the host event loop while keeping `readText`/`readCsv`
 * synchronous inside the Worker (BUG-137, BUG-176).
 */
export async function runOfflineCalc(
  code: string,
  allowedReadRoots: readonly string[],
  cwd: string,
  options: {
    readonly timeoutMs?: number
    readonly dshHome?: string
    readonly userHome?: string
    readonly dataDir?: string
    readonly allowConfidential?: boolean
    readonly checkPath?: (canonicalPath: string) => string | undefined
    readonly signal?: AbortSignal
  } = {},
): Promise<OfflineCalcResult> {
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 2_000, 100), 10_000)
  const filesRead: string[] = []

  if (options.signal?.aborted === true) {
    return { ok: false, error: 'calculation aborted', filesRead }
  }
  if (typeof code !== 'string') {
    return { ok: false, error: 'calculation code must be a string', filesRead }
  }
  if (DYNAMIC_IMPORT_PATTERN.test(code)) {
    return {
      ok: false,
      error: 'dynamic import() is not available inside cabinet_calc: the offline calculator refuses module loading',
      filesRead,
    }
  }

  const canonicalRoots = allowedReadRoots.map(r => resolveCanonicalSync(r, cwd))
  const dshHomeCanonical = options.dshHome ? resolveCanonicalSync(options.dshHome, cwd) : undefined
  const userHomeCanonical = options.userHome ? resolveCanonicalSync(options.userHome, cwd) : undefined
  const dataDirCanonical = options.dataDir ? resolveCanonicalSync(options.dataDir, cwd) : undefined
  const caseFold = process.platform === 'darwin' || process.platform === 'win32'
  const fold = (value: string): string => caseFold ? value.toLowerCase() : value
  const inside = (target: string, root: string): boolean => isInsideDir(fold(target), fold(root))

  const readText = (relPath: string): string => {
    if (typeof relPath !== 'string' || relPath.trim() === '') {
      throw new Error('readText requires a non-empty file path')
    }
    const rawTarget = resolve(cwd, relPath)
    // Reject symlinks unconditionally BEFORE resolving canonical targets (BUG-284/BUG-694/BUG-965).
    // Walk every allowed canonical root (plus canonical `cwd`) so a cross-root symlink such as
    // `deskDir/link -> authDir/secret.txt` can never bypass the lexical symlink check.
    const rawStat = statAbsolutePathNoFollow(rawTarget, 'calculation target')
    if (rawStat.kind === 'ok' && rawStat.value.kind === 'symlink') {
      throw new Error(`calculation target must be a regular non-symlink file: ${relPath}`)
    }
    if (rawStat.kind !== 'ok' && rawStat.kind !== 'absent') {
      throw new Error(describeFailure(rawStat) ?? `cannot inspect calculation target: ${relPath}`)
    }
    const walkRoots = [...new Set([...canonicalRoots, resolveCanonicalSync(cwd, cwd)])]
    for (const walkRoot of walkRoots) {
      if (findSymlinkBelowRoot(walkRoot, relPath, cwd) !== undefined) {
        throw new Error(`calculation target must not traverse symbolic links: ${relPath}`)
      }
    }
    const canonical = resolveCanonicalSync(relPath, cwd)
    const credHit = matchesCredentialPath(canonical, dshHomeCanonical, userHomeCanonical, fold, inside)
    if (credHit !== undefined) {
      throw new Error(`access denied to credential path (${credHit}): ${relPath}`)
    }
    if (dataDirCanonical !== undefined) {
      const sharedRoot = join(dataDirCanonical, 'shared')
      const confidentialRoot = join(sharedRoot, 'confidential')
      const sharedKnowledgeRoot = join(sharedRoot, 'knowledge')
      const foldedCanonical = fold(canonical)
      const isControlPlane =
        foldedCanonical === fold(join(dataDirCanonical, 'cabinet.yaml'))
        || foldedCanonical === fold(join(dataDirCanonical, 'pack.yaml'))
        || foldedCanonical === fold(join(dataDirCanonical, 'tool-policies.yaml'))
        || foldedCanonical === fold(join(dataDirCanonical, '.pack-lock.json'))
        || foldedCanonical === fold(join(dataDirCanonical, 'dispatches.json'))
        || inside(canonical, join(dataDirCanonical, 'audit'))
        || inside(canonical, join(sharedRoot, 'dream'))
        || (inside(canonical, sharedRoot) && foldedCanonical.endsWith('.json'))
      if (isControlPlane) {
        throw new Error(`access denied to cabinet control-plane file: ${relPath}`)
      }
      if (options.allowConfidential !== true) {
        if (inside(canonical, confidentialRoot)) {
          throw new Error(`access denied to confidential vault for non-confidential seat: ${relPath}`)
        }
        if (inside(canonical, sharedKnowledgeRoot)) {
          const sharedCols = discoverKnowledgeDirectory(dataDirCanonical, {
            defaultId: 'shared-knowledge',
            defaultTitle: '共享知识库',
            defaultDescription: '跨幕僚共享的口径、规范与参考资料。',
            scope: 'shared',
            relDir: 'shared/knowledge',
            defaultClassification: 'internal',
            defaultTrust: 'curated',
          })
          const matchedCol = matchKnowledgeCollectionPath(canonical, sharedCols, caseFold)
          if (matchedCol.matched && matchedCol.classification === 'confidential') {
            throw new Error(`access denied to confidential knowledge collection for non-confidential seat: ${relPath}`)
          }
          if (!matchedCol.matched && options.checkPath === undefined) {
            throw new Error(`access denied to unindexed knowledge path for non-confidential seat: ${relPath}`)
          }
        }
      }
    }
    if (!canonicalRoots.some(root => inside(canonical, root))) {
      throw new Error(`path outside authorized calculation roots: ${relPath}`)
    }
    if (options.checkPath !== undefined) {
      const guardDeny = options.checkPath(canonical)
      if (guardDeny !== undefined) {
        throw new Error(guardDeny)
      }
    }
    const opened = openFileParentBoundary(canonical, 'calculation target')
    if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? `calculation target is unavailable: ${relPath}`)
    const st = opened.value.boundary.statEntry(opened.value.rel)
    if (st.kind !== 'ok' || st.value.kind !== 'file') {
      throw new Error(`calculation target must be a regular non-symlink file: ${relPath}`)
    }
    if (st.value.size > MAX_READ_BYTES) {
      throw new Error(`file exceeds ${MAX_READ_BYTES} byte calculation read limit: ${relPath}`)
    }
    const read = opened.value.boundary.readText(opened.value.rel)
    if (read.kind !== 'ok') throw new Error(describeFailure(read) ?? `cannot read calculation target: ${relPath}`)
    const content = read.value
    if (Buffer.byteLength(content, 'utf8') > MAX_READ_BYTES) {
      throw new Error(`file exceeds ${MAX_READ_BYTES} byte calculation read limit: ${relPath}`)
    }
    filesRead.push(canonical)
    return content
  }

  // The only host value that ever crosses the bridge: a string-in/string-out JSON envelope.
  // Host errors are caught here and serialized so no host Error prototype ever leaves.
  const hostBridge = (kind: unknown, arg: unknown): string => {
    try {
      if (typeof kind !== 'string' || typeof arg !== 'string') {
        return envelope({ ok: false, error: 'invalid calculation bridge request' })
      }
      if (kind === 'readText') return envelope({ ok: true, value: readText(arg) })
      return envelope({ ok: false, error: `unknown calculation helper: ${kind}` })
    } catch (error) {
      return envelope({ ok: false, error: describeError(error) })
    }
  }

  const { port1, port2 } = new MessageChannel()
  const ctrl = new Int32Array(new SharedArrayBuffer(4))

  return new Promise<OfflineCalcResult>((resolveResult) => {
    let worker: Worker | undefined
    let workerError: string | undefined
    let settled = false
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined
    let memoryWatchdogTimer: ReturnType<typeof setInterval> | undefined

    const onAbort = (): void => {
      settle({ ok: false, error: 'calculation aborted', filesRead })
    }

    const settle = (result: OfflineCalcResult): void => {
      if (settled) return
      settled = true
      if (deadlineTimer !== undefined) {
        clearTimeout(deadlineTimer)
        deadlineTimer = undefined
      }
      if (memoryWatchdogTimer !== undefined) {
        clearInterval(memoryWatchdogTimer)
        memoryWatchdogTimer = undefined
      }
      options.signal?.removeEventListener('abort', onAbort)
      port1.removeAllListeners()
      try { port1.close() } catch {}
      try { port2.close() } catch {}
      Atomics.store(ctrl, 0, WORKER_WAIT_READY)
      Atomics.notify(ctrl, 0)
      if (worker !== undefined) {
        void worker.terminate().catch(() => {}).finally(() => {
          resolveResult(result)
        })
      } else {
        resolveResult(result)
      }
    }

    try {
      worker = new Worker(CALC_WORKER_SOURCE, {
        eval: true,
        execArgv: [],
        resourceLimits: WORKER_RESOURCE_LIMITS,
        workerData: {
          code,
          timeoutMs,
          maxErrorChars: MAX_ERROR_CHARS,
          maxResultBytes: MAX_RESULT_BYTES,
          bootstrapSource: CALC_BOOTSTRAP,
          port: port2,
          ctrlBuffer: ctrl.buffer,
        },
        transferList: [port2],
      })

      options.signal?.addEventListener('abort', onAbort, { once: true })
      if (options.signal?.aborted === true) {
        settle({ ok: false, error: 'calculation aborted', filesRead })
        return
      }

      deadlineTimer = setTimeout(() => {
        settle({ ok: false, error: workerError ?? `calculation timed out after ${timeoutMs}ms`, filesRead })
      }, timeoutMs + WORKER_OVERHEAD_MS)

      // Node/V8 quirk: an inherited `--max-old-space-size` in NODE_OPTIONS overrides Worker
      // `maxOldGenerationSizeMb`. Track whole-process RSS growth as a fallback bound while this
      // isolated worker runs, so a heap bomb cannot grow the host process to several gigabytes.
      const rssBaseline = process.memoryUsage().rss
      memoryWatchdogTimer = setInterval(() => {
        if (settled) return
        const growth = process.memoryUsage().rss - rssBaseline
        if (growth > WORKER_RSS_WATCHDOG_BYTES) {
          workerError ??= `calculation exceeded memory limit (RSS grew by ${String(Math.round(growth / (1024 * 1024)))} MiB)`
          settle({ ok: false, error: workerError, filesRead })
        }
      }, WORKER_RSS_POLL_MS)

      port1.on('message', (msg: unknown) => {
        if (settled || msg === null || typeof msg !== 'object') return
        const payload = msg as { type?: unknown; kind?: unknown; arg?: unknown; outcome?: unknown }
        if (payload.type === 'read') {
          const resp = hostBridge(payload.kind, payload.arg)
          try { port1.postMessage(resp) } catch {}
          Atomics.store(ctrl, 0, WORKER_WAIT_READY)
          Atomics.notify(ctrl, 0)
          return
        }
        if (payload.type === 'done') {
          const outcome = payload.outcome as WorkerOutcome | undefined
          if (!outcome || !outcome.ok || typeof outcome.raw !== 'string') {
            settle({
              ok: false,
              error: outcome?.error ?? workerError ?? 'calculation failed',
              filesRead,
            })
            return
          }
          try {
            const decoded = JSON.parse(outcome.raw) as { ok?: unknown; result?: unknown; error?: unknown }
            if (decoded.ok !== true) {
              settle({
                ok: false,
                error: typeof decoded.error === 'string' ? decoded.error : 'calculation failed',
                filesRead,
              })
              return
            }
            settle({ ok: true, result: decoded.result === undefined ? null : decoded.result, filesRead })
          } catch (error) {
            settle({ ok: false, error: describeError(error), filesRead })
          }
        }
      })

      port1.on('messageerror', () => {
        workerError ??= 'calculation bridge message error'
        settle({ ok: false, error: workerError, filesRead })
      })

      worker.on('error', (err) => {
        workerError ??= describeError(err)
        settle({ ok: false, error: workerError, filesRead })
      })

      worker.on('exit', (exitCode) => {
        // Let any already-queued port message (the `done` envelope posted before exit) deliver first.
        setTimeout(() => {
          if (!settled) {
            settle({
              ok: false,
              error: workerError ?? (exitCode === 0 ? 'calculation exited without result' : `calculation worker exited with code ${String(exitCode)}`),
              filesRead,
            })
          }
        }, 50)
      })
    } catch (error) {
      settle({ ok: false, error: describeError(error), filesRead })
    }
  })
}
