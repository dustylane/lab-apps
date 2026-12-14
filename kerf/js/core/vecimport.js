/* Vector import for PDF, Illustrator (.ai) and EPS files — free and offline.
   PDF/.ai: Mozilla pdf.js (Apache-2.0, vendor/pdfjs) draws each page into a "recording" canvas that keeps every
   filled and stroked path (text included, as glyph outlines) instead of pixels.
   EPS/PS: a small built-in PostScript interpreter, plus a fast path for Illustrator EPS bodies.
   Both produce a paper.Group in document units (96 per inch) at true physical size. */
window.CI = window.CI || {};
(function (CI) {
  'use strict';
  const UPI = () => CI.util.UPI;

  // ---------------------------------------------------------------- shared output
  // A shape: {kind:'fill'|'stroke', subs:[{cmds:[[op,...xy]], closed}], color:'#rrggbb', alpha, rule, width}
  // cmds use device coordinates; ops: 'M' x y, 'L' x y, 'C' x1 y1 x2 y2 x y.
  const hex2 = (v) => ('0' + Math.round(Math.max(0, Math.min(255, v))).toString(16)).slice(-2);
  const rgbHex = (r, g, b) => '#' + hex2(r * 255) + hex2(g * 255) + hex2(b * 255);
  const cmykHex = (c, m, y, k) => rgbHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
  function cssToHex(c) {
    if (typeof c !== 'string') return { hex: '#808080', a: 1 };
    const s = c.trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return { hex: s.toLowerCase(), a: 1 };
    if (/^#[0-9a-f]{3}$/i.test(s)) return { hex: ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase(), a: 1 };
    const m = s.match(/rgba?\(([^)]+)\)/i);
    if (m) { const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat); return { hex: rgbHex(p[0] / 255, p[1] / 255, p[2] / 255), a: p.length > 3 ? p[3] : 1 }; }
    return { hex: '#808080', a: 1 };
  }
  const isWhite = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) > 245 && ((n >> 8) & 255) > 245 && (n & 255) > 245; };

  /** Build a paper Group from recorded shapes. map(x, y) → [x, y] in document units; scale = units per device unit. */
  function toGroup(shapes, map, scale, pageArea) {
    const g = new paper.Group({ insert: false });
    let dropped = 0;
    shapes.forEach(s => {
      const parts = [];
      s.subs.forEach(sub => {
        if (!sub.cmds.length) return;
        const p = new paper.Path({ insert: false });
        sub.cmds.forEach(c => {
          if (c[0] === 'M') p.moveTo(map(c[1], c[2]));
          else if (c[0] === 'L') p.lineTo(map(c[1], c[2]));
          else p.cubicCurveTo(map(c[1], c[2]), map(c[3], c[4]), map(c[5], c[6]));
        });
        if (sub.closed || s.kind === 'fill') p.closePath();
        if (p.segments.length < 2) return;
        parts.push(p);
      });
      if (!parts.length) return;
      const item = parts.length === 1 ? parts[0] : new paper.CompoundPath({ children: parts, insert: false });
      const b = item.bounds;
      if (s.kind === 'fill') {
        if (b.width * b.height < 1e-4 || Math.abs(item.area || 0) < 1e-4) { dropped++; return; }
        if ((s.alpha != null && s.alpha < 0.02)) { dropped++; return; }
        // a white box behind everything is the page background, not artwork
        if (pageArea && isWhite(s.color) && b.width * b.height > pageArea * 0.85) { dropped++; return; }
        item.fillColor = s.color; item.fillRule = s.rule === 'evenodd' ? 'evenodd' : 'nonzero';
      } else {
        if (b.width + b.height < 1e-3) { dropped++; return; }
        item.strokeColor = s.color; item.strokeWidth = Math.max(0.05, (s.width || 1) * scale); item.fillColor = null;
        item.strokeCap = s.cap || 'butt'; item.strokeJoin = s.join || 'miter';
      }
      g.addChild(item);
    });
    return { group: g, dropped };
  }

  // ---------------------------------------------------------------- PDF via pdf.js
  const base = () => { const s = document.querySelector('script[src*="js/core/vecimport.js"]'); return s ? s.src.replace(/js\/core\/vecimport\.js.*$/, '') : ''; };
  const scripts = {};
  function loadScript(rel) {
    if (scripts[rel]) return scripts[rel];
    scripts[rel] = new Promise((res, rej) => {
      const el = document.createElement('script'); el.src = base() + rel + '?v=' + (CI.VERSION || '1');
      el.onload = () => res(); el.onerror = () => { delete scripts[rel]; rej(new Error('Could not load ' + rel)); };
      document.head.appendChild(el);
    });
    return scripts[rel];
  }
  async function pdfjs() {
    // the worker script is loaded as a plain script, so pdf.js runs on this page (works from file:// too)
    await loadScript('vendor/pdfjs/pdf.worker.min.js');
    await loadScript('vendor/pdfjs/pdf.min.js');
    const lib = window.pdfjsLib; if (!lib) throw new Error('PDF reader failed to load');
    lib.GlobalWorkerOptions.workerSrc = base() + 'vendor/pdfjs/pdf.worker.min.js';
    return lib;
  }
  class StdFonts {
    async fetch({ filename }) {
      await loadScript('vendor/pdfjs/standard-fonts.js');
      const b64 = window.__kerfStdFonts && window.__kerfStdFonts[filename];
      if (!b64) throw new Error('Missing standard font ' + filename);
      const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u;
    }
  }

  /* A CanvasRenderingContext2D stand-in that records paths instead of painting pixels. */
  const mul = (m, t) => [m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1], m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3], m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5]];
  const app = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const KEYS = ['fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'globalCompositeOperation', 'lineCap', 'lineJoin', 'miterLimit', 'font', 'lineDashOffset', 'filter', 'imageSmoothingEnabled', 'textAlign', 'textBaseline', 'direction', 'shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY'];
  class Recorder {
    constructor(w, h) {
      const self = this;
      this.canvas = { __rec: this, get width() { return self.w; }, set width(v) { self.w = v; self.reset(); }, get height() { return self.h; }, set height(v) { self.h = v; }, getContext: () => self, style: {} };
      this.w = w; this.h = h; this.reset();
    }
    reset() {
      this.shapes = []; this.images = 0; this.texts = 0; this.m = [1, 0, 0, 1, 0, 0]; this.stack = []; this.subs = []; this.sub = null; this.dash = [];
      this.fillStyle = '#000000'; this.strokeStyle = '#000000'; this.lineWidth = 1; this.globalAlpha = 1; this.globalCompositeOperation = 'source-over';
      this.lineCap = 'butt'; this.lineJoin = 'miter'; this.miterLimit = 10; this.font = '10px sans-serif'; this.lineDashOffset = 0; this.filter = 'none'; this.imageSmoothingEnabled = true;
    }
    save() { const s = { m: this.m.slice(), dash: this.dash }; KEYS.forEach(k => s[k] = this[k]); this.stack.push(s); }
    restore() { const s = this.stack.pop(); if (!s) return; this.m = s.m; this.dash = s.dash; KEYS.forEach(k => this[k] = s[k]); }
    setTransform(a, b, c, d, e, f) { if (a && typeof a === 'object') ({ a, b, c, d, e, f } = a); this.m = a === undefined ? [1, 0, 0, 1, 0, 0] : [a, b, c, d, e, f]; }
    resetTransform() { this.m = [1, 0, 0, 1, 0, 0]; }
    getTransform() { return new DOMMatrix(this.m); }
    transform(a, b, c, d, e, f) { this.m = mul(this.m, [a, b, c, d, e, f]); }
    translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
    scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
    rotate(r) { const c = Math.cos(r), s = Math.sin(r); this.transform(c, s, -s, c, 0, 0); }
    beginPath() { this.subs = []; this.sub = null; }
    _pt(x, y) { return app(this.m, x, y); }
    moveTo(x, y) { const p = this._pt(x, y); this.sub = { cmds: [['M', p[0], p[1]]], closed: false, start: p, cur: p }; this.subs.push(this.sub); }
    _ensure(x, y) { if (!this.sub) this.moveTo(x, y); }
    lineTo(x, y) { this._ensure(x, y); const p = this._pt(x, y); this.sub.cmds.push(['L', p[0], p[1]]); this.sub.cur = p; }
    bezierCurveTo(a, b, c, d, x, y) { this._ensure(a, b); const p1 = this._pt(a, b), p2 = this._pt(c, d), p = this._pt(x, y); this.sub.cmds.push(['C', p1[0], p1[1], p2[0], p2[1], p[0], p[1]]); this.sub.cur = p; }
    quadraticCurveTo(cx, cy, x, y) {
      this._ensure(cx, cy); const p0 = this.sub.cur, q = this._pt(cx, cy), p = this._pt(x, y);
      this.sub.cmds.push(['C', p0[0] + 2 / 3 * (q[0] - p0[0]), p0[1] + 2 / 3 * (q[1] - p0[1]), p[0] + 2 / 3 * (q[0] - p[0]), p[1] + 2 / 3 * (q[1] - p[1]), p[0], p[1]]); this.sub.cur = p;
    }
    rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
    closePath() { if (!this.sub) return; this.sub.closed = true; const s = this.sub.start; this.sub = { cmds: [['M', s[0], s[1]]], closed: false, start: s, cur: s }; this.subs.push(this.sub); }
    arc(x, y, r, a0, a1, ccw) { arcTo(this, x, y, r, a0, a1, ccw); }
    ellipse(x, y, rx, ry, rot, a0, a1, ccw) { this.save(); this.translate(x, y); this.rotate(rot); this.scale(rx, ry); arcTo(this, 0, 0, 1, a0, a1, ccw); this.restore(); }
    _subsCopy() { return this.subs.filter(s => s.cmds.length > 1).map(s => ({ cmds: s.cmds.map(c => c.slice()), closed: s.closed })); }
    _scale() { return Math.sqrt(Math.abs(this.m[0] * this.m[3] - this.m[1] * this.m[2])); }
    fill(a, b) {
      const rule = (typeof a === 'string' ? a : b) === 'evenodd' ? 'evenodd' : 'nonzero';
      const c = cssToHex(this.fillStyle); const subs = this._subsCopy(); if (!subs.length) return;
      this.shapes.push({ kind: 'fill', subs, color: c.hex, alpha: c.a * this.globalAlpha, rule });
    }
    stroke() {
      const c = cssToHex(this.strokeStyle); const subs = this._subsCopy(); if (!subs.length) return;
      this.shapes.push({ kind: 'stroke', subs, color: c.hex, alpha: c.a * this.globalAlpha, width: this.lineWidth * this._scale(), cap: this.lineCap === 'butt' ? 'butt' : this.lineCap, join: this.lineJoin });
    }
    fillRect(x, y, w, h) { const keep = [this.subs, this.sub]; this.beginPath(); this.rect(x, y, w, h); this.fill(); [this.subs, this.sub] = keep; }
    strokeRect(x, y, w, h) { const keep = [this.subs, this.sub]; this.beginPath(); this.rect(x, y, w, h); this.stroke(); [this.subs, this.sub] = keep; }
    clearRect() { }
    clip() { } // clipping is ignored: cut files want every shape
    drawImage(img, ...a) {
      const r = img && img.__rec;
      if (!r) { this.images++; return; }
      let t = [1, 0, 0, 1, 0, 0];
      if (a.length === 2) t = [1, 0, 0, 1, a[0], a[1]];
      else if (a.length === 4) t = [a[2] / (r.w || 1), 0, 0, a[3] / (r.h || 1), a[0], a[1]];
      else if (a.length === 8) { const sx = a[6] / (a[2] || 1), sy = a[7] / (a[3] || 1); t = [sx, 0, 0, sy, a[4] - a[0] * sx, a[5] - a[1] * sy]; }
      const M = mul(this.m, t);
      r.shapes.forEach(s => this.shapes.push(Object.assign({}, s, {
        subs: s.subs.map(sub => ({ closed: sub.closed, cmds: sub.cmds.map(c => { const o = [c[0]]; for (let i = 1; i < c.length; i += 2) { const p = app(M, c[i], c[i + 1]); o.push(p[0], p[1]); } return o; }) })),
        width: s.width != null ? s.width * Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) : s.width, alpha: (s.alpha == null ? 1 : s.alpha) * this.globalAlpha
      })));
      this.images += r.images; this.texts += r.texts;
    }
    putImageData() { this.images++; }
    getImageData(x, y, w, h) { return new ImageData(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h))); }
    createImageData(w, h) { return typeof w === 'object' ? new ImageData(w.width, w.height) : new ImageData(Math.max(1, w), Math.max(1, h)); }
    createPattern() { return { setTransform() { } }; }
    createLinearGradient() { return { addColorStop() { } }; }
    createRadialGradient() { return { addColorStop() { } }; }
    createConicGradient() { return { addColorStop() { } }; }
    setLineDash(d) { this.dash = d || []; }
    getLineDash() { return this.dash; }
    measureText() { return { width: 0, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 0 }; }
    fillText() { this.texts++; }
    strokeText() { this.texts++; }
    isPointInPath() { return false; }
    isPointInStroke() { return false; }
    drawFocusIfNeeded() { }
  }
  function arcTo(ctx, x, y, r, a0, a1, ccw) {
    let sweep = a1 - a0;
    if (!ccw && sweep < 0) sweep = sweep % (2 * Math.PI) + 2 * Math.PI;
    if (ccw && sweep > 0) sweep = sweep % (2 * Math.PI) - 2 * Math.PI;
    if (Math.abs(a1 - a0) >= 2 * Math.PI) sweep = ccw ? -2 * Math.PI : 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2))); const step = sweep / n; const k = 4 / 3 * Math.tan(step / 4);
    let a = a0;
    const sx = x + r * Math.cos(a), sy = y + r * Math.sin(a);
    if (ctx.sub) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
    for (let i = 0; i < n; i++) {
      const b = a + step;
      ctx.bezierCurveTo(x + r * (Math.cos(a) - k * Math.sin(a)), y + r * (Math.sin(a) + k * Math.cos(a)), x + r * (Math.cos(b) + k * Math.sin(b)), y + r * (Math.sin(b) - k * Math.cos(b)), x + r * Math.cos(b), y + r * Math.sin(b));
      a = b;
    }
  }
  class RecFactory {
    create(w, h) { const r = new Recorder(w, h); return { canvas: r.canvas, context: r }; }
    reset(cc, w, h) { cc.canvas.width = w; cc.canvas.height = h; }
    destroy(cc) { cc.canvas = null; cc.context = null; }
  }

  async function openPDF(buf) {
    const lib = await pdfjs();
    const task = lib.getDocument({ data: new Uint8Array(buf.slice ? buf.slice(0) : buf), disableFontFace: true, isEvalSupported: false, isOffscreenCanvasSupported: false, canvasFactory: new RecFactory(), StandardFontDataFactory: StdFonts, useWorkerFetch: false, useSystemFonts: false, fontExtraProperties: true, verbosity: 0 });
    return task.promise;
  }
  async function pdfInfo(buf) { const doc = await openPDF(buf); const n = doc.numPages; doc.destroy(); return { pages: n }; }

  /** Import one page of a PDF (or PDF-based .ai). Returns {group, pages, page, texts, images, shapes, sizeIn:[w,h]}. */
  async function importPDF(buf, opts = {}) {
    const doc = await openPDF(buf);
    try {
      const n = doc.numPages, pageNo = Math.max(1, Math.min(n, opts.page || 1));
      const page = await doc.getPage(pageNo);
      const vp = page.getViewport({ scale: UPI() / 72 });
      const rec = new Recorder(Math.ceil(vp.width), Math.ceil(vp.height));
      await page.render({ canvasContext: rec, viewport: vp, background: 'rgba(0,0,0,0)', intent: 'print', annotationMode: 0 }).promise;
      const { group, dropped } = toGroup(rec.shapes, (x, y) => [x, y], 1, vp.width * vp.height);
      return { group, pages: n, page: pageNo, texts: rec.texts, images: rec.images, shapes: group.children.length, dropped, sizeIn: [vp.width / UPI(), vp.height / UPI()], kind: 'pdf' };
    } finally { doc.destroy(); }
  }
  /** Render a PDF page to a PNG data URL (for picture-only PDFs, so they can be traced). */
  async function renderPDF(buf, opts = {}) {
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(buf.slice ? buf.slice(0) : buf), isEvalSupported: false, StandardFontDataFactory: StdFonts, useWorkerFetch: false, verbosity: 0 }).promise;
    try {
      const page = await doc.getPage(Math.max(1, Math.min(doc.numPages, opts.page || 1)));
      let scale = (opts.dpi || 300) / 72; const v0 = page.getViewport({ scale: 1 });
      const maxPx = 4200; if (Math.max(v0.width, v0.height) * scale > maxPx) scale = maxPx / Math.max(v0.width, v0.height);
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp, annotationMode: 0 }).promise;
      return { url: c.toDataURL('image/png'), dpi: scale * 72 };
    } finally { doc.destroy(); }
  }

  // ---------------------------------------------------------------- PostScript / EPS
  class PSName { constructor(v, x) { this.v = v; this.x = x; } }
  class PSString { constructor(v) { this.v = v; } }
  class PSDict { constructor() { this.m = new Map(); } get(k) { return this.m.get(key(k)); } has(k) { return this.m.has(key(k)); } set(k, v) { this.m.set(key(k), v); } }
  const MARK = { mark: true }, NULL = { nul: true };
  const key = (k) => k instanceof PSName ? k.v : k instanceof PSString ? k.v : typeof k === 'number' ? '#' + k : String(k && k.v != null ? k.v : k);
  const DELIM = '()<>[]{}/%';
  const isWS = (c) => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
  class Lexer {
    constructor(s, start = 0, end = s.length) { this.s = s; this.i = start; this.end = end; }
    next() {
      const s = this.s;
      for (;;) {
        while (this.i < this.end && isWS(s[this.i])) this.i++;
        if (this.i >= this.end) return null;
        const c = s[this.i];
        if (c === '%') { while (this.i < this.end && s[this.i] !== '\n' && s[this.i] !== '\r') this.i++; continue; }
        if (c === '(') return this.str();
        if (c === '<') {
          if (s[this.i + 1] === '<') { this.i += 2; return { name: '<<' }; }
          if (s[this.i + 1] === '~') { this.i += 2; const e = s.indexOf('~>', this.i); const body = s.slice(this.i, e < 0 ? this.end : e); this.i = e < 0 ? this.end : e + 2; return { str: a85(body) }; }
          this.i++; const e = s.indexOf('>', this.i); const h = s.slice(this.i, e < 0 ? this.end : e).replace(/\s+/g, ''); this.i = e < 0 ? this.end : e + 1;
          let o = ''; for (let k = 0; k < h.length; k += 2) o += String.fromCharCode(parseInt((h[k] + (h[k + 1] || '0')), 16) || 0); return { str: o };
        }
        if (c === '>' && s[this.i + 1] === '>') { this.i += 2; return { name: '>>' }; }
        if (c === '[' || c === ']' || c === '{' || c === '}') { this.i++; return c === '{' ? { open: true } : c === '}' ? { close: true } : { name: c }; }
        if (c === ')' || c === '>') { this.i++; continue; }
        let lit = 0; if (c === '/') { lit = 1; this.i++; if (s[this.i] === '/') { lit = 2; this.i++; } }
        const st = this.i;
        while (this.i < this.end && !isWS(s[this.i]) && DELIM.indexOf(s[this.i]) < 0) this.i++;
        const w = s.slice(st, this.i);
        if (!lit && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(w)) return { num: parseFloat(w) };
        if (!lit && /^\d+#[0-9a-zA-Z]+$/.test(w)) { const [b, d] = w.split('#'); return { num: parseInt(d, +b) }; }
        return lit === 1 ? { lname: w } : lit === 2 ? { iname: w } : { name: w };
      }
    }
    str() {
      const s = this.s; let depth = 1, o = ''; this.i++;
      while (this.i < this.end && depth) {
        const c = s[this.i++];
        if (c === '\\') {
          const d = s[this.i++];
          if (d === 'n') o += '\n'; else if (d === 'r') o += '\r'; else if (d === 't') o += '\t'; else if (d === 'b') o += '\b'; else if (d === 'f') o += '\f';
          else if (d === '\r') { if (s[this.i] === '\n') this.i++; } else if (d === '\n') { /* line continuation */ }
          else if (d >= '0' && d <= '7') { let v = d; while (v.length < 3 && s[this.i] >= '0' && s[this.i] <= '7') v += s[this.i++]; o += String.fromCharCode(parseInt(v, 8) & 255); }
          else o += d;
        } else if (c === '(') { depth++; o += c; } else if (c === ')') { depth--; if (depth) o += c; } else o += c;
      }
      return { str: o };
    }
  }
  function a85(s) {
    s = s.replace(/\s+/g, ''); let o = '', grp = [];
    for (const ch of s) {
      if (ch === 'z' && !grp.length) { o += '\0\0\0\0'; continue; }
      const v = ch.charCodeAt(0) - 33; if (v < 0 || v > 84) continue; grp.push(v);
      if (grp.length === 5) { let n = 0; grp.forEach(x => n = n * 85 + x); o += String.fromCharCode((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255); grp = []; }
    }
    if (grp.length) { const k = grp.length; while (grp.length < 5) grp.push(84); let n = 0; grp.forEach(x => n = n * 85 + x); o += String.fromCharCode((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255).slice(0, k - 1); }
    return o;
  }
  /* Minimal TrueType outline reader for Type 42 fonts embedded in PostScript (they often lack the tables
     general font libraries require). Returns {upem, glyph(gid) → [[cmds]], adv(gid)}. */
  function parseTT(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const T = {};
    const n = dv.getUint16(4);
    for (let i = 0; i < n; i++) { const o = 12 + 16 * i; const tag = String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]); T[tag] = { off: dv.getUint32(o + 8), len: dv.getUint32(o + 12) }; }
    if (!T.head || !T.loca || !T.glyf) throw new Error('no outlines');
    const upem = dv.getUint16(T.head.off + 18) || 1000, longLoca = dv.getInt16(T.head.off + 50) === 1;
    const numGlyphs = T.maxp ? dv.getUint16(T.maxp.off + 4) : Math.floor(T.loca.len / (longLoca ? 4 : 2)) - 1;
    const nhm = T.hhea ? dv.getUint16(T.hhea.off + 34) : 0;
    const loca = (g) => longLoca ? dv.getUint32(T.loca.off + g * 4) : dv.getUint16(T.loca.off + g * 2) * 2;
    const adv = (g) => (!T.hmtx || !nhm) ? upem * 0.6 : dv.getUint16(T.hmtx.off + 4 * Math.min(g, nhm - 1));
    const cache = new Map();
    function glyph(g, depth = 0) {
      if (g < 0 || g >= numGlyphs || depth > 8) return [];
      if (cache.has(g)) return cache.get(g);
      const o = T.glyf.off + loca(g), len = loca(g + 1) - loca(g); let out = [];
      if (len > 0 && o + 10 <= bytes.length) {
        const nc = dv.getInt16(o);
        if (nc >= 0) {
          const ends = []; let p = o + 10; for (let i = 0; i < nc; i++) { ends.push(dv.getUint16(p)); p += 2; }
          const np = nc ? ends[nc - 1] + 1 : 0; p += 2 + dv.getUint16(p);
          const fl = []; while (fl.length < np) { const f = bytes[p++]; fl.push(f); if (f & 8) { let r = bytes[p++]; while (r-- > 0) fl.push(f); } }
          const xs = [], ys = []; let v = 0;
          for (let i = 0; i < np; i++) { const f = fl[i]; if (f & 2) { const d = bytes[p++]; v += (f & 16) ? d : -d; } else if (!(f & 16)) { v += dv.getInt16(p); p += 2; } xs.push(v); }
          v = 0;
          for (let i = 0; i < np; i++) { const f = fl[i]; if (f & 4) { const d = bytes[p++]; v += (f & 32) ? d : -d; } else if (!(f & 32)) { v += dv.getInt16(p); p += 2; } ys.push(v); }
          let st = 0;
          ends.forEach(e => {
            const pts = []; for (let i = st; i <= e; i++) pts.push({ x: xs[i], y: ys[i], on: !!(fl[i] & 1) }); st = e + 1;
            if (pts.length < 2) return;
            // expand implied on-curve midpoints, start from an on-curve point
            const q = []; pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; q.push(a); if (!a.on && !b.on) q.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true }); });
            let k = q.findIndex(a => a.on); if (k < 0) return; const r = q.slice(k).concat(q.slice(0, k));
            const cmds = [['M', r[0].x, r[0].y]]; let cur = r[0];
            for (let i = 1; i <= r.length; i++) {
              const a = r[i % r.length];
              if (a.on) { cmds.push(['L', a.x, a.y]); cur = a; }
              else { const b = r[(i + 1) % r.length]; cmds.push(['C', cur.x + 2 / 3 * (a.x - cur.x), cur.y + 2 / 3 * (a.y - cur.y), b.x + 2 / 3 * (a.x - b.x), b.y + 2 / 3 * (a.y - b.y), b.x, b.y]); cur = b; i++; }
            }
            out.push(cmds);
          });
        } else { // composite glyph
          let p = o + 10, more = true;
          while (more) {
            const f = dv.getUint16(p), gi = dv.getUint16(p + 2); p += 4;
            let dx, dy; if (f & 1) { dx = dv.getInt16(p); dy = dv.getInt16(p + 2); p += 4; } else { dx = dv.getInt8(p); dy = dv.getInt8(p + 1); p += 2; }
            let a = 1, b = 0, c = 0, d = 1; const f2 = (x) => x / 16384;
            if (f & 8) { a = d = f2(dv.getInt16(p)); p += 2; } else if (f & 0x40) { a = f2(dv.getInt16(p)); d = f2(dv.getInt16(p + 2)); p += 4; } else if (f & 0x80) { a = f2(dv.getInt16(p)); b = f2(dv.getInt16(p + 2)); c = f2(dv.getInt16(p + 4)); d = f2(dv.getInt16(p + 6)); p += 8; }
            if (!(f & 2)) { dx = 0; dy = 0; }
            glyph(gi, depth + 1).forEach(cm => out.push(cm.map(x => { const o2 = [x[0]]; for (let i = 1; i < x.length; i += 2) o2.push(a * x[i] + c * x[i + 1] + dx, b * x[i] + d * x[i + 1] + dy); return o2; })));
            more = !!(f & 0x20);
          }
        }
      }
      cache.set(g, out); return out;
    }
    return { upem, glyph, adv };
  }

  class Stop { }
  class Exit { }
  class Quit { }

  class PS {
    constructor(text, opts = {}) {
      this.text = text; this.st = []; this.shapes = []; this.texts = 0; this.images = 0; this.steps = 0; this.maxSteps = opts.maxSteps || 4e7; this.t0 = Date.now(); this.maxMs = opts.maxMs || 15000;
      this.unknown = new Set(); this.fonts = new Map();
      this.page = opts.page || [0, 0, 612, 792];
      this.g = { m: [1, 0, 0, 1, 0, 0], color: '#000000', scolor: '#000000', lw: 1, subs: [], sub: null, cs: 1, cap: 'butt', join: 'miter', rule: 'nonzero', font: null };
      this.gstack = [];
      this.systemdict = new PSDict(); this.userdict = new PSDict(); this.globaldict = new PSDict();
      this.dstack = [this.systemdict, this.globaldict, this.userdict];
      this.installOps();
    }
    // ---- stack helpers
    push(v) { if (this.st.length > 250000) throw new Error('This file is too complex to read (its stack overflowed).'); this.st.push(v); }
    pop() { if (!this.st.length) throw new Error('stackunderflow'); return this.st.pop(); }
    num() { const v = this.pop(); if (typeof v === 'number') return v; if (typeof v === 'boolean') return +v; return 0; }
    nums(n) { const a = new Array(n); for (let i = n - 1; i >= 0; i--) a[i] = this.num(); return a; }
    lookup(n) { for (let i = this.dstack.length - 1; i >= 0; i--) { const d = this.dstack[i]; if (d.has(n)) return { d, v: d.get(n) }; } return null; }
    def(n, v) { this.dstack[this.dstack.length - 1].set(n, v); }
    // ---- execution
    tick() { if (++this.steps > this.maxSteps || (this.steps % 50000 === 0 && Date.now() - this.t0 > this.maxMs)) throw new Error('This file is too complex to read (it ran too long).'); }
    readProc(lex) {
      const a = []; a.x = true;
      for (;;) {
        const t = lex.next(); if (!t) return a;
        if (t.close) return a;
        a.push(this.tokObj(t, lex, true));
      }
    }
    tokObj(t, lex, inProc) {
      if (t.num !== undefined) return t.num;
      if (t.str !== undefined) return new PSString(t.str);
      if (t.lname !== undefined) return new PSName(t.lname, false);
      if (t.iname !== undefined) { const r = this.lookup(t.iname); return r ? r.v : NULL; }
      if (t.open) return this.readProc(lex);
      if (t.name !== undefined) return new PSName(t.name, true);
      return NULL;
    }
    run(lex) {
      this.lex = lex;
      for (;;) {
        const t = lex.next(); if (!t) break;
        const o = this.tokObj(t, lex, false);
        if (o instanceof PSName && o.x) this.execName(o.v); else if (typeof o === 'function') o.call(this); else this.push(o);
      }
    }
    execName(n) {
      this.tick();
      const r = this.lookup(n);
      if (!r) { this.unknown.add(n); return; }
      this.execObj(r.v);
    }
    execObj(v) {
      if (typeof v === 'function') return v.call(this);
      if (Array.isArray(v) && v.x) return this.execProc(v);
      if (v instanceof PSName && v.x) return this.execName(v.v);
      if (v && v.file) return; // executing a file: ignore
      this.push(v);
    }
    execProc(p) {
      for (let i = 0; i < p.length; i++) {
        const o = p[i];
        if (o instanceof PSName && o.x) this.execName(o.v);
        else if (typeof o === 'function') { this.tick(); o.call(this); } // operators bound in with //name
        else this.push(o);
      }
    }
    callAny(v) { if (Array.isArray(v) && v.x) this.execProc(v); else this.execObj(v); }
    // ---- graphics
    pt(x, y) { return app(this.g.m, x, y); }
    newpath() { this.g.subs = []; this.g.sub = null; }
    moveto(x, y) { const p = this.pt(x, y); this.g.sub = { cmds: [['M', p[0], p[1]]], closed: false, start: p, cur: p, ucur: [x, y] }; this.g.subs.push(this.g.sub); }
    lineto(x, y) { if (!this.g.sub) return this.moveto(x, y); const p = this.pt(x, y); this.g.sub.cmds.push(['L', p[0], p[1]]); this.g.sub.cur = p; }
    curveto(a, b, c, d, x, y) { if (!this.g.sub) this.moveto(a, b); const p1 = this.pt(a, b), p2 = this.pt(c, d), p = this.pt(x, y); this.g.sub.cmds.push(['C', p1[0], p1[1], p2[0], p2[1], p[0], p[1]]); this.g.sub.cur = p; }
    closepath() { const s = this.g.sub; if (!s) return; s.closed = true; this.g.sub = { cmds: [['M', s.start[0], s.start[1]]], closed: false, start: s.start, cur: s.start }; this.g.subs.push(this.g.sub); }
    curUser() { const s = this.g.sub; if (!s) throw new Error('nocurrentpoint'); const inv = invert(this.g.m); return app(inv, s.cur[0], s.cur[1]); }
    subsCopy() { return this.g.subs.filter(s => s.cmds.length > 1).map(s => ({ cmds: s.cmds.map(c => c.slice()), closed: s.closed })); }
    paint(kind, rule, color) {
      const subs = this.subsCopy();
      if (this.shapes.length > 200000) throw new Error('This file is too complex to read (over 200,000 shapes).');
      if (subs.length) this.shapes.push(kind === 'fill' ? { kind, subs, color: color || this.g.color, rule: rule || 'nonzero' } : { kind, subs, color: color || this.g.scolor, width: this.g.lw * Math.sqrt(Math.abs(this.g.m[0] * this.g.m[3] - this.g.m[1] * this.g.m[2])), cap: this.g.cap, join: this.g.join });
    }
    gsave() { this.gstack.push(Object.assign({}, this.g, { m: this.g.m.slice(), subs: this.g.subs.map(s => Object.assign({}, s, { cmds: s.cmds.slice() })) })); if (this.gstack.length > 2000) this.gstack.shift(); }
    grestore() { const g = this.gstack.pop(); if (g) { this.g = g; this.g.sub = g.subs[g.subs.length - 1] || null; } }
    setColor(hex) { this.g.color = hex; this.g.scolor = hex; }
    // ---- data reading for images
    readBytes(nbytes, hexMode) {
      const lex = this.lex, s = lex.s; let o = 0;
      if (hexMode) { let digits = 0; while (lex.i < lex.end && digits < nbytes * 2) { const c = s[lex.i]; if (/[0-9a-fA-F]/.test(c)) digits++; else if (c === '>') { lex.i++; break; } lex.i++; } o = Math.floor(digits / 2); }
      else { if (isWS(s[lex.i])) { if (s[lex.i] === '\r' && s[lex.i + 1] === '\n') lex.i++; lex.i++; } const take = Math.min(nbytes, lex.end - lex.i); lex.i += take; o = take; }
      return o;
    }
    skipFilter(f) {
      const lex = this.lex, s = lex.s;
      const marker = f.eod != null ? f.eod : f.chain.includes('ASCII85Decode') ? '~>' : f.chain.includes('ASCIIHexDecode') ? '>' : null;
      if (marker != null && marker !== '') { const e = s.indexOf(marker, lex.i); lex.i = e < 0 ? lex.end : e + marker.length; return; }
      // binary data of unknown length: skip to the next line that looks like PostScript again
      const m = /\n\s*(%%EndData|%%EndBinary|grestore|Q\b|restore|showpage|end\b)/g; m.lastIndex = lex.i; const r = m.exec(s); lex.i = r ? r.index : lex.end;
    }
    consumeImage(w, h, bpc, ncomp, srcs, multi) {
      this.images++;
      const per = Math.ceil(w * bpc * (multi ? 1 : ncomp) / 8) * h;
      srcs.forEach(src => {
        if (src && src.file) { if (src.chain.length || src.eod != null) this.skipFilter(src); else this.readBytes(per, false); return; }
        if (Array.isArray(src) && src.x) {
          let got = 0, guard = 0;
          while (got < per && guard++ < 1e6) {
            const before = this.st.length; this.execProc(src);
            const r = this.st.length > before ? this.pop() : null; const len = r instanceof PSString ? r.v.length : 0;
            if (!len) break; got += len;
          }
        }
      });
    }
    // ---- operators
    installOps() {
      const S = this.systemdict; const self = this;
      const op = (name, fn) => S.set(name, fn);
      const ops = {
        // stack
        pop() { this.pop(); }, exch() { const b = this.pop(), a = this.pop(); this.push(b); this.push(a); }, dup() { const a = this.pop(); this.push(a); this.push(a); },
        copy() { const n = this.pop(); if (typeof n !== 'number') { if (n instanceof PSDict) { const a = this.pop(); a.m.forEach((v, k) => n.m.set(k, v)); this.push(n); } else if (Array.isArray(n)) { const a = this.pop(); a.forEach((v, i) => n[i] = v); this.push(n); } else this.push(n); return; } const a = this.st.slice(this.st.length - n); this.st.push(...a); },
        index() { const n = this.num(); this.push(this.st[this.st.length - 1 - n]); },
        roll() { const j = this.num(), n = this.num(); if (n <= 0) return; const a = this.st.splice(this.st.length - n, n); const k = ((j % n) + n) % n; this.st.push(...a.slice(n - k), ...a.slice(0, n - k)); },
        clear() { this.st.length = 0; }, count() { this.push(this.st.length); }, mark() { this.push(MARK); }, '[': function () { this.push(MARK); }, '<<': function () { this.push(MARK); },
        cleartomark() { while (this.st.length && this.pop() !== MARK); }, counttomark() { let i = this.st.length - 1; while (i >= 0 && this.st[i] !== MARK) i--; this.push(this.st.length - 1 - i); },
        ']': function () { const a = []; for (;;) { if (!this.st.length) break; const v = this.pop(); if (v === MARK) break; a.unshift(v); } this.push(a); },
        '>>': function () { const a = []; for (;;) { if (!this.st.length) break; const v = this.pop(); if (v === MARK) break; a.unshift(v); } const d = new PSDict(); for (let i = 0; i + 1 < a.length; i += 2) d.set(a[i], a[i + 1]); this.push(d); },
        // math
        add() { const b = this.num(), a = this.num(); this.push(a + b); }, sub() { const b = this.num(), a = this.num(); this.push(a - b); }, mul() { const b = this.num(), a = this.num(); this.push(a * b); },
        div() { const b = this.num(), a = this.num(); this.push(b ? a / b : 0); }, idiv() { const b = this.num(), a = this.num(); this.push(b ? Math.trunc(a / b) : 0); }, mod() { const b = this.num(), a = this.num(); this.push(b ? a % b : 0); },
        neg() { this.push(-this.num()); }, abs() { this.push(Math.abs(this.num())); }, ceiling() { this.push(Math.ceil(this.num())); }, floor() { this.push(Math.floor(this.num())); }, round() { this.push(Math.round(this.num())); }, truncate() { this.push(Math.trunc(this.num())); },
        sqrt() { this.push(Math.sqrt(Math.max(0, this.num()))); }, atan() { const x = this.num(), y = this.num(); let a = Math.atan2(y, x) * 180 / Math.PI; if (a < 0) a += 360; this.push(a); },
        cos() { this.push(Math.cos(this.num() * Math.PI / 180)); }, sin() { this.push(Math.sin(this.num() * Math.PI / 180)); }, exp() { const e = this.num(), b = this.num(); this.push(Math.pow(b, e)); },
        ln() { this.push(Math.log(this.num())); }, log() { this.push(Math.log10(this.num())); }, cvi() { const v = this.pop(); this.push(Math.trunc(v instanceof PSString ? parseFloat(v.v) || 0 : +v || 0)); },
        cvr() { const v = this.pop(); this.push(v instanceof PSString ? parseFloat(v.v) || 0 : +v || 0); }, rand() { this.push(Math.floor(Math.random() * 2147483647)); }, srand() { this.pop(); }, rrand() { this.push(0); },
        // relational / logic
        eq() { const b = this.pop(), a = this.pop(); this.push(eqv(a, b)); }, ne() { const b = this.pop(), a = this.pop(); this.push(!eqv(a, b)); },
        gt() { const b = this.pop(), a = this.pop(); this.push(cmp(a, b) > 0); }, ge() { const b = this.pop(), a = this.pop(); this.push(cmp(a, b) >= 0); },
        lt() { const b = this.pop(), a = this.pop(); this.push(cmp(a, b) < 0); }, le() { const b = this.pop(), a = this.pop(); this.push(cmp(a, b) <= 0); },
        and() { const b = this.pop(), a = this.pop(); this.push(typeof a === 'boolean' ? a && b : (a & b)); }, or() { const b = this.pop(), a = this.pop(); this.push(typeof a === 'boolean' ? a || b : (a | b)); },
        xor() { const b = this.pop(), a = this.pop(); this.push(typeof a === 'boolean' ? a !== b : (a ^ b)); }, not() { const a = this.pop(); this.push(typeof a === 'boolean' ? !a : ~a); },
        '.max': function () { const b = this.num(), a = this.num(); this.push(Math.max(a, b)); }, '.min': function () { const b = this.num(), a = this.num(); this.push(Math.min(a, b)); },
        bitshift() { const s = this.num(), a = this.num(); this.push(s >= 0 ? a << s : a >> -s); },
        true() { this.push(true); }, false() { this.push(false); }, null() { this.push(NULL); },
        // types
        type() { const v = this.pop(); this.push(new PSName(typeName(v), true)); },
        cvlit() { const v = this.pop(); if (Array.isArray(v)) { const a = v.slice(); a.x = false; this.push(a); } else if (v instanceof PSName) this.push(new PSName(v.v, false)); else this.push(v); },
        cvx() { const v = this.pop(); if (Array.isArray(v)) { v.x = true; this.push(v); } else if (v instanceof PSName) this.push(new PSName(v.v, true)); else if (v instanceof PSString) { const lex = new Lexer(v.v); const p = this.readProc(lex); this.push(p); } else this.push(v); },
        xcheck() { const v = this.pop(); this.push(!!((Array.isArray(v) && v.x) || (v instanceof PSName && v.x) || typeof v === 'function')); },
        rcheck() { this.pop(); this.push(true); }, wcheck() { this.pop(); this.push(true); }, readonly() { }, executeonly() { }, noaccess() { },
        cvn() { const v = this.pop(); this.push(new PSName(v instanceof PSString ? v.v : String(v && v.v != null ? v.v : v), false)); },
        cvs() { const s = this.pop(), v = this.pop(); const t = v instanceof PSString ? v.v : v instanceof PSName ? v.v : typeof v === 'number' ? String(+v.toFixed(6)) : typeof v === 'boolean' ? String(v) : '--nostringval--'; this.push(new PSString(t)); },
        cvrs() { const s = this.pop(), r = this.num(), n = this.num(); this.push(new PSString(Math.trunc(n).toString(r).toUpperCase())); },
        length() { const v = this.pop(); this.push(v instanceof PSString ? v.v.length : Array.isArray(v) ? v.length : v instanceof PSDict ? v.m.size : v instanceof PSName ? v.v.length : 0); },
        // composites
        array() { const n = this.num(); const a = new Array(Math.max(0, n)).fill(NULL); this.push(a); },
        aload() { const a = this.pop(); if (Array.isArray(a)) { this.st.push(...a); } this.push(a); },
        astore() { const a = this.pop(); if (Array.isArray(a)) { for (let i = a.length - 1; i >= 0; i--) a[i] = this.pop(); } this.push(a); },
        get() { const k = this.pop(), c = this.pop(); if (c instanceof PSDict) { const v = c.get(k); this.push(v === undefined ? NULL : v); } else if (Array.isArray(c)) this.push(c[k] === undefined ? NULL : c[k]); else if (c instanceof PSString) this.push(c.v.charCodeAt(k) || 0); else this.push(NULL); },
        put() { const v = this.pop(), k = this.pop(), c = this.pop(); if (c instanceof PSDict) c.set(k, v); else if (Array.isArray(c)) c[k] = v; else if (c instanceof PSString) c.v = c.v.slice(0, k) + String.fromCharCode(v & 255) + c.v.slice(k + 1); },
        getinterval() { const n = this.num(), i = this.num(), c = this.pop(); if (Array.isArray(c)) { const a = c.slice(i, i + n); a.x = c.x; this.push(a); } else if (c instanceof PSString) this.push(new PSString(c.v.substr(i, n))); else this.push(c); },
        putinterval() { const src = this.pop(), i = this.num(), c = this.pop(); if (Array.isArray(c) && Array.isArray(src)) src.forEach((v, k) => c[i + k] = v); else if (c instanceof PSString && src instanceof PSString) c.v = c.v.slice(0, i) + src.v + c.v.slice(i + src.v.length); },
        string() { const n = this.num(); this.push(new PSString('\0'.repeat(Math.max(0, Math.min(n, 1e7))))); },
        dict() { this.pop(); this.push(new PSDict()); }, maxlength() { this.pop(); this.push(1000); },
        begin() { const d = this.pop(); this.dstack.push(d instanceof PSDict ? d : new PSDict()); }, end() { if (this.dstack.length > 3) this.dstack.pop(); },
        def() { const v = this.pop(), k = this.pop(); this.def(k, v); }, load() { const k = this.pop(); const r = this.lookup(k); this.push(r ? r.v : NULL); },
        store() { const v = this.pop(), k = this.pop(); const r = this.lookup(k); (r ? r.d : this.dstack[this.dstack.length - 1]).set(k, v); },
        known() { const k = this.pop(), d = this.pop(); this.push(d instanceof PSDict ? d.has(k) : false); },
        where() { const k = this.pop(); const r = this.lookup(k); if (r) { this.push(r.d); this.push(true); } else this.push(false); },
        undef() { const k = this.pop(), d = this.pop(); if (d instanceof PSDict) d.m.delete(key(k)); },
        currentdict() { this.push(this.dstack[this.dstack.length - 1]); }, countdictstack() { this.push(this.dstack.length); },
        userdict() { this.push(this.userdict); }, systemdict() { this.push(this.systemdict); }, globaldict() { this.push(this.globaldict); },
        statusdict() { this.push(this._sd || (this._sd = new PSDict())); }, errordict() { this.push(this._ed || (this._ed = new PSDict())); }, $error() { this.push(this._ee || (this._ee = new PSDict())); },
        internaldict() { this.pop(); this.push(this._id || (this._id = new PSDict())); }, FontDirectory() { const d = new PSDict(); this.fonts.forEach((v, k) => d.m.set(k, v)); this.push(d); }, GlobalFontDirectory() { const d = new PSDict(); this.fonts.forEach((v, k) => d.m.set(k, v)); this.push(d); },
        StandardEncoding() { this.push(new Array(256).fill(new PSName('.notdef', false))); }, ISOLatin1Encoding() { this.push(new Array(256).fill(new PSName('.notdef', false))); },
        bind() { }, search() { const sk = this.pop(), s = this.pop(); const i = s.v.indexOf(sk.v); if (i < 0) { this.push(s); this.push(false); } else { this.push(new PSString(s.v.slice(i + sk.v.length))); this.push(sk); this.push(new PSString(s.v.slice(0, i))); this.push(true); } },
        anchorsearch() { const sk = this.pop(), s = this.pop(); if (s.v.startsWith(sk.v)) { this.push(new PSString(s.v.slice(sk.v.length))); this.push(sk); this.push(true); } else { this.push(s); this.push(false); } },
        token() { const s = this.pop(); if (s instanceof PSString) { const lex = new Lexer(s.v); const t = lex.next(); if (!t) { this.push(false); return; } this.push(new PSString(s.v.slice(lex.i))); this.push(this.tokObj(t, lex, true)); this.push(true); } else this.push(false); },
        // control
        exec() { this.callAny(this.pop()); },
        if() { const p = this.pop(), c = this.pop(); if (c === true) this.callAny(p); },
        ifelse() { const b = this.pop(), a = this.pop(), c = this.pop(); this.callAny(c === true ? a : b); },
        for() { const p = this.pop(), lim = this.num(), inc = this.num(), ini = this.num(); try { for (let v = ini, k = 0; (inc >= 0 ? v <= lim : v >= lim) && k < 1e7; v += inc, k++) { this.push(v); this.callAny(p); this.tick(); } } catch (e) { if (!(e instanceof Exit)) throw e; } },
        repeat() { const p = this.pop(), n = this.num(); try { for (let k = 0; k < n; k++) { this.callAny(p); this.tick(); } } catch (e) { if (!(e instanceof Exit)) throw e; } },
        loop() { const p = this.pop(); try { for (let k = 0; k < 1e7; k++) { this.callAny(p); this.tick(); } } catch (e) { if (!(e instanceof Exit)) throw e; } },
        exit() { throw new Exit(); },
        forall() { const p = this.pop(), c = this.pop(); try { if (Array.isArray(c)) c.slice().forEach(v => { this.push(v); this.callAny(p); }); else if (c instanceof PSDict) [...c.m.entries()].forEach(([k, v]) => { this.push(k.startsWith('#') ? +k.slice(1) : new PSName(k, false)); this.push(v); this.callAny(p); }); else if (c instanceof PSString) [...c.v].forEach(ch => { this.push(ch.charCodeAt(0)); this.callAny(p); }); } catch (e) { if (!(e instanceof Exit)) throw e; } },
        stop() { throw new Stop(); },
        stopped() { const p = this.pop(); const depth = this.st.length; try { this.callAny(p); this.push(false); } catch (e) { if (e instanceof Exit || e instanceof Quit) throw e; if (/too complex/.test(e && e.message)) throw e; this.push(true); } },
        quit() { throw new Quit(); }, countexecstack() { this.push(0); }, execstack() { this.pop(); this.push([]); },
        save() { this.gsave(); this.push({ save: true }); }, restore() { this.pop(); this.grestore(); }, vmstatus() { this.push(0); this.push(0); this.push(1e8); },
        currentglobal() { this.push(false); }, setglobal() { this.pop(); }, setpacking() { this.pop(); }, currentpacking() { this.push(false); }, languagelevel() { this.push(3); },
        product() { this.push(new PSString('Kerf')); }, version() { this.push(new PSString('3010')); }, revision() { this.push(1); }, serialnumber() { this.push(0); }, realtime() { this.push(Date.now() & 0x7fffffff); }, usertime() { this.push(Date.now() & 0x7fffffff); },
        // graphics state
        gsave() { this.gsave(); }, grestore() { this.grestore(); }, grestoreall() { while (this.gstack.length) this.grestore(); }, initgraphics() { this.g.m = [1, 0, 0, 1, 0, 0]; this.g.lw = 1; this.setColor('#000000'); this.newpath(); },
        setlinewidth() { this.g.lw = this.num(); }, currentlinewidth() { this.push(this.g.lw); }, setlinecap() { this.g.cap = ['butt', 'round', 'square'][this.num()] || 'butt'; }, setlinejoin() { this.g.join = ['miter', 'round', 'bevel'][this.num()] || 'miter'; },
        setmiterlimit() { this.pop(); }, setdash() { this.pop(); this.pop(); }, setflat() { this.pop(); }, setstrokeadjust() { this.pop(); }, setoverprint() { this.pop(); }, setsmoothness() { this.pop(); }, setcolorrendering() { this.pop(); }, setrenderingintent() { this.pop(); },
        sethalftone() { this.pop(); }, setscreen() { this.pop(); this.pop(); this.pop(); }, settransfer() { this.pop(); }, setblackgeneration() { this.pop(); }, setundercolorremoval() { this.pop(); }, setcolortransfer() { this.pop(); this.pop(); this.pop(); this.pop(); },
        currentscreen() { this.push(60); this.push(45); this.push([]); }, currenttransfer() { this.push([]); }, currentflat() { this.push(1); }, currentmiterlimit() { this.push(10); }, currentlinecap() { this.push(0); }, currentlinejoin() { this.push(0); }, currentdash() { this.push([]); this.push(0); },
        currentoverprint() { this.push(false); }, currentstrokeadjust() { this.push(false); }, currenthalftone() { this.push(new PSDict()); }, currentblackgeneration() { this.push([]); }, currentundercolorremoval() { this.push([]); }, currentcolortransfer() { this.push([]); this.push([]); this.push([]); this.push([]); },
        // color
        setgray() { const v = this.num(); this.g.cs = 1; this.setColor(rgbHex(v, v, v)); }, setrgbcolor() { const [r, g, b] = this.nums(3); this.g.cs = 3; this.setColor(rgbHex(r, g, b)); },
        setcmykcolor() { const [c, m, y, k] = this.nums(4); this.g.cs = 4; this.setColor(cmykHex(c, m, y, k)); },
        sethsbcolor() { const [h, s, v] = this.nums(3); const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s); const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6]; this.setColor(rgbHex(r, g, b)); },
        setcolorspace() { const cs = this.pop(); const n = Array.isArray(cs) ? cs[0] && cs[0].v : cs && cs.v; this.g.csName = n; this.g.cs = n === 'DeviceRGB' || n === 'CalRGB' ? 3 : n === 'DeviceCMYK' ? 4 : n === 'Separation' || n === 'Indexed' || n === 'DeviceGray' || n === 'CalGray' ? 1 : n === 'Pattern' ? 0 : 1; this.g.csArr = Array.isArray(cs) ? cs : null; if (this.g.cs === 4) this.setColor('#000000'); else if (n !== 'Pattern') this.setColor('#000000'); },
        setcolor() {
          const cs = this.g.cs; if (cs === 0) { this.pop(); this.setColor('#808080'); return; }
          if (this.st.length && this.st[this.st.length - 1] instanceof PSDict) { this.pop(); this.setColor('#808080'); return; }
          if (cs === 3) { const [r, g, b] = this.nums(3); this.setColor(rgbHex(r, g, b)); } else if (cs === 4) { const [c, m, y, k] = this.nums(4); this.setColor(cmykHex(c, m, y, k)); }
          else { const v = this.num(); if (this.g.csName === 'Separation') this.setColor(rgbHex(1 - v, 1 - v, 1 - v)); else if (this.g.csName === 'Indexed') this.setColor('#000000'); else this.setColor(rgbHex(v, v, v)); }
        },
        setpattern() { this.pop(); this.setColor('#808080'); },
        currentgray() { this.push(0); }, currentrgbcolor() { this.push(0); this.push(0); this.push(0); }, currentcmykcolor() { this.push(0); this.push(0); this.push(0); this.push(1); }, currentcolor() { this.push(0); }, currentcolorspace() { this.push([new PSName('DeviceGray', false)]); },
        currenthsbcolor() { this.push(0); this.push(0); this.push(0); },
        // matrices
        matrix() { this.push([1, 0, 0, 1, 0, 0]); }, identmatrix() { const a = this.pop(); [1, 0, 0, 1, 0, 0].forEach((v, i) => a[i] = v); this.push(a); }, defaultmatrix() { const a = this.pop(); [1, 0, 0, 1, 0, 0].forEach((v, i) => a[i] = v); this.push(a); },
        currentmatrix() { const a = this.pop(); this.g.m.forEach((v, i) => a[i] = v); this.push(a); }, setmatrix() { const a = this.pop(); this.g.m = a.slice(0, 6).map(Number); }, initmatrix() { this.g.m = [1, 0, 0, 1, 0, 0]; },
        translate() { const t = this.pop(); if (Array.isArray(t)) { const y = this.num(), x = this.num(); [1, 0, 0, 1, x, y].forEach((v, i) => t[i] = v); this.push(t); } else { const x = this.num(); this.g.m = mul(this.g.m, [1, 0, 0, 1, x, t]); } },
        scale() { const t = this.pop(); if (Array.isArray(t)) { const y = this.num(), x = this.num(); [x, 0, 0, y, 0, 0].forEach((v, i) => t[i] = v); this.push(t); } else { const x = this.num(); this.g.m = mul(this.g.m, [x, 0, 0, t, 0, 0]); } },
        rotate() { const t = this.pop(); let a, arr = null; if (Array.isArray(t)) { arr = t; a = this.num(); } else a = t; const r = a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); const mm = [c, s, -s, c, 0, 0]; if (arr) { mm.forEach((v, i) => arr[i] = v); this.push(arr); } else this.g.m = mul(this.g.m, mm); },
        concat() { const a = this.pop(); this.g.m = mul(this.g.m, a.slice(0, 6).map(Number)); },
        concatmatrix() { const c = this.pop(), b = this.pop(), a = this.pop(); mul(b.map(Number), a.map(Number)).forEach((v, i) => c[i] = v); this.push(c); },
        invertmatrix() { const b = this.pop(), a = this.pop(); invert(a.map(Number)).forEach((v, i) => b[i] = v); this.push(b); },
        transform() { const t = this.pop(); const m = Array.isArray(t) ? t : this.g.m; const y = Array.isArray(t) ? this.num() : t, x = this.num(); const p = app(m, x, y); this.push(p[0]); this.push(p[1]); },
        itransform() { const t = this.pop(); const m = invert(Array.isArray(t) ? t : this.g.m); const y = Array.isArray(t) ? this.num() : t, x = this.num(); const p = app(m, x, y); this.push(p[0]); this.push(p[1]); },
        dtransform() { const t = this.pop(); const m = Array.isArray(t) ? t : this.g.m; const y = Array.isArray(t) ? this.num() : t, x = this.num(); this.push(m[0] * x + m[2] * y); this.push(m[1] * x + m[3] * y); },
        idtransform() { const t = this.pop(); const m = invert(Array.isArray(t) ? t : this.g.m); const y = Array.isArray(t) ? this.num() : t, x = this.num(); this.push(m[0] * x + m[2] * y); this.push(m[1] * x + m[3] * y); },
        // paths
        newpath() { this.newpath(); }, moveto() { const [x, y] = this.nums(2); this.moveto(x, y); }, lineto() { const [x, y] = this.nums(2); this.lineto(x, y); },
        rmoveto() { const [dx, dy] = this.nums(2); const c = this.curUser(); this.moveto(c[0] + dx, c[1] + dy); }, rlineto() { const [dx, dy] = this.nums(2); const c = this.curUser(); this.lineto(c[0] + dx, c[1] + dy); },
        curveto() { const a = this.nums(6); this.curveto(...a); }, rcurveto() { const a = this.nums(6); const c = this.curUser(); this.curveto(c[0] + a[0], c[1] + a[1], c[0] + a[2], c[1] + a[3], c[0] + a[4], c[1] + a[5]); },
        closepath() { this.closepath(); }, currentpoint() { const c = this.curUser(); this.push(c[0]); this.push(c[1]); },
        arc() { const [x, y, r, a1, a2] = this.nums(5); psArc(this, x, y, r, a1, a2, false); }, arcn() { const [x, y, r, a1, a2] = this.nums(5); psArc(this, x, y, r, a1, a2, true); },
        arct() { const [x1, y1, x2, y2, r] = this.nums(5); this.lineto(x1, y1); this.lineto(x2, y2); void r; }, arcto() { const [x1, y1, x2, y2, r] = this.nums(5); this.lineto(x1, y1); this.push(x1); this.push(y1); this.push(x1); this.push(y1); void x2; void y2; void r; },
        flattenpath() { }, reversepath() { }, strokepath() { }, clippath() { this.newpath(); const [x0, y0, x1, y1] = this.page; const inv = invert(this.g.m); const P = (x, y) => app(inv, x, y); this.moveto(...P(x0, y0)); this.lineto(...P(x1, y0)); this.lineto(...P(x1, y1)); this.lineto(...P(x0, y1)); this.closepath(); }, initclip() { }, clip() { }, eoclip() { }, rectclip() { const a = this.pop(); if (!Array.isArray(a)) { this.pop(); this.pop(); this.pop(); } },
        pathbbox() { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const inv = invert(this.g.m); this.g.subs.forEach(s => s.cmds.forEach(c => { for (let i = 1; i < c.length; i += 2) { const p = app(inv, c[i], c[i + 1]); x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); } })); if (x0 === Infinity) x0 = y0 = x1 = y1 = 0; [x0, y0, x1, y1].forEach(v => this.push(v)); },
        fill() { this.paint('fill', 'nonzero'); this.newpath(); }, eofill() { this.paint('fill', 'evenodd'); this.newpath(); }, stroke() { this.paint('stroke'); this.newpath(); },
        ufill() { this.pop(); }, ueofill() { this.pop(); }, ustroke() { this.pop(); }, shfill() { this.pop(); },
        rectfill() { const r = this.rectArgs(); const keep = [this.g.subs, this.g.sub]; this.newpath(); r.forEach(([x, y, w, h]) => { this.moveto(x, y); this.lineto(x + w, y); this.lineto(x + w, y + h); this.lineto(x, y + h); this.closepath(); }); this.paint('fill'); [this.g.subs, this.g.sub] = keep; },
        rectstroke() { if (Array.isArray(this.st[this.st.length - 1]) && this.st[this.st.length - 1].length === 6) this.pop(); const r = this.rectArgs(); const keep = [this.g.subs, this.g.sub]; this.newpath(); r.forEach(([x, y, w, h]) => { this.moveto(x, y); this.lineto(x + w, y); this.lineto(x + w, y + h); this.lineto(x, y + h); this.closepath(); }); this.paint('stroke'); [this.g.subs, this.g.sub] = keep; },
        erasepage() { }, showpage() { }, copypage() { }, setpagedevice() { this.pop(); }, currentpagedevice() { this.push(new PSDict()); }, nulldevice() { }, setdevparams() { this.pop(); this.pop(); },
        setuserparams() { this.pop(); }, setsystemparams() { this.pop(); }, currentuserparams() { this.push(new PSDict()); }, currentsystemparams() { this.push(new PSDict()); },
        // text: counted, not drawn (outline text in your design app before saving)
        findfont() { const n = this.pop(); const f = this.fonts.get(key(n)); if (f) { this.push(f); return; } const d = new PSDict(); d.set('FontMatrix', [0.001, 0, 0, 0.001, 0, 0]); d.set('FontName', n instanceof PSName ? n : new PSName(String(n && n.v), false)); d.set('FontType', 1); this.push(d); },
        scalefont() { const s = this.num(); this.push(this.makeFont(this.pop(), [s, 0, 0, s, 0, 0])); }, makefont() { const m = this.pop(); this.push(this.makeFont(this.pop(), Array.isArray(m) ? m.map(Number) : [1, 0, 0, 1, 0, 0])); },
        setfont() { this.g.font = this.pop(); }, currentfont() { this.push(this.g.font || new PSDict()); }, rootfont() { this.push(this.g.font || new PSDict()); },
        selectfont() { const s = this.pop(); const n = this.pop(); this.push(n); this.execName('findfont'); const f = this.pop(); this.g.font = this.makeFont(f, Array.isArray(s) ? s.map(Number) : [s, 0, 0, s, 0, 0]); },
        definefont() { const f = this.pop(), n = this.pop(); if (f instanceof PSDict) { if (!f.has('FontName')) f.set('FontName', n); this.fonts.set(key(n), f); } this.push(f); }, undefinefont() { this.fonts.delete(key(this.pop())); }, composefont() { this.pop(); const d = this.pop(); this.pop(); this.push(d); },
        show() { this.textShow(this.pop()); }, ashow() { const s = this.pop(); const [ax, ay] = this.nums(2); this.textShow(s, (i, d) => [d[0] + ax, d[1] + ay]); },
        widthshow() { const s = this.pop(); const ch = this.num(); const [cx, cy] = this.nums(2); this.textShow(s, (i, d, c) => c === ch ? [d[0] + cx, d[1] + cy] : d); },
        awidthshow() { const s = this.pop(); const [ax, ay] = this.nums(2); const ch = this.num(); const [cx, cy] = this.nums(2); this.textShow(s, (i, d, c) => { const e = c === ch ? [d[0] + cx, d[1] + cy] : d; return [e[0] + ax, e[1] + ay]; }); },
        kshow() { const s = this.pop(); this.pop(); this.textShow(s); }, cshow() { const s = this.pop(); this.pop(); this.textShow(s); },
        xshow() { const a = this.numArray(this.pop()); const s = this.pop(); this.textShow(s, (i) => [a[i] || 0, 0], true); },
        yshow() { const a = this.numArray(this.pop()); const s = this.pop(); this.textShow(s, (i) => [0, a[i] || 0], true); },
        xyshow() { const a = this.numArray(this.pop()); const s = this.pop(); this.textShow(s, (i) => [a[2 * i] || 0, a[2 * i + 1] || 0], true); },
        glyphshow() { const n = this.pop(); this.textShow(null, null, false, n); },
        charpath() { this.pop(); const s = this.pop(); this.textShow(s, null, false, null, true); }, stringwidth() { const s = this.pop(); const w = this.textShow(s, null, false, null, false, true); this.push(w[0]); this.push(w[1]); },
        setcachedevice() { const a = this.nums(6); this._cw = [a[0], a[1]]; }, setcachedevice2() { const a = this.nums(10); this._cw = [a[0], a[1]]; }, setcharwidth() { this._cw = this.nums(2); },
        // resources
        findresource() { this.pop(); this.pop(); this.push(new PSDict()); }, defineresource() { this.pop(); const v = this.pop(); this.pop(); this.push(v); }, undefineresource() { this.pop(); this.pop(); },
        resourcestatus() { this.pop(); this.pop(); this.push(false); }, resourceforall() { this.pop(); this.pop(); this.pop(); this.pop(); }, findcolorrendering() { this.pop(); this.push(new PSName('Default', false)); this.push(false); },
        // images: their data is consumed and skipped
        image() { this.imageOp(false, false); }, imagemask() { this.imageOp(true, false); }, colorimage() { this.imageOp(false, true); },
        // files
        currentfile() { this.push({ file: true, chain: [], eod: null }); },
        filter() {
          const name = this.pop(); const n = name instanceof PSName ? name.v : String(name);
          let src = this.pop(); let eod = null;
          if (n === 'SubFileDecode') { const e = this.pop(); this.pop(); eod = e instanceof PSString ? e.v : ''; src = this.pop(); }
          else if (src instanceof PSDict) { src = this.pop(); }
          if (src && src.file) this.push({ file: true, chain: src.chain.concat(n), eod: eod != null ? eod : src.eod });
          else this.push({ file: true, chain: [n], eod, data: true });
        },
        readhexstring() { const s = this.pop(); const f = this.pop(); const n = s instanceof PSString ? s.v.length : 0; const got = (f && f.file && !f.data) ? this.readBytes(n, true) : 0; this.push(new PSString('\0'.repeat(got))); this.push(got === n); },
        readstring() { const s = this.pop(); const f = this.pop(); const n = s instanceof PSString ? s.v.length : 0; const got = (f && f.file && !f.data) ? this.readBytes(n, false) : 0; this.push(new PSString('\0'.repeat(got))); this.push(got === n); },
        readline() { const s = this.pop(); this.pop(); const lex = this.lex; const e = lex.s.indexOf('\n', lex.i); const line = lex.s.slice(lex.i, e < 0 ? lex.end : e).replace(/\r$/, ''); lex.i = e < 0 ? lex.end : e + 1; void s; this.push(new PSString(line)); this.push(e >= 0); },
        read() { this.pop(); const lex = this.lex; if (lex.i < lex.end) { this.push(lex.s.charCodeAt(lex.i++)); this.push(true); } else this.push(false); },
        closefile() { this.pop(); }, flushfile() { this.pop(); }, file() { this.pop(); this.pop(); this.push({ file: true, chain: [], eod: null, data: true }); }, deletefile() { this.pop(); }, status() { this.pop(); this.push(false); },
        print() { this.pop(); }, '=': function () { this.pop(); }, '==': function () { this.pop(); }, pstack() { }, stack() { }, flush() { }, echo() { this.pop(); },
        // EPS conveniences
        setpageparams() { this.nums(4); }, letter() { }, a4() { }, legal() { }, setcolorscreen() { for (let i = 0; i < 12; i++) this.pop(); }, sethalftonephase() { this.nums(2); },
        setshared() { this.pop(); }, currentshared() { this.push(false); }, cleardictstack() { this.dstack.length = 3; }, eexec() { this.pop(); this.skipEexec(); }, '.notdef': function () { }
      };
      Object.keys(ops).forEach(k => op(k, ops[k]));
      S.set('systemdict', ops.systemdict); void self;
    }
    rectArgs() {
      const a = this.pop(); if (Array.isArray(a)) { const r = []; for (let i = 0; i + 3 < a.length; i += 4) r.push(a.slice(i, i + 4)); return r; }
      const h = a, w = this.num(), y = this.num(), x = this.num(); return [[x, y, w, h]];
    }
    numArray(a) { return Array.isArray(a) ? a.map(Number) : a instanceof PSString ? [...a.v].map(c => c.charCodeAt(0)) : []; }
    makeFont(f, m) {
      if (!(f instanceof PSDict)) return f; const d = new PSDict(); f.m.forEach((v, k) => d.m.set(k, v)); d._tt = f._tt; d._base = f._base || f;
      const fm = Array.isArray(f.get('FontMatrix')) ? f.get('FontMatrix').map(Number) : [0.001, 0, 0, 0.001, 0, 0];
      d.set('FontMatrix', mul(m, fm)); return d;
    }
    ttOf(f) {
      const b = f._base || f; if (b._tt !== undefined) return b._tt;
      try {
        const sf = f.get('sfnts'); if (!Array.isArray(sf)) throw new Error('no sfnts');
        const parts = sf.map(x => { let t = x instanceof PSString ? x.v : ''; if (t.length % 2) t = t.slice(0, -1); return t; });
        const str = parts.join(''); const u = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) u[i] = str.charCodeAt(i) & 255;
        b._tt = parseTT(u);
      } catch (e) { b._tt = null; }
      return b._tt;
    }
    /** Draw text with the current font: Type 42 (TrueType) and Type 3 fonts become real outlines; others are counted. */
    textShow(s, adjust, absolute, glyphName, asPath, measureOnly) {
      const f = this.g.font; const codes = s instanceof PSString ? [...s.v].map(c => c.charCodeAt(0)) : glyphName ? [-1] : [];
      const ft = f instanceof PSDict ? f.get('FontType') : 0;
      const tt = ft === 42 ? this.ttOf(f) : null;
      if (!(f instanceof PSDict) || (ft !== 3 && !tt) || (!this.g.sub && !measureOnly)) { if (!measureOnly) this.texts += Math.max(1, codes.length); return [0, 0]; }
      const FM = Array.isArray(f.get('FontMatrix')) ? f.get('FontMatrix').map(Number) : [0.001, 0, 0, 0.001, 0, 0];
      const enc = f.get('Encoding'); const cs = f.get('CharStrings');
      let cp = measureOnly ? [0, 0] : this.curUser(); const start = cp.slice();
      codes.forEach((code, i) => {
        const name = glyphName ? glyphName : Array.isArray(enc) ? enc[code] : null;
        let w = [0, 0];
        const M = mul(this.g.m, mul([1, 0, 0, 1, cp[0], cp[1]], FM));
        if (tt) {
          let gid = 0; const nv = name instanceof PSName ? name.v : name && name.v;
          if (cs instanceof PSDict && nv != null && cs.has(nv)) gid = +cs.get(nv) || 0; else if (cs instanceof PSDict && cs.has(code)) gid = +cs.get(code) || 0;
          const G = [1 / tt.upem, 0, 0, 1 / tt.upem, 0, 0];
          if (!measureOnly && gid) {
            const MM = mul(M, G);
            const subs = tt.glyph(gid).map(cm => ({ closed: true, cmds: cm.map(x => { const o = [x[0]]; for (let k = 1; k < x.length; k += 2) { const p = app(MM, x[k], x[k + 1]); o.push(p[0], p[1]); } return o; }) }));
            if (subs.length) { if (asPath) subs.forEach(sb => this.g.subs.push(Object.assign(sb, { start: [0, 0], cur: [0, 0] }))); else this.shapes.push({ kind: 'fill', subs, color: this.g.color, rule: 'nonzero' }); }
          }
          const a = tt.adv(gid) / tt.upem; w = [FM[0] * a, FM[1] * a];
        } else { // Type 3: run the glyph's own drawing procedure
          const bg = f.get('BuildGlyph'), bc = f.get('BuildChar');
          this._cw = [0, 0]; this.gsave(); this.g.m = M; this.newpath(); const n0 = this.shapes.length;
          try { this.push(f); if (bg && name) { this.push(name); this.callAny(bg); } else if (bc) { this.push(code); this.callAny(bc); } } catch (e) { if (e instanceof Quit || /too complex/.test(e && e.message)) throw e; }
          if (measureOnly) this.shapes.length = n0;
          this.grestore(); w = [FM[0] * this._cw[0] + FM[2] * this._cw[1], FM[1] * this._cw[0] + FM[3] * this._cw[1]];
        }
        if (adjust) { const d = adjust(i, w, code); if (absolute) w = d; else w = d; }
        cp = [cp[0] + w[0], cp[1] + w[1]];
      });
      if (measureOnly) return [cp[0] - start[0], cp[1] - start[1]];
      if (!asPath) { const keep = this.g.subs; this.moveto(cp[0], cp[1]); if (keep.length) { this.g.subs = keep.concat(this.g.subs.slice(-1)); } }
      else this.moveto(cp[0], cp[1]);
      return [cp[0] - start[0], cp[1] - start[1]];
    }
    skipEexec() { const lex = this.lex; const e = lex.s.indexOf('cleartomark', lex.i); lex.i = e < 0 ? lex.end : e + 11; }
    imageOp(mask, color) {
      const top = this.pop();
      if (top instanceof PSDict) {
        const d = top; const w = d.get('Width') || 1, h = d.get('Height') || 1, bpc = mask ? 1 : (d.get('BitsPerComponent') || 8);
        const ncomp = mask ? 1 : Math.max(1, this.g.cs || 1); const ds = d.get('DataSource'); const multi = !!d.get('MultipleDataSources');
        this.consumeImage(w, h, bpc, ncomp, Array.isArray(ds) && !ds.x ? ds : [ds], multi); return;
      }
      if (color) {
        const ncomp = top, multi = this.pop(); const srcs = []; for (let i = 0; i < (multi === true ? ncomp : 1); i++) srcs.unshift(this.pop());
        this.pop(); const bpc = this.num(), h = this.num(), w = this.num(); this.consumeImage(w, h, bpc, ncomp, srcs, multi === true); return;
      }
      const src = top; this.pop(); const third = this.pop(); const h = this.num(), w = this.num();
      this.consumeImage(w, h, mask ? 1 : third, 1, [src], false);
    }
  }
  const typeName = (v) => typeof v === 'number' ? (Number.isInteger(v) ? 'integertype' : 'realtype') : typeof v === 'boolean' ? 'booleantype' : v instanceof PSString ? 'stringtype' : v instanceof PSName ? 'nametype' : Array.isArray(v) ? (v.x ? 'arraytype' : 'arraytype') : v instanceof PSDict ? 'dicttype' : typeof v === 'function' ? 'operatortype' : v === MARK ? 'marktype' : v === NULL ? 'nulltype' : v && v.file ? 'filetype' : v && v.save ? 'savetype' : 'nulltype';
  const eqv = (a, b) => a instanceof PSString && b instanceof PSString ? a.v === b.v : a instanceof PSName && b instanceof PSName ? a.v === b.v : (a instanceof PSName && b instanceof PSString) || (a instanceof PSString && b instanceof PSName) ? a.v === b.v : a === b;
  const cmp = (a, b) => a instanceof PSString && b instanceof PSString ? (a.v < b.v ? -1 : a.v > b.v ? 1 : 0) : (+a) - (+b);
  function invert(m) { const det = m[0] * m[3] - m[1] * m[2] || 1e-12; return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]; }
  function psArc(ps, x, y, r, a1, a2, neg) {
    let A1 = a1 * Math.PI / 180, A2 = a2 * Math.PI / 180;
    if (!neg) while (A2 < A1) A2 += 2 * Math.PI; else while (A2 > A1) A2 -= 2 * Math.PI;
    const sweep = A2 - A1; const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9)); const step = sweep / n; const k = 4 / 3 * Math.tan(step / 4);
    const sx = x + r * Math.cos(A1), sy = y + r * Math.sin(A1);
    if (ps.g.sub) ps.lineto(sx, sy); else ps.moveto(sx, sy);
    let a = A1;
    for (let i = 0; i < n && Math.abs(sweep) > 1e-12; i++) { const b = a + step; ps.curveto(x + r * (Math.cos(a) - k * Math.sin(a)), y + r * (Math.sin(a) + k * Math.cos(a)), x + r * (Math.cos(b) + k * Math.sin(b)), y + r * (Math.sin(b) - k * Math.cos(b)), x + r * Math.cos(b), y + r * Math.sin(b)); a = b; }
  }

  /* Illustrator EPS bodies use Illustrator's own short operators (m l c f S k …). We define them directly
     and skip Illustrator's big prolog, which is much faster and more reliable than running it. */
  function installAI(ps) {
    const U = ps.userdict; const fillRule = { v: 'nonzero' }; const comp = { depth: 0, mode: null };
    const st = { fill: '#000000', stroke: '#000000' };
    const setF = (h) => { st.fill = h; }, setS = (h) => { st.stroke = h; };
    const paintAI = (close, fill, stroke) => {
      if (close && ps.g.sub) ps.closepath();
      if (comp.depth > 0) { comp.mode = { fill, stroke }; return; }
      if (fill) ps.paint('fill', fillRule.v, st.fill);
      if (stroke) ps.paint('stroke', null, st.stroke);
      ps.newpath(); ps.st.length = 0;
    };
    const d = {
      m() { const [x, y] = ps.nums(2); ps.moveto(x, y); }, l() { const [x, y] = ps.nums(2); ps.lineto(x, y); }, L() { const [x, y] = ps.nums(2); ps.lineto(x, y); },
      c() { ps.curveto(...ps.nums(6)); }, C() { ps.curveto(...ps.nums(6)); },
      v() { const [x2, y2, x3, y3] = ps.nums(4); const c = ps.curUser(); ps.curveto(c[0], c[1], x2, y2, x3, y3); }, V() { d.v(); },
      y() { const [x1, y1, x3, y3] = ps.nums(4); ps.curveto(x1, y1, x3, y3, x3, y3); }, Y() { d.y(); },
      h() { ps.closepath(); }, H() { },
      f() { paintAI(true, true, false); }, F() { paintAI(false, true, false); }, s() { paintAI(true, false, true); }, S() { paintAI(false, false, true); },
      b() { paintAI(true, true, true); }, B() { paintAI(false, true, true); }, n() { paintAI(true, false, false); }, N() { paintAI(false, false, false); },
      '*u': function () { comp.depth++; ps.newpath(); comp.mode = null; },
      '*U': function () { comp.depth = Math.max(0, comp.depth - 1); if (!comp.depth) { const m = comp.mode; if (m && m.fill) ps.paint('fill', fillRule.v, st.fill); if (m && m.stroke) ps.paint('stroke', null, st.stroke); ps.newpath(); ps.st.length = 0; } },
      g() { const v = ps.num(); setF(rgbHex(v, v, v)); }, G() { const v = ps.num(); setS(rgbHex(v, v, v)); },
      k() { setF(cmykHex(...ps.nums(4))); }, K() { setS(cmykHex(...ps.nums(4))); },
      Xa() { setF(rgbHex(...ps.nums(3))); }, XA() { setS(rgbHex(...ps.nums(3))); },
      x() { const t = ps.num(); ps.pop(); const [c, m, yy, k] = ps.nums(4); setF(cmykHex(c * t, m * t, yy * t, k * t)); },
      X() { const t = ps.num(); ps.pop(); const [c, m, yy, k] = ps.nums(4); setS(cmykHex(c * t, m * t, yy * t, k * t)); },
      Xx() { const type = ps.num(); const t = ps.num(); ps.pop(); if (type === 1) { const [r, g, b] = ps.nums(3); setF(rgbHex(1 - (1 - r) * t, 1 - (1 - g) * t, 1 - (1 - b) * t)); } else { const [c, m, yy, k] = ps.nums(4); setF(cmykHex(c * t, m * t, yy * t, k * t)); } },
      XX() { const type = ps.num(); const t = ps.num(); ps.pop(); if (type === 1) { const [r, g, b] = ps.nums(3); setS(rgbHex(1 - (1 - r) * t, 1 - (1 - g) * t, 1 - (1 - b) * t)); } else { const [c, m, yy, k] = ps.nums(4); setS(cmykHex(c * t, m * t, yy * t, k * t)); } },
      Xk() { d.Xx(); }, XK() { d.XX(); },
      p() { ps.pop(); ps.pop(); setF('#808080'); }, P() { ps.st.length = 0; setS('#808080'); },
      w() { ps.g.lw = ps.num(); }, j() { ps.pop(); }, J() { ps.pop(); }, M() { ps.pop(); }, d() { ps.pop(); ps.pop(); },
      D() { ps.pop(); /* path direction flag; the coordinates already carry it */ }, XR() { fillRule.v = ps.num() === 1 ? 'evenodd' : 'nonzero'; },
      A() { ps.pop(); }, O() { ps.pop(); }, R() { ps.pop(); }, Ap() { ps.pop(); }, Ar() { ps.pop(); }, Xw() { ps.pop(); }, XW() { ps.st.length = 0; }, W() { }, i() { ps.pop(); }, I() { ps.pop(); },
      u() { }, U() { }, q() { ps.gsave(); }, Q() { ps.grestore(); },
      Lb() { ps.st.length = 0; }, LB() { }, Ln() { ps.pop(); }, Lm() { }, LM() { }, Np() { }, Pb() { }, PB() { }, Xy() { ps.st.length = 0; }, XY() { },
      To() { ps.pop(); }, TO() { }, Tx() { ps.textShow(ps.pop()); }, TX() { ps.textShow(ps.pop()); }, Tj() { ps.textShow(ps.pop()); }, Tk() { ps.st.length = 0; }, Tf() { ps.st.length = 0; }, Tp() { ps.st.length = 0; }, TP() { }, Tm() { ps.st.length = 0; }, Td() { ps.st.length = 0; }, Tc() { ps.pop(); }, Tz() { ps.pop(); }, Tl() { ps.st.length = 0; }, TL() { ps.st.length = 0; }, Ta() { ps.pop(); }, Tq() { ps.pop(); }, Tr() { ps.pop(); }, Ts() { ps.pop(); }, Tt() { ps.pop(); }, Tv() { ps.pop(); }, Tw() { ps.pop(); }, Ti() { ps.st.length = 0; }, TA() { ps.pop(); }, TC() { ps.st.length = 0; }, TW() { ps.st.length = 0; }, Tn() { }, TV() { ps.pop(); }, T() { }, '*': function () { },
      XI() { ps.images++; ps.st.length = 0; }, XF() { ps.images++; ps.st.length = 0; }, XG() { ps.st.length = 0; }, Xh() { ps.st.length = 0; }, XH() { }, Xm() { ps.st.length = 0; }, Bb() { }, BB() { ps.pop(); }, Bg() { ps.st.length = 0; setF('#808080'); }, Bh() { ps.st.length = 0; }, Bm() { ps.st.length = 0; }, Bc() { ps.st.length = 0; }, Bn() { ps.pop(); }, Bd() { ps.st.length = 0; }, BD() { }, Bs() { ps.st.length = 0; }, BS() { }, Bp() { ps.st.length = 0; }, Bq() { ps.pop(); }, Bx() { ps.st.length = 0; }, Br() { ps.pop(); },
      E() { }, Nb() { }, NB() { }, Nc() { ps.st.length = 0; }, Ec() { }, Ah() { }, AH() { }, Ae() { }, AE() { }, Ag() { }, AG() { }, Ab() { }, AB() { }
    };
    Object.keys(d).forEach(k => U.set(k, d[k]));
  }

  function latin1(buf) {
    const u = new Uint8Array(buf); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return s;
  }
  function sniff(buf) {
    const u = new Uint8Array(buf.slice ? buf.slice(0, 1024) : buf);
    const head = String.fromCharCode.apply(null, u.subarray(0, Math.min(u.length, 1024)));
    if (head.indexOf('%PDF') >= 0) return 'pdf';
    if (u[0] === 0xC5 && u[1] === 0xD0 && u[2] === 0xD3 && u[3] === 0xC6) return 'eps';
    if (/^\s*%!/.test(head)) return 'eps';
    return null;
  }
  /** EPS / PostScript (incl. pre-CS Illustrator .ai). Returns {group, texts, images, shapes, sizeIn}. */
  function importEPS(buf) {
    let s = latin1(buf);
    const u = new Uint8Array(buf);
    if (u[0] === 0xC5 && u[1] === 0xD0 && u[2] === 0xD3 && u[3] === 0xC6) { // DOS EPS binary header: PostScript section offset/length
      const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); const off = dv.getUint32(4, true), len = dv.getUint32(8, true); s = s.substr(off, len);
    }
    if (!/%!/.test(s.slice(0, 200))) throw new Error('Not a PostScript/EPS file');
    const bbm = s.match(/%%HiResBoundingBox:\s*([-\d.eE]+)\s+([-\d.eE]+)\s+([-\d.eE]+)\s+([-\d.eE]+)/) || s.match(/%%BoundingBox:\s*([-\d.eE]+)\s+([-\d.eE]+)\s+([-\d.eE]+)\s+([-\d.eE]+)/);
    const bb = bbm ? bbm.slice(1, 5).map(parseFloat) : null;
    const ps = new PS(s, { page: bb || undefined });
    const isAI = /%%Creator:\s*Adobe Illustrator/i.test(s.slice(0, 4000)) || /%AI\d+_FileFormat/.test(s.slice(0, 20000)) || /%AI\d_/.test(s.slice(0, 4000));
    let ran = false;
    if (isAI) {
      const es = s.indexOf('%%EndSetup');
      if (es >= 0) {
        let end = s.length; ['%%PageTrailer', '%%Trailer', '%AI9_PrivateDataBegin', '%%EOF'].forEach(mk => { const i = s.indexOf(mk, es); if (i >= 0 && i < end) end = i; });
        installAI(ps);
        try { ps.run(new Lexer(s, es + 10, end)); } catch (e) { if (!(e instanceof Quit)) { if (/too complex/.test(e.message)) throw e; } }
        ran = ps.shapes.length > 0 || ps.texts > 0 || ps.images > 0;
        if (!ran) { ps.shapes = []; }
      }
    }
    let psErr = null;
    if (!ran) {
      const ps2 = isAI ? new PS(s, { page: bb || undefined }) : ps;
      try { ps2.run(new Lexer(s)); } catch (e) { if (!(e instanceof Quit)) psErr = e; }
      if (ps2 !== ps) { ps.shapes = ps2.shapes; ps.texts = ps2.texts; ps.images = ps2.images; ps.unknown = ps2.unknown; }
      if (psErr && !ps.shapes.length) throw new Error(/too complex/.test(psErr.message) ? psErr.message : 'Could not read this EPS (' + psErr.message + '). Try saving it as PDF or SVG.');
    }
    const k = UPI() / 72;
    let x0, y1;
    if (bb) { x0 = bb[0]; y1 = bb[3]; }
    else { x0 = Infinity; y1 = -Infinity; ps.shapes.forEach(sh => sh.subs.forEach(sub => sub.cmds.forEach(c => { for (let i = 1; i < c.length; i += 2) { x0 = Math.min(x0, c[i]); y1 = Math.max(y1, c[i + 1]); } }))); if (x0 === Infinity) { x0 = 0; y1 = 0; } }
    const area = bb ? (bb[2] - bb[0]) * (bb[3] - bb[1]) * k * k : 0;
    const { group, dropped } = toGroup(ps.shapes, (x, y) => [(x - x0) * k, (y1 - y) * k], k, area);
    return { group, texts: ps.texts, images: ps.images, shapes: group.children.length, dropped, sizeIn: bb ? [(bb[2] - bb[0]) / 72, (bb[3] - bb[1]) / 72] : null, kind: isAI ? 'ai-eps' : 'eps', pages: 1, page: 1 };
  }

  CI.vecimport = { sniff, importPDF, renderPDF, pdfInfo, importEPS, loadPdfjs: pdfjs, _PS: PS, _Lexer: Lexer, _Recorder: Recorder };
})(window.CI);
