T.suite('lighting: drop, drivers, circuits', function () {
  var L = FC.lighting, M = FC.model;
  T.test('voltage drop formula (NEC Ch.9 Tbl 8)', function () { T.near(L.voltageDrop(10, 2, 18), 2 * 10 * 2 * 6.51 / 1000, 1e-9); });
  T.test('gauge picker meets 3%', function () {
    var g = L.pickGauge(25, 4, 24); T.ok(g.pct <= 3); var lighter = { 18: 16, 16: 14, 14: 12, 12: 10 };
    if (g.awg !== 18) { var prev = { 16: 18, 14: 16, 12: 14, 10: 12 }[g.awg]; T.ok(L.voltageDrop(25, 4, prev) / 24 * 100 > 3, 'previous gauge would exceed'); }
  });
  T.test('driver plan: 50 W + 40 W → 96 W + 60 W Class 2', function () {
    var d = L.planDrivers([{ name: 'a', watts: 50 }, { name: 'b', watts: 40 }]);
    T.eq(d.length, 2); T.eq(d[0].rating, 96); T.eq(d[1].rating, 60); T.ok(d.every(function (x) { return x.class2 && !x.overCapacity; }));
  });
  T.test('drivers never loaded past 80%', function () {
    var rnd = T.rng(3);
    for (var k = 0; k < 200; k++) {
      var runs = []; for (var i = 0; i < 1 + Math.floor(rnd() * 8); i++) runs.push({ name: 'r' + i, watts: Math.round(rnd() * 200 * 10) / 10 });
      L.planDrivers(runs).forEach(function (d) { if (d.watts <= 240) T.ok(d.watts <= d.rating * 0.8 + 1e-9, 'k' + k + ' ' + d.watts + '/' + d.rating); });
    }
  });
  T.test('LED halo frame template: one circuit, lit length & watts', function () {
    var b = FC.templates.build('ledframe', {}); var a = L.analyze(b.parts, null, M.defaultSettings());
    T.eq(a.runs.length, 1);
    var lit = 2 * Math.floor(46 / 1.97) * 1.97 + 2 * Math.floor(20 / 1.97) * 1.97;
    T.near(a.runs[0].litIn, lit, 1e-6); T.near(a.runs[0].watts, Math.round(lit / 12 * 3 * 10) / 10, 0.05);
    T.eq(a.drivers.length, 1); T.eq(a.drivers[0].rating, 60);
  });
  T.test('long run flags power injection', function () {
    var p = M.makePart('led', { family: 'led', product: 'smd12_22', channel: 'none' }, 240, { feedFt: 5 });
    var a = L.analyze([p], null, M.defaultSettings()); T.ok(a.runs[0].inject); T.ok(a.warnings.length > 0);
  });
});
