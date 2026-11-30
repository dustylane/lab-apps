/* FabCalc — units: parse & format lengths. Internal unit is always INCHES. */
(function (FC) {
  'use strict';
  var MM_PER_IN = 25.4;

  function gcd(a, b) { return b ? gcd(b, a % b) : a; }

  // Parse "6", "6.5", "6 1/2", "6-1/2", "1/2", "" -> number (inches or feet part)
  function parseMixed(s) {
    s = String(s).trim();
    if (s === '') return 0;
    var m;
    if ((m = s.match(/^(\d+(?:\.\d+)?)$/))) return parseFloat(m[1]);
    if ((m = s.match(/^(\d*\.\d+)$/))) return parseFloat(m[1]);
    if ((m = s.match(/^(\d+)\s*\/\s*(\d+)$/))) { if (+m[2] === 0) return NaN; return +m[1] / +m[2]; }
    if ((m = s.match(/^(\d+(?:\.\d+)?)(?:\s+|\s*-\s*)(\d+)\s*\/\s*(\d+)$/))) {
      if (+m[3] === 0) return NaN;
      return parseFloat(m[1]) + (+m[2]) / (+m[3]);
    }
    return NaN;
  }

  // Parse a single length term (no arithmetic). Returns inches or NaN.
  function parseTerm(str, defaultUnit) {
    var s = String(str).trim().toLowerCase();
    if (s === '') return NaN;
    var neg = false;
    if (s[0] === '-') { neg = true; s = s.slice(1).trim(); }
    var m = s.match(/^(\d*\.?\d+)\s*(mm|cm|m)$/);
    var v;
    if (m) {
      v = parseFloat(m[1]);
      v = m[2] === 'mm' ? v / MM_PER_IN : m[2] === 'cm' ? v * 10 / MM_PER_IN : v * 1000 / MM_PER_IN;
      return neg ? -v : v;
    }
    s = s.replace(/(feet|foot|ft)\.?(?![a-z])/g, "'").replace(/(inches|inch|in)\.?(?![a-z])/g, '"');
    s = s.replace(/[’′]/g, "'").replace(/[”″]|''/g, '"');
    var feet = 0, inchPart = s, hasFeet = false;
    var fi = s.indexOf("'");
    if (fi >= 0) {
      hasFeet = true;
      feet = parseMixed(s.slice(0, fi));
      inchPart = s.slice(fi + 1);
    }
    inchPart = inchPart.replace(/"/g, '').trim().replace(/^-\s*/, hasFeet ? '' : '-');
    if (/^-/.test(inchPart)) return NaN;
    var inches = parseMixed(inchPart);
    if (isNaN(feet) || isNaN(inches)) return NaN;
    if (!hasFeet && defaultUnit && defaultUnit !== 'in' && !/"/.test(String(str))) {
      // bare number in a non-inch default unit
      if (defaultUnit === 'mm') inches = inches / MM_PER_IN;
      else if (defaultUnit === 'cm') inches = inches * 10 / MM_PER_IN;
      else if (defaultUnit === 'ft') inches = inches * 12;
    }
    v = feet * 12 + inches;
    return neg ? -v : v;
  }

  /** Parse a length. Supports feet/inches/fractions/metric and simple math:
   *  "8' 6-1/2\"", "96", "3/4", "610mm", "96 - 1.5", "2*1-1/2", "=96/3". */
  function parseLength(str, defaultUnit) {
    if (typeof str === 'number') return str;
    var s = String(str == null ? '' : str).trim();
    if (s[0] === '=') s = s.slice(1).trim();
    if (s === '') return NaN;
    // Arithmetic: split on " + " / " - " (spaced), then handle * and / by plain numbers
    var tokens = s.split(/\s+([+\-])\s+/);
    var total = 0, sign = 1;
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (t === '+') { sign = 1; continue; }
      if (t === '-') { sign = -1; continue; }
      var v = parseProduct(t, defaultUnit);
      if (isNaN(v)) return NaN;
      total += sign * v;
    }
    return total;
  }
  function parseProduct(t, defaultUnit) {
    // "2*1-1/2" or "96/3" (division only when right side is a plain number and left isn't a fraction-only)
    var parts = t.split('*');
    var val = 1;
    var lengthSeen = false;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      var dm = p.match(/^(.*\S)\s*÷\s*(\d*\.?\d+)$/) || p.match(/^(.*['"a-z])\s*\/\s*(\d*\.?\d+)$/);
      var div = 1;
      if (dm) { p = dm[1]; div = parseFloat(dm[2]); }
      var v = parseTerm(p, defaultUnit);
      if (isNaN(v) || div === 0) return NaN;
      val *= v / div;
      lengthSeen = true;
    }
    return lengthSeen ? val : NaN;
  }

  /** Format inches as feet-inches with fractions. opts: {denom:16, style:'ftin'|'in'|'mm', zeroFeet:false} */
  function fmt(inches, opts) {
    opts = opts || {};
    var style = opts.style || 'ftin';
    if (inches == null || isNaN(inches)) return '—';
    if (style === 'mm') {
      var mm = inches * MM_PER_IN;
      return (Math.abs(mm) >= 100 ? Math.round(mm) : Math.round(mm * 10) / 10) + ' mm';
    }
    var denom = opts.denom || 16;
    var neg = inches < 0;
    var total = Math.round(Math.abs(inches) * denom); // in 1/denom units
    var feet = 0;
    if (style === 'ftin' && total >= 12 * denom) {
      feet = Math.floor(total / (12 * denom));
      total -= feet * 12 * denom;
    }
    var whole = Math.floor(total / denom);
    var num = total - whole * denom;
    var frac = '';
    if (num) { var g = gcd(num, denom); frac = (num / g) + '/' + (denom / g); }
    var inStr;
    if (whole && frac) inStr = whole + '-' + frac;
    else if (frac) inStr = frac;
    else inStr = String(whole);
    var out = feet ? feet + "' " + inStr + '"' : inStr + '"';
    if (feet && inStr === '0') out = feet + "'";
    return (neg ? '-' : '') + out;
  }

  // Short decimal inches
  function fmtDec(inches, places) {
    var p = places == null ? 3 : places;
    var v = Math.round(inches * Math.pow(10, p)) / Math.pow(10, p);
    return v + '"';
  }

  function money(v) {
    if (v == null || isNaN(v)) return '—';
    var s = Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (v < 0 ? '-$' : '$') + s;
  }

  FC.units = { parseLength: parseLength, parseMixed: parseMixed, fmt: fmt, fmtDec: fmtDec, money: money, MM_PER_IN: MM_PER_IN };
})(typeof globalThis !== 'undefined' ? (globalThis.FC = globalThis.FC || {}) : (window.FC = window.FC || {}));
