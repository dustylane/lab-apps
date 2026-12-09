/* FabCalc — canvas renderer: orthographic 2D views (front/top/side) and a 3D perspective view.
 * Boxes are depth-sorted with a separating-axis topological order (exact for non-intersecting boxes). */
(function (FC) {
  'use strict';
  var M = FC.model, U = FC.units;

  function hexToRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join(''); var n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgb(c, k, a) { return 'rgba(' + Math.round(Math.min(255, c[0] * k)) + ',' + Math.round(Math.min(255, c[1] * k)) + ',' + Math.round(Math.min(255, c[2] * k)) + ',' + (a == null ? 1 : a) + ')'; }
  function css(name, fallback) { try { var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v || fallback; } catch (e) { return fallback; } }

  // ---------- 2D views ----------
  var VIEWS = {
    front: { u: 0, us: 1, v: 2, d: 1, dfar: 1 },   // looking +Y; far = larger y
    top:   { u: 0, us: 1, v: 1, d: 2, dfar: -1 },  // looking -Z; far = smaller z
    side:  { u: 1, us: 1, v: 2, d: 0, dfar: -1 }   // from +X looking -X; far = smaller x
  };
  function view2D(name) { return VIEWS[name]; }

  function hull(pts) { // monotone chain convex hull (2D)
    pts = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    if (pts.length < 3) return pts;
    function cr(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    var lo = [], up = [];
    pts.forEach(function (p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); });
    for (var i = pts.length - 1; i >= 0; i--) { var p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    up.pop(); lo.pop(); return lo.concat(up);
  }
  function allBoxes(parts) { var out = []; parts.forEach(function (p) { M.renderBoxes(p).forEach(function (b) { b.p = p; out.push(b); }); }); return out; }

  function toScreen2D(cam, u, v) { return [cam.ox + u * cam.scale, cam.oy - v * cam.scale]; }
  function fromScreen2D(cam, x, y) { return [(x - cam.ox) / cam.scale, (cam.oy - y) / cam.scale]; }

  function niceStep(scale) { // grid step in inches such that lines are >= ~14px apart
    var steps = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 3, 6, 12, 24, 48, 96, 120];
    for (var i = 0; i < steps.length; i++) if (steps[i] * scale >= 14) return steps[i];
    return 240;
  }

  function draw2D(ctx, W, H, st) {
    var V = VIEWS[st.view], cam = st.cam;
    var bg = css('--canvas', '#f4f1ea'), gridC = css('--grid', 'rgba(0,0,0,.06)'), gridM = css('--grid-major', 'rgba(0,0,0,.13)'), ink = css('--ink', '#1d1d1b'), accent = css('--accent', '#e0592a');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // grid
    var step = niceStep(cam.scale), major = step < 12 ? 12 : step * 4;
    var tl = fromScreen2D(cam, 0, 0), br = fromScreen2D(cam, W, H);
    ctx.lineWidth = 1;
    for (var gx = Math.floor(tl[0] / step) * step; gx <= br[0]; gx += step) {
      var sx = Math.round(cam.ox + gx * cam.scale) + 0.5; ctx.strokeStyle = Math.abs(gx / major - Math.round(gx / major)) < 1e-6 ? gridM : gridC;
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke();
    }
    for (var gy = Math.floor(br[1] / step) * step; gy <= tl[1]; gy += step) {
      var sy = Math.round(cam.oy - gy * cam.scale) + 0.5; ctx.strokeStyle = Math.abs(gy / major - Math.round(gy / major)) < 1e-6 ? gridM : gridC;
      ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke();
    }
    // site (wall / floor)
    var site = st.site, ob = M.overallBox(st.parts);
    if (site && site.show) drawSite2D(ctx, st, V, ob, ink);
    // floor line
    if (st.view !== 'top') { var f = toScreen2D(cam, 0, 0); ctx.strokeStyle = ink; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, f[1]); ctx.lineTo(W, f[1]); ctx.stroke(); ctx.globalAlpha = 1; }
    // parts far → near
    var boxes = allBoxes(st.parts);
    boxes.sort(function (a, b) { return (V.dfar > 0 ? b.min[V.d] - a.min[V.d] : a.max[V.d] - b.max[V.d]); });
    var hits = [];
    boxes.forEach(function (b) {
      var sel = st.selected && st.selected.has(b.p.id), col = hexToRgb(b.color), pts;
      if (b.aligned) {
        var vmin = b.min[V.v];
        if (st.clipGround && V.v === 2 && vmin < 0 && b.max[2] > 0) vmin = 0; // client views: buried post depth hidden
        var a = toScreen2D(cam, b.min[V.u], b.max[V.v]), c = toScreen2D(cam, b.max[V.u], vmin);
        var w = Math.max(1, c[0] - a[0]), h = Math.max(1, c[1] - a[1]);
        pts = [[a[0], a[1]], [a[0] + w, a[1]], [a[0] + w, a[1] + h], [a[0], a[1] + h]];
      } else pts = hull(b.corners.map(function (q) { return toScreen2D(cam, q[V.u], q[V.v]); }));
      ctx.beginPath(); pts.forEach(function (q, i) { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath();
      if (b.emissive) { ctx.save(); ctx.shadowColor = b.color; ctx.shadowBlur = 12; ctx.fillStyle = rgb(col, 1.05, 0.95); ctx.fill(); ctx.restore(); }
      else { ctx.fillStyle = rgb(col, 1, 0.92); ctx.fill(); }
      var many = st.selected && st.selected.size > 15;
      ctx.strokeStyle = sel ? accent : rgb(col, 0.45, 0.9); ctx.lineWidth = sel ? (many ? 1.2 : 2.5) : 1; ctx.stroke();
      hits.push({ id: b.p.id, pts: pts });
    });
    // dimensions
    if (st.parts.length) {
      drawDims2D(ctx, st, V, ob.min, ob.max, ink, 0);
      if (st.selected && st.selected.size) {
        var sp = st.parts.filter(function (p) { return st.selected.has(p.id); });
        if (sp.length) { var sb = M.overallBox(sp); drawDims2D(ctx, st, V, sb.min, sb.max, accent, 1); }
      }
    }
    // labels
    ctx.fillStyle = ink; ctx.globalAlpha = 0.55; ctx.font = '600 11px ' + css('--font', 'sans-serif');
    ctx.fillText({ front: 'FRONT ELEVATION', top: 'PLAN (TOP)', side: 'SIDE ELEVATION (RIGHT)' }[st.view] + '   grid ' + U.fmt(step, { style: 'in' }), 10, H - 10);
    ctx.globalAlpha = 1;
    return hits;
  }

  function drawSite2D(ctx, st, V, ob, ink) {
    var site = st.site, cam = st.cam;
    ctx.save();
    ctx.fillStyle = css('--wall', 'rgba(120,110,95,.10)'); ctx.strokeStyle = ink; ctx.globalAlpha = 0.9; ctx.lineWidth = 1;
    var wallY = st.parts.length ? ob.max[1] : 0;
    if (st.view === 'front') {
      var a = toScreen2D(cam, 0, site.ceilingH), b = toScreen2D(cam, site.wallW, 0);
      ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.setLineDash([6, 4]); ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.setLineDash([]);
      (site.openings || []).forEach(function (o) {
        var p = toScreen2D(cam, o.x, o.z + o.h), q = toScreen2D(cam, o.x + o.w, o.z);
        ctx.fillStyle = 'rgba(80,140,200,.18)'; ctx.fillRect(p[0], p[1], q[0] - p[0], q[1] - p[1]); ctx.strokeRect(p[0], p[1], q[0] - p[0], q[1] - p[1]);
        ctx.fillStyle = ink; ctx.font = '11px ' + css('--font', 'sans-serif'); ctx.fillText(o.name || 'opening', p[0] + 3, p[1] + 12);
      });
      if (st.parts.length) { // wall offsets
        dimLine(ctx, toScreen2D(cam, 0, site.ceilingH * 0.0 + 2), toScreen2D(cam, ob.min[0], 2), U.fmt(ob.min[0], st.fmtOpts), ink, true);
        dimLine(ctx, toScreen2D(cam, ob.max[0], 2), toScreen2D(cam, site.wallW, 2), U.fmt(site.wallW - ob.max[0], st.fmtOpts), ink, true);
        dimLine(ctx, toScreen2D(cam, ob.max[0] + 3, ob.max[2]), toScreen2D(cam, ob.max[0] + 3, site.ceilingH), U.fmt(site.ceilingH - ob.max[2], st.fmtOpts), ink, false);
      }
    } else if (st.view === 'top') {
      var a2 = toScreen2D(cam, 0, wallY), b2 = toScreen2D(cam, site.wallW, wallY);
      ctx.fillStyle = css('--wall-solid', 'rgba(120,110,95,.35)'); ctx.fillRect(a2[0], a2[1] - 6 * 1, b2[0] - a2[0], 6);
      ctx.setLineDash([6, 4]); var f1 = toScreen2D(cam, 0, wallY - site.floorD), f2 = toScreen2D(cam, site.wallW, wallY); ctx.strokeRect(f1[0], f2[1], f2[0] - f1[0], f1[1] - f2[1]); ctx.setLineDash([]);
    } else {
      var w1 = toScreen2D(cam, wallY, site.ceilingH), w2 = toScreen2D(cam, wallY, 0);
      ctx.fillStyle = css('--wall-solid', 'rgba(120,110,95,.35)'); ctx.fillRect(w1[0], w1[1], 6, w2[1] - w1[1]);
      var c1 = toScreen2D(cam, wallY - site.floorD, site.ceilingH), c2 = toScreen2D(cam, wallY, site.ceilingH);
      ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function dimLine(ctx, a, b, text, color, horiz) {
    ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    var t = 4;
    [a, b].forEach(function (p) { ctx.beginPath(); if (horiz) { ctx.moveTo(p[0], p[1] - t); ctx.lineTo(p[0], p[1] + t); } else { ctx.moveTo(p[0] - t, p[1]); ctx.lineTo(p[0] + t, p[1]); } ctx.stroke(); });
    ctx.font = '600 12px ' + css('--font-num', 'monospace');
    var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, tw = ctx.measureText(text).width;
    var len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > 8) {
      ctx.fillStyle = css('--canvas', '#f4f1ea');
      if (horiz) { ctx.fillRect(mx - tw / 2 - 3, my - 16, tw + 6, 14); ctx.fillStyle = color; ctx.fillText(text, mx - tw / 2, my - 5); }
      else { ctx.translate(mx, my); ctx.rotate(-Math.PI / 2); ctx.fillRect(-tw / 2 - 3, -16, tw + 6, 14); ctx.fillStyle = color; ctx.fillText(text, -tw / 2, -5); }
    }
    ctx.restore();
  }

  function drawDims2D(ctx, st, V, mn, mx, color, level) {
    var cam = st.cam, gap = 18 + level * 0;
    var a = toScreen2D(cam, mn[V.u], mn[V.v]), b = toScreen2D(cam, mx[V.u], mx[V.v]);
    var wtxt = U.fmt(mx[V.u] - mn[V.u], st.fmtOpts), htxt = U.fmt(mx[V.v] - mn[V.v], st.fmtOpts);
    if (level === 0) {
      ctx.save(); ctx.strokeStyle = color; ctx.globalAlpha = 0.35; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(a[0], a[1] + gap + 4); ctx.moveTo(b[0], a[1]); ctx.lineTo(b[0], a[1] + gap + 4);
      ctx.moveTo(a[0], a[1]); ctx.lineTo(a[0] - gap - 4, a[1]); ctx.moveTo(a[0], b[1]); ctx.lineTo(a[0] - gap - 4, b[1]); ctx.stroke(); ctx.restore();
      dimLine(ctx, [a[0], a[1] + gap], [b[0], a[1] + gap], wtxt, color, true);
      dimLine(ctx, [a[0] - gap, a[1]], [a[0] - gap, b[1]], htxt, color, false);
    } else {
      dimLine(ctx, [a[0], b[1] - 10], [b[0], b[1] - 10], wtxt, color, true);
      dimLine(ctx, [b[0] + 12, a[1]], [b[0] + 12, b[1]], htxt, color, false);
    }
  }

  function fit2D(view, parts, W, H, site, pad) {
    var V = VIEWS[view], ob = M.overallBox(parts);
    var u0 = ob.min[V.u], u1 = ob.max[V.u], v0 = ob.min[V.v], v1 = ob.max[V.v];
    if (!parts.length) { u0 = 0; u1 = 48; v0 = 0; v1 = 48; }
    if (site && site.show) {
      if (view === 'front') { u0 = Math.min(u0, 0); u1 = Math.max(u1, site.wallW); v0 = Math.min(v0, 0); v1 = Math.max(v1, site.ceilingH); }
      if (view === 'side') { v0 = Math.min(v0, 0); v1 = Math.max(v1, site.ceilingH); u0 = Math.min(u0, ob.max[1] - site.floorD); }
      if (view === 'top') { u0 = Math.min(u0, 0); u1 = Math.max(u1, site.wallW); v0 = Math.min(v0, ob.max[1] - site.floorD); }
    }
    pad = pad == null ? 56 : pad;
    var sw = Math.max(1, u1 - u0), sh = Math.max(1, v1 - v0);
    var scale = Math.min((W - 2 * pad) / sw, (H - 2 * pad) / sh);
    scale = Math.max(0.2, Math.min(scale, 400));
    return { scale: scale, ox: W / 2 - (u0 + sw / 2) * scale + 10, oy: H / 2 + (v0 + sh / 2) * scale - 6 };
  }

  // ---------- 3D ----------
  function camBasis(c) {
    var cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), cy = Math.cos(c.yaw), sy = Math.sin(c.yaw);
    var eye = [c.target[0] + c.dist * cp * sy, c.target[1] - c.dist * cp * cy, c.target[2] + c.dist * sp];
    var f = norm(sub(c.target, eye)), r = norm(cross(f, [0, 0, 1])), u = cross(r, f);
    return { eye: eye, f: f, r: r, u: u };
  }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  function project(B, F, cx, cy, p) {
    var d = sub(p, B.eye), z = dot(d, B.f);
    if (z < 0.5) return null;
    return [cx + F * dot(d, B.r) / z, cy - F * dot(d, B.u) / z, z];
  }

  var FACES = [
    { n: [-1, 0, 0], v: function (a, b) { return [[a[0], a[1], a[2]], [a[0], b[1], a[2]], [a[0], b[1], b[2]], [a[0], a[1], b[2]]]; } },
    { n: [1, 0, 0],  v: function (a, b) { return [[b[0], a[1], a[2]], [b[0], a[1], b[2]], [b[0], b[1], b[2]], [b[0], b[1], a[2]]]; } },
    { n: [0, -1, 0], v: function (a, b) { return [[a[0], a[1], a[2]], [a[0], a[1], b[2]], [b[0], a[1], b[2]], [b[0], a[1], a[2]]]; } },
    { n: [0, 1, 0],  v: function (a, b) { return [[a[0], b[1], a[2]], [b[0], b[1], a[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]]; } },
    { n: [0, 0, -1], v: function (a, b) { return [[a[0], a[1], a[2]], [b[0], a[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]]]; } },
    { n: [0, 0, 1],  v: function (a, b) { return [[a[0], a[1], b[2]], [a[0], b[1], b[2]], [b[0], b[1], b[2]], [b[0], a[1], b[2]]]; } }
  ];
  var LIGHT = norm([0.35, -0.55, 0.85]);

  /** Painter's order for axis-aligned boxes: A before B when a separating plane puts A farther from the eye. */
  function depthOrder(boxes, eye) {
    var n = boxes.length, adj = [], indeg = new Array(n).fill(0), E = 1e-6;
    for (var i = 0; i < n; i++) adj.push([]);
    for (var i2 = 0; i2 < n; i2++) for (var j = i2 + 1; j < n; j++) {
      var A = boxes[i2], B = boxes[j], rel = 0;
      for (var k = 0; k < 3 && !rel; k++) {
        if (A.max[k] <= B.min[k] + E) { if (eye[k] >= B.min[k]) rel = 1; else if (eye[k] <= A.max[k]) rel = -1; }
        else if (B.max[k] <= A.min[k] + E) { if (eye[k] >= A.min[k]) rel = -1; else if (eye[k] <= B.max[k]) rel = 1; }
      }
      if (rel === 1) { adj[i2].push(j); indeg[j]++; } else if (rel === -1) { adj[j].push(i2); indeg[i2]++; }
    }
    var dist = boxes.map(function (b) { var c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]; return Math.hypot(c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]); });
    var out = [], done = new Array(n).fill(false);
    for (var step = 0; step < n; step++) {
      var pick = -1;
      for (var q = 0; q < n; q++) if (!done[q] && indeg[q] === 0 && (pick < 0 || dist[q] > dist[pick])) pick = q;
      if (pick < 0) for (var q2 = 0; q2 < n; q2++) if (!done[q2] && (pick < 0 || dist[q2] > dist[pick])) pick = q2; // cycle: fall back to distance
      done[pick] = true; out.push(boxes[pick]);
      adj[pick].forEach(function (t) { indeg[t]--; });
    }
    return out;
  }

  function fit3D(parts, site, aspect) {
    var ob = M.overallBox(parts);
    if (!parts.length) ob = { min: [0, 0, 0], max: [48, 24, 48] };
    var c = [(ob.min[0] + ob.max[0]) / 2, (ob.min[1] + ob.max[1]) / 2, (ob.min[2] + ob.max[2]) / 2];
    var r = Math.hypot(ob.max[0] - ob.min[0], ob.max[1] - ob.min[1], ob.max[2] - ob.min[2]) / 2 || 24;
    var fov = 0.75, a = aspect || 1.5;
    var eff = Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * a));
    return { target: c, dist: r / Math.sin(eff / 2) * 1.08 + 6, yaw: 0.6, pitch: 0.38, fov: fov };
  }

  function draw3D(ctx, W, H, st, opts) {
    opts = opts || {};
    var cam = st.cam3, B = camBasis(cam), F = H / (2 * Math.tan(cam.fov / 2)), cx = W / 2, cy = H / 2;
    var bg = opts.background || css('--canvas', '#f4f1ea'), ink = css('--ink', '#1d1d1b'), accent = css('--accent', '#e0592a');
    if (opts.transparent) ctx.clearRect(0, 0, W, H); else {
      var g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, bg); g.addColorStop(1, css('--canvas-2', '#e7e2d7')); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    var ob = M.overallBox(st.parts);
    var hasParts = st.parts.length > 0;
    function P(p) { return project(B, F, cx, cy, p); }
    function poly(pts) { ctx.beginPath(); pts.forEach(function (q, i) { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); }
    // floor & wall
    var site = st.site, wallY = hasParts ? ob.max[1] : 24;
    var fx0 = site && site.show ? 0 : (hasParts ? ob.min[0] - 24 : -24), fx1 = site && site.show ? site.wallW : (hasParts ? ob.max[0] + 24 : 72);
    var fy0 = site && site.show ? wallY - site.floorD : (hasParts ? ob.min[1] - 24 : -24), fy1 = wallY + (site && site.show ? 0 : 24);
    var floorPts = [[fx0, fy0, 0], [fx1, fy0, 0], [fx1, fy1, 0], [fx0, fy1, 0]].map(P);
    if (floorPts.every(Boolean) && B.eye[2] > 0) { poly(floorPts); ctx.fillStyle = css('--floor', 'rgba(90,80,70,.07)'); ctx.fill(); }
    // floor grid (12")
    if (!opts.clean && B.eye[2] > 0) {
      ctx.strokeStyle = css('--grid', 'rgba(0,0,0,.06)'); ctx.lineWidth = 1;
      for (var gx = Math.ceil(fx0 / 12) * 12; gx <= fx1; gx += 12) { var a = P([gx, fy0, 0]), b = P([gx, fy1, 0]); if (a && b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); } }
      for (var gy = Math.ceil(fy0 / 12) * 12; gy <= fy1; gy += 12) { var a2 = P([fx0, gy, 0]), b2 = P([fx1, gy, 0]); if (a2 && b2) { ctx.beginPath(); ctx.moveTo(a2[0], a2[1]); ctx.lineTo(b2[0], b2[1]); ctx.stroke(); } }
    }
    if (site && site.show && B.eye[1] < wallY) {
      var wp = [[0, wallY, 0], [site.wallW, wallY, 0], [site.wallW, wallY, site.ceilingH], [0, wallY, site.ceilingH]].map(P);
      if (wp.every(Boolean)) { poly(wp); ctx.fillStyle = css('--wall3d', '#ece6da'); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.15)'; ctx.stroke(); }
      (site.openings || []).forEach(function (o) {
        var op = [[o.x, wallY - 0.01, o.z], [o.x + o.w, wallY - 0.01, o.z], [o.x + o.w, wallY - 0.01, o.z + o.h], [o.x, wallY - 0.01, o.z + o.h]].map(P);
        if (op.every(Boolean)) { poly(op); ctx.fillStyle = 'rgba(120,170,220,.35)'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.stroke(); }
      });
    }
    // contact shadow
    if (hasParts && B.eye[2] > 0) {
      var sc = P([(ob.min[0] + ob.max[0]) / 2, (ob.min[1] + ob.max[1]) / 2, 0]);
      var s1 = P([ob.max[0] + 3, (ob.min[1] + ob.max[1]) / 2, 0]);
      if (sc && s1) { var rad = Math.max(10, Math.abs(s1[0] - sc[0])); ctx.save(); ctx.translate(sc[0], sc[1]); ctx.scale(1, 0.32); var rg = ctx.createRadialGradient(0, 0, 0, 0, 0, rad); rg.addColorStop(0, 'rgba(0,0,0,.22)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
    }
    var boxes = depthOrder(allBoxes(st.parts), B.eye);
    var hits = [];
    // LED halos (drawn behind geometry so the frame reads; washes onto the wall)
    boxes.forEach(function (b) {
      if (!b.emissive) return;
      var e0 = P(b.min), e1 = P(b.max); if (!e0 || !e1) return;
      var col = hexToRgb(b.color), gs = opts.glowScale || 1;
      ctx.save(); ctx.lineCap = 'round';
      try { ctx.filter = 'blur(' + Math.round(8 * gs) + 'px)'; } catch (e) { /* unsupported */ }
      [[70, 0.10], [40, 0.16], [18, 0.30]].forEach(function (w) { ctx.strokeStyle = 'rgba(' + col[0] + ',' + col[1] + ',' + Math.max(0, col[2] - 60) + ',' + w[1] + ')'; ctx.lineWidth = w[0] * gs; ctx.beginPath(); ctx.moveTo(e0[0], e0[1]); ctx.lineTo(e1[0], e1[1]); ctx.stroke(); });
      ctx.restore();
    });
    boxes.forEach(function (b) {
      var col = hexToRgb(b.color), sel = st.selected && st.selected.has(b.p.id);
      var cs = b.corners, sc = [0, 0, 0];
      if (b.aligned && b.min[2] < 0 && b.max[2] > 0) cs = cs.map(function (q) { return [q[0], q[1], Math.max(0, q[2])]; }); // below grade: hidden by the ground
      cs.forEach(function (q) { sc[0] += q[0] / 8; sc[1] += q[1] / 8; sc[2] += q[2] / 8; });
      M.FACE_IDX.forEach(function (f) {
        var n = M.faceNormal(cs, f); if (!n) return;
        var c = f.map(function (i) { return cs[i]; });
        var center = [(c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4, (c[0][2] + c[1][2] + c[2][2] + c[3][2]) / 4];
        if (dot(n, sub(center, sc)) < 0) n = [-n[0], -n[1], -n[2]];
        if (dot(n, sub(B.eye, center)) <= 0) return;
        var pts = c.map(P); if (!pts.every(Boolean)) return;
        var shade = b.emissive ? 1.12 : 0.58 + 0.5 * Math.max(0, dot(n, LIGHT));
        poly(pts);
        ctx.fillStyle = rgb(col, shade, 1); ctx.fill();
        var many = st.selected && st.selected.size > 15;
        ctx.strokeStyle = sel && !many ? accent : sel ? 'rgba(224,89,42,.55)' : rgb(col, 0.42, opts.clean ? 0.55 : 0.7); ctx.lineWidth = sel && !many ? 2 : 0.8; ctx.stroke();
        hits.push({ id: b.p.id, pts: pts });
      });
    });
    if (!opts.clean) {
      ctx.fillStyle = ink; ctx.globalAlpha = 0.5; ctx.font = '600 11px ' + css('--font', 'sans-serif'); ctx.fillText('3D — drag to orbit · pinch/scroll to zoom', 10, H - 10); ctx.globalAlpha = 1;
    }
    return hits;
  }

  function pointInPoly(x, y, pts) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function hitTest(hits, x, y) {
    for (var i = hits.length - 1; i >= 0; i--) {
      var h = hits[i];
      if (pointInPoly(x, y, h.pts)) return h.id;
      var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      h.pts.forEach(function (q) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
      if ((x1 - x0 < 8 || y1 - y0 < 8) && x >= x0 - 4 && x <= x1 + 4 && y >= y0 - 4 && y <= y1 + 4) return h.id; // thin parts: easier to tap
    }
    return null;
  }

  FC.render = { draw2D: draw2D, draw3D: draw3D, fit2D: fit2D, fit3D: fit3D, toScreen2D: toScreen2D, fromScreen2D: fromScreen2D, view2D: view2D, hitTest: hitTest, depthOrder: depthOrder, camBasis: camBasis, niceStep: niceStep };
})(window.FC = window.FC || {});
