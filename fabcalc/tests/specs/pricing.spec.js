T.suite('pricing: market, suppliers, totals', function () {
  var Pr = FC.pricing, C = FC.catalog, M = FC.model;
  var S0 = Object.assign(M.defaultSettings(), { useLocation: false, useTax: false });
  T.test('wood market price = BF × $/BF', function () { T.near(Pr.marketPrice('wood|red_oak|1x|12', { len: 96 }, null, S0), 8 * C.WOOD.red_oak.perBF, 1e-9); });
  T.test('metal market price = lb/ft × ft × $/lb', function () { T.near(Pr.marketPrice('metal|steel|SQ1.5x14ga', { len: 240 }, null, S0), C.lbPerFt('SQ1.5x14ga', 'steel') * 20 * C.METALS.steel.perLb, 1e-9); });
  T.test('sheet metal price by weight', function () { T.near(Pr.marketPrice('sm|steel|16ga', { w: 96, h: 48 }, null, S0), 96 * 48 * 0.0598 * 0.2836 * C.METALS.steel.perLb * C.SM_PREMIUM, 1e-9); });
  T.test('region multiplier applies only with location on', function () {
    var la = Object.assign({}, S0, { useLocation: true, region: 'ca-la' });
    T.near(Pr.marketPrice('wood|red_oak|1x|12', { len: 96 }, null, la), 8 * C.WOOD.red_oak.perBF * C.REGIONS['ca-la'].mult.wood, 1e-9);
  });
  T.test('supplier unit normalization', function () {
    T.near(Pr.supplierItemPrice({ key: 'metal|steel|SQ1x14ga', len: 240, unit: 'ft', price: 2 }), 40, 1e-9);
    T.near(Pr.supplierItemPrice({ key: 'metal|steel|SQ1x14ga', len: 240, unit: 'lb', price: 1 }), C.lbPerFt('SQ1x14ga', 'steel') * 20, 1e-9);
    T.near(Pr.supplierItemPrice({ key: 'wood|walnut|1x|8', len: 96, unit: 'bf', price: 15 }), 15 * C.boardFeet('1x', 8, 96), 1e-9);
    T.near(Pr.supplierItemPrice({ key: 'sheet|birch_ply|3/4', w: 96, h: 48, unit: 'each', price: 79 }), 79, 1e-9);
  });
  T.test('deal rating', function () {
    var mk = Pr.marketPrice('metal|steel|SQ1x14ga', { len: 240 }, null, S0);
    T.eq(Pr.dealRating({ key: 'metal|steel|SQ1x14ga', len: 240, unit: 'each', price: mk * 0.8 }, null, S0).rating, 'good');
    T.eq(Pr.dealRating({ key: 'metal|steel|SQ1x14ga', len: 240, unit: 'each', price: mk }, null, S0).rating, 'fair');
    T.eq(Pr.dealRating({ key: 'metal|steel|SQ1x14ga', len: 240, unit: 'each', price: mk * 1.2 }, null, S0).rating, 'high');
  });
  T.test('supplier stock overrides market sizes', function () {
    var sup = [{ id: 's1', name: 'Valley Steel', items: [{ key: 'metal|steel|SQ1.5x14ga', len: 288, unit: 'each', price: 55 }] }];
    var so = Pr.stockOptions('metal|steel|SQ1.5x14ga', { suppliers: sup, settings: S0 });
    T.eq(so.from, 'supplier'); T.eq(so.options.length, 1); T.eq(so.options[0].len, 288);
    var so2 = Pr.stockOptions('metal|steel|SQ1.5x14ga', { suppliers: sup, settings: Object.assign({}, S0, { priceSource: 'market' }) });
    T.eq(so2.from, 'market');
  });
  function proj(settings) {
    var p = M.newProject('t'); Object.assign(p.settings, settings || {});
    var b = FC.templates.build('bookshelf', {}); p.parts = b.parts; p.extras = b.extras; return p;
  }
  T.test('bookshelf calculation: every piece accounted for, no errors', function () {
    var p = proj({ useTax: false, useLocation: false }), r = Pr.calculate(p, {});
    T.empty(r.errors);
    r.groups.forEach(function (g) {
      var errs = g.type === 'linear' ? FC.cutopt.validateLinear(g.pieces, g.result) : FC.cutopt.validateSheets(g.pieces, g.result);
      T.empty(errs, g.key);
      var bought = g.buy.reduce(function (s, l) { return s + l.total; }, 0); T.near(bought, g.cost, 0.011, 'buy lines sum to group cost ' + g.key);
    });
    T.ok(r.totals.total > 0 && isFinite(r.totals.total));
  });
  T.test('tax toggle and contingency math', function () {
    var on = Pr.calculate(proj({ useTax: true, taxRate: 9.1, contingency: 10, useLocation: false }), {}).totals;
    T.near(on.contingency, Math.round(on.subtotal * 10) / 100, 0.011);
    T.near(on.tax, Math.round((on.subtotal + on.contingency) * 9.1) / 100, 0.011);
    var off = Pr.calculate(proj({ useTax: false, contingency: 10, useLocation: false }), {}).totals; T.eq(off.tax, 0);
  });
  T.test('labor and markup', function () {
    var t = Pr.calculate(proj({ useTax: false, useLocation: false, laborHours: 10, laborRate: 50, markup: 20 }), {}).totals;
    T.near(t.labor, 500, 1e-9); T.near(t.markup, (t.materialTotal + 500) * 0.2, 0.011); T.near(t.total, t.materialTotal + 500 + t.markup, 0.011);
  });
  T.test('material comparison is sorted and includes current species', function () {
    var cmp = Pr.compareSwaps(proj({ useTax: false, useLocation: false }), {}, 'wood', 'white_oak');
    T.ok(cmp.length === Object.keys(C.WOOD).length); for (var i = 1; i < cmp.length; i++) T.ok(cmp[i].total >= cmp[i - 1].total);
    var walnut = cmp.filter(function (c) { return c.to === 'walnut'; })[0], pine = cmp.filter(function (c) { return c.to === 'pine'; })[0];
    T.ok(walnut.total > pine.total, 'walnut costs more than pine');
  });
  T.test('region comparison: NYC costs more than Phoenix', function () {
    var rc = Pr.compareRegions(proj({}), {}); var g = {}; rc.forEach(function (r) { g[r.region] = r; });
    T.ok(g['ny-nyc'].subtotal > g['az-phoenix'].subtotal);
  });
});
