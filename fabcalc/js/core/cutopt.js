/* FabCalc — cut optimization.
 * 1D (linear stock): cost-minimizing cutting stock with saw kerf and end trim.
 * 2D (sheet stock): guillotine packing (table/track-saw realistic) with kerf, optional grain lock.
 * All lengths in inches. */
(function (FC) {
  'use strict';
  var EPS = 1e-6;
  var Q = 64; // discretization for knapsack: 1/64"

  function usableLen(stockLen, trim) { return stockLen - 2 * (trim || 0); }
  function barUsed(lens, kerf) {
    if (!lens.length) return 0;
    var s = 0; for (var i = 0; i < lens.length; i++) s += lens[i];
    return s + kerf * (lens.length - 1);
  }
  function fits(lens, kerf, usable) { return barUsed(lens, kerf) <= usable + EPS; }

  // Choose cheapest stock option that fits these piece lengths
  function cheapestFit(lens, options, kerf, trim) {
    var best = null;
    options.forEach(function (o) {
      if (fits(lens, kerf, usableLen(o.len, trim)) && (!best || o.price < best.price - EPS || (Math.abs(o.price - best.price) < EPS && o.len < best.len))) best = o;
    });
    return best;
  }

  function ffd(pieces, opt, kerf, trim) {
    var sorted = pieces.slice().sort(function (a, b) { return b.len - a.len; });
    var bars = [];
    sorted.forEach(function (p) {
      for (var i = 0; i < bars.length; i++) {
        var lens = bars[i].pieces.map(function (q) { return q.len; }).concat([p.len]);
        if (fits(lens, kerf, usableLen(bars[i].stock.len, trim))) { bars[i].pieces.push(p); return; }
      }
      bars.push({ stock: opt, pieces: [p] });
    });
    return bars;
  }

  function bfd(pieces, opt, kerf, trim) { // best fit decreasing
    var sorted = pieces.slice().sort(function (a, b) { return b.len - a.len; });
    var bars = [];
    sorted.forEach(function (p) {
      var bi = -1, bestLeft = Infinity;
      for (var i = 0; i < bars.length; i++) {
        var lens = bars[i].pieces.map(function (q) { return q.len; }).concat([p.len]);
        var left = usableLen(bars[i].stock.len, trim) - barUsed(lens, kerf);
        if (left >= -EPS && left < bestLeft) { bestLeft = left; bi = i; }
      }
      if (bi >= 0) bars[bi].pieces.push(p); else bars.push({ stock: opt, pieces: [p] });
    });
    return bars;
  }

  // Knapsack: choose subset maximizing used length that fits capacity.
  function bestSubset(pieces, usable, kerf) {
    var cap = Math.floor((usable + kerf + EPS) * Q);
    if (cap <= 0) return [];
    var n = pieces.length;
    var reach = new Uint8Array(cap + 1), from = new Int32Array(cap + 1).fill(-1), prev = new Int32Array(cap + 1);
    reach[0] = 1;
    // Deduplicate identical lengths to speed up? keep simple; n is small in practice
    for (var i = 0; i < n; i++) {
      var w = Math.ceil((pieces[i].len + kerf) * Q - EPS);
      if (w > cap) continue;
      for (var c = cap; c >= w; c--) {
        if (!reach[c] && reach[c - w]) { reach[c] = 1; from[c] = i; prev[c] = c - w; }
      }
    }
    var top = cap; while (top > 0 && !reach[top]) top--;
    var chosen = [];
    while (top > 0) { chosen.push(from[top]); top = prev[top]; }
    var picked = chosen.map(function (i) { return pieces[i]; });
    // exact float verification (rounding was conservative, but double-check)
    if (!fits(picked.map(function (p) { return p.len; }), kerf, usable)) {
      picked.sort(function (a, b) { return a.len - b.len; });
      while (picked.length && !fits(picked.map(function (p) { return p.len; }), kerf, usable)) picked.shift();
    }
    return picked;
  }

  function greedyKnapsack(pieces, options, kerf, trim) {
    var remaining = pieces.slice().sort(function (a, b) { return b.len - a.len; });
    var bars = [];
    var guard = 0;
    while (remaining.length && guard++ < 10000) {
      // If everything fits in one bar, pick cheapest that fits all
      var all = cheapestFit(remaining.map(function (p) { return p.len; }), options, kerf, trim);
      if (all) { bars.push({ stock: all, pieces: remaining.slice() }); remaining = []; break; }
      var best = null;
      options.forEach(function (o) {
        var sub = bestSubset(remaining, usableLen(o.len, trim), kerf);
        if (!sub.length) return;
        var used = sub.reduce(function (s, p) { return s + p.len; }, 0);
        var score = used / Math.max(o.price, 0.01);
        if (!best || score > best.score + EPS || (Math.abs(score - best.score) < EPS && used > best.used)) best = { stock: o, sub: sub, score: score, used: used };
      });
      if (!best) break;
      bars.push({ stock: best.stock, pieces: best.sub });
      var ids = {}; best.sub.forEach(function (p) { ids[p._i] = 1; });
      remaining = remaining.filter(function (p) { return !ids[p._i]; });
    }
    return bars;
  }

  function downsize(bars, options, kerf, trim) {
    return bars.map(function (b) {
      var c = cheapestFit(b.pieces.map(function (p) { return p.len; }), options, kerf, trim);
      return c && c.price < b.stock.price - EPS ? { stock: c, pieces: b.pieces } : b;
    });
  }

  function cost(bars) { return bars.reduce(function (s, b) { return s + b.stock.price; }, 0); }
  function waste(bars, kerf, trim) {
    return bars.reduce(function (s, b) { return s + usableLen(b.stock.len, trim) - barUsed(b.pieces.map(function (p) { return p.len; }), kerf); }, 0);
  }

  /** Optimize linear cuts.
   * pieces: [{id, len, label, ...}]; options: [{len, price, source, label}]
   * opts: {kerf, trim, minOffcut}
   * returns {bars:[{stock, cuts:[{piece, offset}], leftover, offcut}], unplaced:[piece], cost, waste, usedLen} */
  function optimizeLinear(pieces, options, opts) {
    opts = opts || {};
    var kerf = opts.kerf || 0, trim = opts.trim || 0, minOffcut = opts.minOffcut == null ? 12 : opts.minOffcut;
    options = (options || []).filter(function (o) { return o.len > 0 && isFinite(o.price); });
    var maxUsable = options.reduce(function (m, o) { return Math.max(m, usableLen(o.len, trim)); }, 0);
    var tagged = pieces.map(function (p, i) { var q = Object.assign({}, p); q._i = i; return q; });
    var unplaced = tagged.filter(function (p) { return !(p.len > 0) || p.len > maxUsable + EPS; });
    var ok = tagged.filter(function (p) { return p.len > 0 && p.len <= maxUsable + EPS; });
    var candidates = [];
    if (ok.length && options.length) {
      options.forEach(function (o) {
        var fitting = ok.every(function (p) { return p.len <= usableLen(o.len, trim) + EPS; });
        if (!fitting) return;
        candidates.push(downsize(ffd(ok, o, kerf, trim), options, kerf, trim));
        candidates.push(downsize(bfd(ok, o, kerf, trim), options, kerf, trim));
      });
      // mixed: largest stock FFD then downsize
      var largest = options.reduce(function (m, o) { return o.len > m.len ? o : m; }, options[0]);
      candidates.push(downsize(ffd(ok, largest, kerf, trim), options, kerf, trim));
      if (ok.length <= 400) candidates.push(downsize(greedyKnapsack(ok, options, kerf, trim), options, kerf, trim));
    }
    var best = null;
    candidates.forEach(function (c) {
      var placed = c.reduce(function (s, b) { return s + b.pieces.length; }, 0);
      if (placed !== ok.length) return;
      var k = { bars: c, cost: cost(c), waste: waste(c, kerf, trim) };
      if (!best || k.cost < best.cost - 0.005 || (Math.abs(k.cost - best.cost) <= 0.005 && (k.waste < best.waste - EPS || (Math.abs(k.waste - best.waste) <= EPS && c.length < best.bars.length)))) best = k;
    });
    var bars = best ? best.bars : [];
    // Layout: sort bars (longest stock first), pieces longest first; compute offsets
    bars = bars.map(function (b) {
      var ps = b.pieces.slice().sort(function (a, c) { return c.len - a.len; });
      var off = trim, cuts = [];
      ps.forEach(function (p, idx) { cuts.push({ piece: stripTag(p), offset: off }); off += p.len + kerf; });
      var used = barUsed(ps.map(function (p) { return p.len; }), kerf);
      var leftover = Math.max(0, usableLen(b.stock.len, trim) - used - (ps.length ? kerf : 0));
      if (usableLen(b.stock.len, trim) - used < kerf) leftover = Math.max(0, usableLen(b.stock.len, trim) - used);
      return { stock: b.stock, cuts: cuts, used: used, leftover: leftover, offcut: leftover >= minOffcut };
    }).sort(function (a, b) { return b.stock.len - a.stock.len || b.used - a.used; });
    var usedLen = pieces.reduce(function (s, p) { return s + (p.len > 0 ? p.len : 0); }, 0);
    return {
      bars: bars, unplaced: unplaced.map(stripTag),
      cost: bars.reduce(function (s, b) { return s + b.stock.price; }, 0),
      stockLen: bars.reduce(function (s, b) { return s + b.stock.len; }, 0),
      usedLen: usedLen - unplaced.reduce(function (s, p) { return s + (p.len > 0 ? p.len : 0); }, 0),
      kerf: kerf, trim: trim
    };
  }
  function stripTag(p) { var q = Object.assign({}, p); delete q._i; return q; }

  /** Validate a linear result — used by tests and by the app's self-check. Returns array of error strings. */
  function validateLinear(pieces, res) {
    var errs = [];
    var count = {};
    res.bars.forEach(function (b, bi) {
      var usable = usableLen(b.stock.len, res.trim);
      var lens = b.cuts.map(function (c) { return c.piece.len; });
      if (!fits(lens, res.kerf, usable)) errs.push('bar ' + bi + ' overfilled');
      var prevEnd = -Infinity;
      b.cuts.slice().sort(function (a, c) { return a.offset - c.offset; }).forEach(function (c) {
        if (c.offset < res.trim - EPS) errs.push('bar ' + bi + ' cut before trim');
        if (c.offset < prevEnd + res.kerf - EPS && prevEnd > -Infinity) errs.push('bar ' + bi + ' overlapping cuts');
        if (c.offset + c.piece.len > b.stock.len - res.trim + EPS) errs.push('bar ' + bi + ' cut past end');
        prevEnd = c.offset + c.piece.len;
        count[c.piece.id] = (count[c.piece.id] || 0) + 1;
      });
    });
    res.unplaced.forEach(function (p) { count[p.id] = (count[p.id] || 0) + 1; });
    pieces.forEach(function (p) { if (count[p.id] !== 1) errs.push('piece ' + p.id + ' placed ' + (count[p.id] || 0) + 'x'); });
    return errs;
  }

  // ---------------- 2D guillotine ----------------
  function pack2DOnce(pieces, sheet, kerf, sortFn, fitRule, splitRule) {
    var order = pieces.slice().sort(sortFn);
    var sheets = [];
    function newSheet() { var s = { stock: sheet, free: [{ x: 0, y: 0, w: sheet.w, h: sheet.h }], placed: [] }; sheets.push(s); return s; }
    function tryPlace(s, p) {
      var best = null;
      s.free.forEach(function (r, ri) {
        [false, true].forEach(function (rot) {
          if (rot && !p.canRotate) return;
          var w = rot ? p.h : p.w, h = rot ? p.w : p.h;
          if (w <= r.w + EPS && h <= r.h + EPS) {
            var score = fitRule === 'bssf' ? Math.min(r.w - w, r.h - h) : fitRule === 'blsf' ? Math.max(r.w - w, r.h - h) : (r.w * r.h - w * h);
            var tie = r.y * 1e4 + r.x;
            if (!best || score < best.score - EPS || (Math.abs(score - best.score) <= EPS && tie < best.tie)) best = { ri: ri, rot: rot, w: w, h: h, score: score, tie: tie };
          }
        });
      });
      if (!best) return false;
      var r = s.free[best.ri];
      s.free.splice(best.ri, 1);
      s.placed.push({ piece: p, x: r.x, y: r.y, w: best.w, h: best.h, rot: best.rot });
      var rw = r.w - best.w - kerf, rh = r.h - best.h - kerf;
      var horiz; // true: split along horizontal line (full-width top strip)
      if (splitRule === 'sas') horiz = r.w - best.w < r.h - best.h; // shorter axis split
      else if (splitRule === 'las') horiz = r.w - best.w >= r.h - best.h;
      else horiz = (r.w * (r.h - best.h)) > ((r.w - best.w) * r.h); // maximize larger free area
      var a, b;
      if (horiz) {
        a = { x: r.x + best.w + kerf, y: r.y, w: rw, h: best.h };
        b = { x: r.x, y: r.y + best.h + kerf, w: r.w, h: rh };
      } else {
        a = { x: r.x + best.w + kerf, y: r.y, w: rw, h: r.h };
        b = { x: r.x, y: r.y + best.h + kerf, w: best.w, h: rh };
      }
      [a, b].forEach(function (f) { if (f.w > EPS && f.h > EPS) s.free.push(f); });
      return true;
    }
    for (var i = 0; i < order.length; i++) {
      var p = order[i], done = false;
      for (var j = 0; j < sheets.length && !done; j++) done = tryPlace(sheets[j], p);
      if (!done) { var s = newSheet(); if (!tryPlace(s, p)) { sheets.pop(); return null; } }
    }
    return sheets;
  }

  var SORTS = [
    function (a, b) { return b.w * b.h - a.w * a.h; },
    function (a, b) { return Math.max(b.w, b.h) - Math.max(a.w, a.h); },
    function (a, b) { return b.w - a.w || b.h - a.h; },
    function (a, b) { return b.h - a.h || b.w - a.w; },
    function (a, b) { return (b.w + b.h) - (a.w + a.h); }
  ];

  function fitsSheet(p, s) { return (p.w <= s.w + EPS && p.h <= s.h + EPS) || (p.canRotate && p.h <= s.w + EPS && p.w <= s.h + EPS); }

  /** Optimize sheet cuts. pieces: [{id, w (along sheet length), h, canRotate, label}], options: [{w, h, price, source}]
   * opts: {kerf, trim (edge trim all sides)} */
  function optimizeSheets(pieces, options, opts) {
    opts = opts || {};
    var kerf = opts.kerf || 0, trim = opts.trim || 0;
    options = (options || []).filter(function (o) { return o.w > 0 && o.h > 0 && isFinite(o.price); });
    var eff = options.map(function (o) { return { w: o.w - 2 * trim, h: o.h - 2 * trim, src: o }; });
    var unplaced = pieces.filter(function (p) { return !eff.some(function (e) { return fitsSheet(p, e); }); });
    var ok = pieces.filter(function (p) { return unplaced.indexOf(p) < 0; });
    var best = null;
    function consider(sheets) {
      if (!sheets) return;
      var c = sheets.reduce(function (s, sh) { return s + sh.stock.src.price; }, 0);
      var last = sheets[sheets.length - 1];
      var lastFill = last ? last.placed.reduce(function (s, q) { return s + q.w * q.h; }, 0) : 0;
      if (!best || c < best.cost - 0.005 || (Math.abs(c - best.cost) <= 0.005 && (sheets.length < best.sheets.length || (sheets.length === best.sheets.length && lastFill < best.lastFill)))) best = { sheets: sheets, cost: c, lastFill: lastFill };
    }
    if (ok.length) {
      eff.forEach(function (e) {
        if (!ok.every(function (p) { return fitsSheet(p, e); })) return;
        SORTS.forEach(function (sf) {
          ['baf', 'bssf', 'blsf'].forEach(function (fr) {
            ['sas', 'las', 'max'].forEach(function (sr) {
              var r = pack2DOnce(ok, e, kerf, sf, fr, sr);
              if (r) {
                // try to downsize each sheet to a cheaper option
                r = r.map(function (sh) {
                  var ps = sh.placed.map(function (q) { return q.piece; });
                  var alt = null;
                  eff.forEach(function (e2) {
                    if (e2.src.price >= sh.stock.src.price - EPS) return;
                    if (!ps.every(function (p) { return fitsSheet(p, e2); })) return;
                    var rr = pack2DOnce(ps, e2, kerf, sf, fr, sr);
                    if (rr && rr.length === 1 && (!alt || e2.src.price < alt.stock.src.price)) alt = rr[0];
                  });
                  return alt || sh;
                });
                consider(r);
              }
            });
          });
        });
      });
    }
    var sheets = best ? best.sheets.map(function (sh) {
      return {
        stock: sh.stock.src, trim: trim,
        placed: sh.placed.map(function (q) { return { piece: q.piece, x: q.x + trim, y: q.y + trim, w: q.w, h: q.h, rot: q.rot }; }),
        usedArea: sh.placed.reduce(function (s, q) { return s + q.w * q.h; }, 0)
      };
    }) : [];
    return {
      sheets: sheets, unplaced: unplaced, kerf: kerf, trim: trim,
      cost: sheets.reduce(function (s, sh) { return s + sh.stock.price; }, 0),
      areaUsed: sheets.reduce(function (s, sh) { return s + sh.usedArea; }, 0),
      areaStock: sheets.reduce(function (s, sh) { return s + sh.stock.w * sh.stock.h; }, 0)
    };
  }

  function validateSheets(pieces, res) {
    var errs = [], count = {};
    res.sheets.forEach(function (sh, si) {
      sh.placed.forEach(function (a, i) {
        count[a.piece.id] = (count[a.piece.id] || 0) + 1;
        if (a.x < res.trim - EPS || a.y < res.trim - EPS || a.x + a.w > sh.stock.w - res.trim + EPS || a.y + a.h > sh.stock.h - res.trim + EPS) errs.push('sheet ' + si + ' piece out of bounds');
        var pw = a.rot ? a.piece.h : a.piece.w, ph = a.rot ? a.piece.w : a.piece.h;
        if (Math.abs(pw - a.w) > EPS || Math.abs(ph - a.h) > EPS) errs.push('sheet ' + si + ' piece size mismatch');
        if (a.rot && !a.piece.canRotate) errs.push('sheet ' + si + ' grain-locked piece rotated');
        for (var j = i + 1; j < sh.placed.length; j++) {
          var b = sh.placed[j];
          var sepX = a.x + a.w + res.kerf <= b.x + EPS || b.x + b.w + res.kerf <= a.x + EPS;
          var sepY = a.y + a.h + res.kerf <= b.y + EPS || b.y + b.h + res.kerf <= a.y + EPS;
          if (!sepX && !sepY) errs.push('sheet ' + si + ' overlap/kerf violation');
        }
      });
    });
    res.unplaced.forEach(function (p) { count[p.id] = (count[p.id] || 0) + 1; });
    pieces.forEach(function (p) { if (count[p.id] !== 1) errs.push('piece ' + p.id + ' placed ' + (count[p.id] || 0) + 'x'); });
    return errs;
  }

  FC.cutopt = { optimizeLinear: optimizeLinear, validateLinear: validateLinear, optimizeSheets: optimizeSheets, validateSheets: validateSheets, barUsed: barUsed };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
