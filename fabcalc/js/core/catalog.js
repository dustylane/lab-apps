/* FabCalc — material catalog: standard sizes, physical properties, default market prices.
 * Prices are small-quantity retail ESTIMATES for Maricopa County, AZ (Nov 2026) and are user-editable.
 * Other regions are modeled as multipliers on the Maricopa base (rough cost-of-materials index, editable).
 * All dimensions in inches unless noted. */
(function (FC) {
  'use strict';

  var PRICE_DATE = '2026-11';

  // ---------- Solid lumber ----------
  // Nominal thickness classes -> actual (S4S) thickness and nominal inches for board-foot math
  var WOOD_THICK = {
    '1x':  { actual: 0.75, nominal: 1,    label: '1x (3/4")' },
    '5/4': { actual: 1.0,  nominal: 1.25, label: '5/4 (1")' },
    '2x':  { actual: 1.5,  nominal: 2,    label: '2x (1-1/2")' },
    '4x':  { actual: 3.5,  nominal: 4,    label: '4x (3-1/2")' }
  };
  // Nominal width -> actual width (dressed)
  var WOOD_WIDTH = { 2: 1.5, 3: 2.5, 4: 3.5, 6: 5.5, 8: 7.25, 10: 9.25, 12: 11.25 };

  var WOOD = {
    pt:        { label: 'Pressure-treated pine (ground contact)', perBF: 1.30, color: '#b8a77c', density: 36, thick: ['1x', '5/4', '2x', '4x'], lengthsFt: [8, 10, 12, 16] },
    framing:   { label: 'Framing lumber (SPF / Doug fir)', perBF: 0.95, color: '#d9b98a', density: 32, thick: ['2x', '4x'], lengthsFt: [8, 10, 12, 14, 16] },
    pine:      { label: 'Pine board (select/common)',       perBF: 3.25, color: '#e8c690', density: 28, thick: ['1x', '5/4'], lengthsFt: [6, 8, 10, 12] },
    cedar:     { label: 'Western red cedar',                perBF: 4.25, color: '#b5653d', density: 23, thick: ['1x', '5/4', '2x', '4x'], lengthsFt: [6, 8, 10, 12, 16] },
    poplar:    { label: 'Poplar',                           perBF: 5.00, color: '#cfc79a', density: 29, thick: ['1x', '5/4', '2x'], lengthsFt: [4, 6, 8, 10] },
    red_oak:   { label: 'Red oak',                          perBF: 7.50, color: '#c8925f', density: 45, thick: ['1x', '5/4', '2x'], lengthsFt: [4, 6, 8, 10] },
    white_oak: { label: 'White oak',                        perBF: 9.50, color: '#bf9b6a', density: 47, thick: ['1x', '5/4', '2x'], lengthsFt: [4, 6, 8, 10] },
    maple:     { label: 'Hard maple',                       perBF: 8.50, color: '#e8cfa3', density: 44, thick: ['1x', '5/4', '2x'], lengthsFt: [4, 6, 8, 10] },
    cherry:    { label: 'Cherry',                           perBF: 11.0, color: '#9c4f32', density: 35, thick: ['1x', '5/4', '2x'], lengthsFt: [4, 6, 8, 10] },
    walnut:    { label: 'Black walnut',                     perBF: 16.0, color: '#5e3b26', density: 38, thick: ['1x', '5/4', '2x'], lengthsFt: [4, 6, 8, 10] },
    sapele:    { label: 'Sapele (mahogany)',                perBF: 12.0, color: '#7a3b22', density: 40, thick: ['1x', '5/4', '2x'], lengthsFt: [6, 8, 10, 12] }
  };

  // ---------- Sheet goods ----------
  var SHEET_THICK = {
    '1/4': { label: '1/4"', actual: 0.21 },   // hardwood ply 1/4" is ~5.2mm
    '7/16': { label: '7/16"', actual: 0.4375 },
    '1/2': { label: '1/2"', actual: 0.469 },  // 15/32
    '5/8': { label: '5/8"', actual: 0.594 },  // 19/32
    '3/4': { label: '3/4"', actual: 0.703 },  // 23/32
    '6mm': { label: '6mm',  actual: 0.236 },
    '12mm':{ label: '12mm', actual: 0.472 },
    '18mm':{ label: '18mm', actual: 0.709 }
  };
  var SHEETS = {
    birch_ply:  { label: 'Birch plywood',         color: '#e6cf9f', grain: true,  sizes: [[96, 48]], prices: { '1/4': 45, '1/2': 72, '3/4': 88 }, density: 40 },
    oak_ply:    { label: 'Red oak plywood',       color: '#c99b65', grain: true,  sizes: [[96, 48]], prices: { '1/4': 48, '1/2': 78, '3/4': 98 }, density: 40 },
    maple_ply:  { label: 'Maple plywood',         color: '#ead3a8', grain: true,  sizes: [[96, 48]], prices: { '1/4': 50, '1/2': 80, '3/4': 99 }, density: 40 },
    walnut_ply: { label: 'Walnut plywood',        color: '#5e3b26', grain: true,  sizes: [[96, 48]], prices: { '1/4': 95, '1/2': 150, '3/4': 195 }, density: 40 },
    baltic:     { label: 'Baltic birch (5x5)',    color: '#e8d2a2', grain: true,  sizes: [[60, 60]], prices: { '6mm': 52, '12mm': 85, '18mm': 112 }, density: 42 },
    acx_ply:    { label: 'Sanded pine ply (ACX)', color: '#d8b57d', grain: true,  sizes: [[96, 48]], prices: { '1/4': 30, '1/2': 48, '3/4': 62 }, density: 34 },
    t111:       { label: 'T1-11 siding (exterior)', color: '#c9a77a', grain: true,  sizes: [[96, 48]], prices: { '5/8': 62 }, density: 36 },
    osb:        { label: 'OSB sheathing',         color: '#cfae74', grain: false, sizes: [[96, 48]], prices: { '7/16': 17 }, density: 38 },
    pt_ply:     { label: 'Pressure-treated plywood', color: '#b7a57a', grain: true, sizes: [[96, 48]], prices: { '1/2': 52, '3/4': 68 }, density: 36 },
    mdf:        { label: 'MDF',                   color: '#a88d6a', grain: false, sizes: [[96, 48]], prices: { '1/4': 28, '1/2': 42, '3/4': 55 }, density: 48, actualOverride: { '1/4': 0.25, '1/2': 0.5, '3/4': 0.75 } }
  };

  // ---------- Metals ----------
  // density lb/in^3, retail $/lb (small quantity), stock lengths with price multipliers (cut lengths cost more per lb)
  var METALS = {
    steel:     { label: 'Mild steel (A500/A36)', density: 0.2836, perLb: 1.65, color: '#5b6068', lengths: [{ ft: 20, mult: 1 }, { ft: 24, mult: 1 }, { ft: 10, mult: 1.12 }],
                 common: ['sqtube', 'recttube', 'roundtube', 'angle', 'flat', 'roundbar', 'squarebar', 'channel', 'pipe'], shapeMult: { pipe: 1.45 } },
    galv:      { label: 'Galvanized steel',      density: 0.2836, perLb: 2.10, color: '#8d959c', lengths: [{ ft: 21, mult: 1 }, { ft: 10, mult: 1.15 }],
                 common: ['pipe', 'sqtube', 'angle', 'flat', 'channel'], shapeMult: { pipe: 1.3 } },
    stainless: { label: 'Stainless 304',         density: 0.289,  perLb: 5.50, color: '#b9bec4', lengths: [{ ft: 20, mult: 1 }, { ft: 10, mult: 1.12 }],
                 common: ['sqtube', 'recttube', 'roundtube', 'angle', 'flat', 'roundbar', 'squarebar', 'pipe'] },
    aluminum:  { label: 'Aluminum 6061/6063',    density: 0.0975, perLb: 5.00, color: '#c9ced3', lengths: [{ ft: 12, mult: 1.05 }, { ft: 24, mult: 1 }],
                 common: ['sqtube', 'recttube', 'roundtube', 'angle', 'flat', 'roundbar', 'squarebar', 'channel', 'pipe'] },
    copper:    { label: 'Copper C110',           density: 0.323,  perLb: 15.0, color: '#b8733d', lengths: [{ ft: 12, mult: 1 }, { ft: 6, mult: 1.08 }],
                 common: ['flat', 'roundbar', 'squarebar', 'roundtube'] },
    brass:     { label: 'Brass C360/C260',       density: 0.307,  perLb: 11.0, color: '#c9a54a', lengths: [{ ft: 12, mult: 1 }, { ft: 6, mult: 1.08 }],
                 common: ['flat', 'roundbar', 'squarebar', 'roundtube', 'angle'] },
    bronze:    { label: 'Bronze C932/C954',      density: 0.318,  perLb: 14.0, color: '#8c6a3a', lengths: [{ ft: 12, mult: 1 }, { ft: 6, mult: 1.08 }],
                 common: ['flat', 'roundbar'] }
  };

  var GA = { '16ga': 0.065, '14ga': 0.083, '11ga': 0.120, '1/8': 0.125, '3/16': 0.1875, '1/4': 0.25, '3/8': 0.375, '1/2': 0.5 };
  var SHAPES = {
    sqtube: 'Square tube', recttube: 'Rectangular tube', roundtube: 'Round tube', angle: 'Angle',
    flat: 'Flat bar', roundbar: 'Round bar', squarebar: 'Square bar', channel: 'Channel', pipe: 'Pipe (Sch 40)'
  };
  // Schedule 40 pipe: NPS -> actual OD and wall (ASME B36.10)
  var PIPE40 = { '1/2': [0.840, 0.109], '3/4': [1.050, 0.113], '1': [1.315, 0.133], '1-1/4': [1.660, 0.140], '1-1/2': [1.900, 0.145], '2': [2.375, 0.154] };

  function fr(v) { // compact fraction label for profile names
    var map = { 0.25: '1/4', 0.375: '3/8', 0.5: '1/2', 0.625: '5/8', 0.75: '3/4', 1.25: '1-1/4', 1.5: '1-1/2', 2.5: '2-1/2', 0.125: '1/8', 0.1875: '3/16' };
    return map[v] || String(v);
  }

  var PROFILES = {};
  function addP(id, shape, d, label) { PROFILES[id] = { id: id, shape: shape, d: d, label: label }; }
  (function build() {
    [0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4].forEach(function (s) {
      ['16ga', '14ga', '11ga', '3/16', '1/4'].forEach(function (g) {
        var t = GA[g]; if (t > s / 5) return; if (s >= 3 && t < 0.083) return;
        addP('SQ' + s + 'x' + g, 'sqtube', { w: s, h: s, t: t }, fr(s) + '" sq tube × ' + g);
      });
    });
    [[1, 2], [1, 3], [1.5, 3], [2, 3], [2, 4], [2, 6], [3, 4]].forEach(function (wh) {
      ['16ga', '14ga', '11ga', '3/16'].forEach(function (g) {
        var t = GA[g]; if (t > wh[0] / 5) return;
        addP('RT' + wh[0] + 'x' + wh[1] + 'x' + g, 'recttube', { w: wh[1], h: wh[0], t: t }, fr(wh[0]) + '×' + fr(wh[1]) + '" rect tube × ' + g);
      });
    });
    [0.5, 0.75, 1, 1.25, 1.5, 2].forEach(function (od) {
      ['16ga', '14ga', '11ga'].forEach(function (g) {
        var t = GA[g]; if (t > od / 5) return;
        addP('RD' + od + 'x' + g, 'roundtube', { w: od, h: od, t: t }, fr(od) + '" OD round tube × ' + g);
      });
    });
    [0.75, 1, 1.25, 1.5, 2, 2.5, 3].forEach(function (a) {
      ['1/8', '3/16', '1/4'].forEach(function (g) {
        var t = GA[g]; if (t > a / 4) return;
        addP('L' + a + 'x' + g, 'angle', { w: a, h: a, t: t }, fr(a) + '×' + fr(a) + '×' + g + '" angle');
      });
    });
    [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 6].forEach(function (w) {
      ['1/8', '3/16', '1/4', '3/8', '1/2'].forEach(function (g) {
        var t = GA[g]; if (t >= w) return; if (w >= 4 && t < 0.1875) return;
        addP('FB' + w + 'x' + g, 'flat', { w: w, h: t, t: t }, fr(w) + '×' + g + '" flat bar');
      });
    });
    [0.25, 0.375, 0.5, 0.625, 0.75, 1, 1.25, 1.5].forEach(function (d) { addP('RB' + d, 'roundbar', { w: d, h: d }, fr(d) + '" round bar'); });
    [0.375, 0.5, 0.75, 1].forEach(function (s) { addP('SB' + s, 'squarebar', { w: s, h: s }, fr(s) + '" square bar'); });
    Object.keys(PIPE40).forEach(function (n) { var v = PIPE40[n]; addP('P' + n, 'pipe', { w: v[0], h: v[0], t: v[1], nps: n }, n + '" NPS Sch 40 pipe (' + v[0] + '" OD)'); });
    [[3, 1.41, 0.17], [4, 1.58, 0.184]].forEach(function (c) { addP('C' + c[0], 'channel', { w: c[1], h: c[0], t: c[2] }, c[0] + '" channel (light)'); });
  })();

  /** Cross-section area (in²). Square/rect tube include standard corner radii (Ro = 2t, Ri = t), matching mill weight tables. */
  function profileArea(p) {
    var d = p.d, t = d.t;
    switch (p.shape) {
      case 'sqtube':
      case 'recttube':
        return d.w * d.h - (d.w - 2 * t) * (d.h - 2 * t) - (4 - Math.PI) * (4 * t * t - t * t);
      case 'roundtube':
      case 'pipe': return Math.PI / 4 * (d.w * d.w - Math.pow(d.w - 2 * t, 2));
      case 'angle': return t * (d.w + d.h - t);
      case 'flat': return d.w * d.h;
      case 'roundbar': return Math.PI / 4 * d.w * d.w;
      case 'squarebar': return d.w * d.w;
      case 'channel': return t * (d.h + 2 * d.w - 2 * t);
    }
    return 0;
  }
  function lbPerFt(profileId, alloy) {
    var p = PROFILES[profileId], m = METALS[alloy];
    if (!p || !m) return NaN;
    return profileArea(p) * 12 * m.density;
  }
  function profileSection(profileId) { var p = PROFILES[profileId]; return p ? { w: p.d.w, h: p.d.h } : null; }

  // ---------- Sheet metal ----------
  var SM_THICK = {
    steel:     { '18ga': 0.0478, '16ga': 0.0598, '14ga': 0.0747, '11ga': 0.1196, '3/16': 0.1875, '1/4': 0.25 },
    galv:      { '18ga': 0.0516, '16ga': 0.0635, '14ga': 0.0785, '11ga': 0.1233 },
    stainless: { '18ga': 0.050, '16ga': 0.0625, '14ga': 0.078, '11ga': 0.125 },
    aluminum:  { '.040': 0.040, '.063': 0.063, '.090': 0.090, '.125': 0.125, '.190': 0.190, '.250': 0.25 },
    copper:    { '16oz': 0.0216, '32oz': 0.0432, '.064': 0.064, '.125': 0.125 },
    brass:     { '.032': 0.032, '.064': 0.064, '.125': 0.125 },
    bronze:    { '.064': 0.064, '.125': 0.125 }
  };
  var SM_SIZES = { steel: [[96, 48], [120, 48]], galv: [[96, 48], [120, 48]], stainless: [[96, 48]], aluminum: [[96, 48]], copper: [[96, 36]], brass: [[96, 36]], bronze: [[96, 36]] };
  var SM_PREMIUM = 1.15; // sheet costs a bit more per lb than long products at retail

  // ---------- Lighting ----------
  var LED = {
    cob24_3:  { label: '24V COB strip 3 W/ft',          volts: 24, wPerFt: 3.0, cutIn: 1.97, reelFt: 16.4, reelPrice: 32, maxRunFt: 32.8, color: '#ffd59a' },
    smd24_44: { label: '24V high-output strip 4.4 W/ft', volts: 24, wPerFt: 4.4, cutIn: 1.97, reelFt: 16.4, reelPrice: 38, maxRunFt: 32.8, color: '#fff1c7' },
    tw24_4:   { label: '24V tunable white 4 W/ft',       volts: 24, wPerFt: 4.0, cutIn: 1.97, reelFt: 16.4, reelPrice: 55, maxRunFt: 32.8, color: '#fff7e6' },
    rgbw24_5: { label: '24V RGBW 5 W/ft',                volts: 24, wPerFt: 5.0, cutIn: 3.94, reelFt: 16.4, reelPrice: 60, maxRunFt: 32.8, color: '#e7c6ff' },
    smd12_22: { label: '12V strip 2.2 W/ft',             volts: 12, wPerFt: 2.2, cutIn: 0.98, reelFt: 16.4, reelPrice: 22, maxRunFt: 16.4, color: '#ffe0a8' }
  };
  var CHANNELS = {
    none:     { label: 'No channel' },
    surface:  { label: 'Surface aluminum channel + diffuser', stickIn: 78.74, price: 14, w: 0.69, h: 0.47 },
    recessed: { label: 'Recessed (flanged) channel',         stickIn: 78.74, price: 18, w: 0.98, h: 0.47 },
    corner:   { label: '45° corner channel',                 stickIn: 78.74, price: 16, w: 0.71, h: 0.71 }
  };
  // Drivers: output watts -> price. Class 2 = <=100 W output at <=30 VDC (NEC Art. 725 / UL 1310).
  var DRIVERS = [
    { w: 30, price: 18, class2: true }, { w: 60, price: 26, class2: true }, { w: 96, price: 38, class2: true },
    { w: 150, price: 58, class2: false }, { w: 200, price: 72, class2: false }, { w: 300, price: 95, class2: false }
  ];
  // Copper conductor resistance, ohms per 1000 ft (NEC Ch.9 Table 8, uncoated stranded, 75°C)
  var AWG_OHMS = { 22: 16.46, 20: 10.36, 18: 6.51, 16: 4.10, 14: 2.57, 12: 1.62, 10: 1.018 };
  var WIRE_PRICE = { 18: 0.32, 16: 0.42, 14: 0.60, 12: 0.85, 10: 1.30 }; // $/ft 2-conductor low-voltage

  // Threaded malleable-iron fittings (black / galvanized), per piece, by NPS
  var FITTINGS = {
    elbow90:  { label: '90° elbow',    price: { '1/2': 2.6, '3/4': 3.4, '1': 5.5, '1-1/4': 8.5, '1-1/2': 10.5, '2': 16 } },
    elbow45:  { label: '45° elbow',    price: { '1/2': 3.2, '3/4': 4.2, '1': 6.5, '1-1/4': 9.5, '1-1/2': 12, '2': 18 } },
    tee:      { label: 'Tee',          price: { '1/2': 3.4, '3/4': 4.5, '1': 7, '1-1/4': 11, '1-1/2': 13.5, '2': 21 } },
    cross:    { label: 'Cross',        price: { '1/2': 7, '3/4': 9, '1': 13, '1-1/4': 19, '1-1/2': 23, '2': 34 } },
    flange:   { label: 'Floor flange', price: { '1/2': 6.5, '3/4': 8, '1': 11, '1-1/4': 15, '1-1/2': 18, '2': 26 } },
    coupling: { label: 'Coupling',     price: { '1/2': 2.2, '3/4': 2.9, '1': 4.2, '1-1/4': 6.5, '1-1/2': 7.5, '2': 11 } },
    cap:      { label: 'Cap',          price: { '1/2': 2, '3/4': 2.6, '1': 3.8, '1-1/4': 5.5, '1-1/2': 6.8, '2': 10 } }
  };
  var HARDWARE = {
    anchor:   { label: 'Anti-tip wall anchor kit', price: 9 },
    lag:      { label: 'Lag screws 5/16 x 3" (10)', price: 8 },
    toggle:   { label: 'Toggle bolts 1/4" (4)', price: 7 },
    screws:   { label: 'Wood screws #8 box (100)', price: 11 },
    bolts:    { label: 'Hex bolts/nuts 1/4-20 (10)', price: 9 },
    leveler:  { label: 'Leveling feet (4)', price: 14 },
    shelfpin: { label: 'Shelf pins (24)', price: 6 },
    wirenut:  { label: 'Wire connectors (25)', price: 8 },
    dimmer:   { label: 'LED dimmer / switch', price: 28 },
    extscrew3:{ label: 'Exterior coated screws 3" (1 lb)', price: 12 },
    extscrew2:{ label: 'Exterior coated screws 1-5/8" (1 lb)', price: 10 },
    sidingnail:{ label: 'Galv. siding nails 2-1/2" (1 lb)', price: 8 },
    rafterTie:{ label: 'Rafter/hurricane tie (galv.)', price: 1.4 },
    groundAnchor:{ label: 'Auger ground anchors (set of 4)', price: 36 },
    concrete: { label: 'Concrete mix 50 lb bag', price: 6.5 },
    hwcloth:  { label: 'Hardware cloth 1/4" 24"×10\' (vents)', price: 16 },
    gateKit:  { label: 'Gate hinges + self-closing latch kit', price: 24 },
    paver:    { label: 'Concrete pad/paver 12"×12" (skid footing)', price: 4 },
    jbox:     { label: 'Junction box + cover', price: 9 }
  };

  // Regions: multipliers vs. Maricopa County base + default sales tax % (combined, retail). Editable; verify tax with local DOR.
  var REGIONS = {
    'az-phoenix':    { label: 'AZ — Phoenix',      tax: 9.1,  mult: { wood: 1, sheet: 1, metal: 1, led: 1 } },
    'az-mesa':       { label: 'AZ — Mesa',         tax: 8.3,  mult: { wood: 1, sheet: 1, metal: 1, led: 1 } },
    'az-scottsdale': { label: 'AZ — Scottsdale',   tax: 8.0,  mult: { wood: 1, sheet: 1, metal: 1, led: 1 } },
    'az-tempe':      { label: 'AZ — Tempe',        tax: 8.1,  mult: { wood: 1, sheet: 1, metal: 1, led: 1 } },
    'az-chandler':   { label: 'AZ — Chandler',     tax: 7.8,  mult: { wood: 1, sheet: 1, metal: 1, led: 1 } },
    'az-gilbert':    { label: 'AZ — Gilbert',      tax: 8.3,  mult: { wood: 1, sheet: 1, metal: 1, led: 1 } },
    'az-glendale':   { label: 'AZ — Glendale',     tax: 9.2,  mult: { wood: 1, sheet: 1, metal: 1, led: 1 } },
    'az-peoria':     { label: 'AZ — Peoria',       tax: 8.1,  mult: { wood: 1, sheet: 1, metal: 1, led: 1 } },
    'az-maricopa-unincorp': { label: 'AZ — Maricopa Co. (unincorporated)', tax: 6.3, mult: { wood: 1, sheet: 1, metal: 1, led: 1 } },
    'az-tucson':     { label: 'AZ — Tucson',       tax: 8.7,  mult: { wood: 1.03, sheet: 1.03, metal: 1.03, led: 1 } },
    'nv-lasvegas':   { label: 'NV — Las Vegas',    tax: 8.375, mult: { wood: 1.04, sheet: 1.04, metal: 1.03, led: 1 } },
    'ca-la':         { label: 'CA — Los Angeles',  tax: 9.75, mult: { wood: 1.12, sheet: 1.10, metal: 1.10, led: 1.02 } },
    'ca-sandiego':   { label: 'CA — San Diego',    tax: 7.75, mult: { wood: 1.12, sheet: 1.10, metal: 1.10, led: 1.02 } },
    'co-denver':     { label: 'CO — Denver',       tax: 9.15, mult: { wood: 1.03, sheet: 1.03, metal: 1.04, led: 1 } },
    'tx-dallas':     { label: 'TX — Dallas',       tax: 8.25, mult: { wood: 0.95, sheet: 0.96, metal: 0.97, led: 1 } },
    'wa-seattle':    { label: 'WA — Seattle',      tax: 10.35, mult: { wood: 0.97, sheet: 1.0, metal: 1.08, led: 1.02 } },
    'il-chicago':    { label: 'IL — Chicago',      tax: 10.25, mult: { wood: 1.02, sheet: 1.02, metal: 0.97, led: 1 } },
    'ny-nyc':        { label: 'NY — New York City', tax: 8.875, mult: { wood: 1.20, sheet: 1.18, metal: 1.15, led: 1.05 } }
  };

  var FINISH = { coveragePerQt: 100, pricePerQt: 26, pricePerGal: 58, coats: 2 };

  // Roofing (per unit). Shingle bundle covers 33.3 sq ft; #15 felt roll covers 432 sq ft.
  // Min slopes per IRC: asphalt shingles R905.2.2 (2:12 min, double underlayment below 4:12);
  // lapped non-soldered metal R905.10.2 (3:12 min without lap sealant, 1/2:12 with).
  var ROOFING = {
    shingleBundle: { label: 'Architectural shingles (bundle, 33.3 sq ft)', price: 42 },
    felt15:        { label: '#15 felt underlayment (432 sq ft roll)', price: 32 },
    dripEdge:      { label: 'Galv. drip edge 10\'', price: 9 },
    roofNails:     { label: 'Roofing nails 1-1/4" (5 lb)', price: 24 },
    roofCement:    { label: 'Roofing cement (tube)', price: 7 },
    metal8:        { label: 'Corrugated metal panel 26"×8\'', price: 28 },
    metal10:       { label: 'Corrugated metal panel 26"×10\'', price: 34 },
    metal12:       { label: 'Corrugated metal panel 26"×12\'', price: 40 },
    metalScrews:   { label: 'Metal roofing screws w/ washers (250)', price: 30 },
    closures:      { label: 'Foam closure strips (6-pack, 3\')', price: 12 }
  };

  // Mutable price DB (user overrides merged on top of defaults)
  function defaultPrices() {
    var p = { date: PRICE_DATE, wood: {}, sheet: {}, metal: {}, led: {}, channel: {}, driver: {}, wire: {}, finish: { pricePerQt: FINISH.pricePerQt, pricePerGal: FINISH.pricePerGal }, roofing: {} };
    Object.keys(ROOFING).forEach(function (k) { p.roofing[k] = ROOFING[k].price; });
    Object.keys(WOOD).forEach(function (k) { p.wood[k] = WOOD[k].perBF; });
    Object.keys(SHEETS).forEach(function (k) { p.sheet[k] = JSON.parse(JSON.stringify(SHEETS[k].prices)); });
    Object.keys(METALS).forEach(function (k) { p.metal[k] = METALS[k].perLb; });
    Object.keys(LED).forEach(function (k) { p.led[k] = LED[k].reelPrice; });
    Object.keys(CHANNELS).forEach(function (k) { if (CHANNELS[k].price) p.channel[k] = CHANNELS[k].price; });
    DRIVERS.forEach(function (d) { p.driver[d.w] = d.price; });
    Object.keys(WIRE_PRICE).forEach(function (k) { p.wire[k] = WIRE_PRICE[k]; });
    p.fitting = {}; Object.keys(FITTINGS).forEach(function (k) { p.fitting[k] = JSON.parse(JSON.stringify(FITTINGS[k].price)); });
    p.hardware = {}; Object.keys(HARDWARE).forEach(function (k) { p.hardware[k] = HARDWARE[k].price; });
    return p;
  }

  function woodNominalWidthFor(actualW) {
    var keys = Object.keys(WOOD_WIDTH).map(Number).sort(function (a, b) { return a - b; });
    for (var i = 0; i < keys.length; i++) if (WOOD_WIDTH[keys[i]] >= actualW - 1e-6) return keys[i];
    return null;
  }
  function sheetActualThick(product, thick) {
    var s = SHEETS[product];
    if (s && s.actualOverride && s.actualOverride[thick] != null) return s.actualOverride[thick];
    return SHEET_THICK[thick] ? SHEET_THICK[thick].actual : NaN;
  }
  function boardFeet(nomThick, nomWidth, lengthIn) {
    return WOOD_THICK[nomThick].nominal * nomWidth * lengthIn / 144;
  }

  FC.catalog = {
    PRICE_DATE: PRICE_DATE, WOOD: WOOD, WOOD_THICK: WOOD_THICK, WOOD_WIDTH: WOOD_WIDTH,
    SHEETS: SHEETS, SHEET_THICK: SHEET_THICK, METALS: METALS, PROFILES: PROFILES, SHAPES: SHAPES, GA: GA,
    SM_THICK: SM_THICK, SM_SIZES: SM_SIZES, SM_PREMIUM: SM_PREMIUM,
    PIPE40: PIPE40, FITTINGS: FITTINGS, ROOFING: ROOFING, HARDWARE: HARDWARE, REGIONS: REGIONS,
    LED: LED, CHANNELS: CHANNELS, DRIVERS: DRIVERS, AWG_OHMS: AWG_OHMS, WIRE_PRICE: WIRE_PRICE, FINISH: FINISH,
    profileArea: profileArea, lbPerFt: lbPerFt, profileSection: profileSection,
    woodNominalWidthFor: woodNominalWidthFor, sheetActualThick: sheetActualThick, boardFeet: boardFeet,
    defaultPrices: defaultPrices
  };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
