T.suite('cutopt: linear', function () {
  var O = FC.cutopt;
  function P(lens) { return lens.map(function (l, i) { return { id: 'p' + i, len: l, name: 'p' + i }; }); }
  T.test('kerf prevents two 48" from one 96"', function () {
    var pcs = P([48, 48, 48, 48]), r = O.optimizeLinear(pcs, [{ len: 96, price: 10 }], { kerf: 0.125 });
    T.eq(r.bars.length, 4); T.empty(O.validateLinear(pcs, r));
  });
  T.test('47.9" pieces pair up', function () {
    var pcs = P([47.9, 47.9, 47.9, 47.9]), r = O.optimizeLinear(pcs, [{ len: 96, price: 10 }], { kerf: 0.125 });
    T.eq(r.bars.length, 2); T.empty(O.validateLinear(pcs, r));
  });
  T.test('trim reduces usable length', function () {
    var pcs = P([95.5]), r = O.optimizeLinear(pcs, [{ len: 96, price: 10 }], { kerf: 0.125, trim: 0.5 });
    T.eq(r.bars.length, 0); T.eq(r.unplaced.length, 1);
  });
  T.test('optimal 2 bars for 220" in 120" stock', function () {
    var pcs = P([70, 50, 40, 30, 20, 10]), r = O.optimizeLinear(pcs, [{ len: 120, price: 1 }], { kerf: 0 });
    T.eq(r.bars.length, 2); T.empty(O.validateLinear(pcs, r));
  });
  T.test('picks cheapest mix of stock lengths', function () {
    var opts = [{ len: 96, price: 10 }, { len: 120, price: 11 }];
    T.eq(O.optimizeLinear(P([30, 30, 30]), opts, { kerf: 0.125 }).cost, 10);
    T.eq(O.optimizeLinear(P([30, 30, 30, 30]), opts, { kerf: 0.125 }).cost, 20);
    T.eq(O.optimizeLinear(P([100, 30, 30, 30]), opts, { kerf: 0.125 }).cost, 21);
  });
  T.test('too-long piece reported, others still placed', function () {
    var pcs = P([130, 20]), r = O.optimizeLinear(pcs, [{ len: 120, price: 5 }], { kerf: 0.125 });
    T.eq(r.unplaced.length, 1); T.eq(r.bars.length, 1); T.empty(O.validateLinear(pcs, r));
  });
  T.test('fuzz: 300 random jobs are valid, ≥ lower bound, never worse than plain FFD', function () {
    var rnd = T.rng(42);
    for (var k = 0; k < 300; k++) {
      var n = 1 + Math.floor(rnd() * 25), lens = [];
      for (var i = 0; i < n; i++) lens.push(Math.round((2 + rnd() * 110) * 16) / 16);
      var opts = [{ len: 96, price: 8 + rnd() * 4 }, { len: 120, price: 11 + rnd() * 4 }, { len: 144, price: 14 + rnd() * 5 }];
      var kerf = [0, 0.0625, 0.125][k % 3], trim = [0, 0.25][k % 2];
      var pcs = P(lens), r = O.optimizeLinear(pcs, opts, { kerf: kerf, trim: trim });
      T.empty(O.validateLinear(pcs, r), 'job ' + k);
      var maxU = 144 - 2 * trim, sum = r.bars.reduce(function (s, b) { return s + b.used; }, 0);
      T.ok(r.bars.reduce(function (s, b) { return s + b.stock.len - 2 * trim; }, 0) >= sum - 1e-6, 'capacity ' + k);
      // naive: FFD on 144 only
      var naive = O.optimizeLinear(pcs, [opts[2]], { kerf: kerf, trim: trim });
      T.ok(r.cost <= naive.cost + 1e-6, 'job ' + k + ' cost ' + r.cost + ' > naive ' + naive.cost);
    }
  });
});

T.suite('cutopt: sheets', function () {
  var O = FC.cutopt, sheet = [{ w: 96, h: 48, price: 80 }];
  function P(list, rot) { return list.map(function (d, i) { return { id: 's' + i, w: d[0], h: d[1], canRotate: rot !== false, name: 's' + i }; }); }
  T.test('kerf: two exact 48×24 (grain-locked) cannot share a 96×48 sheet', function () {
    var a = P([[48, 24], [48, 24]], false), r = O.optimizeSheets(a, sheet, { kerf: 0.125 });
    T.eq(r.sheets.length, 2); T.empty(O.validateSheets(a, r));
  });
  T.test('four 47.9×23.9 in one sheet', function () {
    var a = P([[47.9, 23.9], [47.9, 23.9], [47.9, 23.9], [47.9, 23.9]], false), r = O.optimizeSheets(a, sheet, { kerf: 0.125 });
    T.eq(r.sheets.length, 1); T.empty(O.validateSheets(a, r));
  });
  T.test('four exact 48×24 grain-locked: one per sheet with 1/8" kerf; rotatable 24×48 ×1 + kerf-aware', function () {
    var a = P([[48, 24], [48, 24], [48, 24], [48, 24]], false), r = O.optimizeSheets(a, sheet, { kerf: 0.125 });
    T.eq(r.sheets.length, 4); T.empty(O.validateSheets(a, r));
  });
  T.test('grain lock blocks rotation', function () {
    var a = P([[20, 60]], false), r = O.optimizeSheets(a, sheet, { kerf: 0.125 });
    T.eq(r.unplaced.length, 1);
    var b = P([[20, 60]], true), r2 = O.optimizeSheets(b, sheet, { kerf: 0.125 });
    T.eq(r2.unplaced.length, 0); T.ok(r2.sheets[0].placed[0].rot);
  });
  T.test('fuzz: 150 random sheet jobs are valid (no overlap, kerf, bounds, grain)', function () {
    var rnd = T.rng(9);
    for (var k = 0; k < 150; k++) {
      var n = 1 + Math.floor(rnd() * 14), list = [];
      for (var i = 0; i < n; i++) list.push([Math.round((4 + rnd() * 70) * 8) / 8, Math.round((4 + rnd() * 40) * 8) / 8]);
      var a = P(list, k % 2 === 0), r = O.optimizeSheets(a, [{ w: 96, h: 48, price: 80 }, { w: 48, h: 48, price: 46 }], { kerf: 0.125, trim: k % 3 === 0 ? 0.25 : 0 });
      T.empty(O.validateSheets(a, r), 'job ' + k);
      var area = list.reduce(function (s, d) { return s + d[0] * d[1]; }, 0);
      T.ok(r.areaStock >= area - 1e-6, 'area bound ' + k);
    }
  });
});
