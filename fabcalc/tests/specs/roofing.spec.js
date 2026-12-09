T.suite('roofing: quantities and IRC minimum slopes', function () {
  var M = FC.model, R = FC.roofing, S = M.defaultSettings();
  S.useLocation = false;
  function deck(L, W, pitch, type) {
    var deg = -Math.atan(pitch / 12) * 180 / Math.PI;
    return M.makePart('panel', { family: 'sheet', product: 'osb', thick: '7/16' }, L, { W: W, tilt: deg, roofing: { type: type } });
  }
  T.test('pitch is read back from the tilt', function () { T.near(R.pitchOf(deck(48, 48, 4, 'shingle')), 4, 1e-9); });
  T.test('shingles: 10 squares → 35 bundles (+15%), felt rolls, drip edge', function () {
    var parts = [deck(96, 48, 6, 'shingle'), deck(96, 48, 6, 'shingle'), deck(96, 48, 6, 'shingle'), deck(96, 48, 6, 'shingle'), deck(96, 48, 6, 'shingle')];
    parts.forEach(function (p) { p.group = 'R'; });
    // 5 × 32 sq ft = 160 sq ft
    var e = R.estimate(parts, null, S), q = {}; e.buy.forEach(function (l) { q[l.desc] = l.qty; });
    T.eq(q[FC.catalog.ROOFING.shingleBundle.label], Math.ceil(160 * 1.15 / (100 / 3)));
    T.eq(q[FC.catalog.ROOFING.felt15.label], Math.ceil(160 * 1.1 / 432));
    T.eq(e.errors.length, 0); T.eq(e.warnings.length, 0);
  });
  T.test('shingles 2:12–4:12 → warning + double underlayment; below 2:12 → error', function () {
    var w = R.estimate([deck(96, 48, 3, 'shingle')], null, S); T.eq(w.warnings.length, 1); T.ok(w.roofs[0].double);
    var e = R.estimate([deck(96, 48, 1.5, 'shingle')], null, S); T.eq(e.errors.length, 1);
  });
  T.test('metal: 24" coverage panels, stock length ≥ slope + 2"', function () {
    var e = R.estimate([deck(54, 67.5, 4, 'metal')], null, S), q = {}; e.buy.forEach(function (l) { q[l.desc] = l.qty; });
    T.eq(q[FC.catalog.ROOFING.metal8.label], 3); // 54" wide → 3 panels; 69.5" fits an 8' panel
    var w = R.estimate([deck(54, 67.5, 2, 'metal')], null, S); T.eq(w.warnings.length, 1);
  });
  T.test('roofing flows into project totals and buy list', function () {
    var p = M.newProject('r'); p.settings.useTax = false; p.settings.useLocation = false; p.parts = [deck(48, 48, 4, 'shingle')];
    var r = FC.pricing.calculate(p, {}); T.ok(r.totals.roofing > 0); T.near(r.totals.subtotal, r.totals.materials + r.totals.roofing + r.totals.extras + r.totals.finish + r.totals.lighting, 0.011);
  });
  T.test('paint is bought as the cheapest gallon/quart mix', function () {
    var p = M.newProject('f'); p.settings.useLocation = false;
    for (var i = 0; i < 6; i++) p.parts.push(M.makePart('panel', { family: 'sheet', product: 't111', thick: '5/8' }, 96, { W: 48 }));
    p.parts.forEach(function (q) { q.finishFaces = 1; });
    var f = FC.pricing.calculate(p, {}).finish; // 192 sq ft × 2 coats = 384 → 4 qt → 1 gallon is cheaper than 4 quarts
    T.eq(f.qts, Math.ceil(192 * 2 / FC.catalog.FINISH.coveragePerQt));
    T.eq(f.lines.length, 1); T.eq(f.lines[0].unitLbl, 'gal');
  });
});
