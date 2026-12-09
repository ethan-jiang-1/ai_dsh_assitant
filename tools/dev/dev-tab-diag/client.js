;(function () {
  var facade = globalThis.__ModuleLoader__
  if (!facade || typeof facade.load !== 'function') return

  facade.load({
    id: '@dsh-dev/tab-diag',
    factory: function () {
      var RING_LIMIT = 40
      var events = []
      var recentKeys = Object.create(null)

      function redact(text) {
        if (typeof text !== 'string') return ''
        return text
          .replace(/((?:[?&]|\b)token=)[^\s&"'<>]+/gi, '$1<redacted>')
          .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1<redacted>')
          .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-<redacted>')
      }

      function currentSessionId() {
        try {
          var path = String(window.location.pathname || '')
          var m = /\/sessions\/([^/?#]+)/.exec(path)
          if (m && m[1]) return decodeURIComponent(m[1])
          var params = new URLSearchParams(window.location.search || '')
          var fromQuery = params.get('session') || params.get('sessionId') || ''
          if (fromQuery) return fromQuery
          var activeEl = document.querySelector && document.querySelector('[data-session-id]')
          return activeEl ? String(activeEl.getAttribute('data-session-id') || '') : ''
        } catch (_err) {
          return ''
        }
      }

      function pushEvent(kind, message, detail) {
        var msg = redact(String(message || '')).replace(/\s+/g, ' ').trim().slice(0, 400)
        if (!msg) return
        var now = Date.now()
        var dedupeKey = kind + ':' + msg
        if (recentKeys[dedupeKey] && now - recentKeys[dedupeKey] < 3000) return
        recentKeys[dedupeKey] = now

        var payload = {
          ts: new Date(now).toISOString(),
          kind: kind,
          message: msg,
          sessionId: currentSessionId(),
          path: redact(String(window.location.pathname || '') + String(window.location.search || '')),
          detail: detail ? redact(String(detail)).slice(0, 300) : '',
        }
        events.push(payload)
        if (events.length > RING_LIMIT) events.shift()

        try {
          var target = new URL('api/dev-diag/event', document.baseURI).toString()
          var origFetch = globalThis.__DSH_DEV_DIAG_RAW_FETCH__ || window.fetch
          void origFetch.call(window, target, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
            keepalive: true,
          }).catch(function () {})
        } catch (_err) {}
      }

      function ensureTitleTag() {
        try {
          var port = window.location.port || 'web'
          var tag = '[dev:' + port + ']'
          var title = String(document.title || '')
          if (title.indexOf(tag) === 0) return
          var cleaned = title.replace(/^\[dev:[^\]]+\]\s*/u, '')
          document.title = cleaned ? tag + ' ' + cleaned : tag
        } catch (_err) {}
      }

      var ALERT_STATUS_TEXT_RE = /占用|error|fail|失败|拒绝|异常|in use|denied|unavailable/i

      function isAlertElement(el) {
        if (!el || !el.getAttribute) return false
        var role = el.getAttribute('role')
        var cls = typeof el.className === 'string' ? el.className : ''
        var text = el.textContent || ''
        if (role === 'alert') return true
        if (role === 'status' && ALERT_STATUS_TEXT_RE.test(text)) return true
        if (el.hasAttribute && el.hasAttribute('data-sonner-toast')) return true
        if (/\bdsha-toast\b/i.test(cls)) return true
        return /\btoast\b/i.test(cls) && ALERT_STATUS_TEXT_RE.test(text)
      }

      function scanAlertsInNode(node) {
        if (!node) return
        if (node.nodeType === 3) {
          var host = node.parentElement && node.parentElement.closest &&
            node.parentElement.closest('[role="alert"], [role="status"], [data-sonner-toast], .dsha-toast')
          if (host && isAlertElement(host)) {
            var hostCls = typeof host.className === 'string' ? host.className : ''
            pushEvent('ui-alert', host.textContent || '', hostCls)
          }
          return
        }
        if (node.nodeType !== 1) return
        var el = node
        try {
          if (isAlertElement(el)) {
            pushEvent('ui-alert', el.textContent || '', typeof el.className === 'string' ? el.className : '')
            return
          }
          if (el.querySelectorAll) {
            var nested = el.querySelectorAll('[role="alert"], [role="status"], [data-sonner-toast], .dsha-toast')
            for (var i = 0; i < nested.length; i += 1) {
              var n = nested[i]
              if (isAlertElement(n)) {
                pushEvent('ui-alert', n.textContent || '', typeof n.className === 'string' ? n.className : '')
              }
            }
          }
        } catch (_err) {}
      }

      return {
        inject: [],
        apply: function (ctx) {
          globalThis.__DSH_DEV_DIAG__ = {
            events: function () { return events.slice() },
          }

          ctx.effect(function () {
            ensureTitleTag()

            var onError = function (ev) {
              var msg = ev && ev.message ? ev.message : 'window error'
              pushEvent('window-error', msg, ev && ev.filename ? ev.filename + ':' + ev.lineno : '')
            }
            var onRejection = function (ev) {
              var reason = ev && ev.reason
              var msg = reason instanceof Error ? reason.message : String(reason || 'unhandled rejection')
              pushEvent('unhandled-rejection', msg, '')
            }
            window.addEventListener('error', onError)
            window.addEventListener('unhandledrejection', onRejection)

            var rawFetch = window.fetch
            globalThis.__DSH_DEV_DIAG_RAW_FETCH__ = rawFetch
            var wrappedFetch = function (input, init) {
              var urlStr = typeof input === 'string' ? input : (input && input.url ? String(input.url) : '')
              var isSelfDiag = urlStr.indexOf('/api/dev-diag/') !== -1 || urlStr.indexOf('api/dev-diag/') !== -1
              return rawFetch.apply(this, arguments).then(
                function (res) {
                  if (!isSelfDiag && res && res.status >= 400) {
                    pushEvent('http-error', 'HTTP ' + res.status + ' ' + redact(urlStr), '')
                  }
                  return res
                },
                function (err) {
                  if (!isSelfDiag) {
                    pushEvent('fetch-throw', redact(urlStr) + ': ' + (err && err.message ? err.message : String(err)), '')
                  }
                  throw err
                },
              )
            }
            window.fetch = wrappedFetch

            var origConsoleError = typeof console !== 'undefined' ? console.error : undefined
            var origConsoleWarn = typeof console !== 'undefined' ? console.warn : undefined
            var formatConsoleArgs = function (args) {
              var parts = []
              for (var k = 0; k < args.length; k += 1) {
                var item = args[k]
                if (item instanceof Error) parts.push(item.message || String(item))
                else if (typeof item === 'string') parts.push(item)
                else {
                  try { parts.push(JSON.stringify(item)) } catch (_e) { parts.push(String(item)) }
                }
              }
              return parts.join(' ')
            }
            var wrappedConsoleError = origConsoleError
              ? function () {
                  pushEvent('console-error', formatConsoleArgs(arguments), '')
                  return origConsoleError.apply(console, arguments)
                }
              : undefined
            var wrappedConsoleWarn = origConsoleWarn
              ? function () {
                  pushEvent('console-warn', formatConsoleArgs(arguments), '')
                  return origConsoleWarn.apply(console, arguments)
                }
              : undefined
            if (wrappedConsoleError) console.error = wrappedConsoleError
            if (wrappedConsoleWarn) console.warn = wrappedConsoleWarn

            var OrigWebSocket = typeof window.WebSocket === 'function' ? window.WebSocket : undefined
            var wrappedWebSocket = OrigWebSocket
              ? function (url, protocols) {
                  var ws = protocols !== undefined
                    ? new OrigWebSocket(url, protocols)
                    : new OrigWebSocket(url)
                  var urlText = String(url || '')
                  if (urlText.indexOf('remote.mux') !== -1 || urlText.indexOf('/api/') !== -1) {
                    var safeUrl = redact(urlText)
                    if (typeof ws.addEventListener === 'function') {
                      ws.addEventListener('error', function () {
                        pushEvent('ws-error', 'WebSocket error ' + safeUrl, '')
                      })
                      ws.addEventListener('close', function (ev) {
                        var code = ev && typeof ev.code === 'number' ? ev.code : 0
                        if (code !== 1000 && code !== 1001) {
                          var reason = ev && ev.reason ? ' reason=' + redact(String(ev.reason)) : ''
                          pushEvent('ws-close', 'WebSocket closed code=' + code + ' ' + safeUrl + reason, '')
                        }
                      })
                      ws.addEventListener('message', function (ev) {
                        if (!ev || typeof ev.data !== 'string') return
                        if (ev.data.indexOf('"error"') === -1) return
                        try {
                          var msg = JSON.parse(ev.data)
                          var rpcErr = (msg && msg.error) || (msg && msg.result && msg.result.error)
                          if (rpcErr && typeof rpcErr === 'object') {
                            var errText = rpcErr.message || JSON.stringify(rpcErr)
                            pushEvent('rpc-error', 'Remote mux RPC error ' + safeUrl + ': ' + errText, '')
                          }
                        } catch (_err) {}
                      })
                    }
                  }
                  return ws
                }
              : undefined
            if (wrappedWebSocket) {
              wrappedWebSocket.prototype = OrigWebSocket.prototype
              wrappedWebSocket.CONNECTING = OrigWebSocket.CONNECTING
              wrappedWebSocket.OPEN = OrigWebSocket.OPEN
              wrappedWebSocket.CLOSING = OrigWebSocket.CLOSING
              wrappedWebSocket.CLOSED = OrigWebSocket.CLOSED
              window.WebSocket = wrappedWebSocket
            }

            var bodyObserver
            var titleObserver
            if (typeof MutationObserver === 'function') {
              if (document.body) {
                bodyObserver = new MutationObserver(function (mutations) {
                  for (var i = 0; i < mutations.length; i += 1) {
                    var added = mutations[i].addedNodes
                    if (!added) continue
                    for (var j = 0; j < added.length; j += 1) {
                      scanAlertsInNode(added[j])
                    }
                  }
                })
                bodyObserver.observe(document.body, { childList: true, subtree: true })
              }
              var titleEl = document.querySelector('title')
              if (titleEl) {
                titleObserver = new MutationObserver(ensureTitleTag)
                titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true })
              }
            }

            return function () {
              window.removeEventListener('error', onError)
              window.removeEventListener('unhandledrejection', onRejection)
              if (window.fetch === wrappedFetch) window.fetch = rawFetch
              if (wrappedConsoleError && console.error === wrappedConsoleError) console.error = origConsoleError
              if (wrappedConsoleWarn && console.warn === wrappedConsoleWarn) console.warn = origConsoleWarn
              if (wrappedWebSocket && window.WebSocket === wrappedWebSocket) window.WebSocket = OrigWebSocket
              if (bodyObserver) bodyObserver.disconnect()
              if (titleObserver) titleObserver.disconnect()
            }
          }, 'dev-tab-diag.browser')
        },
      }
    },
  })
})()
