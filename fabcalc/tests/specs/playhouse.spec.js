T.suite('playhouse: structure, weather & toddler safety', function () {
  var M = FC.model, Tm = FC.templates, C = FC.catalog;
  var VARIANTS = [{}, { W: 72, D: 36, pitch: 2, roof: 'metal', doorPos: 'center' }, { W: 60, D: 44, pitch: 6, doorPos: 'right', fence: 'opening', yardD: 60 }, { W: 36, D: 36, hB: 40, pitch: 3, fence: 'none' }];
  function named(b, re) { return b.parts.filter(function (p) { return re.test(p.name); }); }
  VARIANTS.forEach(function (v, vi) {
    var b = Tm.build('playhouse', v), o = Object.assign(Tm.defaults('playhouse'), v);
    T.test('variant ' + vi + ': every contact exact — no collisions at 1/1000"', function () { T.empty(M.findOverlaps(b.parts, 1e-3).map(function (x) { return x[0].name + ' × ' + x[1].name; })); });
    T.test('variant ' + vi + ': studs, joists and rafters within spacing limits', function () {
      [[/^Back wall stud/, 0, 24], [/^Front wall stud|^Front cripple/, 0, 24], [/^Left wall (stud|cripple)/, 1, 24], [/^Floor joist/, 0, 16], [/^Rafter/, 0, 24]].forEach(function (r) {
        var xs = named(b, r[0]).map(function (p) { return M.bbox(p).min[r[1]]; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort(function (a, c) { return a - c; });
        for (var i = 1; i < xs.length; i++) T.ok(xs[i] - xs[i - 1] <= r[2] + 1e-6, r[0] + ' gap ' + (xs[i] - xs[i - 1]).toFixed(2));
      });
    });
    T.test('variant ' + vi + ': siding, deck and floor fit their sheets', function () {
      var pr = M.newProject('x'); pr.parts = b.parts; pr.extras = b.extras;
      var r = FC.pricing.calculate(pr, {}); T.empty(r.errors);
      r.groups.forEach(function (g) { var errs = g.type === 'linear' ? FC.cutopt.validateLinear(g.pieces, g.result) : FC.cutopt.validateSheets(g.pieces, g.result); T.empty(errs, g.key); });
    });
    T.test('variant ' + vi + ': rafters sit on the walls and the roof slope matches the pitch', function () {
      var raf = named(b, /^Rafter/); T.ok(raf.length >= 2);
      raf.forEach(function (p) { T.near(Math.tan(-p.tilt * Math.PI / 180) * 12, Math.min(8, Math.max(0.5, o.pitch)), 1e-9); });
      var deck = named(b, /^Roof deck/); T.ok(deck.length >= 1 && deck.every(function (p) { return p.roofing; }));
    });
    T.test('variant ' + vi + ': toddler openings avoid the 3-1/2"–9" entrapment range', function () {
      [b.info.doorW, b.info.doorH, b.info.winW, b.info.winH].forEach(function (d) { T.ok(d <= 3.5 || d >= 9, 'opening ' + d); });
    });
    if (o.fence !== 'none') T.test('variant ' + vi + ': fence gaps < 3-1/2", rails outside, posts embedded', function () {
      T.ok(b.info.fence.maxGap < 3.5 && b.info.fence.maxGap > 0, 'gap ' + b.info.fence.maxGap);
      named(b, /^Post|^Gate post/).forEach(function (p) { T.near(M.bbox(p).min[2], -18); });
      var fr = named(b, /^Front fence L top rail/)[0], fp = named(b, /^Front fence L picket/)[0];
      T.ok(M.bbox(fr).max[1] <= M.bbox(fp).min[1] + 1e-9, 'front rail is outside (toward the street) of the pickets');
    });
  });
  T.test('house overall height & footprint', function () {
    var b = Tm.build('playhouse', { fence: 'none' }), ob = M.overallBox(b.parts);
    T.near(ob.min[2], 0); T.ok(ob.max[2] < 96, 'under 8 ft'); T.near(b.info.zF - b.info.zB, 4 / 12 * (48 - 3.5), 1e-9, 'rise across the plates');
  });
  T.test('color schemes paint siding, trim and fence', function () {
    var b = Tm.build('playhouse', { scheme: 'atomic' });
    T.eq(named(b, /^Front siding/)[0].paint, '#2f7f86'); T.eq(named(b, /fascia/)[0].paint, '#2e3134');
  });
});
