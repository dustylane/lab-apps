/* FabCalc — design model: parts, geometry, material keys, swaps, sheet-metal bend math, serialization. */
(function (FC) {
  'use strict';
  var C = FC.catalog;
  var AX = { X: 0, Y: 1, Z: 2 };
  var ROTS = ['XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'];
  var SCHEMA = 3;

  var _id = 0;
  function uid(prefix) { _id++; return (prefix || 'p') + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6) + _id.toString(36); }

  // ---------- sheet metal bend math (90° bends, outside dimensions) ----------
  /** Bend deduction for a 90° bend: BD = 2·OSSB − BA; OSSB = R + T; BA = (π/2)(R + K·T) */
  function bendDeduction(t, r, k, angleDeg) {
    var a = (angleDeg == null ? 90 : angleDeg) * Math.PI / 180;
    var ba = a * (r + k * t);
    var ossb = Math.tan(a / 2) * (r + t);
    return 2 * ossb - ba;
  }
  /** Flat blank width for a formed part with outside leg dims. */
  function flatWidth(legs, t, r, k) {
    var sum = legs.reduce(function (s, v) { return s + v; }, 0);
    return sum - (legs.length - 1) * bendDeduction(t, r, k, 90);
  }

  // ---------- material resolution ----------
  function smThick(alloy, gauge) { var tbl = C.SM_THICK[alloy] || C.SM_THICK.steel; return tbl[gauge]; }

  /** Local size [L, W, T] (bounding box in part space). */
  function localSize(p) {
    var m = p.mat;
    if (p.kind === 'linear') {
      if (m.family === 'wood') return [p.L, m.width, C.WOOD_THICK[m.thick].actual];
      if (m.family === 'metal') { var s = C.profileSection(m.profile) || { w: 1, h: 1 }; return [p.L, s.w, s.h]; }
    }
    if (p.kind === 'panel') {
      if (m.family === 'sheet') return [p.L, p.W, C.sheetActualThick(m.product, m.thick)];
      if (m.family === 'sm') {
        var t = smThick(m.alloy, m.gauge);
        if (p.form && p.form.legs && p.form.legs.length > 1) {
          var legs = p.form.legs;
          if (legs.length === 2) return [p.L, legs[0], legs[1]];
          return [p.L, legs[1], Math.max(legs[0], legs[2])];
        }
        return [p.L, p.W, t];
      }
    }
    if (p.kind === 'led') {
      var ch = C.CHANNELS[m.channel || 'none'];
      return [p.L, ch && ch.w ? ch.w : 0.4, ch && ch.h ? ch.h : 0.08];
    }
    return [p.L || 1, p.W || 1, 1];
  }

  function toWorld(rot, l, w, t) {
    var v = [0, 0, 0];
    v[AX[rot[0]]] = l; v[AX[rot[1]]] = w; v[AX[rot[2]]] = t;
    return v;
  }
  function worldSize(p) { var b = bbox(p); return [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]; }

  function partColor(p) {
    if (p.paint) return p.paint;
    if (p.roofing) return p.roofing.type === 'metal' ? '#9aa3a8' : (p.roofing.color || '#3f4448');
    var m = p.mat;
    if (m.family === 'wood') return (C.WOOD[m.species] || {}).color || '#c9a46c';
    if (m.family === 'sheet') return (C.SHEETS[m.product] || {}).color || '#d8c09a';
    if (m.family === 'metal' || m.family === 'sm') return (C.METALS[m.alloy] || {}).color || '#777';
    if (m.family === 'led') return (C.LED[m.product] || {}).color || '#ffe6a0';
    return '#999';
  }

  /** Solids for rendering & collision. Each solid is a convex hexahedron:
   *  {corners:[8 × [x,y,z]], min, max, color, emissive, aligned, part}
   *  Corner index bits: 4 = far end of length (L), 2 = far side of width (W), 1 = far side of thickness (T).
   *  p.taper = {axis:'W'|'T', a, b}: length is `a` at the near side of that axis and `b` at the far side (angle-cut end).
   *  p.tilt  = degrees of rotation about the world X axis through p.pos (+ raises the +Y end) — sloped rafters, roof decks. */
  function renderBoxes(p) {
    var color = partColor(p), rot = p.rot || 'XYZ';
    var th = (p.tilt || 0) * Math.PI / 180, ct = Math.cos(th), st = Math.sin(th);
    function solid(l0, w0, t0, l1, w1, t1, extra, taper) {
      var cs = [], mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (var i = 0; i < 8; i++) {
        var li = i & 4, wi = i & 2, ti = i & 1, l = li ? l1 : l0;
        if (li && taper) l = l0 + ((taper.axis === 'W' ? wi : ti) ? taper.b : taper.a);
        var v = toWorld(rot, l, wi ? w1 : w0, ti ? t1 : t0);
        var x = p.pos[0] + v[0], y = v[1], z = v[2];
        if (th) { var y2 = y * ct - z * st, z2 = y * st + z * ct; y = y2; z = z2; }
        var c = [x, p.pos[1] + y, p.pos[2] + z];
        cs.push(c);
        for (var k = 0; k < 3; k++) { if (c[k] < mn[k]) mn[k] = c[k]; if (c[k] > mx[k]) mx[k] = c[k]; }
      }
      var o = { corners: cs, min: mn, max: mx, color: color, part: p.id, aligned: !th && !taper };
      if (extra) Object.assign(o, extra);
      return o;
    }
    if (p.kind === 'panel' && p.mat.family === 'sm' && p.form && p.form.legs && p.form.legs.length > 1) {
      var t = smThick(p.mat.alloy, p.mat.gauge), legs = p.form.legs;
      if (legs.length === 2) return [solid(0, 0, 0, p.L, legs[0], t), solid(0, legs[0] - t, 0, p.L, legs[0], legs[1])];
      return [solid(0, 0, 0, p.L, legs[1], t), solid(0, 0, 0, p.L, t, legs[0]), solid(0, legs[1] - t, 0, p.L, legs[1], legs[2])];
    }
    if (p.kind === 'led') {
      var s = localSize(p), out = [];
      var hasCh = p.mat.channel && p.mat.channel !== 'none';
      if (hasCh) out.push(solid(0, 0, 0, p.L, s[1], s[2], { color: '#c9ced3' }));
      out.push(solid(0, s[1] * 0.25, hasCh ? s[2] * 0.9 : 0, p.L, s[1] * 0.75, s[2] * (hasCh ? 1.0 : 1), { emissive: true, color: color }));
      return out;
    }
    var ls = localSize(p), tp = validTaper(p);
    if (p.kind === 'panel' && p.holes && p.holes.length && (!tp || tp.axis === 'W')) return holeSolids(p, ls, tp, solid);
    return [solid(0, 0, 0, ls[0], ls[1], ls[2], null, tp)];
  }
  /** Panel with rectangular cut-outs (doors/windows): split into solid strips around the holes.
   *  holes: [{l0,l1,w0,w1}] in the panel's own length/width coordinates. Cut list still uses the full blank. */
  function holeSolids(p, ls, tp, solid) {
    var L = ls[0], Wd = ls[1], T = ls[2];
    function top(w) { return tp ? tp.a + (tp.b - tp.a) * w / Wd : L; }
    var hs = p.holes.map(function (h) { return { l0: Math.max(0, h.l0), l1: Math.min(L, h.l1), w0: Math.max(0, h.w0), w1: Math.min(Wd, h.w1) }; })
      .filter(function (h) { return h.l1 > h.l0 && h.w1 > h.w0; }).sort(function (a, b) { return a.w0 - b.w0; });
    var cuts = [0, Wd]; hs.forEach(function (h) { cuts.push(h.w0, h.w1); });
    cuts = cuts.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
    var out = [];
    for (var i = 0; i < cuts.length - 1; i++) {
      var w0 = cuts[i], w1 = cuts[i + 1]; if (w1 - w0 < 1e-6) continue;
      var mid = (w0 + w1) / 2, inCol = hs.filter(function (h) { return h.w0 <= mid && h.w1 >= mid; }).sort(function (a, b) { return a.l0 - b.l0; });
      var l = 0;
      inCol.forEach(function (h) { if (h.l0 - l > 1e-6) out.push(solid(l, w0, 0, h.l0, w1, T)); l = Math.max(l, h.l1); });
      var ta = top(w0) - l, tb = top(w1) - l;
      if (ta > 1e-6 || tb > 1e-6) out.push(tp ? solid(l, w0, 0, l + Math.max(ta, tb), w1, T, null, { axis: 'W', a: Math.max(ta, 1e-3), b: Math.max(tb, 1e-3) }) : solid(l, w0, 0, L, w1, T));
    }
    return out;
  }
  function validTaper(p) { var t = p.taper; return t && (t.axis === 'W' || t.axis === 'T') && t.a > 0 && t.b > 0 ? t : null; }
  function bbox(p) {
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    renderBoxes(p).forEach(function (s) { for (var k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], s.min[k]); mx[k] = Math.max(mx[k], s.max[k]); } });
    return { min: mn, max: mx };
  }

  // ---------- exact convex collision (separating axis theorem) ----------
  var FACE_IDX = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
  var EDGE_IDX = [[0, 4], [1, 5], [2, 6], [3, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 1], [2, 3], [4, 5], [6, 7]];
  function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vcross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function vnorm(a) { var l = Math.hypot(a[0], a[1], a[2]); return l < 1e-9 ? null : [a[0] / l, a[1] / l, a[2] / l]; }
  function faceNormal(cs, f) { // Newell's method — robust for tapered (non-planar-safe) quads
    var n = [0, 0, 0];
    for (var i = 0; i < 4; i++) { var a = cs[f[i]], b = cs[f[(i + 1) % 4]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
    return vnorm(n);
  }
  /** Penetration depth of two convex solids (>0 means they interpenetrate by at least that much on every axis). */
  function penetration(A, B) {
    var axes = [];
    [A, B].forEach(function (S) { FACE_IDX.forEach(function (f) { var n = faceNormal(S.corners, f); if (n) axes.push(n); }); });
    var ea = EDGE_IDX.map(function (e) { return vnorm(vsub(A.corners[e[1]], A.corners[e[0]])); }).filter(Boolean);
    var eb = EDGE_IDX.map(function (e) { return vnorm(vsub(B.corners[e[1]], B.corners[e[0]])); }).filter(Boolean);
    ea.forEach(function (a) { eb.forEach(function (b) { var c = vnorm(vcross(a, b)); if (c) axes.push(c); }); });
    var minOv = Infinity;
    for (var i = 0; i < axes.length; i++) {
      var ax = axes[i], a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (var j = 0; j < 8; j++) {
        var pa = A.corners[j][0] * ax[0] + A.corners[j][1] * ax[1] + A.corners[j][2] * ax[2];
        var pb = B.corners[j][0] * ax[0] + B.corners[j][1] * ax[1] + B.corners[j][2] * ax[2];
        if (pa < a0) a0 = pa; if (pa > a1) a1 = pa; if (pb < b0) b0 = pb; if (pb > b1) b1 = pb;
      }
      var ov = Math.min(a1, b1) - Math.max(a0, b0);
      if (ov < minOv) minOv = ov;
      if (minOv <= 0) return minOv;
    }
    return minOv;
  }
  function solidsCollide(A, B, tol) {
    for (var k = 0; k < 3; k++) if (Math.min(A.max[k], B.max[k]) - Math.max(A.min[k], B.min[k]) <= tol) return false;
    if (A.aligned && B.aligned) return true;
    return penetration(A, B) > tol;
  }

  function materialLabel(m) {
    if (m.family === 'wood') { var nw = C.woodNominalWidthFor(m.width); return (C.WOOD[m.species] || {}).label + ' ' + m.thick.replace('x', '') + 'x' + (nw || '?'); }
    if (m.family === 'metal') return (C.METALS[m.alloy] || {}).label + ' — ' + ((C.PROFILES[m.profile] || {}).label || m.profile);
    if (m.family === 'sheet') return (C.SHEETS[m.product] || {}).label + ' ' + (C.SHEET_THICK[m.thick] || {}).label;
    if (m.family === 'sm') return (C.METALS[m.alloy] || {}).label + ' sheet ' + m.gauge;
    if (m.family === 'led') return (C.LED[m.product] || {}).label;
    return '?';
  }

  // ---------- part factories ----------
  function makePart(kind, mat, L, opts) {
    opts = opts || {};
    var p = { id: uid(), name: opts.name || defaultName(kind, mat), kind: kind, mat: JSON.parse(JSON.stringify(mat)), L: L, pos: opts.pos || [0, 0, 0], rot: opts.rot || 'XYZ' };
    if (kind === 'panel') { p.W = opts.W || 12; p.grainLock = opts.grainLock !== false; }
    if (opts.form) p.form = opts.form;
    if (opts.group) p.group = opts.group;
    if (opts.ends) p.ends = opts.ends;
    if (opts.note) p.note = opts.note;
    if (opts.tilt) p.tilt = opts.tilt;
    if (opts.taper) p.taper = opts.taper;
    if (opts.paint) p.paint = opts.paint;
    if (opts.roofing) p.roofing = opts.roofing;
    if (opts.noFinish) p.noFinish = true;
    if (kind === 'led') { p.feedFt = opts.feedFt == null ? 10 : opts.feedFt; }
    return p;
  }
  function defaultName(kind, mat) {
    if (kind === 'led') return 'LED strip';
    if (mat.family === 'wood') return 'Board';
    if (mat.family === 'metal') { var pr = C.PROFILES[mat.profile]; return pr ? C.SHAPES[pr.shape] : 'Metal'; }
    if (mat.family === 'sheet') return 'Panel';
    if (mat.family === 'sm') return 'Sheet metal';
    return 'Part';
  }

  // ---------- cut pieces & stock keys ----------
  /** Returns list of cut-list pieces for a part: [{key, type:'linear'|'sheet', len | w,h, canRotate, note, ...}] */
  function cutNotes(p) {
    var n = [], t = validTaper(p);
    if (t) {
      var ls = localSize(p), across = t.axis === 'W' ? ls[1] : ls[2];
      var deg = Math.atan(Math.abs(t.a - t.b) / across) * 180 / Math.PI;
      n.push((p.kind === 'panel' ? 'cut edge on slope ' : 'angle-cut end ') + deg.toFixed(1) + '°: long ' + FC.units.fmt(Math.max(t.a, t.b), { style: 'in' }) + ' / short ' + FC.units.fmt(Math.min(t.a, t.b), { style: 'in' }));
    }
    if (p.note) n.push(p.note);
    return n.join('; ');
  }
  function piecesFor(p) {
    var r = piecesFor0(p), cn = cutNotes(p);
    if (cn) r.forEach(function (pc) { pc.note = [pc.note, cn].filter(Boolean).join('; '); });
    return r;
  }
  function piecesFor0(p) {
    var m = p.mat, out = [];
    var base = { partId: p.id, name: p.name, group: p.group || '' };
    if (p.kind === 'linear' && m.family === 'wood') {
      var nw = C.woodNominalWidthFor(m.width);
      var actual = nw ? C.WOOD_WIDTH[nw] : null;
      var notes = [];
      if (actual != null && m.width < actual - 1e-3) notes.push('rip to ' + FC.units.fmt(m.width, { style: 'in' }));
      out.push(Object.assign({ type: 'linear', key: 'wood|' + m.species + '|' + m.thick + '|' + (nw || 'X'), len: p.L, note: notes.join('; '), ends: p.ends || '', error: nw ? '' : 'Wider than widest standard board (11-1/4") — use a panel or split into boards' }, base));
    } else if (p.kind === 'linear' && m.family === 'metal') {
      out.push(Object.assign({ type: 'linear', key: 'metal|' + m.alloy + '|' + m.profile, len: p.L, ends: p.ends || '', note: '' }, base));
    } else if (p.kind === 'panel' && m.family === 'sheet') {
      var sp = C.SHEETS[m.product] || {};
      out.push(Object.assign({ type: 'sheet', key: 'sheet|' + m.product + '|' + m.thick, w: p.L, h: p.W, canRotate: !(sp.grain && p.grainLock !== false), note: sp.grain && p.grainLock !== false ? 'grain along length' : '' }, base));
    } else if (p.kind === 'panel' && m.family === 'sm') {
      var t = smThick(m.alloy, m.gauge), w = p.W, note = '';
      if (p.form && p.form.legs && p.form.legs.length > 1) {
        var r = p.form.r == null ? t : p.form.r, k = p.form.k == null ? 0.44 : p.form.k;
        w = flatWidth(p.form.legs, t, r, k);
        note = 'flat blank; ' + (p.form.legs.length - 1) + '×90° bend, legs ' + p.form.legs.map(function (v) { return FC.units.fmt(v, { style: 'in' }); }).join(' / ') + ' (outside)';
      }
      out.push(Object.assign({ type: 'sheet', key: 'sm|' + m.alloy + '|' + m.gauge, w: p.L, h: w, canRotate: true, note: note }, base));
    } else if (p.kind === 'led') {
      var prod = C.LED[m.product];
      var lit = prod ? Math.floor((p.L + 1e-6) / prod.cutIn) * prod.cutIn : p.L;
      out.push(Object.assign({ type: 'linear', key: 'led|' + m.product, len: lit, note: 'cut at marks; lit length ' + FC.units.fmt(lit, { style: 'in' }), ends: '' }, base));
      if (m.channel && m.channel !== 'none') out.push(Object.assign({ type: 'linear', key: 'chan|' + m.channel, len: p.L, note: 'channel', ends: '' }, base));
    }
    return out;
  }

  // ---------- swaps ----------
  function nearestKey(obj, target, actualFn) {
    var keys = Object.keys(obj); if (!keys.length) return null;
    if (obj[target] != null) return target;
    var tv = actualFn(target), best = keys[0], bd = Infinity;
    keys.forEach(function (k) { var d = Math.abs(actualFn(k) - tv); if (d < bd) { bd = d; best = k; } });
    return best;
  }
  /** Swap materials across parts. spec: {family, from, to}. Returns {changed, warnings} */
  function swapMaterial(parts, spec) {
    var changed = 0, warnings = [];
    parts.forEach(function (p) {
      var m = p.mat;
      if (spec.family === 'wood' && m.family === 'wood' && (spec.from === '*' || m.species === spec.from)) {
        m.species = spec.to; changed++;
        if ((C.WOOD[spec.to].thick || []).indexOf(m.thick) < 0) warnings.push(p.name + ': ' + C.WOOD[spec.to].label + ' is not commonly stocked in ' + m.thick + ' — verify availability');
      } else if (spec.family === 'sheet' && m.family === 'sheet' && (spec.from === '*' || m.product === spec.from)) {
        var prices = C.SHEETS[spec.to].prices;
        var nt = nearestKey(prices, m.thick, function (k) { return C.sheetActualThick(spec.to, k); });
        if (nt !== m.thick) warnings.push(p.name + ': thickness ' + m.thick + ' → ' + nt + ' (nearest available)');
        m.product = spec.to; m.thick = nt; changed++;
      } else if (spec.family === 'metal' && (m.family === 'metal' || m.family === 'sm') && (spec.from === '*' || m.alloy === spec.from)) {
        var oldAlloy = m.alloy;
        m.alloy = spec.to; changed++;
        if (m.family === 'metal') {
          var sh = (C.PROFILES[m.profile] || {}).shape;
          if ((C.METALS[spec.to].common || []).indexOf(sh) < 0) warnings.push(p.name + ': ' + C.SHAPES[sh] + ' is uncommon in ' + C.METALS[spec.to].label + ' — verify with supplier');
        } else {
          var tbl = C.SM_THICK[spec.to] || C.SM_THICK.steel, oldT = smThick(oldAlloy, m.gauge);
          if (tbl[m.gauge] == null) {
            var ng = Object.keys(tbl).reduce(function (b, k) { return Math.abs(tbl[k] - oldT) < Math.abs(tbl[b] - oldT) ? k : b; }, Object.keys(tbl)[0]);
            warnings.push(p.name + ': gauge ' + m.gauge + ' → ' + ng + ' (nearest in ' + C.METALS[spec.to].label + ')');
            m.gauge = ng;
          }
        }
      }
    });
    return { changed: changed, warnings: warnings };
  }

  function overallBox(parts) {
    if (!parts.length) return { min: [0, 0, 0], max: [0, 0, 0] };
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    parts.forEach(function (p) { var b = bbox(p); for (var i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], b.min[i]); mx[i] = Math.max(mx[i], b.max[i]); } });
    if (mn[2] < 0 && mx[2] > 0) mn[2] = 0; // parts set below grade (fence posts) don't count toward overall height
    return { min: mn, max: mx };
  }

  /** Pairs of parts that interpenetrate by more than tol (touching is fine). Exact for sloped/angle-cut parts.
   *  Skips LEDs, mitered ends and formed sheet metal (their simplified shapes overlap by design). */
  function findOverlaps(parts, tol) {
    tol = tol == null ? 1 / 64 : tol;
    var list = parts.filter(function (p) { return p.kind !== 'led' && !(p.ends && /miter/.test(p.ends)) && !(p.mat.family === 'sm' && p.form); });
    var sol = list.map(function (p) { return renderBoxes(p); }), out = [];
    for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) {
      var hit = false;
      for (var a = 0; a < sol[i].length && !hit; a++) for (var b = 0; b < sol[j].length && !hit; b++) if (solidsCollide(sol[i][a], sol[j][b], tol)) hit = true;
      if (hit) out.push([list[i], list[j]]);
    }
    return out;
  }

  // ---------- project ----------
  function defaultSettings() {
    return {
      units: 'ftin', denom: 16,
      kerfWood: 0.125, kerfMetal: 0.125, kerfSheet: 0.125, kerfSM: 0.0625,
      trimWood: 0.5, trimMetal: 0.25, trimSheet: 0, minOffcut: 12,
      useLocation: true, region: 'az-phoenix',
      useTax: true, taxRate: 9.1, contingency: 0,
      priceSource: 'suppliers', // 'suppliers' (prefer supplier, fallback market) | 'market'
      includeFinish: true, finishCoats: 2,
      laborHours: 0, laborRate: 65, markup: 0,
      snap: 0.25, theme: 'auto'
    };
  }
  function newProject(name) {
    return {
      schema: SCHEMA, id: uid('prj'), name: name || 'Untitled build', client: '', location: '', notes: '',
      created: new Date().toISOString(), modified: new Date().toISOString(),
      parts: [], extras: [], site: { show: false, wallW: 144, ceilingH: 96, floorD: 36, openings: [] },
      settings: defaultSettings()
    };
  }
  function migrate(p) {
    if (!p || typeof p !== 'object') throw new Error('Not a project file');
    if (!Array.isArray(p.parts)) throw new Error('Project has no parts list');
    p.schema = SCHEMA;
    p.settings = Object.assign(defaultSettings(), p.settings || {});
    p.extras = p.extras || [];
    p.site = Object.assign({ show: false, wallW: 144, ceilingH: 96, floorD: 36, openings: [] }, p.site || {});
    p.parts.forEach(function (q) { q.pos = q.pos || [0, 0, 0]; q.rot = ROTS.indexOf(q.rot) >= 0 ? q.rot : 'XYZ'; if (!q.id) q.id = uid(); });
    return p;
  }
  function serialize(p) { return JSON.stringify(p, null, 1); }
  function deserialize(s) { return migrate(JSON.parse(s)); }

  FC.model = {
    ROTS: ROTS, uid: uid, bendDeduction: bendDeduction, flatWidth: flatWidth, smThick: smThick,
    localSize: localSize, worldSize: worldSize, bbox: bbox, renderBoxes: renderBoxes, partColor: partColor,
    penetration: penetration, solidsCollide: solidsCollide, FACE_IDX: FACE_IDX, faceNormal: faceNormal,
    materialLabel: materialLabel, makePart: makePart, piecesFor: piecesFor, swapMaterial: swapMaterial,
    overallBox: overallBox, findOverlaps: findOverlaps, newProject: newProject, defaultSettings: defaultSettings, migrate: migrate,
    serialize: serialize, deserialize: deserialize
  };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
