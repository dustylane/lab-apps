/* FabCalc — low-voltage LED lighting: loads, Class 2 driver plan, voltage drop, wire gauge, AC circuit load.
 * Voltage drop: Vd = 2 · L(ft) · I · R(Ω/1000ft) / 1000  (two-conductor DC run, copper, NEC Ch.9 Tbl 8).
 * Drivers loaded to ≤ 80% of rating. Class 2 = ≤ 100 W output (we use ≤ 96 W rated units). */
(function (FC) {
  'use strict';
  var C = FC.catalog;
  var LOAD_FACTOR = 0.8, MAX_DROP_PCT = 3, DRIVER_EFF = 0.88, MAINS_V = 120, CIRCUIT_A = 15;

  function voltageDrop(feetOneWay, amps, awg) { return 2 * feetOneWay * amps * C.AWG_OHMS[awg] / 1000; }
  function pickGauge(feetOneWay, amps, volts, maxPct) {
    var g = [18, 16, 14, 12, 10];
    for (var i = 0; i < g.length; i++) { var vd = voltageDrop(feetOneWay, amps, g[i]); if (vd / volts * 100 <= (maxPct || MAX_DROP_PCT) + 1e-9) return { awg: g[i], vd: vd, pct: vd / volts * 100 }; }
    var vd10 = voltageDrop(feetOneWay, amps, 10);
    return { awg: 10, vd: vd10, pct: vd10 / volts * 100, over: true };
  }

  /** Pack run loads into drivers. Returns [{watts, rating, class2, runs:[...] }] */
  function planDrivers(runs, prices) {
    var cap2 = 96 * LOAD_FACTOR;
    var sorted = runs.slice().sort(function (a, b) { return b.watts - a.watts; });
    var bins = [];
    sorted.forEach(function (r) {
      if (r.watts > cap2) { bins.push({ watts: r.watts, runs: [r], big: true }); return; }
      for (var i = 0; i < bins.length; i++) if (!bins[i].big && bins[i].watts + r.watts <= cap2 + 1e-9) { bins[i].watts += r.watts; bins[i].runs.push(r); return; }
      bins.push({ watts: r.watts, runs: [r] });
    });
    return bins.map(function (b) {
      var need = b.watts / LOAD_FACTOR, d = null;
      for (var i = 0; i < C.DRIVERS.length; i++) if (C.DRIVERS[i].w >= need - 1e-9) { d = C.DRIVERS[i]; break; }
      if (!d) d = C.DRIVERS[C.DRIVERS.length - 1];
      var price = prices && prices.driver && prices.driver[d.w] != null ? prices.driver[d.w] : d.price;
      return { watts: Math.round(b.watts * 10) / 10, rating: d.w, class2: d.class2, price: price, loadPct: Math.round(b.watts / d.w * 1000) / 10, runs: b.runs.map(function (r) { return r.name; }), overCapacity: b.watts > d.w * LOAD_FACTOR + 1e-9 };
    });
  }

  function analyze(parts, prices, settings) {
    var runs = [], errors = [], warnings = [], byV = {};
    var circuits = {}, order = [];
    parts.forEach(function (p) {
      if (p.kind !== 'led') return;
      var prod = C.LED[p.mat.product];
      if (!prod) { errors.push(p.name + ': unknown LED product'); return; }
      var ck = p.circuit ? 'c:' + p.circuit + '|' + p.mat.product : 'p:' + p.id;
      if (!circuits[ck]) { circuits[ck] = { id: ck, name: p.circuit || p.name, prod: prod, product: p.mat.product, L: 0, lit: 0, feed: 0, parts: [] }; order.push(ck); }
      var c = circuits[ck];
      var lit = Math.floor((p.L + 1e-6) / prod.cutIn) * prod.cutIn;
      c.L += p.L; c.lit += lit; c.feed = Math.max(c.feed, +p.feedFt || 0); c.parts.push(p.name);
    });
    order.forEach(function (ck) {
      var c = circuits[ck], prod = c.prod;
      var litFt = c.lit / 12, watts = litFt * prod.wPerFt, amps = watts / prod.volts, feed = c.feed;
      var g = pickGauge(feed, amps, prod.volts);
      var run = { id: c.id, name: c.name, segments: c.parts.length, product: c.product, volts: prod.volts, lengthIn: c.L, litIn: c.lit, watts: Math.round(watts * 10) / 10, amps: Math.round(amps * 100) / 100, feedFt: feed, awg: g.awg, dropV: Math.round(g.vd * 100) / 100, dropPct: Math.round(g.pct * 10) / 10 };
      if (g.over) warnings.push(c.name + ': voltage drop ' + run.dropPct + '% even with 10 AWG — move the driver closer or split the run');
      if (litFt > prod.maxRunFt + 1e-9) { run.inject = true; warnings.push(c.name + ': ' + litFt.toFixed(1) + ' ft exceeds the ' + prod.maxRunFt + ' ft single-feed limit — feed both ends or add power injection'); }
      if (c.L - c.lit > 0.01) run.unlitIn = Math.round((c.L - c.lit) * 100) / 100;
      if (watts > 96 * LOAD_FACTOR) warnings.push(c.name + ': ' + run.watts + ' W exceeds one Class 2 driver at 80% — split into shorter runs to stay Class 2');
      runs.push(run);
      (byV[prod.volts] = byV[prod.volts] || []).push(run);
    });
    var drivers = [];
    Object.keys(byV).forEach(function (v) { planDrivers(byV[v], prices).forEach(function (d) { d.volts = +v; drivers.push(d); }); });
    if (drivers.some(function (d) { return !d.class2; })) warnings.push('One or more drivers exceed Class 2 (100 W): secondary wiring must use Chapter 3 wiring methods (NEC). Consider splitting runs across 96 W drivers.');

    var outW = runs.reduce(function (s, r) { return s + r.watts; }, 0);
    var inW = outW / DRIVER_EFF, inA = inW / MAINS_V;
    var circuitPct = inA / (CIRCUIT_A * 0.8) * 100;
    if (circuitPct > 100) warnings.push('Lighting input load ' + inA.toFixed(1) + ' A exceeds 80% of a 15 A circuit — needs more than one circuit');

    // buy lines: drivers + wire (strip reels & channel are handled by the cut optimizer)
    var buy = [];
    var drvCount = {};
    drivers.forEach(function (d) { var k = d.volts + 'V ' + d.rating + 'W'; drvCount[k] = drvCount[k] || { desc: 'LED driver ' + k + (d.class2 ? ' (Class 2)' : ' (NOT Class 2)'), qty: 0, unit: d.price }; drvCount[k].qty++; });
    Object.keys(drvCount).forEach(function (k) { var l = drvCount[k]; l.total = Math.round(l.qty * l.unit * 100) / 100; l.source = 'Market est.'; buy.push(l); });
    var wire = {};
    runs.forEach(function (r) { if (r.feedFt > 0) wire[r.awg] = (wire[r.awg] || 0) + r.feedFt; });
    Object.keys(wire).forEach(function (awg) {
      var ft = Math.ceil(wire[awg] * 1.1);
      var unit = prices && prices.wire && prices.wire[awg] != null ? prices.wire[awg] : (C.WIRE_PRICE[awg] || 1);
      buy.push({ desc: awg + '/2 low-voltage wire (+10%)', qty: ft, unit: unit, total: Math.round(ft * unit * 100) / 100, source: 'Market est.', perFt: true });
    });
    var rm = FC.pricing ? FC.pricing.regionMult(settings, 'led') : 1;
    buy.forEach(function (l) { l.unit = Math.round(l.unit * rm * 100) / 100; l.total = Math.round(l.qty * l.unit * 100) / 100; });

    return {
      runs: runs, drivers: drivers, buy: buy, errors: errors, warnings: warnings,
      totals: { watts: Math.round(outW * 10) / 10, inputWatts: Math.round(inW * 10) / 10, inputAmps: Math.round(inA * 100) / 100, circuitPct: Math.round(circuitPct * 10) / 10 }
    };
  }

  FC.lighting = { analyze: analyze, voltageDrop: voltageDrop, pickGauge: pickGauge, planDrivers: planDrivers, LOAD_FACTOR: LOAD_FACTOR };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
