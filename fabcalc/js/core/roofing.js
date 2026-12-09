/* FabCalc — roofing estimator. Any part with p.roofing = {type:'shingle'|'metal'} is treated as a roof deck;
 * its top face (L × W) is the roof area and its tilt gives the pitch.
 * Min-slope rules (IRC 2021): asphalt shingles R905.2.2 — 2:12 minimum, double underlayment from 2:12 up to 4:12;
 * lapped, non-soldered metal R905.10.2 — 3:12 minimum without lap sealant (1/2:12 with sealant). */
(function (FC) {
  'use strict';
  var C = FC.catalog;
  var BUNDLE_SQFT = 100 / 3, FELT_SQFT = 432, PANEL_COVER = 24, METAL_LENGTHS = [96, 120, 144];

  function pitchOf(p) { return Math.abs(Math.tan((p.tilt || 0) * Math.PI / 180)) * 12; }

  function estimate(parts, prices, settings) {
    var decks = parts.filter(function (p) { return p.roofing && p.kind === 'panel'; });
    var out = { buy: [], warnings: [], errors: [], roofs: [] };
    if (!decks.length) return out;
    var P = (prices && prices.roofing) || {};
    function price(k) { return P[k] != null ? P[k] : C.ROOFING[k].price; }
    var mult = FC.pricing ? FC.pricing.regionMult(settings, 'sheet') : 1;
    // group decks into roofs (by assembly group + roofing type)
    var roofs = {};
    decks.forEach(function (p) {
      var k = (p.group || p.id) + '|' + p.roofing.type;
      var r = roofs[k] = roofs[k] || { name: p.group || p.name, type: p.roofing.type, sqin: 0, widthIn: 0, slopeIn: 0, pitch: pitchOf(p), double: false };
      r.sqin += p.L * p.W; r.widthIn += p.L; r.slopeIn = Math.max(r.slopeIn, p.W); r.pitch = Math.min(r.pitch, pitchOf(p));
    });
    var lines = {};
    function add(k, qty, note) {
      if (!(qty > 0)) return;
      var l = lines[k] = lines[k] || { desc: C.ROOFING[k].label, qty: 0, unit: Math.round(price(k) * mult * 100) / 100, source: 'Market est.' };
      l.qty += qty; if (note) l.note = note;
    }
    Object.keys(roofs).forEach(function (k) {
      var r = roofs[k], sqft = r.sqin / 144, perimFt = 2 * (r.widthIn + r.slopeIn) / 12, pitchTxt = r.pitch.toFixed(1) + ':12';
      r.sqft = Math.round(sqft * 10) / 10; r.perimFt = Math.round(perimFt * 10) / 10;
      if (r.type === 'shingle') {
        if (r.pitch < 2 - 1e-9) out.errors.push(r.name + ': ' + pitchTxt + ' is too flat for asphalt shingles (min 2:12, IRC R905.2.2) — raise the pitch or switch to metal/membrane');
        else if (r.pitch < 4 - 1e-9) { r.double = true; out.warnings.push(r.name + ': ' + pitchTxt + ' pitch — shingles below 4:12 need double underlayment (IRC R905.2.2); included in the buy list'); }
        add('shingleBundle', Math.ceil(sqft * 1.15 / BUNDLE_SQFT - 1e-9)); // +15%: starter course, high-edge cap, waste
        add('felt15', Math.ceil(sqft * (r.double ? 2 : 1) * 1.1 / FELT_SQFT - 1e-9));
        add('dripEdge', Math.ceil(perimFt / 9.5 - 1e-9)); // 10' lengths with 6" laps
        add('roofNails', Math.max(1, Math.ceil(sqft / 500 - 1e-9)));
        add('roofCement', 1);
      } else {
        if (r.pitch < 0.5 - 1e-9) out.errors.push(r.name + ': ' + pitchTxt + ' is too flat for lapped metal panels (min 1/2:12 with sealant)');
        else if (r.pitch < 3 - 1e-9) out.warnings.push(r.name + ': ' + pitchTxt + ' pitch — lapped metal needs lap sealant below 3:12 (IRC R905.10.2)');
        var runs = Math.ceil(r.widthIn / PANEL_COVER - 1e-9), need = r.slopeIn + 2; // 1" past each edge
        var stock = METAL_LENGTHS.filter(function (L) { return L >= need - 1e-9; })[0];
        if (!stock) out.errors.push(r.name + ': roof slope ' + FC.units.fmt(need) + ' is longer than a 12\' panel — lap two panels 6" (add manually)');
        else add(stock === 96 ? 'metal8' : stock === 120 ? 'metal10' : 'metal12', runs, 'cut to ' + FC.units.fmt(need));
        add('metalScrews', Math.max(1, Math.ceil(sqft / 300 - 1e-9)));
        add('closures', Math.ceil(2 * Math.ceil(r.widthIn / 36 - 1e-9) / 6 - 1e-9));
        add('dripEdge', Math.ceil(perimFt / 9.5 - 1e-9));
      }
      out.roofs.push(r);
    });
    out.buy = Object.keys(lines).map(function (k) { var l = lines[k]; l.total = Math.round(l.qty * l.unit * 100) / 100; return l; });
    return out;
  }

  FC.roofing = { estimate: estimate, pitchOf: pitchOf, BUNDLE_SQFT: BUNDLE_SQFT, FELT_SQFT: FELT_SQFT, PANEL_COVER: PANEL_COVER };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
