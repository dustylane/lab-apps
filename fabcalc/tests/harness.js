/* FabCalc test harness — runs identically in Node (tests/run-tests.js) and the browser (tests/test.html). */
(function (G) {
  'use strict';
  var results = [], current = 'general';
  function fmt(v) { try { return typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v); } catch (e) { return String(v); } }
  var T = {
    suite: function (name, fn) { current = name; try { fn(); } catch (e) { results.push({ suite: name, name: '(suite crashed)', ok: false, msg: e && e.stack || String(e) }); } },
    test: function (name, fn) {
      try { fn(); results.push({ suite: current, name: name, ok: true }); }
      catch (e) { results.push({ suite: current, name: name, ok: false, msg: e && e.message || String(e) }); }
    },
    ok: function (cond, msg) { if (!cond) throw new Error(msg || 'expected truthy'); },
    eq: function (a, b, msg) { if (a !== b) throw new Error((msg ? msg + ': ' : '') + 'expected ' + fmt(b) + ', got ' + fmt(a)); },
    near: function (a, b, tol, msg) { if (!(Math.abs(a - b) <= (tol == null ? 1e-6 : tol))) throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ' ±' + tol + ', got ' + a); },
    rel: function (a, b, pct, msg) { if (!(Math.abs(a - b) <= Math.abs(b) * pct / 100)) throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ' within ' + pct + '%, got ' + a); },
    empty: function (arr, msg) { if (arr && arr.length) throw new Error((msg ? msg + ': ' : '') + arr.slice(0, 5).join(' | ')); },
    results: results,
    // deterministic RNG for fuzz tests
    rng: function (seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  };
  G.T = T;
})(typeof globalThis !== 'undefined' ? globalThis : window);
