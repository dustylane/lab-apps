/* FabCalc — stock options (market & supplier), buy list, totals. */
(function (FC) {
  'use strict';
  var C = FC.catalog;

  function regionMult(settings, cat) {
    if (!settings || !settings.useLocation) return 1;
    var r = (settings.regions || C.REGIONS)[settings.region] || C.REGIONS[settings.region];
    return r && r.mult && r.mult[cat] != null ? r.mult[cat] : 1;
  }
  function taxRate(settings) {
    if (!settings.useTax) return 0;
    if (settings.taxRate == null && settings.useLocation && C.REGIONS[settings.region]) return C.REGIONS[settings.region].tax;
    return +settings.taxRate || 0;
  }

  function parseKey(key) { var a = key.split('|'); return { family: a[0], a: a[1], b: a[2], c: a[3] }; }

  function keyLabel(key) {
    var k = parseKey(key);
    switch (k.family) {
      case 'wood': return (C.WOOD[k.a] || {}).label + ' ' + (k.b === '5/4' ? '5/4x' : k.b) + k.c + (C.WOOD_WIDTH[k.c] ? ' (' + C.WOOD_THICK[k.b].actual + '" × ' + C.WOOD_WIDTH[k.c] + '")' : '');
      case 'metal': return (C.METALS[k.a] || {}).label + ' — ' + ((C.PROFILES[k.b] || {}).label || k.b);
      case 'sheet': return (C.SHEETS[k.a] || {}).label + ' ' + ((C.SHEET_THICK[k.b] || {}).label || k.b);
      case 'sm': return (C.METALS[k.a] || {}).label + ' sheet ' + k.b + ' (' + (FC.model.smThick(k.a, k.b) || 0).toFixed(4) + '")';
      case 'led': return (C.LED[k.a] || {}).label;
      case 'chan': return (C.CHANNELS[k.a] || {}).label;
    }
    return key;
  }
  function keyCategory(key) {
    var f = parseKey(key).family;
    return f === 'wood' ? 'wood' : f === 'sheet' ? 'sheet' : (f === 'metal' || f === 'sm') ? 'metal' : 'led';
  }
  function keyType(key) { var f = parseKey(key).family; return (f === 'sheet' || f === 'sm') ? 'sheet' : 'linear'; }

  /** Market price for a specific stock size (len for linear; w,h for sheet). Not region-adjusted unless settings given. */
  function marketPrice(key, size, prices, settings) {
    var k = parseKey(key), mult = regionMult(settings, keyCategory(key)), P = prices || C.defaultPrices();
    switch (k.family) {
      case 'wood': {
        var nw = +k.c; if (!C.WOOD_WIDTH[nw] || !C.WOOD_THICK[k.b]) return NaN;
        return C.boardFeet(k.b, nw, size.len) * (P.wood[k.a] != null ? P.wood[k.a] : C.WOOD[k.a].perBF) * mult;
      }
      case 'metal': {
        var m = C.METALS[k.a], pr = C.PROFILES[k.b]; if (!m || !pr) return NaN;
        var perLb = P.metal[k.a] != null ? P.metal[k.a] : m.perLb;
        var lm = 1; (m.lengths || []).forEach(function (l) { if (Math.abs(l.ft * 12 - size.len) < 0.01) lm = l.mult; });
        if (lm === 1 && size.len < 120 && !(m.lengths || []).some(function (l) { return Math.abs(l.ft * 12 - size.len) < 0.01; })) lm = 1.15; // short cut-to-length premium
        var sm = (m.shapeMult && m.shapeMult[pr.shape]) || 1;
        return C.lbPerFt(k.b, k.a) * size.len / 12 * perLb * lm * sm * mult;
      }
      case 'sheet': {
        var s = C.SHEETS[k.a]; if (!s) return NaN;
        var tp = (P.sheet[k.a] || s.prices)[k.b]; if (tp == null) return NaN;
        var std = s.sizes[0];
        return tp * (size.w * size.h) / (std[0] * std[1]) * mult;
      }
      case 'sm': {
        var mm = C.METALS[k.a], t = FC.model.smThick(k.a, k.b); if (!mm || !t) return NaN;
        var pl = P.metal[k.a] != null ? P.metal[k.a] : mm.perLb;
        return size.w * size.h * t * mm.density * pl * C.SM_PREMIUM * mult;
      }
      case 'led': {
        var l = C.LED[k.a]; if (!l) return NaN;
        return (P.led[k.a] != null ? P.led[k.a] : l.reelPrice) * size.len / (l.reelFt * 12) * mult;
      }
      case 'chan': {
        var c = C.CHANNELS[k.a]; if (!c || !c.price) return NaN;
        return (P.channel[k.a] != null ? P.channel[k.a] : c.price) * size.len / c.stickIn * mult;
      }
    }
    return NaN;
  }

  /** Standard market stock sizes for a key */
  function marketOptions(key, prices, settings) {
    var k = parseKey(key), out = [];
    function add(size, label) { var p = marketPrice(key, size, prices, settings); if (isFinite(p)) out.push(Object.assign({ price: round2(p), source: 'Market est.', supplier: null, label: label }, size)); }
    switch (k.family) {
      case 'wood': (C.WOOD[k.a] || { lengthsFt: [] }).lengthsFt.forEach(function (ft) { add({ len: ft * 12 }, ft + "'"); }); break;
      case 'metal': (C.METALS[k.a] || { lengths: [] }).lengths.forEach(function (l) { add({ len: l.ft * 12 }, l.ft + "'"); }); break;
      case 'sheet': (C.SHEETS[k.a] || { sizes: [] }).sizes.forEach(function (s) { add({ w: s[0], h: s[1] }, (s[1] / 12) + "'×" + (s[0] / 12) + "'"); }); break;
      case 'sm': (C.SM_SIZES[k.a] || C.SM_SIZES.steel).forEach(function (s) { add({ w: s[0], h: s[1] }, (s[1] / 12) + "'×" + (s[0] / 12) + "'"); }); break;
      case 'led': { var l = C.LED[k.a]; if (l) add({ len: l.reelFt * 12 }, l.reelFt + "' reel"); break; }
      case 'chan': { var c = C.CHANNELS[k.a]; if (c && c.stickIn) add({ len: c.stickIn }, '2 m stick'); break; }
    }
    return out;
  }

  function weightOf(key, size) {
    var k = parseKey(key);
    if (k.family === 'metal') return C.lbPerFt(k.b, k.a) * size.len / 12;
    if (k.family === 'sm') { var m = C.METALS[k.a]; return size.w * size.h * FC.model.smThick(k.a, k.b) * m.density; }
    return NaN;
  }

  /** Normalize a supplier item to a per-piece price */
  function supplierItemPrice(item) {
    var size = item.w ? { w: +item.w, h: +item.h } : { len: +item.len };
    var u = item.unit || 'each', p = +item.price;
    var k = parseKey(item.key);
    if (u === 'each') return p;
    if (u === 'ft') return p * (size.len || 0) / 12;
    if (u === 'lb') return p * weightOf(item.key, size);
    if (u === 'bf' && k.family === 'wood') return p * C.boardFeet(k.b, +k.c, size.len);
    if (u === 'sqft') return p * (size.w * size.h) / 144;
    return NaN;
  }

  function supplierOptions(key, suppliers) {
    var out = [];
    (suppliers || []).forEach(function (s) {
      if (s.enabled === false) return;
      (s.items || []).forEach(function (it) {
        if (it.key !== key) return;
        var price = supplierItemPrice(it);
        if (!isFinite(price) || price <= 0) return;
        var o = { price: round2(price), source: s.name, supplier: s.id, item: it };
        if (it.w) { o.w = +it.w; o.h = +it.h; o.label = (o.h / 12) + "'×" + (o.w / 12) + "'"; } else { o.len = +it.len; o.label = FC.units.fmt(o.len); }
        out.push(o);
      });
    });
    return out;
  }

  function stockOptions(key, ctx) {
    var sup = supplierOptions(key, ctx.suppliers);
    var mk = marketOptions(key, ctx.prices, ctx.settings);
    if (ctx.settings.priceSource === 'market') return { options: mk, from: 'market' };
    if (sup.length) return { options: sup, from: 'supplier', market: mk };
    return { options: mk, from: 'market' };
  }

  /** Deal rating for a supplier item vs market (uses region multiplier). */
  function dealRating(item, prices, settings) {
    var size = item.w ? { w: +item.w, h: +item.h } : { len: +item.len };
    var sp = supplierItemPrice(item), mp = marketPrice(item.key, size, prices, settings);
    if (!isFinite(sp) || !isFinite(mp) || mp <= 0) return { supplier: sp, market: mp, diffPct: NaN, rating: 'n/a' };
    var d = (sp - mp) / mp * 100;
    return { supplier: round2(sp), market: round2(mp), diffPct: Math.round(d * 10) / 10, rating: d <= -5 ? 'good' : d <= 5 ? 'fair' : 'high' };
  }

  function round2(v) { return Math.round(v * 100) / 100; }

  function kerfTrim(key, s) {
    var f = parseKey(key).family;
    if (f === 'wood') return { kerf: s.kerfWood, trim: s.trimWood };
    if (f === 'metal') return { kerf: s.kerfMetal, trim: s.trimMetal };
    if (f === 'sheet') return { kerf: s.kerfSheet, trim: s.trimSheet };
    if (f === 'sm') return { kerf: s.kerfSM, trim: 0 };
    if (f === 'chan') return { kerf: 0.0625, trim: 0 };
    return { kerf: 0, trim: 0 };
  }

  /** Full calculation for a project. ctx: {prices, suppliers} */
  function calculate(project, ctx) {
    var s = project.settings;
    var cx = { prices: ctx.prices || C.defaultPrices(), suppliers: ctx.suppliers || [], settings: s };
    var groups = {}, errors = [];
    project.parts.forEach(function (p) {
      FC.model.piecesFor(p).forEach(function (pc, i) {
        pc.id = p.id + ':' + i;
        if (pc.error) errors.push(p.name + ': ' + pc.error);
        (groups[pc.key] = groups[pc.key] || []).push(pc);
      });
    });
    var out = [];
    Object.keys(groups).sort().forEach(function (key) {
      var pcs = groups[key], type = keyType(key), so = stockOptions(key, cx), kt = kerfTrim(key, s), res;
      if (!so.options.length) errors.push(keyLabel(key) + ': no stock sizes/prices available — add a supplier item or price');
      if (type === 'linear') res = FC.cutopt.optimizeLinear(pcs, so.options, { kerf: kt.kerf, trim: kt.trim, minOffcut: s.minOffcut });
      else res = FC.cutopt.optimizeSheets(pcs, so.options, { kerf: kt.kerf, trim: kt.trim });
      res.unplaced.forEach(function (u) { errors.push(u.name + ' (' + keyLabel(key) + ') does not fit any available stock size' + (type === 'linear' ? ' — longest piece ' + FC.units.fmt(u.len) : '')); });
      // buy lines
      var lines = {};
      (type === 'linear' ? res.bars : res.sheets).forEach(function (b) {
        var st = b.stock, id = st.source + '|' + (st.len || (st.w + 'x' + st.h));
        var l = lines[id] = lines[id] || { desc: keyLabel(key) + ' — ' + st.label, size: st.len ? { len: st.len } : { w: st.w, h: st.h }, qty: 0, unit: round2(st.price), source: st.source };
        l.qty++;
      });
      var buy = Object.keys(lines).map(function (k) { var l = lines[k]; l.total = round2(l.qty * l.unit); return l; });
      out.push({ key: key, label: keyLabel(key), type: type, category: keyCategory(key), pieces: pcs, result: res, from: so.from, buy: buy, cost: round2(res.cost) });
    });

    // finish estimate (wood & sheet-good surfaces)
    var finish = null;
    if (s.includeFinish) {
      var sqin = 0;
      project.parts.forEach(function (p) {
        if (p.mat.family !== 'wood' && p.mat.family !== 'sheet') return;
        if (p.noFinish || p.roofing) return; // hidden framing, roof decks
        var z = FC.model.localSize(p);
        if (p.finishFaces === 1) sqin += Math.max(z[0] * z[1], z[0] * z[2], z[1] * z[2]); // e.g. siding: outside face only
        else sqin += 2 * (z[0] * z[1] + z[0] * z[2] + z[1] * z[2]);
      });
      if (sqin > 0) {
        var sqft = sqin / 144, coats = s.finishCoats || 2, rm = regionMult(s, 'wood');
        var qts = Math.ceil(sqft * coats / C.FINISH.coveragePerQt - 1e-9);
        var ppq = ((cx.prices.finish && cx.prices.finish.pricePerQt) || C.FINISH.pricePerQt) * rm;
        var ppg = ((cx.prices.finish && cx.prices.finish.pricePerGal) || C.FINISH.pricePerGal) * rm;
        // cheapest mix of gallons and quarts that covers the need
        var best = null;
        for (var g = 0; g <= Math.ceil(qts / 4); g++) { var q = Math.max(0, qts - 4 * g), c = g * ppg + q * ppq; if (!best || c < best.c - 1e-9) best = { g: g, q: q, c: c }; }
        var lines = [];
        if (best.g) lines.push({ desc: 'Finish / paint — gallon', qty: best.g, unit: round2(ppg), total: round2(best.g * ppg), unitLbl: 'gal' });
        if (best.q) lines.push({ desc: 'Finish / paint — quart', qty: best.q, unit: round2(ppq), total: round2(best.q * ppq), unitLbl: 'qt' });
        finish = { sqft: Math.round(sqft * 10) / 10, coats: coats, qts: qts, lines: lines, total: round2(lines.reduce(function (a, l) { return a + l.total; }, 0)) };
      }
    }

    var lighting = FC.lighting.analyze(project.parts, cx.prices, s);
    var roofing = FC.roofing.estimate(project.parts, cx.prices, s);
    var extras = (project.extras || []).map(function (e) { return { desc: e.name, qty: +e.qty || 0, unit: round2(+e.price || 0), total: round2((+e.qty || 0) * (+e.price || 0)), source: e.source || '' }; });

    var materials = out.reduce(function (a, g) { return a + g.cost; }, 0);
    var lightingCost = lighting.buy.reduce(function (a, l) { return a + l.total; }, 0);
    var roofingCost = roofing.buy.reduce(function (a, l) { return a + l.total; }, 0);
    var extrasCost = extras.reduce(function (a, l) { return a + l.total; }, 0);
    var finishCost = finish ? finish.total : 0;
    var deliveries = 0, usedSup = {};
    out.forEach(function (g) { g.buy.forEach(function (l) { (cx.suppliers || []).forEach(function (sp) { if (sp.name === l.source && !usedSup[sp.id]) { usedSup[sp.id] = 1; deliveries += +sp.delivery || 0; } }); }); });
    var sub = round2(materials + lightingCost + roofingCost + extrasCost + finishCost);
    var cont = round2(sub * (+s.contingency || 0) / 100);
    var tr = taxRate(s);
    var tax = round2((sub + cont) * tr / 100);
    var matTotal = round2(sub + cont + tax + deliveries);
    var labor = round2((+s.laborHours || 0) * (+s.laborRate || 0));
    var markup = round2((matTotal + labor) * (+s.markup || 0) / 100);
    var total = round2(matTotal + labor + markup);

    return {
      groups: out, finish: finish, lighting: lighting, roofing: roofing, extras: extras, errors: errors.concat(lighting.errors, roofing.errors),
      warnings: lighting.warnings.concat(roofing.warnings),
      totals: { materials: round2(materials), lighting: round2(lightingCost), roofing: round2(roofingCost), extras: round2(extrasCost), finish: finishCost, subtotal: sub, contingency: cont, taxRate: tr, tax: tax, delivery: round2(deliveries), materialTotal: matTotal, labor: labor, markup: markup, total: total }
    };
  }

  /** Cost of the design if one material class is swapped to each alternative. */
  function compareSwaps(project, ctx, family, from) {
    var alts = family === 'wood' ? Object.keys(C.WOOD) : family === 'sheet' ? Object.keys(C.SHEETS) : Object.keys(C.METALS);
    return alts.map(function (to) {
      var clone = JSON.parse(JSON.stringify(project));
      var sw = FC.model.swapMaterial(clone.parts, { family: family, from: from, to: to });
      var r = calculate(clone, ctx);
      return { to: to, label: family === 'wood' ? C.WOOD[to].label : family === 'sheet' ? C.SHEETS[to].label : C.METALS[to].label, total: r.totals.total, materials: r.totals.subtotal, warnings: sw.warnings, errors: r.errors.length };
    }).sort(function (a, b) { return a.total - b.total; });
  }

  /** Cost of the design in each region (location toggle forced on). */
  function compareRegions(project, ctx) {
    return Object.keys(C.REGIONS).map(function (rk) {
      var clone = JSON.parse(JSON.stringify(project));
      clone.settings.useLocation = true; clone.settings.region = rk; clone.settings.taxRate = C.REGIONS[rk].tax;
      var r = calculate(clone, Object.assign({}, ctx, { suppliers: ctx.regionUsesSuppliers ? ctx.suppliers : [] }));
      return { region: rk, label: C.REGIONS[rk].label, tax: C.REGIONS[rk].tax, subtotal: r.totals.subtotal, total: r.totals.materialTotal };
    }).sort(function (a, b) { return a.total - b.total; });
  }

  FC.pricing = {
    parseKey: parseKey, keyLabel: keyLabel, keyType: keyType, keyCategory: keyCategory,
    marketPrice: marketPrice, marketOptions: marketOptions, supplierOptions: supplierOptions, supplierItemPrice: supplierItemPrice,
    stockOptions: stockOptions, dealRating: dealRating, calculate: calculate, compareSwaps: compareSwaps, compareRegions: compareRegions,
    regionMult: regionMult, taxRate: taxRate, weightOf: weightOf
  };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
