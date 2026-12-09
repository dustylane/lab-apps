T.suite('geometry: sloped & angle-cut parts, exact collisions', function () {
  var M = FC.model;
  function board(L, opts) { return M.makePart('linear', { family: 'wood', species: 'framing', thick: '2x', width: 3.5 }, L, opts || {}); }
  T.test('tilt rotates about X through pos; +tilt raises the +Y end', function () {
    var p = board(48, { rot: 'YZX', tilt: 30, pos: [0, 0, 0] }), b = M.bbox(p);
    T.near(b.max[1], 48 * Math.cos(Math.PI / 6), 1e-9, 'run'); T.near(b.max[2], 48 * Math.sin(Math.PI / 6) + 3.5 * Math.cos(Math.PI / 6), 1e-9, 'rise');
    T.near(b.min[1], -3.5 * Math.sin(Math.PI / 6), 1e-9);
  });
  T.test('taper: angle-cut stud corners and cut-list note', function () {
    var p = board(40, { rot: 'ZXY', taper: { axis: 'T', a: 40, b: 39.5 } });
    var c = M.renderBoxes(p)[0].corners;
    T.near(c[4][2], 40); T.near(c[5][2], 39.5); T.near(c[0][2], 0);
    var pc = M.piecesFor(p)[0]; T.near(pc.len, 40); T.ok(/angle-cut end 18\.4°/.test(pc.note), pc.note);
  });
  T.test('SAT: touching sloped boards do not collide; 1/8" overlap does', function () {
    var a = board(48, { rot: 'YZX', tilt: -18.43 }), b = board(48, { rot: 'YZX', tilt: -18.43 });
    var s = Math.sin(-18.43 * Math.PI / 180), c = Math.cos(-18.43 * Math.PI / 180);
    // b sits exactly on top of a (offset by the board depth perpendicular to the slope)
    b.pos = [0, -3.5 * s, 3.5 * c];
    T.eq(M.findOverlaps([a, b], 1e-3).length, 0, 'touching');
    b.pos = [0, -3.375 * s, 3.375 * c];
    T.eq(M.findOverlaps([a, b], 1e-3).length, 1, 'overlapping by 1/8"');
  });
  T.test('SAT: diagonal neighbours whose bounding boxes overlap but solids do not', function () {
    var a = board(60, { rot: 'YZX', tilt: 40 }), b = board(20, { rot: 'ZYX', pos: [0, 40, 0] });
    // b is a short post well below the rafter's underside line
    T.ok(M.bbox(a).max[1] > 40, 'AABBs overlap in Y');
    T.eq(M.findOverlaps([a, b], 1e-3).length, 0);
  });
  T.test('panel holes split into solids but keep the full cut-list blank', function () {
    var p = M.makePart('panel', { family: 'sheet', product: 't111', thick: '5/8' }, 60, { W: 48, rot: 'ZXY' });
    p.holes = [{ l0: 4, l1: 44, w0: 10, w1: 32 }];
    var s = M.renderBoxes(p); T.eq(s.length, 4, 'left, below-hole?, above, right');
    var area = s.reduce(function (a, q) { return a + (q.max[0] - q.min[0]) * (q.max[2] - q.min[2]); }, 0);
    T.near(area, 60 * 48 - 40 * 22, 1e-6, 'face area minus opening');
    var pc = M.piecesFor(p)[0]; T.near(pc.w, 60); T.near(pc.h, 48);
  });
  T.test('below-grade parts do not count toward overall height', function () {
    var post = M.makePart('linear', { family: 'wood', species: 'pt', thick: '4x', width: 3.5 }, 48, { rot: 'ZXY', pos: [0, 0, -18] });
    var ob = M.overallBox([post]); T.near(ob.min[2], 0); T.near(ob.max[2], 30);
  });
});
