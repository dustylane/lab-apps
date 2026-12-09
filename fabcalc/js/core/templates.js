/* FabCalc — parametric templates. Coordinates: X = width (left→right), Y = depth (front→back, wall at back),
 * Z = height (floor = 0). Every template returns {parts, extras, notes}. */
(function (FC) {
  'use strict';
  var C = FC.catalog, M = FC.model;

  function sec(profile) { return C.profileSection(profile); }
  function woodT(thick) { return C.WOOD_THICK[thick].actual; }
  function off(o, v) { return [o[0] + v[0], o[1] + v[1], o[2] + v[2]]; }
  function grp(name) { return name + ' ' + M.uid('').slice(-4); }

  /** Lay boards side by side to make a top/shelf of width `depth` along Y. Equal rip widths. */
  function boardsAcross(name, species, thick, len, depth, posFn, group, maxNom) {
    var maxW = C.WOOD_WIDTH[maxNom || 12];
    var n = Math.max(1, Math.ceil(depth / maxW - 1e-9));
    var w = depth / n, out = [];
    for (var j = 0; j < n; j++) {
      out.push(M.makePart('linear', { family: 'wood', species: species, thick: thick, width: w }, len, { name: name + (n > 1 ? ' board ' + (j + 1) : ''), pos: posFn(j * w), rot: 'XYZ', group: group }));
    }
    return out;
  }

  // ---------------- Bookshelf: metal frame + shelves ----------------
  var bookshelf = {
    id: 'bookshelf', label: 'Bookshelf — metal frame, wood shelves',
    params: [
      { k: 'W', label: 'Overall width', type: 'len', def: 36 },
      { k: 'H', label: 'Overall height', type: 'len', def: 96 },
      { k: 'D', label: 'Overall depth', type: 'len', def: 12 },
      { k: 'shelves', label: 'Shelves', type: 'int', def: 5, min: 1, max: 20 },
      { k: 'bottom', label: 'Lowest shelf top (from floor)', type: 'len', def: 4 },
      { k: 'alloy', label: 'Frame metal', type: 'alloy', def: 'steel' },
      { k: 'profile', label: 'Frame profile', type: 'profile', def: 'SQ1.5x14ga' },
      { k: 'sideRails', label: 'Side rails', type: 'select', def: 'all', options: [['all', 'Every shelf'], ['ends', 'Top & bottom only'], ['none', 'None']] },
      { k: 'shelfType', label: 'Shelf material', type: 'select', def: 'board', options: [['board', 'Solid wood boards'], ['ply', 'Plywood / sheet']] },
      { k: 'species', label: 'Wood species', type: 'species', def: 'white_oak', when: { shelfType: 'board' } },
      { k: 'thick', label: 'Board thickness', type: 'woodthick', def: '5/4', when: { shelfType: 'board' } },
      { k: 'product', label: 'Sheet product', type: 'sheet', def: 'walnut_ply', when: { shelfType: 'ply' } },
      { k: 'sthick', label: 'Sheet thickness', type: 'sheetthick', def: '3/4', when: { shelfType: 'ply' } }
    ],
    build: function (o) {
      var g = grp('Bookshelf'), s = sec(o.profile), parts = [], notes = [];
      var t = o.shelfType === 'ply' ? C.sheetActualThick(o.product, o.sthick) : woodT(o.thick);
      var W = o.W, H = o.H, D = o.D, org = o.origin || [0, 0, 0];
      var mat = { family: 'metal', alloy: o.alloy, profile: o.profile };
      var minBottom = t + s.h;
      var bottom = Math.max(o.bottom, minBottom);
      if (bottom > o.bottom + 1e-9) notes.push('Lowest shelf raised to ' + FC.units.fmt(bottom) + ' so the rail fits under it.');
      // posts
      [[0, 0], [W - s.w, 0], [0, D - s.h], [W - s.w, D - s.h]].forEach(function (xy, i) {
        parts.push(M.makePart('linear', mat, H, { name: 'Post ' + (i + 1), pos: off(org, [xy[0], xy[1], 0]), rot: 'ZXY', group: g }));
      });
      var n = o.shelves, levels = [];
      for (var i = 0; i < n; i++) levels.push(n === 1 ? H : bottom + i * (H - bottom) / (n - 1));
      levels.forEach(function (zTop, i) {
        var zr = zTop - t - s.h, tag = ' @ shelf ' + (i + 1);
        parts.push(M.makePart('linear', mat, W - 2 * s.w, { name: 'Front rail' + tag, pos: off(org, [s.w, 0, zr]), rot: 'XYZ', group: g }));
        parts.push(M.makePart('linear', mat, W - 2 * s.w, { name: 'Back rail' + tag, pos: off(org, [s.w, D - s.w, zr]), rot: 'XYZ', group: g }));
        var side = o.sideRails === 'all' || (o.sideRails === 'ends' && (i === 0 || i === n - 1));
        if (side) {
          parts.push(M.makePart('linear', mat, D - 2 * s.h, { name: 'Left side rail' + tag, pos: off(org, [0, s.h, zr]), rot: 'YXZ', group: g }));
          parts.push(M.makePart('linear', mat, D - 2 * s.h, { name: 'Right side rail' + tag, pos: off(org, [W - s.w, s.h, zr]), rot: 'YXZ', group: g }));
        }
        var L = W - 2 * s.w;
        if (o.shelfType === 'ply') {
          parts.push(M.makePart('panel', { family: 'sheet', product: o.product, thick: o.sthick }, L, { W: D, name: 'Shelf ' + (i + 1), pos: off(org, [s.w, 0, zTop - t]), rot: 'XYZ', group: g }));
        } else {
          boardsAcross('Shelf ' + (i + 1), o.species, o.thick, L, D, function (y) { return off(org, [s.w, y, zTop - t]); }, g).forEach(function (p) { parts.push(p); });
        }
      });
      var extras = [];
      if (H > 30) extras.push({ name: C.HARDWARE.anchor.label, qty: 1, price: C.HARDWARE.anchor.price, ref: 'anchor', kind: 'hardware' });
      extras.push({ name: C.HARDWARE.leveler.label, qty: 1, price: C.HARDWARE.leveler.price, ref: 'leveler', kind: 'hardware' });
      if (H > 30) notes.push('Tall unit: anchor to wall studs (anti-tip kit added to the buy list).');
      return { parts: parts, extras: extras, notes: notes };
    }
  };

  // ---------------- Wall shelf with welded flat-bar brackets ----------------
  var wallShelf = {
    id: 'wallshelf', label: 'Wall shelf — wood on metal brackets',
    params: [
      { k: 'W', label: 'Shelf length', type: 'len', def: 48 },
      { k: 'D', label: 'Shelf depth', type: 'len', def: 10 },
      { k: 'Z', label: 'Shelf top height', type: 'len', def: 60 },
      { k: 'species', label: 'Wood species', type: 'species', def: 'walnut' },
      { k: 'thick', label: 'Board thickness', type: 'woodthick', def: '5/4' },
      { k: 'alloy', label: 'Bracket metal', type: 'alloy', def: 'steel' },
      { k: 'profile', label: 'Bracket bar', type: 'profile', def: 'FB1.5x1/4' },
      { k: 'bh', label: 'Bracket height', type: 'len', def: 8 },
      { k: 'stud', label: 'Max bracket spacing', type: 'len', def: 32 }
    ],
    build: function (o) {
      var g = grp('Wall shelf'), s = sec(o.profile), t = woodT(o.thick), org = o.origin || [0, 0, 0], parts = [], notes = [];
      var zb = o.Z - t; // underside of shelf
      boardsAcross('Shelf', o.species, o.thick, o.W, o.D, function (y) { return off(org, [0, y, zb]); }, g).forEach(function (p) { parts.push(p); });
      var inset = Math.min(4, o.W / 4);
      var span = o.W - 2 * inset - s.w;
      var n = Math.max(2, Math.ceil(span / o.stud - 1e-9) + 1);
      var mat = { family: 'metal', alloy: o.alloy, profile: o.profile };
      for (var i = 0; i < n; i++) {
        var x = inset + i * span / (n - 1);
        parts.push(M.makePart('linear', mat, o.bh, { name: 'Bracket ' + (i + 1) + ' wall leg', pos: off(org, [x, o.D - s.h, zb - o.bh]), rot: 'ZXY', group: g, note: 'weld to arm' }));
        parts.push(M.makePart('linear', mat, o.D - 1 - s.h, { name: 'Bracket ' + (i + 1) + ' arm', pos: off(org, [x, 1, zb - s.h]), rot: 'YXZ', group: g }));
      }
      notes.push('Arms stop 1" short of the front edge. Space brackets on studs (16" O.C.).');
      return { parts: parts, extras: [{ name: C.HARDWARE.lag.label, qty: 1, price: C.HARDWARE.lag.price, ref: 'lag', kind: 'hardware' }], notes: notes };
    }
  };

  // ---------------- Table ----------------
  var table = {
    id: 'table', label: 'Table / desk — metal base, wood top',
    params: [
      { k: 'W', label: 'Top length', type: 'len', def: 60 },
      { k: 'D', label: 'Top depth', type: 'len', def: 30 },
      { k: 'H', label: 'Overall height', type: 'len', def: 30 },
      { k: 'over', label: 'Top overhang (each side)', type: 'len', def: 1 },
      { k: 'alloy', label: 'Base metal', type: 'alloy', def: 'steel' },
      { k: 'profile', label: 'Leg/rail profile', type: 'profile', def: 'SQ2x14ga' },
      { k: 'stretch', label: 'Lower stretchers', type: 'select', def: 'sides', options: [['sides', 'Sides'], ['all', 'All four'], ['none', 'None']] },
      { k: 'stretchZ', label: 'Stretcher height', type: 'len', def: 6 },
      { k: 'topType', label: 'Top material', type: 'select', def: 'board', options: [['board', 'Solid wood boards'], ['ply', 'Plywood / sheet']] },
      { k: 'species', label: 'Wood species', type: 'species', def: 'walnut', when: { topType: 'board' } },
      { k: 'thick', label: 'Board thickness', type: 'woodthick', def: '5/4', when: { topType: 'board' } },
      { k: 'product', label: 'Sheet product', type: 'sheet', def: 'birch_ply', when: { topType: 'ply' } },
      { k: 'sthick', label: 'Sheet thickness', type: 'sheetthick', def: '3/4', when: { topType: 'ply' } }
    ],
    build: function (o) {
      var g = grp('Table'), s = sec(o.profile), org = o.origin || [0, 0, 0], parts = [];
      var t = o.topType === 'ply' ? C.sheetActualThick(o.product, o.sthick) : woodT(o.thick);
      var FW = o.W - 2 * o.over, FD = o.D - 2 * o.over, LH = o.H - t, ox = o.over, oy = o.over;
      var mat = { family: 'metal', alloy: o.alloy, profile: o.profile };
      [[0, 0], [FW - s.w, 0], [0, FD - s.h], [FW - s.w, FD - s.h]].forEach(function (xy, i) {
        parts.push(M.makePart('linear', mat, LH, { name: 'Leg ' + (i + 1), pos: off(org, [ox + xy[0], oy + xy[1], 0]), rot: 'ZXY', group: g }));
      });
      var zr = LH - s.h;
      function rails(z, label, which) {
        if (which !== 'sides') {
          parts.push(M.makePart('linear', mat, FW - 2 * s.w, { name: 'Front ' + label, pos: off(org, [ox + s.w, oy, z]), rot: 'XYZ', group: g }));
          parts.push(M.makePart('linear', mat, FW - 2 * s.w, { name: 'Back ' + label, pos: off(org, [ox + s.w, oy + FD - s.w, z]), rot: 'XYZ', group: g }));
        }
        parts.push(M.makePart('linear', mat, FD - 2 * s.h, { name: 'Left ' + label, pos: off(org, [ox, oy + s.h, z]), rot: 'YXZ', group: g }));
        parts.push(M.makePart('linear', mat, FD - 2 * s.h, { name: 'Right ' + label, pos: off(org, [ox + FW - s.w, oy + s.h, z]), rot: 'YXZ', group: g }));
      }
      rails(zr, 'apron', 'all');
      if (o.stretch !== 'none') rails(o.stretchZ, 'stretcher', o.stretch);
      if (o.topType === 'ply') parts.push(M.makePart('panel', { family: 'sheet', product: o.product, thick: o.sthick }, o.W, { W: o.D, name: 'Top', pos: off(org, [0, 0, LH]), rot: 'XYZ', group: g }));
      else boardsAcross('Top', o.species, o.thick, o.W, o.D, function (y) { return off(org, [0, y, LH]); }, g, 8).forEach(function (p) { parts.push(p); });
      return { parts: parts, extras: [{ name: C.HARDWARE.screws.label, qty: 1, price: C.HARDWARE.screws.price, ref: 'screws', kind: 'hardware' }], notes: ['Top boards are equal-width rips from 8" stock for flatness; glue up as a panel.'] };
    }
  };

  // ---------------- Plywood cabinet box ----------------
  var cabinet = {
    id: 'cabinet', label: 'Cabinet / box — plywood carcass',
    params: [
      { k: 'W', label: 'Width', type: 'len', def: 30 },
      { k: 'H', label: 'Height', type: 'len', def: 34.5 },
      { k: 'D', label: 'Depth (incl. back)', type: 'len', def: 24 },
      { k: 'shelves', label: 'Adjustable shelves', type: 'int', def: 1, min: 0, max: 10 },
      { k: 'product', label: 'Sheet product', type: 'sheet', def: 'birch_ply' },
      { k: 'sthick', label: 'Carcass thickness', type: 'sheetthick', def: '3/4' },
      { k: 'back', label: 'Back panel', type: 'select', def: '1/4', options: [['1/4', '1/4" back'], ['1/2', '1/2" back'], ['none', 'No back']] }
    ],
    build: function (o) {
      var g = grp('Cabinet'), org = o.origin || [0, 0, 0], parts = [];
      var prod = o.product, th = o.sthick;
      if (C.SHEETS[prod].prices[th] == null) th = Object.keys(C.SHEETS[prod].prices).pop();
      var t = C.sheetActualThick(prod, th), mat = { family: 'sheet', product: prod, thick: th };
      var bth = o.back === 'none' ? null : o.back;
      if (bth && C.SHEETS[prod].prices[bth] == null) bth = Object.keys(C.SHEETS[prod].prices)[0];
      var bt = bth ? C.sheetActualThick(prod, bth) : 0;
      var Ds = o.D - bt;
      parts.push(M.makePart('panel', mat, o.H, { W: Ds, name: 'Left side', pos: off(org, [0, 0, 0]), rot: 'ZYX', group: g }));
      parts.push(M.makePart('panel', mat, o.H, { W: Ds, name: 'Right side', pos: off(org, [o.W - t, 0, 0]), rot: 'ZYX', group: g }));
      parts.push(M.makePart('panel', mat, o.W - 2 * t, { W: Ds, name: 'Bottom', pos: off(org, [t, 0, 0]), rot: 'XYZ', group: g }));
      parts.push(M.makePart('panel', mat, o.W - 2 * t, { W: Ds, name: 'Top', pos: off(org, [t, 0, o.H - t]), rot: 'XYZ', group: g }));
      var Hi = o.H - 2 * t;
      for (var i = 0; i < o.shelves; i++) {
        var z = t + (i + 1) * Hi / (o.shelves + 1) - t / 2;
        parts.push(M.makePart('panel', mat, o.W - 2 * t - 0.0625, { W: Ds - 0.5, name: 'Shelf ' + (i + 1), pos: off(org, [t + 0.03125, 0.5, z]), rot: 'XYZ', group: g, note: '1/16" narrower for pins' }));
      }
      if (bth) parts.push(M.makePart('panel', { family: 'sheet', product: prod, thick: bth }, o.W, { W: o.H, name: 'Back', pos: off(org, [0, Ds, 0]), rot: 'XZY', group: g }));
      var ex = [{ name: C.HARDWARE.screws.label, qty: 1, price: C.HARDWARE.screws.price, ref: 'screws', kind: 'hardware' }];
      if (o.shelves) ex.push({ name: C.HARDWARE.shelfpin.label, qty: 1, price: C.HARDWARE.shelfpin.price, ref: 'shelfpin', kind: 'hardware' });
      return { parts: parts, extras: ex, notes: ['Butt-joint carcass: sides run full height, top/bottom between sides, back overlays the rear.'] };
    }
  };

  // ---------------- LED halo frame ----------------
  var ledFrame = {
    id: 'ledframe', label: 'LED halo frame — wall-mounted, backlit',
    params: [
      { k: 'W', label: 'Frame width', type: 'len', def: 48 },
      { k: 'H', label: 'Frame height', type: 'len', def: 24 },
      { k: 'Z', label: 'Bottom edge height', type: 'len', def: 48 },
      { k: 'alloy', label: 'Frame metal', type: 'alloy', def: 'steel' },
      { k: 'profile', label: 'Frame profile', type: 'profile', def: 'SQ1x16ga' },
      { k: 'joint', label: 'Corner joint', type: 'select', def: 'butt', options: [['butt', 'Butt (sides between)'], ['miter', '45° miter']] },
      { k: 'led', label: 'LED strip', type: 'led', def: 'cob24_3' },
      { k: 'channel', label: 'Channel', type: 'channel', def: 'none' },
      { k: 'feedFt', label: 'Feed wire to driver (ft)', type: 'num', def: 10 }
    ],
    build: function (o) {
      var g = grp('LED frame'), s = sec(o.profile), org = o.origin || [0, 0, 0], parts = [];
      var mat = { family: 'metal', alloy: o.alloy, profile: o.profile };
      var Z = o.Z, miter = o.joint === 'miter';
      // horizontal bars along X: local W -> Y (depth), T -> Z
      parts.push(M.makePart('linear', mat, o.W, { name: 'Bottom bar', pos: off(org, [0, 0, Z]), rot: 'XYZ', group: g, ends: miter ? 'miter2' : '' }));
      parts.push(M.makePart('linear', mat, o.W, { name: 'Top bar', pos: off(org, [0, 0, Z + o.H - s.h]), rot: 'XYZ', group: g, ends: miter ? 'miter2' : '' }));
      var sideL = miter ? o.H : o.H - 2 * s.h, sideZ = miter ? Z : Z + s.h;
      // vertical bars: L -> Z, W -> Y (depth), T -> X
      parts.push(M.makePart('linear', mat, sideL, { name: 'Left bar', pos: off(org, [0, 0, sideZ]), rot: 'ZYX', group: g, ends: miter ? 'miter2' : '' }));
      parts.push(M.makePart('linear', mat, sideL, { name: 'Right bar', pos: off(org, [o.W - s.h, 0, sideZ]), rot: 'ZYX', group: g, ends: miter ? 'miter2' : '' }));
      var led = { family: 'led', product: o.led, channel: o.channel || 'none' };
      var inset = 1, back = s.w; // strips on the back face (wall side) for halo
      var circuit = 'Halo ' + g.slice(-4);
      var lw = M.localSize(M.makePart('led', led, 1));
      parts.push(M.makePart('led', led, o.W - 2 * inset, { name: 'LED bottom', pos: off(org, [inset, back, Z + (s.h - lw[1]) / 2]), rot: 'XZY', group: g, feedFt: o.feedFt }));
      parts.push(M.makePart('led', led, o.W - 2 * inset, { name: 'LED top', pos: off(org, [inset, back, Z + o.H - s.h + (s.h - lw[1]) / 2]), rot: 'XZY', group: g, feedFt: 0 }));
      parts.push(M.makePart('led', led, o.H - 2 * s.h - 2 * inset, { name: 'LED left', pos: off(org, [(s.h - lw[1]) / 2, back, Z + s.h + inset]), rot: 'ZXY', group: g, feedFt: 0 }));
      parts.push(M.makePart('led', led, o.H - 2 * s.h - 2 * inset, { name: 'LED right', pos: off(org, [o.W - s.h + (s.h - lw[1]) / 2, back, Z + s.h + inset]), rot: 'ZXY', group: g, feedFt: 0 }));
      parts.forEach(function (p) { if (p.kind === 'led') p.circuit = circuit; });
      return {
        parts: parts,
        extras: [{ name: C.HARDWARE.wirenut.label, qty: 1, price: C.HARDWARE.wirenut.price, ref: 'wirenut', kind: 'hardware' }, { name: C.HARDWARE.dimmer.label, qty: 1, price: C.HARDWARE.dimmer.price, ref: 'dimmer', kind: 'hardware' }],
        notes: ['Strips mount on the back face for a wall-wash halo; corners jumpered as one circuit. Use standoffs (≥ 1") from the wall.']
      };
    }
  };

  // ---------------- Pipe wall shelf (threaded pipe + flanges) ----------------
  var pipeShelf = {
    id: 'pipeshelf', label: 'Pipe shelf — threaded pipe & flanges',
    params: [
      { k: 'W', label: 'Shelf length', type: 'len', def: 36 },
      { k: 'D', label: 'Shelf depth', type: 'len', def: 10 },
      { k: 'Z', label: 'Shelf top height', type: 'len', def: 54 },
      { k: 'nps', label: 'Pipe size (NPS)', type: 'select', def: '3/4', options: [['1/2', '1/2"'], ['3/4', '3/4"'], ['1', '1"']] },
      { k: 'alloy', label: 'Pipe', type: 'select', def: 'steel', options: [['steel', 'Black steel'], ['galv', 'Galvanized']] },
      { k: 'species', label: 'Wood species', type: 'species', def: 'pine' },
      { k: 'thick', label: 'Board thickness', type: 'woodthick', def: '1x' }
    ],
    build: function (o) {
      // Each bracket: wall flange -> pipe out (horizontal) -> 90° elbow? Simplest robust: flange on wall, straight pipe arm under shelf.
      // Shelf rests on two horizontal arms. Arm length = D - flange height allowance - 1" front setback.
      var g = grp('Pipe shelf'), org = o.origin || [0, 0, 0], parts = [], t = woodT(o.thick);
      var prof = 'P' + o.nps, s = sec(prof);
      var flangeH = { '1/2': 0.6, '3/4': 0.65, '1': 0.7 }[o.nps]; // flange thickness incl. engagement (approx.)
      var engage = { '1/2': 0.5, '3/4': 0.56, '1': 0.68 }[o.nps]; // NPT thread makeup into fitting
      var armVisible = o.D - 1 - flangeH;
      var armCut = armVisible + engage; // threaded into flange
      boardsAcross('Shelf', o.species, o.thick, o.W, o.D, function (y) { return off(org, [0, y, o.Z - t]); }, g).forEach(function (p) { parts.push(p); });
      var xs = [Math.min(6, o.W / 5), o.W - Math.min(6, o.W / 5) - s.w];
      xs.forEach(function (x, i) {
        parts.push(M.makePart('linear', { family: 'metal', alloy: o.alloy, profile: prof }, armCut, { name: 'Pipe arm ' + (i + 1), pos: off(org, [x, 1, o.Z - t - s.h]), rot: 'YXZ', group: g, note: 'thread one end; ' + FC.units.fmt(armVisible) + ' exposed + ' + FC.units.fmt(engage) + ' thread makeup' }));
      });
      return {
        parts: parts,
        extras: [
          { name: 'Floor flange ' + o.nps + '"', qty: 2, price: C.FITTINGS.flange.price[o.nps], ref: 'flange', nps: o.nps, kind: 'fitting' },
          { name: 'Cap ' + o.nps + '"', qty: 2, price: C.FITTINGS.cap.price[o.nps], ref: 'cap', nps: o.nps, kind: 'fitting' },
          { name: C.HARDWARE.lag.label, qty: 1, price: C.HARDWARE.lag.price, ref: 'lag', kind: 'hardware' }
        ],
        notes: ['Arms are cut-and-thread lengths (exposed + NPT makeup). Thread makeup is approximate — confirm with your fittings. Caps go on the front ends.']
      };
    }
  };

  // ---------------- Mid-century modern toddler playhouse + yard fence ----------------
  // Skillion (single-slope) roof rising to the front, deep front eave, painted T1-11 with an accent front wall.
  // Outdoor build: PT skids/joists/floor, 2x4 walls ≤ 24" O.C., T1-11 as siding + shear bracing, 2x4 rafters ≤ 24" O.C.
  // with hurricane ties, OSB deck, drip edge, felt and shingles (or corrugated metal).
  var SCHEMES = {
    sunset:  { label: 'Sunset — orange front, cream, charcoal trim', front: '#d8642b', body: '#efe8da', trim: '#2e3134', fence: '#efe8da', roof: '#3d4146' },
    atomic:  { label: 'Atomic — teal front, cream, charcoal trim',   front: '#2f7f86', body: '#efe8da', trim: '#2e3134', fence: '#efe8da', roof: '#3d4146' },
    mustard: { label: 'Mustard — gold front, slate body, cream trim', front: '#d9a42a', body: '#4a565c', trim: '#efe8da', fence: '#efe8da', roof: '#3d4146' },
    natural: { label: 'Natural — stained wood, charcoal trim',        front: null, body: null, trim: '#2e3134', fence: null, roof: '#3d4146' }
  };
  var CPSC_MIN = 3.5, CPSC_MAX = 9; // openings between 3.5" and 9" can trap a child's head (CPSC Playground Safety Handbook)

  function spaced(a, b, maxGap) { // positions from a to b (inclusive) with spacing <= maxGap
    var n = Math.max(1, Math.ceil((b - a) / maxGap - 1e-9)), out = [];
    for (var i = 0; i <= n; i++) out.push(a + (b - a) * i / n);
    return out;
  }
  function mergeStations(fixed, a, b, maxGap, w) { // keep fixed member positions, fill gaps so clear spacing never exceeds maxGap (O.C.)
    var xs = fixed.slice().sort(function (p, q) { return p - q; }).filter(function (v, i, arr) { return i === 0 || v - arr[i - 1] > w - 1e-6; });
    var out = [];
    for (var i = 0; i < xs.length; i++) {
      out.push(xs[i]);
      if (i < xs.length - 1) { var g = xs[i + 1] - xs[i]; if (g > maxGap + 1e-9) { var n = Math.ceil(g / maxGap - 1e-9); for (var k = 1; k < n; k++) out.push(xs[i] + g * k / n); } }
    }
    return out.filter(function (x) { return x >= a - 1e-9 && x <= b + 1e-9; });
  }
  function picketPlan(span, pw, maxGap) { // n pickets with equal gaps (incl. both ends) <= maxGap
    if (span <= maxGap) return { n: 0, gap: span };
    var n = Math.max(1, Math.ceil((span - maxGap) / (pw + maxGap) - 1e-9));
    return { n: n, gap: (span - n * pw) / (n + 1) };
  }

  var playhouse = {
    id: 'playhouse', label: 'Toddler playhouse — mid-century modern, with fence',
    params: [
      { k: 'W', label: 'House width (36"–72")', type: 'len', def: 48 },
      { k: 'D', label: 'House depth (36"–48")', type: 'len', def: 48 },
      { k: 'hB', label: 'Back (low) wall height', type: 'len', def: 48 },
      { k: 'pitch', label: 'Roof pitch (inches per foot)', type: 'num', def: 4, min: 0.5, max: 8 },
      { k: 'roof', label: 'Roofing', type: 'select', def: 'shingle', options: [['shingle', 'Asphalt shingles'], ['metal', 'Corrugated metal (cheaper, lower slope OK)']] },
      { k: 'Of', label: 'Front eave overhang', type: 'len', def: 12 },
      { k: 'scheme', label: 'Color scheme', type: 'select', def: 'sunset', options: Object.keys(SCHEMES).map(function (k) { return [k, SCHEMES[k].label]; }) },
      { k: 'doorW', label: 'Doorway width', type: 'len', def: 22 },
      { k: 'doorH', label: 'Doorway height', type: 'len', def: 40 },
      { k: 'doorPos', label: 'Doorway position', type: 'select', def: 'left', options: [['left', 'Off-center left (MCM)'], ['center', 'Centered'], ['right', 'Off-center right']] },
      { k: 'winW', label: 'Side window width', type: 'len', def: 16 },
      { k: 'winH', label: 'Side window height', type: 'len', def: 14 },
      { k: 'sill', label: 'Window sill above floor', type: 'len', def: 16 },
      { k: 'fence', label: 'Yard fence', type: 'select', def: 'gate', options: [['gate', 'Fence with gate'], ['opening', 'Fence with open entry'], ['none', 'No fence']] },
      { k: 'yardD', label: 'Yard depth (in front)', type: 'len', def: 36, when: { fence: ['gate', 'opening'] } },
      { k: 'yardExt', label: 'Yard extends past each side', type: 'len', def: 12, when: { fence: ['gate', 'opening'] } },
      { k: 'fenceH', label: 'Fence height', type: 'len', def: 30, when: { fence: ['gate', 'opening'] } },
      { k: 'gateW', label: 'Gate / entry width', type: 'len', def: 24, when: { fence: ['gate', 'opening'] } }
    ],
    build: function (o) {
      var org = o.origin || [0, 0, 0], parts = [], notes = [], warn = [];
      var g = grp('Playhouse'), gf = g + ' fence';
      function clamp(k, lo, hi) { var v = o[k]; if (v < lo || v > hi) { o[k] = Math.max(lo, Math.min(hi, v)); warn.push(k + ' limited to ' + FC.units.fmt(o[k])); } }
      clamp('W', 36, 72); clamp('D', 36, 48); clamp('hB', 36, 60); clamp('pitch', 0.5, 8); clamp('Of', 0, 18);
      var W = o.W, D = o.D, hB = o.hB, s = o.pitch / 12, al = Math.atan(s), ca = Math.cos(al), sa = Math.sin(al), tiltDeg = -al * 180 / Math.PI;
      var Ob = 4, Or = 3, sch = SCHEMES[o.scheme] || SCHEMES.sunset;
      var t2 = 1.5, w4 = 3.5;
      var PT = function (th, w) { return { family: 'wood', species: 'pt', thick: th, width: w }; };
      var FR = { family: 'wood', species: 'framing', thick: '2x', width: 3.5 };
      function P(kind, mat, L, opts) { opts.group = opts.group || g; opts.pos = off(org, opts.pos); return M.makePart(kind, mat, L, opts); }
      function add(kind, mat, L, opts) { var p = P(kind, mat, L, opts); parts.push(p); return p; }

      // ---- base: PT 4x4 skids, PT 2x4 rim + joists 16" O.C., 3/4" PT plywood floor
      var skidYs = D > 44 ? [2, D - 2 - w4] : [1, D - 1 - w4];
      skidYs.forEach(function (y, i) { add('linear', PT('4x', 3.5), W, { name: 'Skid ' + (i + 1), pos: [0, y, 0], rot: 'XYZ', noFinish: true, note: 'set on pavers / compacted gravel' }); });
      add('linear', PT('2x', 3.5), W, { name: 'Rim joist front', pos: [0, 0, 3.5], rot: 'XZY', noFinish: true });
      add('linear', PT('2x', 3.5), W, { name: 'Rim joist back', pos: [0, D - t2, 3.5], rot: 'XZY', noFinish: true });
      spaced(0, W - t2, 16).forEach(function (x, i) { add('linear', PT('2x', 3.5), D - 2 * t2, { name: 'Floor joist ' + (i + 1), pos: [x, t2, 3.5], rot: 'YZX', noFinish: true }); });
      var tFl = C.sheetActualThick('pt_ply', '3/4');
      add('panel', { family: 'sheet', product: 'pt_ply', thick: '3/4' }, W, { W: D, name: 'Floor', pos: [0, 0, 7], rot: 'XYZ', noFinish: true });
      var z0 = 7 + tFl;

      // ---- heights & roof plane: underside of rafters z(y) = zB + s·(D − y)  (high at the front)
      var zB = z0 + hB, plane = function (y) { return zB + s * (D - y); }, zF = plane(w4), hF = zF - z0;
      var dW = o.doorW, dH = o.doorH;
      if (dW > W - 9) { dW = W - 9; warn.push('doorway narrowed to ' + FC.units.fmt(dW)); }
      if (dH > hF - 6.5) { dH = hF - 6.5; warn.push('doorway lowered to ' + FC.units.fmt(dH) + ' to fit the header'); }
      var dx0 = o.doorPos === 'center' ? (W - dW) / 2 : o.doorPos === 'right' ? W - 4.5 - 6 - dW : 4.5 + 6, dx1 = dx0 + dW;

      // siding layout (T1-11 sheets are 48" wide): seams must land on studs
      var nFront = Math.ceil(W / 48 - 1e-9), seams = []; for (var k = 1; k < nFront; k++) seams.push(W * k / nFront);

      // ---- back wall (y = D−3.5 … D)
      add('linear', FR, W, { name: 'Back wall bottom plate', pos: [0, D - w4, z0], rot: 'XYZ', noFinish: true });
      add('linear', FR, W, { name: 'Back wall top plate', pos: [0, D - w4, zB - t2], rot: 'XYZ', noFinish: true });
      mergeStations([0, W - t2].concat(seams.map(function (x) { return x - 0.75; })), 0, W - t2, 24, t2).forEach(function (x, i) {
        add('linear', FR, hB - 2 * t2, { name: 'Back wall stud ' + (i + 1), pos: [x, D - w4, z0 + t2], rot: 'ZYX', noFinish: true });
      });

      // ---- front (tall) wall with doorway
      add('linear', FR, dx0 - t2 + t2, { name: 'Front wall bottom plate L', pos: [0, 0, z0], rot: 'XYZ', noFinish: true });
      add('linear', FR, W - dx1, { name: 'Front wall bottom plate R', pos: [dx1, 0, z0], rot: 'XYZ', noFinish: true });
      add('linear', FR, W, { name: 'Front wall top plate', pos: [0, 0, zF - t2], rot: 'XYZ', noFinish: true });
      var studH = hF - 2 * t2, hdrZ = z0 + dH, crippleL = (zF - t2) - (hdrZ + w4);
      var fStations = mergeStations([0, W - t2, dx0 - t2, dx1].concat(seams.map(function (x) { return x - 0.75; })), 0, W - t2, 24, t2);
      fStations.forEach(function (x, i) {
        var inDoor = x > dx0 - t2 + 1e-6 && x < dx1 - 1e-6;
        if (!inDoor) add('linear', FR, studH, { name: 'Front wall stud ' + (i + 1), pos: [x, 0, z0 + t2], rot: 'ZYX', noFinish: true });
        else if (crippleL >= 1) add('linear', FR, crippleL, { name: 'Front cripple over door', pos: [x, 0, hdrZ + w4], rot: 'ZYX', noFinish: true });
      });
      add('linear', FR, dW, { name: 'Door header (outer)', pos: [dx0, 0, hdrZ], rot: 'XZY', noFinish: true });
      add('linear', FR, dW, { name: 'Door header (inner)', pos: [dx0, w4 - t2, hdrZ], rot: 'XZY', noFinish: true });

      // ---- side walls with sloped top plates and angle-cut studs
      var plateL = (D - 2 * w4 - t2 * sa) / ca, zP = zF - t2 / ca, under = function (y) { return plane(y) - t2 / ca; };
      var wW = o.winW, wH = o.winH, sill = o.sill;
      if (wW > D - 14) { wW = D - 14; warn.push('window narrowed to ' + FC.units.fmt(wW)); }
      var wy0 = (D - wW) / 2, wy1 = wy0 + wW, winTop = z0 + sill + wH;
      var maxTop = under(wy1 + t2) - 2;
      if (winTop + t2 > maxTop) { wH = Math.max(6, maxTop - t2 - z0 - sill); winTop = z0 + sill + wH; warn.push('window shortened to ' + FC.units.fmt(wH) + ' to fit under the roof'); }
      [['Left', 0], ['Right', W - w4]].forEach(function (sd) {
        var xs = sd[1], nm = sd[0] + ' wall ';
        add('linear', FR, D - 2 * w4, { name: nm + 'bottom plate', pos: [xs, w4, z0], rot: 'YXZ', noFinish: true });
        add('linear', FR, plateL, { name: nm + 'top plate (sloped)', pos: [xs, w4, zP], rot: 'YXZ', tilt: tiltDeg, noFinish: true, note: 'ends cut plumb' });
        var st = mergeStations([w4, D - w4 - t2, wy0 - t2, wy1], w4, D - w4 - t2, 24, t2);
        st.forEach(function (y, i) {
          var inWin = y > wy0 - t2 + 1e-6 && y < wy1 - 1e-6, a = under(y) - (z0 + t2), b = under(y + t2) - (z0 + t2);
          if (!inWin) add('linear', FR, a, { name: nm + 'stud ' + (i + 1), pos: [xs, y, z0 + t2], rot: 'ZXY', taper: { axis: 'T', a: a, b: b }, noFinish: true });
          else {
            if (sill - 3 >= 1) add('linear', FR, sill - 3, { name: nm + 'cripple under sill', pos: [xs, y, z0 + t2], rot: 'ZXY', noFinish: true });
            var cz = winTop + t2, ca2 = under(y) - cz, cb2 = under(y + t2) - cz;
            if (Math.min(ca2, cb2) >= 1) add('linear', FR, ca2, { name: nm + 'cripple over header', pos: [xs, y, cz], rot: 'ZXY', taper: { axis: 'T', a: ca2, b: cb2 }, noFinish: true });
          }
        });
        add('linear', FR, wW, { name: nm + 'window sill', pos: [xs, wy0, z0 + sill - t2], rot: 'YXZ', noFinish: true });
        add('linear', FR, wW, { name: nm + 'window header', pos: [xs, wy0, winTop], rot: 'YXZ', noFinish: true });
      });

      // ---- roof: 2x4 rafters ≤ 24" O.C. (seams of the deck land on rafters), OSB deck, fascia
      var Lr = (D + o.Of + Ob) / ca, tS = C.sheetActualThick('osb', '7/16');
      if (Lr > 96) warn.push('roof slope ' + FC.units.fmt(Lr) + ' is longer than one sheet — add blocking at the deck seam');
      var Rw = W + 2 * Or, nDeck = Math.ceil(Rw / 48 - 1e-9), pw = Rw / nDeck, deckSeams = [];
      for (var d = 1; d < nDeck; d++) deckSeams.push(-Or + pw * d);
      var rx = mergeStations([0, W - t2].concat(deckSeams.map(function (x) { return x - 0.75; })), 0, W - t2, 24, t2);
      var y0r = -o.Of, z0r = plane(-o.Of);
      rx.forEach(function (x, i) { add('linear', FR, Lr, { name: 'Rafter ' + (i + 1), pos: [x, y0r, z0r], rot: 'YZX', tilt: tiltDeg, noFinish: true, note: 'square-cut tails; hurricane tie at each wall plate' }); });
      var roofing = { type: o.roof === 'metal' ? 'metal' : 'shingle', color: sch.roof };
      for (var dk = 0; dk < nDeck; dk++) {
        add('panel', { family: 'sheet', product: 'osb', thick: '7/16' }, pw, { W: Lr, name: 'Roof deck ' + (dk + 1), pos: [-Or + pw * dk, y0r + w4 * sa, z0r + w4 * ca], rot: 'XYZ', tilt: tiltDeg, roofing: roofing, grainLock: false });
      }
      var topFrontZ = z0r + (w4 + tS) * ca;
      add('linear', PT('1x', 5.5), W + 2 * Or + 1.5, { name: 'Front fascia', pos: [-Or - 0.75, y0r - 0.75, topFrontZ - 5.5], rot: 'XZY', paint: sch.trim, finishFaces: 1 });
      [['Left', -Or - 0.75], ['Right', W + Or]].forEach(function (r) {
        add('linear', PT('1x', 3.5), Lr, { name: r[0] + ' rake fascia', pos: [r[1], y0r + tS * sa, z0r + tS * ca], rot: 'YZX', tilt: tiltDeg, paint: sch.trim, finishFaces: 1, note: 'ends cut plumb' });
      });

      // ---- T1-11 siding (vertical grooves) — accent front, body color elsewhere; doors/windows cut out
      var tsd = C.sheetActualThick('t111', '5/8'), sid = { family: 'sheet', product: 't111', thick: '5/8' };
      var frontH = plane(0) - 3.5, xEdges = [0].concat(seams, [W]);
      for (var f = 0; f < nFront; f++) {
        var fx0 = xEdges[f], fx1 = xEdges[f + 1], h = { l0: z0 - 3.5, l1: z0 - 3.5 + dH, w0: dx0 - fx0, w1: dx1 - fx0 };
        var hasDoor = h.w1 > 0 && h.w0 < fx1 - fx0;
        add('panel', sid, frontH, { W: fx1 - fx0, name: 'Front siding' + (nFront > 1 ? ' ' + (f + 1) : ''), pos: [fx0, -tsd, 3.5], rot: 'ZXY', paint: sch.front, finishFaces: 1,
          note: hasDoor ? 'cut doorway ' + FC.units.fmt(dW, { style: 'in' }) + ' W × ' + FC.units.fmt(dH, { style: 'in' }) + ' H from floor line, ' + FC.units.fmt(Math.max(0, dx0 - fx0), { style: 'in' }) + ' from left edge' : '' });
        if (hasDoor) parts[parts.length - 1].holes = [h];
      }
      var backH = plane(D + tsd) - 3.5;
      for (var b2 = 0; b2 < nFront; b2++) add('panel', sid, backH, { W: xEdges[b2 + 1] - xEdges[b2], name: 'Back siding' + (nFront > 1 ? ' ' + (b2 + 1) : ''), pos: [xEdges[b2], D, 3.5], rot: 'ZXY', paint: sch.body, finishFaces: 1 });
      [['Left', -tsd], ['Right', W]].forEach(function (sd) {
        var a = plane(0) - 3.5, b = plane(D) - 3.5;
        var p = add('panel', sid, a, { W: D, name: sd[0] + ' siding', pos: [sd[1], 0, 3.5], rot: 'ZYX', taper: { axis: 'W', a: a, b: b }, paint: sch.body, finishFaces: 1,
          note: 'cut window ' + FC.units.fmt(wW, { style: 'in' }) + ' W × ' + FC.units.fmt(wH, { style: 'in' }) + ' H, ' + FC.units.fmt(wy0, { style: 'in' }) + ' from front edge, sill ' + FC.units.fmt(z0 + sill - 3.5, { style: 'in' }) + ' above bottom edge' });
        p.holes = [{ l0: z0 + sill - 3.5, l1: winTop - 3.5, w0: wy0, w1: wy1 }];
      });
      // corner trim (1x4 PT, trim color) — two boards per corner
      [[0, 'front'], [1, 'back']].forEach(function (fb) {
        var back = fb[0] === 1;
        [['L', -tsd, -tsd - 0.75], ['R', W + tsd - 3.5, W + tsd]].forEach(function (lr) {
          if (!back) {
            add('linear', PT('1x', 3.5), plane(-tsd) - 3.5, { name: 'Corner trim F' + lr[0] + ' (front face)', pos: [lr[1], -tsd - 0.75, 3.5], rot: 'ZXY', paint: sch.trim, finishFaces: 1 });
            var ya = -tsd, a1 = plane(ya) - 3.5, b1 = plane(ya + 3.5) - 3.5;
            add('linear', PT('1x', 3.5), a1, { name: 'Corner trim F' + lr[0] + ' (side face)', pos: [lr[2], ya, 3.5], rot: 'ZYX', taper: { axis: 'W', a: a1, b: b1 }, paint: sch.trim, finishFaces: 1 });
          } else {
            add('linear', PT('1x', 3.5), plane(D + tsd + 0.75) - 3.5, { name: 'Corner trim B' + lr[0] + ' (back face)', pos: [lr[1], D + tsd, 3.5], rot: 'ZXY', paint: sch.trim, finishFaces: 1 });
            var yb = D + tsd - 3.5, a2 = plane(yb) - 3.5, b3 = plane(yb + 3.5) - 3.5;
            add('linear', PT('1x', 3.5), a2, { name: 'Corner trim B' + lr[0] + ' (side face)', pos: [lr[2], yb, 3.5], rot: 'ZYX', taper: { axis: 'W', a: a2, b: b3 }, paint: sch.trim, finishFaces: 1 });
          }
        });
      });

      // ---- yard fence: PT 4x4 posts 18" in concrete, 2x4 rails on the OUTSIDE (no toddler foothold), flat-top 1x4 pickets, gaps ≤ 2-1/2"
      var posts = 0, fenceInfo = null;
      if (o.fence !== 'none') {
        var H = o.fenceH, ext = o.yardExt, Yd = o.yardD + tsd + 0.75, gw = o.gateW, maxGap = 2.5, pk = 3.5, embed = 18;
        var xL = -ext, xR = W + ext, yF = -Yd, yRet = -tsd - 0.75 - 0.25; // return runs stop just in front of the corner trim
        var railZ = [6, H - 7.5], gaps = [];
        var post = function (x, y, nm) { posts++; add('linear', PT('4x', 3.5), H + embed, { name: nm, pos: [x, y, -embed], rot: 'ZXY', group: gf, paint: sch.fence, note: embed + '" below grade in concrete' }); };
        // run along X (front/back face) or Y (sides). face: coordinate of outer face; inward: +1/−1 direction into the yard
        var runX = function (x0, x1, yOuter, inward, nm, isGate) {
          var span = x1 - x0; if (span < 1) return;
          var railY = inward > 0 ? yOuter : yOuter - t2, pkY = inward > 0 ? yOuter + t2 : yOuter - t2 - 0.75;
          railZ.forEach(function (z, i) { add('linear', PT('2x', 3.5), span, { name: nm + (i ? ' top rail' : ' bottom rail'), pos: [x0, railY, z], rot: 'XZY', group: gf, paint: sch.fence }); });
          var pl = picketPlan(span, pk, maxGap); gaps.push(pl.gap);
          for (var i = 0; i < pl.n; i++) add('linear', PT('1x', 3.5), H - 2, { name: nm + ' picket', pos: [x0 + pl.gap + i * (pk + pl.gap), pkY, 2], rot: 'ZXY', group: gf, paint: sch.fence, note: 'ease top edges' });
          if (isGate) notes.push('Gate: add a 2x4 diagonal brace (hinge-side bottom to latch-side top), cut to fit, on the outside face.');
        };
        var runY = function (y0, y1, xOuter, inward, nm) {
          var span = y1 - y0; if (span < 1) return;
          var railX = inward > 0 ? xOuter : xOuter - t2, pkX = inward > 0 ? xOuter + t2 : xOuter - t2 - 0.75;
          railZ.forEach(function (z, i) { add('linear', PT('2x', 3.5), span, { name: nm + (i ? ' top rail' : ' bottom rail'), pos: [railX, y0, z], rot: 'YZX', group: gf, paint: sch.fence }); });
          var pl = picketPlan(span, pk, maxGap); gaps.push(pl.gap);
          for (var i = 0; i < pl.n; i++) add('linear', PT('1x', 3.5), H - 2, { name: nm + ' picket', pos: [pkX, y0 + pl.gap + i * (pk + pl.gap), 2], rot: 'ZYX', group: gf, paint: sch.fence, note: 'ease top edges' });
        };
        // posts
        post(xL, yF, 'Post front-left'); post(xR - 3.5, yF, 'Post front-right');
        post(xL, yRet - 3.5, 'Post return-left'); post(xR - 3.5, yRet - 3.5, 'Post return-right');
        var gx0 = (xL + xR) / 2 - gw / 2, gx1 = gx0 + gw;
        post(gx0 - 3.5, yF, 'Gate post left'); post(gx1, yF, 'Gate post right');
        // intermediate posts on long sides (≤ 72" between posts)
        var sideSpan = (yRet - 3.5) - (yF + 3.5), sideMid = sideSpan > 72 ? [yF + 3.5 + sideSpan / 2 - 1.75] : [];
        sideMid.forEach(function (y) { post(xL, y, 'Post left mid'); post(xR - 3.5, y, 'Post right mid'); });
        // runs
        runX(xL + 3.5, gx0 - 3.5, yF, 1, 'Front fence L');
        runX(gx1 + 3.5, xR - 3.5, yF, 1, 'Front fence R');
        var ys = [yF + 3.5].concat(sideMid.reduce(function (a, y) { return a.concat([y, y + 3.5]); }, []), [yRet - 3.5]);
        for (var si = 0; si < ys.length; si += 2) { runY(ys[si], ys[si + 1], xL, 1, 'Left fence'); runY(ys[si], ys[si + 1], xR, -1, 'Right fence'); }
        runX(xL + 3.5, -tsd - 0.75 - 0.25, yRet, -1, 'Left return');
        runX(W + tsd + 0.75 + 0.25, xR - 3.5, yRet, -1, 'Right return');
        if (o.fence === 'gate') runX(gx0 + 0.5, gx1 - 0.5, yF, 1, 'Gate', true);
        fenceInfo = { maxGap: Math.max.apply(null, gaps.concat([0])), posts: posts };
      }

      // ---- hardware & consumables
      var nRaf = rx.length;
      var extras = [
        { name: C.HARDWARE.rafterTie.label, qty: nRaf * 2, price: C.HARDWARE.rafterTie.price, ref: 'rafterTie', kind: 'hardware' },
        { name: C.HARDWARE.groundAnchor.label, qty: 1, price: C.HARDWARE.groundAnchor.price, ref: 'groundAnchor', kind: 'hardware' },
        { name: C.HARDWARE.paver.label, qty: skidYs.length * 3, price: C.HARDWARE.paver.price, ref: 'paver', kind: 'hardware' },
        { name: C.HARDWARE.extscrew3.label, qty: 3, price: C.HARDWARE.extscrew3.price, ref: 'extscrew3', kind: 'hardware' },
        { name: C.HARDWARE.sidingnail.label, qty: 2, price: C.HARDWARE.sidingnail.price, ref: 'sidingnail', kind: 'hardware' },
        { name: C.HARDWARE.hwcloth.label, qty: 1, price: C.HARDWARE.hwcloth.price, ref: 'hwcloth', kind: 'hardware' }
      ];
      if (fenceInfo) {
        extras.push({ name: C.HARDWARE.concrete.label, qty: Math.ceil(posts / 2), price: C.HARDWARE.concrete.price, ref: 'concrete', kind: 'hardware' });
        extras.push({ name: C.HARDWARE.extscrew2.label, qty: 2, price: C.HARDWARE.extscrew2.price, ref: 'extscrew2', kind: 'hardware' });
        if (o.fence === 'gate') extras.push({ name: C.HARDWARE.gateKit.label, qty: 1, price: C.HARDWARE.gateKit.price, ref: 'gateKit', kind: 'hardware' });
      }

      // ---- notes: structure, weather, toddler safety
      var pitchTxt = o.pitch + ':12';
      notes.unshift('Mid-century skillion roof at ' + pitchTxt + ', high side over the doorway, ' + FC.units.fmt(o.Of) + ' front eave for shade.');
      notes.push('Base: PT 4x4 skids on pavers or 3" compacted gravel (keeps T1-11 ≥ 6" above soil), PT 2x4 joists 16" O.C., 3/4" PT plywood floor. Anchor all four corners with the auger ground anchors (monsoon wind).');
      notes.push('Walls: 2x4 studs ≤ 24" O.C.; nail T1-11 with galvanized siding nails 6" at edges / 12" in the field — the siding is the bracing. Side-wall studs are angle-cut to the roof slope (see cut list).');
      notes.push('Roof: 2x4 rafters ≤ 24" O.C. with a hurricane tie at every wall crossing, 7/16" OSB, drip edge on all edges, felt, then ' + (roofing.type === 'metal' ? 'corrugated metal with closure strips.' : 'shingles; cap the high front edge with cut shingle tabs over the drip edge.'));
      notes.push('Ventilation: rafter bays stay open above the front and back walls for cross-breeze — staple 1/4" hardware cloth over them.');
      notes.push('Toddler safety: doorway ' + FC.units.fmt(dW) + ' × ' + FC.units.fmt(dH) + ' and windows ' + FC.units.fmt(wW) + ' × ' + FC.units.fmt(wH) + ' are all wider than 9" (no 3-1/2"–9" head-entrapment gaps). No door slab = no pinched fingers. Ease every edge, sand splinters, countersink screws, and grind off any screw tips that poke through.');
      if (fenceInfo) notes.push('Fence: picket gaps ' + FC.units.fmt(fenceInfo.maxGap) + ' max (under 3-1/2"), rails on the outside so there is no foothold inside, flat-top pickets, posts 18" deep in concrete. Mount the self-closing latch on the outside, above toddler reach.');
      notes.push('Finish: let PT lumber dry (a few weeks) before painting; use exterior acrylic latex. Modern PT (MCA/CA) is used for ground contact; seal PT surfaces little hands touch.');
      return { parts: parts, extras: extras, notes: notes.concat(warn.map(function (w) { return 'Adjusted: ' + w; })), info: { pitch: o.pitch, doorW: dW, doorH: dH, winW: wW, winH: wH, fence: fenceInfo, z0: z0, zF: zF, zB: zB, rafters: nRaf } };
    }
  };

  var LIST = [bookshelf, wallShelf, table, cabinet, ledFrame, pipeShelf, playhouse];
  var BY_ID = {}; LIST.forEach(function (t) { BY_ID[t.id] = t; });

  function defaults(id) { var o = {}; BY_ID[id].params.forEach(function (p) { o[p.k] = p.def; }); return o; }
  function build(id, opts) { return BY_ID[id].build(Object.assign(defaults(id), opts || {})); }

  FC.templates = { LIST: LIST, BY_ID: BY_ID, defaults: defaults, build: build };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
