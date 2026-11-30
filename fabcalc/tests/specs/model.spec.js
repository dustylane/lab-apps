T.suite('model: geometry, bends, swaps, files', function () {
  var M = FC.model, C = FC.catalog;
  T.test('bend deduction 16ga steel R=t K=0.44', function () { T.near(M.bendDeduction(0.0598, 0.0598, 0.44), 2 * 0.1196 - Math.PI / 2 * (0.0598 + 0.44 * 0.0598), 1e-12); T.near(M.bendDeduction(0.0598, 0.0598, 0.44), 0.10394, 1e-4); });
  T.test('flat blank of U channel 1/2/1', function () { T.near(M.flatWidth([1, 2, 1], 0.0598, 0.0598, 0.44), 3.79213, 1e-4); });
  T.test('post orientation ZXY maps length to height', function () {
    var p = M.makePart('linear', { family: 'metal', alloy: 'steel', profile: 'SQ1.5x14ga' }, 96, { rot: 'ZXY', pos: [10, 0, 0] });
    var b = M.bbox(p); T.near(b.max[2], 96); T.near(b.max[0] - b.min[0], 1.5); T.near(b.min[0], 10);
  });
  T.test('wood board rip note', function () {
    var p = M.makePart('linear', { family: 'wood', species: 'red_oak', thick: '1x', width: 6 }, 30);
    var pc = M.piecesFor(p)[0]; T.eq(pc.key, 'wood|red_oak|1x|8'); T.ok(/rip/.test(pc.note));
  });
  T.test('LED lit length rounds down to cut marks', function () {
    var p = M.makePart('led', { family: 'led', product: 'cob24_3', channel: 'surface' }, 46);
    var pcs = M.piecesFor(p); T.eq(pcs.length, 2); T.near(pcs[0].len, 23 * 1.97, 1e-9); T.near(pcs[1].len, 46);
  });
  T.test('formed sheet metal yields flat blank piece', function () {
    var p = M.makePart('panel', { family: 'sm', alloy: 'steel', gauge: '16ga' }, 36, { form: { legs: [1, 2, 1] } });
    var pc = M.piecesFor(p)[0]; T.near(pc.h, M.flatWidth([1, 2, 1], 0.0598, 0.0598, 0.44), 1e-9); T.eq(M.renderBoxes(p).length, 3);
  });
  T.test('swap wood species', function () {
    var parts = [M.makePart('linear', { family: 'wood', species: 'red_oak', thick: '1x', width: 5.5 }, 30), M.makePart('linear', { family: 'wood', species: 'pine', thick: '1x', width: 5.5 }, 30)];
    var r = M.swapMaterial(parts, { family: 'wood', from: 'red_oak', to: 'walnut' });
    T.eq(r.changed, 1); T.eq(parts[0].mat.species, 'walnut'); T.eq(parts[1].mat.species, 'pine');
  });
  T.test('swap steel → copper warns on uncommon square tube', function () {
    var parts = [M.makePart('linear', { family: 'metal', alloy: 'steel', profile: 'SQ1x14ga' }, 30)];
    var r = M.swapMaterial(parts, { family: 'metal', from: 'steel', to: 'copper' });
    T.eq(parts[0].mat.alloy, 'copper'); T.ok(r.warnings.length === 1);
  });
  T.test('swap sheet product picks nearest thickness', function () {
    var parts = [M.makePart('panel', { family: 'sheet', product: 'birch_ply', thick: '3/4' }, 30, { W: 12 })];
    M.swapMaterial(parts, { family: 'sheet', from: '*', to: 'baltic' }); T.eq(parts[0].mat.thick, '18mm');
  });
  T.test('swap sheet-metal gauge to nearest in new alloy', function () {
    var parts = [M.makePart('panel', { family: 'sm', alloy: 'steel', gauge: '16ga' }, 30, { W: 12 })];
    M.swapMaterial(parts, { family: 'metal', from: 'steel', to: 'aluminum' }); T.eq(parts[0].mat.gauge, '.063');
  });
  T.test('overlap detection', function () {
    var a = M.makePart('linear', { family: 'wood', species: 'pine', thick: '1x', width: 3.5 }, 30, { pos: [0, 0, 0] });
    var b = M.makePart('linear', { family: 'wood', species: 'pine', thick: '1x', width: 3.5 }, 30, { pos: [0, 3.5, 0] });
    var c = M.makePart('linear', { family: 'wood', species: 'pine', thick: '1x', width: 3.5 }, 30, { pos: [10, 1, 0.5] });
    var o = M.findOverlaps([a, b, c]); T.eq(o.length, 2, 'a–c and b–c overlap, a–b only touch');
  });
  T.test('serialize round-trip + migrate fills defaults', function () {
    var p = M.newProject('X'); p.parts.push(M.makePart('linear', { family: 'wood', species: 'pine', thick: '1x', width: 3.5 }, 30));
    var q = M.deserialize(M.serialize(p)); T.eq(q.parts.length, 1); T.eq(q.name, 'X');
    var old = { parts: [{ kind: 'linear', mat: { family: 'wood', species: 'pine', thick: '1x', width: 3.5 }, L: 5 }] };
    var m = M.migrate(old); T.ok(m.settings.kerfWood > 0); T.eq(m.parts[0].rot, 'XYZ'); T.ok(!!m.parts[0].id);
  });
  T.test('rejects non-project JSON', function () { var threw = false; try { M.deserialize('{"a":1}'); } catch (e) { threw = true; } T.ok(threw); });
});
