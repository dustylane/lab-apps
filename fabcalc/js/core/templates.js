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

  var LIST = [bookshelf, wallShelf, table, cabinet, ledFrame, pipeShelf];
  var BY_ID = {}; LIST.forEach(function (t) { BY_ID[t.id] = t; });

  function defaults(id) { var o = {}; BY_ID[id].params.forEach(function (p) { o[p.k] = p.def; }); return o; }
  function build(id, opts) { return BY_ID[id].build(Object.assign(defaults(id), opts || {})); }

  FC.templates = { LIST: LIST, BY_ID: BY_ID, defaults: defaults, build: build };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
