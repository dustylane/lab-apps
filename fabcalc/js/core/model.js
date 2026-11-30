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
  function worldSize(p) { var s = localSize(p); return toWorld(p.rot || 'XYZ', s[0], s[1], s[2]); }
  function bbox(p) {
    var s = worldSize(p);
    return { min: p.pos.slice(), max: [p.pos[0] + s[0], p.pos[1] + s[1], p.pos[2] + s[2]] };
  }

  function partColor(p) {
    var m = p.mat;
    if (m.family === 'wood') return (C.WOOD[m.species] || {}).color || '#c9a46c';
    if (m.family === 'sheet') return (C.SHEETS[m.product] || {}).color || '#d8c09a';
    if (m.family === 'metal' || m.family === 'sm') return (C.METALS[m.alloy] || {}).color || '#777';
    if (m.family === 'led') return (C.LED[m.product] || {}).color || '#ffe6a0';
    return '#999';
  }

  /** Renderable boxes (formed sheet metal yields several). Each: {min,max,color,emissive} */
  function renderBoxes(p) {
    var color = partColor(p);
    var rot = p.rot || 'XYZ';
    function box(l0, w0, t0, l1, w1, t1, extra) {
      var a = toWorld(rot, l0, w0, t0), b = toWorld(rot, l1, w1, t1);
      var o = { min: [p.pos[0] + a[0], p.pos[1] + a[1], p.pos[2] + a[2]], max: [p.pos[0] + b[0], p.pos[1] + b[1], p.pos[2] + b[2]], color: color, part: p.id };
      if (extra) Object.assign(o, extra);
      return o;
    }
    if (p.kind === 'panel' && p.mat.family === 'sm' && p.form && p.form.legs && p.form.legs.length > 1) {
      var t = smThick(p.mat.alloy, p.mat.gauge), legs = p.form.legs;
      if (legs.length === 2) return [box(0, 0, 0, p.L, legs[0], t), box(0, legs[0] - t, 0, p.L, legs[0], legs[1])];
      return [box(0, 0, 0, p.L, legs[1], t), box(0, 0, 0, p.L, t, legs[0]), box(0, legs[1] - t, 0, p.L, legs[1], legs[2])];
    }
    if (p.kind === 'led') {
      var s = localSize(p), out = [];
      var hasCh = p.mat.channel && p.mat.channel !== 'none';
      if (hasCh) out.push(box(0, 0, 0, p.L, s[1], s[2], { color: '#c9ced3' }));
      out.push(box(0, s[1] * 0.25, hasCh ? s[2] * 0.9 : 0, p.L, s[1] * 0.75, s[2] * (hasCh ? 1.0 : 1), { emissive: true, color: color }));
      return out;
    }
    var ls = localSize(p);
    return [box(0, 0, 0, ls[0], ls[1], ls[2])];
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
  function piecesFor(p) {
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
    return { min: mn, max: mx };
  }

  /** Pairs of parts whose boxes interpenetrate by more than tol (touching is fine). Skips LEDs and mitered parts. */
  function findOverlaps(parts, tol) {
    tol = tol == null ? 1 / 64 : tol;
    var out = [], list = parts.filter(function (p) { return p.kind !== 'led' && !(p.ends && /miter/.test(p.ends)) && !(p.mat.family === 'sm' && p.form); });
    var boxes = list.map(bbox);
    for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) {
      var a = boxes[i], b = boxes[j], ok = true;
      for (var k = 0; k < 3; k++) { var ov = Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]); if (ov <= tol) { ok = false; break; } }
      if (ok) out.push([list[i], list[j]]);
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
    materialLabel: materialLabel, makePart: makePart, piecesFor: piecesFor, swapMaterial: swapMaterial,
    overallBox: overallBox, findOverlaps: findOverlaps, newProject: newProject, defaultSettings: defaultSettings, migrate: migrate,
    serialize: serialize, deserialize: deserialize
  };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
