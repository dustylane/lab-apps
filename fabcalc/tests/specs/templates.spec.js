T.suite('templates: geometry is exact and collision-free', function () {
  var M = FC.model, Tm = FC.templates;
  function box(b) { return M.overallBox(b.parts); }
  Tm.LIST.forEach(function (t) {
    T.test(t.id + ' builds with no interpenetrating parts', function () { var b = Tm.build(t.id, {}); T.ok(b.parts.length > 0); T.empty(M.findOverlaps(b.parts).map(function (pr) { return pr[0].name + ' × ' + pr[1].name; })); });
  });
  T.test('bookshelf overall = W × D × H, posts full height, top shelf flush', function () {
    var b = Tm.build('bookshelf', { W: 36, H: 96, D: 12, shelves: 5 }), o = box(b);
    T.near(o.max[0] - o.min[0], 36); T.near(o.max[1] - o.min[1], 12); T.near(o.max[2] - o.min[2], 96);
    var posts = b.parts.filter(function (p) { return /^Post/.test(p.name); }); T.eq(posts.length, 4); posts.forEach(function (p) { T.near(p.L, 96); });
    var shelfTops = b.parts.filter(function (p) { return /^Shelf/.test(p.name); }).map(function (p) { return M.bbox(p).max[2]; });
    T.near(Math.max.apply(null, shelfTops), 96);
    var rails = b.parts.filter(function (p) { return /Front rail/.test(p.name); }); T.eq(rails.length, 5); rails.forEach(function (r) { T.near(r.L, 36 - 3); });
  });
  T.test('bookshelf shelves rest on rails (rail top = shelf bottom)', function () {
    var b = Tm.build('bookshelf', { shelves: 3 });
    var rails = b.parts.filter(function (p) { return /Front rail/.test(p.name); }).map(function (p) { return M.bbox(p).max[2]; }).sort(function (a, c) { return a - c; });
    var shelves = b.parts.filter(function (p) { return /^Shelf/.test(p.name); }).map(function (p) { return M.bbox(p).min[2]; });
    rails.forEach(function (z) { T.ok(shelves.some(function (s) { return Math.abs(s - z) < 1e-9; }), 'rail top ' + z); });
  });
  T.test('table overall = W × D × H', function () {
    var b = Tm.build('table', { W: 60, D: 30, H: 30 }), o = box(b); T.near(o.max[0] - o.min[0], 60); T.near(o.max[1] - o.min[1], 30); T.near(o.max[2] - o.min[2], 30);
  });
  T.test('cabinet overall = W × D × H and back thickness included in depth', function () {
    var b = Tm.build('cabinet', { W: 30, H: 34.5, D: 24 }), o = box(b); T.near(o.max[0] - o.min[0], 30); T.near(o.max[1] - o.min[1], 24); T.near(o.max[2] - o.min[2], 34.5);
  });
  T.test('wall shelf bracket spacing ≤ max spacing', function () {
    var b = Tm.build('wallshelf', { W: 96, stud: 32 });
    var xs = b.parts.filter(function (p) { return /arm/.test(p.name); }).map(function (p) { return p.pos[0]; }).sort(function (a, c) { return a - c; });
    for (var i = 1; i < xs.length; i++) T.ok(xs[i] - xs[i - 1] <= 32 + 1e-9);
  });
  T.test('LED frame overall in XZ plane', function () {
    var b = Tm.build('ledframe', { W: 48, H: 24, Z: 48 }), o = M.overallBox(b.parts.filter(function (p) { return p.kind !== 'led'; }));
    T.near(o.max[0] - o.min[0], 48); T.near(o.max[2] - o.min[2], 24); T.near(o.min[2], 48);
  });
  T.test('every template prices without errors', function () {
    Tm.LIST.forEach(function (t) {
      var p = M.newProject(t.id), b = Tm.build(t.id, {}); p.parts = b.parts; p.extras = b.extras;
      var r = FC.pricing.calculate(p, {}); T.empty(r.errors, t.id); T.ok(r.totals.total > 0, t.id);
    });
  });
});
