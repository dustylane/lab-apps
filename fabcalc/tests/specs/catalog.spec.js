T.suite('catalog: weights vs. published mill tables', function () {
  var C = FC.catalog;
  // [profile, alloy, published lb/ft]
  var ref = [['SQ1x14ga', 'steel', 0.976], ['SQ1.5x14ga', 'steel', 1.54], ['SQ2x11ga', 'steel', 2.93], ['SQ2x14ga', 'steel', 2.10],
    ['RT1x2x14ga', 'steel', 1.54], ['L1.5x1/8', 'steel', 1.23], ['L2x1/4', 'steel', 3.19], ['FB2x1/4', 'steel', 1.70],
    ['RB1', 'steel', 2.67], ['P3/4', 'steel', 1.13], ['P1', 'steel', 1.68], ['P1-1/2', 'steel', 2.72], ['RD1.5x16ga', 'steel', 0.996],
    ['FB2x1/4', 'aluminum', 0.588], ['RB1', 'copper', 3.04], ['RB1', 'brass', 2.89]];
  ref.forEach(function (r) { T.test(r[0] + ' ' + r[1] + ' ≈ ' + r[2] + ' lb/ft', function () { T.rel(C.lbPerFt(r[0], r[1]), r[2], 2.5); }); });
  T.test('board feet', function () { T.near(C.boardFeet('1x', 12, 96), 8, 1e-9); T.near(C.boardFeet('2x', 4, 96), 5.3333333, 1e-6); T.near(C.boardFeet('5/4', 6, 72), 3.75, 1e-9); });
  T.test('nominal → actual width', function () { T.eq(C.woodNominalWidthFor(11.25), 12); T.eq(C.woodNominalWidthFor(6), 8); T.eq(C.woodNominalWidthFor(3.5), 4); T.eq(C.woodNominalWidthFor(12), null); });
  T.test('every profile has positive area < bounding box', function () {
    Object.keys(C.PROFILES).forEach(function (id) { var p = C.PROFILES[id], a = C.profileArea(p); T.ok(a > 0 && a <= p.d.w * p.d.h + 1e-9, id + ' area ' + a); });
  });
  T.test('every sheet product has a price for each listed thickness', function () {
    Object.keys(C.SHEETS).forEach(function (k) { Object.keys(C.SHEETS[k].prices).forEach(function (t) { T.ok(C.sheetActualThick(k, t) > 0, k + ' ' + t); }); });
  });
  T.test('regions have sane multipliers and tax', function () {
    Object.keys(C.REGIONS).forEach(function (k) { var r = C.REGIONS[k]; T.ok(r.tax >= 0 && r.tax < 15, k); ['wood', 'sheet', 'metal', 'led'].forEach(function (c) { T.ok(r.mult[c] > 0.5 && r.mult[c] < 2, k + ' ' + c); }); });
    T.eq(C.REGIONS['az-phoenix'].mult.wood, 1, 'Maricopa is the price base');
  });
});
