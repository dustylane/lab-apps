/* FabCalc — application shell: state, persistence, design editing, all tabs, export. */
(function () {
  'use strict';
  var C = FC.catalog, M = FC.model, U = FC.units, Pr = FC.pricing, R = FC.render, Tm = FC.templates;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function money(v) { return U.money(v); }

  // =====================================================================
  // Storage (localStorage, namespaced, failure-tolerant)
  // =====================================================================
  var NS = 'fabcalc.v1.';
  var Store = {
    ok: true,
    get: function (k, def) { try { var v = localStorage.getItem(NS + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set: function (k, v) { try { localStorage.setItem(NS + k, JSON.stringify(v)); Store.ok = true; return true; } catch (e) { Store.ok = false; return false; } },
    del: function (k) { try { localStorage.removeItem(NS + k); } catch (e) { /* ignore */ } },
    usage: function () { var n = 0; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k.indexOf(NS) === 0) n += (localStorage.getItem(k) || '').length; } } catch (e) { /* ignore */ } return n; }
  };

  function loadPrices() { var d = C.defaultPrices(), s = Store.get('prices', null); if (!s) return d; Object.keys(d).forEach(function (k) { if (s[k] && typeof d[k] === 'object') d[k] = Object.assign(d[k], s[k]); }); return d; }

  // =====================================================================
  // State
  // =====================================================================
  var S = {
    project: null, prices: loadPrices(), suppliers: Store.get('suppliers', []),
    tab: 'design', view: '3d', cams: {}, cam3: null, selected: new Set(),
    undo: [], redo: [], calc: null, calcTimer: 0, saveTimer: 0, hits: [], ui: Store.get('ui', {})
  };

  function ctx() { return { prices: S.prices, suppliers: S.suppliers }; }
  function settings() { return S.project.settings; }
  function fmtL(v) { var s = settings(); return U.fmt(v, { style: s.units, denom: s.denom }); }
  function fmtOpts() { var s = settings(); return { style: s.units, denom: s.denom }; }
  function parseL(str) { return U.parseLength(str, settings().units === 'mm' ? 'mm' : 'in'); }
  function partById(id) { for (var i = 0; i < S.project.parts.length; i++) if (S.project.parts[i].id === id) return S.project.parts[i]; return null; }
  function selParts() { return S.project.parts.filter(function (p) { return S.selected.has(p.id); }); }

  // ---------- projects ----------
  function projectIndex() { return Store.get('index', []); }
  function saveIndexEntry(p, total) {
    var idx = projectIndex().filter(function (e) { return e.id !== p.id; });
    idx.unshift({ id: p.id, name: p.name, client: p.client, modified: p.modified, total: total == null ? (S.calc ? S.calc.totals.total : null) : total, parts: p.parts.length });
    Store.set('index', idx);
  }
  function saveNow() {
    clearTimeout(S.saveTimer);
    if (!S.project) return;
    S.project.modified = new Date().toISOString();
    var ok = Store.set('p.' + S.project.id, S.project);
    if (ok) { saveIndexEntry(S.project); Store.set('current', S.project.id); }
    var st = $('#saveState'); st.className = 'save-state' + (ok ? '' : ' err'); st.title = ok ? 'Saved in this browser' : 'Could not save — storage full or blocked. Export a backup!';
    if (!ok) toast('Browser storage is full or blocked — use Export → Project file to keep your work.');
  }
  function markDirty() {
    $('#saveState').className = 'save-state dirty';
    clearTimeout(S.saveTimer); S.saveTimer = setTimeout(saveNow, 400);
    scheduleCalc();
  }
  function openProject(p) {
    S.project = M.migrate(p); S.selected.clear(); S.undo = []; S.redo = []; S.calc = null;
    $('#projName').value = S.project.name;
    applyTheme();
    fitAll(); scheduleCalc(true); renderAll();
  }
  function newProject(name) { var p = M.newProject(name || 'Untitled build'); var last = Store.get('lastSettings', null); if (last) Object.assign(p.settings, last); openProject(p); saveNow(); }

  // ---------- undo ----------
  function snap() { return JSON.stringify({ parts: S.project.parts, extras: S.project.extras, site: S.project.site }); }
  function pushUndo() { S.undo.push(snap()); if (S.undo.length > 120) S.undo.shift(); S.redo = []; updateUndoButtons(); }
  function restore(s) { var o = JSON.parse(s); S.project.parts = o.parts; S.project.extras = o.extras; S.project.site = o.site; S.selected.forEach(function (id) { if (!partById(id)) S.selected.delete(id); }); changed(); }
  function undo() { if (!S.undo.length) return; S.redo.push(snap()); restore(S.undo.pop()); updateUndoButtons(); }
  function redo() { if (!S.redo.length) return; S.undo.push(snap()); restore(S.redo.pop()); updateUndoButtons(); }
  function updateUndoButtons() { var u = $('[data-act=undo]'), r = $('[data-act=redo]'); if (u) u.disabled = !S.undo.length; if (r) r.disabled = !S.redo.length; }

  function changed(opts) { markDirty(); draw(); if (!opts || !opts.keepPanel) renderPanel(); }

  // ---------- calculation ----------
  function scheduleCalc(now) {
    clearTimeout(S.calcTimer);
    S.calcTimer = setTimeout(runCalc, now ? 0 : 150);
  }
  function runCalc() {
    try { S.calc = Pr.calculate(S.project, ctx()); }
    catch (e) { console.error(e); S.calc = null; toast('Calculation error: ' + e.message); }
    var pill = $('#costPill');
    pill.textContent = S.calc ? money(S.calc.totals.total) : '—';
    var nErr = S.calc ? S.calc.errors.length : 0;
    $$('[data-badge=buy]').forEach(function (b) { b.textContent = nErr || ''; b.hidden = !nErr; });
    saveIndexEntry(S.project);
    if (S.tab !== 'design') renderTab(S.tab);
    else renderPanelSummaryCost();
  }

  // =====================================================================
  // Small UI helpers
  // =====================================================================
  function toast(msg, ms) { var t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(function () { t.hidden = true; }, ms || 2800); }
  function hint(msg) { var h = $('#hint'); if (!msg) { h.classList.remove('show'); return; } h.textContent = msg; h.classList.add('show'); }
  function modal(title, html, onMount) {
    $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html; $('#modal').hidden = false;
    if (onMount) onMount($('#modalBody'));
    var first = $('#modalBody input, #modalBody select'); if (first && window.innerWidth > 860) first.focus();
  }
  function closeModal() { $('#modal').hidden = true; $('#modalBody').innerHTML = ''; }
  function opt(v, label, cur) { return '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(label) + '</option>'; }
  function lenField(label, key, val, extra) { return '<label class="f"><span>' + esc(label) + '</span><input class="len" inputmode="text" data-len="' + key + '" value="' + esc(val == null ? '' : fmtL(val)) + '" ' + (extra || '') + '></label>'; }
  function download(name, data, type) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function safeName(s) { return String(s || 'project').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'project'; }
  function csv(rows) { return rows.map(function (r) { return r.map(function (c) { c = c == null ? '' : String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n'); }
  // parse length inputs inside a container; returns false if any invalid
  function bindLen(input, cb) {
    function apply() {
      var v = parseL(input.value);
      if (isNaN(v)) { input.classList.add('bad'); return; }
      input.classList.remove('bad'); cb(v); input.value = fmtL(v);
    }
    input.addEventListener('change', apply);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  }

  // =====================================================================
  // Tabs & navigation
  // =====================================================================
  var ICON = {
    design: '<svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
    cuts: '<svg viewBox="0 0 24 24"><circle cx="6" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="6" cy="6" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.5 7.5 20 18M8.5 16.5 20 6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
    buy: '<svg viewBox="0 0 24 24"><path d="M3 4h3l2.5 11h10L21 8H7" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="10" cy="19" r="1.6" fill="currentColor"/><circle cx="17" cy="19" r="1.6" fill="currentColor"/></svg>',
    light: '<svg viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
    more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/></svg>'
  };
  var TABS = [['design', 'Design'], ['cuts', 'Cut list'], ['buy', 'Buy list'], ['light', 'Lighting'], ['compare', 'Compare'], ['suppliers', 'Suppliers'], ['prices', 'Prices'], ['settings', 'Settings']];
  function buildNav() {
    $('#tabs').innerHTML = TABS.map(function (t) { return '<button class="tab" role="tab" data-tab="' + t[0] + '">' + t[1] + (t[0] === 'buy' ? '<span class="badge" data-badge="buy" hidden></span>' : '') + '</button>'; }).join('');
    $('#bottomnav').innerHTML = [['design', 'Design'], ['cuts', 'Cuts'], ['buy', 'Buy'], ['light', 'Light'], ['more', 'More']].map(function (t) {
      return '<button data-tab="' + t[0] + '">' + ICON[t[0]] + '<span>' + t[1] + '</span>' + (t[0] === 'buy' ? '<span class="badge" data-badge="buy" hidden></span>' : '') + '</button>';
    }).join('');
    $$('[data-tab]', $('#tabs')).concat($$('[data-tab]', $('#bottomnav'))).forEach(function (b) {
      b.addEventListener('click', function () { if (b.dataset.tab === 'more') moreMenu(); else go(b.dataset.tab); });
    });
  }
  function moreMenu() {
    modal('More', '<div class="menu">' + [['compare', 'Compare materials & regions'], ['suppliers', 'Suppliers & deal check'], ['prices', 'Market prices'], ['settings', 'Settings, tax & location'], ['projects', 'Projects']].map(function (m) {
      return '<button class="btn" data-go="' + m[0] + '">' + esc(m[1]) + '</button>';
    }).join('') + '</div>', function (b) { $$('[data-go]', b).forEach(function (x) { x.onclick = function () { closeModal(); if (x.dataset.go === 'projects') projectsModal(); else go(x.dataset.go); }; }); });
  }
  function go(tab) {
    S.tab = tab;
    $$('.tab').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
    $$('#bottomnav button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === tab || (b.dataset.tab === 'more' && ['compare', 'suppliers', 'prices', 'settings'].indexOf(tab) >= 0)); });
    $$('.view').forEach(function (v) { v.classList.toggle('on', v.dataset.tab === tab); });
    if (tab === 'design') { resize(); renderPanel(); } else { if (!S.calc) runCalc(); renderTab(tab); }
    S.ui.tab = tab; Store.set('ui', S.ui);
  }
  function renderTab(tab) {
    if (tab === 'cuts') renderCuts(); else if (tab === 'buy') renderBuy(); else if (tab === 'light') renderLight();
    else if (tab === 'compare') renderCompare(); else if (tab === 'suppliers') renderSuppliers(); else if (tab === 'prices') renderPrices(); else if (tab === 'settings') renderSettings();
  }
  function renderAll() { renderToolbar(); renderViewSwitch(); renderPanel(); draw(); if (S.tab !== 'design') renderTab(S.tab); }

  // =====================================================================
  // Design: toolbar, canvas, interaction
  // =====================================================================
  function renderToolbar() {
    var s = settings();
    $('#toolbar').innerHTML =
      '<button class="btn primary" data-act="template">' + '<svg viewBox="0 0 24 24"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13v7M13 16.5h7" fill="none" stroke="currentColor" stroke-width="2"/></svg>Template</button>' +
      '<button class="btn" data-act="add"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2"/></svg>Part</button>' +
      '<span class="sep"></span>' +
      '<button class="btn icon" data-act="undo" title="Undo (Ctrl+Z)"><svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>' +
      '<button class="btn icon" data-act="redo" title="Redo (Ctrl+Shift+Z)"><svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>' +
      '<button class="btn icon" data-act="dup" title="Duplicate (Ctrl+D)"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>' +
      '<button class="btn icon danger" data-act="del" title="Delete"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>' +
      '<span class="sep"></span>' +
      '<button class="btn" data-act="fit" title="Zoom to fit"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2"/></svg>Fit</button>' +
      '<label class="btn" title="Snap increment" style="gap:4px">Snap <select data-act="snap" style="min-height:28px;border:0;padding:0 2px;width:auto;background:transparent">' +
      [[0, 'off'], [0.0625, '1/16"'], [0.125, '1/8"'], [0.25, '1/4"'], [0.5, '1/2"'], [1, '1"']].map(function (o) { return opt(o[0], o[1], s.snap); }).join('') + '</select></label>' +
      '<button class="btn' + (S.project.site.show ? ' on' : '') + '" data-act="room" title="Show wall/room for site context">Room</button>' +
      '<button class="btn" data-act="clientshot" title="Client rendering (PNG)"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 6l1.5-2h5L16 6" fill="none" stroke="currentColor" stroke-width="2"/></svg>Render</button>';
    updateUndoButtons();
  }
  function renderViewSwitch() {
    $('#viewSwitch').innerHTML = [['3d', '3D'], ['front', 'Front'], ['top', 'Top'], ['side', 'Side']].map(function (v) { return '<button data-view="' + v[0] + '" class="' + (S.view === v[0] ? 'on' : '') + '">' + v[1] + '</button>'; }).join('');
  }

  var cv, cx2, dpr = 1, CW = 0, CH = 0;
  function resize() {
    var st = $('#stage'); if (!st || !cv) return;
    var r = st.getBoundingClientRect(); if (!r.width || !r.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var first = !CW;
    CW = r.width; CH = r.height;
    cv.width = Math.round(CW * dpr); cv.height = Math.round(CH * dpr);
    if (first) fitAll();
    draw();
  }
  function fitAll() {
    if (!S.project || !CW) return;
    ['front', 'top', 'side'].forEach(function (v) { S.cams[v] = R.fit2D(v, S.project.parts, CW, CH, S.project.site); });
    S.cam3 = R.fit3D(S.project.parts, S.project.site, CW / Math.max(1, CH));
  }
  function fitView() { if (S.view === '3d') S.cam3 = R.fit3D(S.project.parts, S.project.site, CW / Math.max(1, CH)); else S.cams[S.view] = R.fit2D(S.view, S.project.parts, CW, CH, S.project.site); draw(); }
  var drawQueued = false;
  function draw() {
    if (drawQueued) return; drawQueued = true;
    requestAnimationFrame(function () {
      drawQueued = false;
      if (!cx2 || !CW || S.tab !== 'design') return;
      cx2.setTransform(dpr, 0, 0, dpr, 0, 0);
      var st = { parts: S.project.parts, selected: S.selected, site: S.project.site, fmtOpts: fmtOpts() };
      if (S.view === '3d') { if (!S.cam3) S.cam3 = R.fit3D(S.project.parts, S.project.site, CW / Math.max(1, CH)); st.cam3 = S.cam3; S.hits = R.draw3D(cx2, CW, CH, st); }
      else { if (!S.cams[S.view]) S.cams[S.view] = R.fit2D(S.view, S.project.parts, CW, CH, S.project.site); st.view = S.view; st.cam = S.cams[S.view]; S.hits = R.draw2D(cx2, CW, CH, st); }
    });
  }

  // ---------- pointer interaction ----------
  var ptrs = new Map(), drag = null;
  function local(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function onDown(e) {
    cv.setPointerCapture(e.pointerId);
    var p = local(e); ptrs.set(e.pointerId, p);
    if (ptrs.size === 2) { drag = { mode: 'pinch', start: pinchState() }; return; }
    var hit = R.hitTest(S.hits, p[0], p[1]);
    drag = { mode: null, x0: p[0], y0: p[1], moved: false, hit: hit, shift: e.shiftKey || e.metaKey || e.ctrlKey };
    if (hit && S.view !== '3d') {
      var part = partById(hit);
      if (!S.selected.has(hit)) { if (!drag.shift) S.selected.clear(); S.selected.add(hit); drag.newSel = true; renderPanel(); draw(); }
      drag.mode = 'move';
      drag.start = selParts().map(function (q) { return { id: q.id, pos: q.pos.slice() }; });
      drag.box = M.overallBox(selParts());
      drag.undo = snap();
      drag.part = part;
    } else if (S.view === '3d') {
      drag.mode = 'orbit'; drag.cam = clone(S.cam3);
    } else {
      drag.mode = 'pan'; drag.cam = clone(S.cams[S.view]);
    }
  }
  function pinchState() {
    var a = Array.from(ptrs.values()); var c = [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2], d = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]);
    return { c: c, d: d, cam: clone(S.view === '3d' ? S.cam3 : S.cams[S.view]) };
  }
  function onMove(e) {
    if (!ptrs.has(e.pointerId)) return;
    var p = local(e); ptrs.set(e.pointerId, p);
    if (!drag) return;
    if (drag.mode === 'pinch' && ptrs.size === 2) {
      var now = pinchState(), s0 = drag.start, k = now.d / Math.max(1, s0.d);
      if (S.view === '3d') { S.cam3.dist = Math.max(6, s0.cam.dist / k); }
      else {
        var cam = S.cams[S.view], sc = Math.max(0.2, Math.min(600, s0.cam.scale * k));
        var w = [(s0.c[0] - s0.cam.ox) / s0.cam.scale, (s0.cam.oy - s0.c[1]) / s0.cam.scale];
        cam.scale = sc; cam.ox = now.c[0] - w[0] * sc; cam.oy = now.c[1] + w[1] * sc;
      }
      draw(); return;
    }
    var dx = p[0] - drag.x0, dy = p[1] - drag.y0;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    if (drag.mode === 'orbit') {
      S.cam3.yaw = drag.cam.yaw - dx * 0.008; S.cam3.pitch = Math.max(-0.2, Math.min(1.5, drag.cam.pitch + dy * 0.006)); draw();
    } else if (drag.mode === 'pan') {
      var c2 = S.cams[S.view]; c2.ox = drag.cam.ox + dx; c2.oy = drag.cam.oy + dy; draw();
    } else if (drag.mode === 'move') {
      var V = R.view2D(S.view), cam3 = S.cams[S.view];
      var du = dx / cam3.scale, dv = -dy / cam3.scale;
      var b = drag.box, sizeU = b.max[V.u] - b.min[V.u], sizeV = b.max[V.v] - b.min[V.v];
      var nu = snapAxis(b.min[V.u] + du, sizeU, V.u, cam3.scale), nv = snapAxis(b.min[V.v] + dv, sizeV, V.v, cam3.scale);
      var shiftU = nu - b.min[V.u], shiftV = nv - b.min[V.v];
      drag.start.forEach(function (s) { var q = partById(s.id); q.pos = s.pos.slice(); q.pos[V.u] = s.pos[V.u] + shiftU; q.pos[V.v] = s.pos[V.v] + shiftV; });
      var axn = ['X', 'Y', 'Z'];
      hint(axn[V.u] + ' ' + fmtL(nu) + '   ' + axn[V.v] + ' ' + fmtL(nv));
      draw();
    }
  }
  function snapAxis(val, size, axis, scale) {
    var s = settings().snap, best = null, tolIn = 8 / scale;
    // edge magnet to other (unselected) parts and floor/origin
    var edges = [0];
    S.project.parts.forEach(function (q) { if (S.selected.has(q.id)) return; var bb = M.bbox(q); edges.push(bb.min[axis], bb.max[axis]); });
    if (S.project.site.show && axis === 0) edges.push(S.project.site.wallW);
    edges.forEach(function (e) {
      [[val, e], [val + size, e]].forEach(function (pair, i) {
        var d = Math.abs(pair[0] - pair[1]);
        if (d < tolIn && (!best || d < best.d)) best = { d: d, v: i === 0 ? e : e - size };
      });
    });
    if (best) return best.v;
    return s > 0 ? Math.round(val / s) * s : val;
  }
  function onUp(e) {
    ptrs.delete(e.pointerId);
    if (!drag) return;
    if (drag.mode === 'pinch') { if (ptrs.size < 2) drag = null; return; }
    if (drag.mode === 'move' && drag.moved) { S.undo.push(drag.undo); S.redo = []; updateUndoButtons(); hint(''); changed(); }
    else if (!drag.moved) {
      if (drag.hit) {
        if (S.view === '3d') { if (!drag.shift) S.selected.clear(); S.selected.add(drag.hit); }
        else if (!drag.newSel && !drag.shift) {
          // tapping an already-selected part: cycle part → whole group
          var part = partById(drag.hit);
          if (part && part.group && S.selected.size === 1) S.project.parts.forEach(function (q) { if (q.group === part.group) S.selected.add(q.id); });
          else { S.selected.clear(); S.selected.add(drag.hit); }
        }
      } else if (!drag.shift) S.selected.clear();
      renderPanel(); draw();
      if (drag.hit && window.innerWidth <= 860) $('#panel').classList.add('open');
    }
    drag = null; hint('');
  }
  function onWheel(e) {
    e.preventDefault();
    var k = Math.exp(-e.deltaY * 0.0015);
    if (S.view === '3d') { S.cam3.dist = Math.max(6, S.cam3.dist / k); }
    else {
      var p = local(e), cam = S.cams[S.view], w = R.fromScreen2D(cam, p[0], p[1]);
      cam.scale = Math.max(0.2, Math.min(600, cam.scale * k)); cam.ox = p[0] - w[0] * cam.scale; cam.oy = p[1] + w[1] * cam.scale;
    }
    draw();
  }

  // ---------- editing operations ----------
  function addParts(parts, extras, select) {
    pushUndo();
    parts.forEach(function (p) { S.project.parts.push(p); });
    (extras || []).forEach(function (x) { S.project.extras.push(x); });
    if (select) { S.selected.clear(); parts.forEach(function (p) { S.selected.add(p.id); }); }
    changed();
  }
  function deleteSel() {
    if (!S.selected.size) return toast('Select a part first');
    pushUndo(); S.project.parts = S.project.parts.filter(function (p) { return !S.selected.has(p.id); }); var n = S.selected.size; S.selected.clear(); changed(); toast('Deleted ' + n + ' part' + (n > 1 ? 's' : ''));
  }
  function duplicateSel(offset) {
    var ps = selParts(); if (!ps.length) return toast('Select a part first');
    var ob = M.overallBox(ps), dx = offset != null ? offset : (ob.max[0] - ob.min[0]) + 2;
    var gmap = {};
    var copies = ps.map(function (p) {
      var q = clone(p); q.id = M.uid(); q.pos[0] += dx;
      if (q.group) { if (!gmap[q.group]) { var b0 = q.group.replace(/ \w+$/, ''), k = 2; while (S.project.parts.some(function (x) { return x.group === b0 + ' ' + k; }) || Object.keys(gmap).some(function (g) { return gmap[g] === b0 + ' ' + k; })) k++; gmap[q.group] = b0 + ' ' + k; } q.group = gmap[q.group]; }
      if (q.circuit) q.circuit = q.circuit + '′';
      return q;
    });
    addParts(copies, [], true);
  }
  function rotateSelZ() {
    var ps = selParts(); if (!ps.length) return;
    pushUndo();
    var ob = M.overallBox(ps);
    ps.forEach(function (p) {
      var b = M.bbox(p);
      // rotate 90° CCW about Z: (x, y) -> (-y, x), then re-anchor to original group min
      var nx0 = -b.max[1], ny0 = b.min[0];
      p.rot = p.rot.replace(/X|Y/g, function (c) { return c === 'X' ? 'Y' : 'X'; });
      p.pos = [nx0, ny0, p.pos[2]];
    });
    var nb = M.overallBox(ps);
    ps.forEach(function (p) { p.pos[0] += ob.min[0] - nb.min[0]; p.pos[1] += ob.min[1] - nb.min[1]; });
    changed();
  }
  function arrayModal() {
    var ps = selParts(); if (!ps.length) return toast('Select a part first');
    var ob = M.overallBox(ps);
    modal('Array copies', '<p class="muted small">Make evenly spaced copies of the selection (e.g. slats, pickets, shelf brackets).</p>' +
      '<div class="grid2"><label class="f"><span>Total count (incl. original)</span><input type="number" id="arN" min="2" value="4"></label>' +
      '<label class="f"><span>Direction</span><select id="arAx">' + opt(0, 'X (width)', 0) + opt(1, 'Y (depth)') + opt(2, 'Z (height)') + '</select></label></div>' +
      '<div class="grid2"><label class="f"><span>Mode</span><select id="arMode">' + opt('spacing', 'Center-to-center spacing') + opt('fill', 'Fit within overall length') + '</select></label>' +
      lenField('Spacing / overall', 'arV', (ob.max[0] - ob.min[0]) * 2) + '</div>' +
      '<div class="modal-foot"><button class="btn" data-x="cancel">Cancel</button><button class="btn primary" data-x="ok">Make copies</button></div>', function (b) {
      var val = (ob.max[0] - ob.min[0]) * 2; bindLen($('[data-len=arV]', b), function (v) { val = v; });
      $('[data-x=cancel]', b).onclick = closeModal;
      $('[data-x=ok]', b).onclick = function () {
        var n = Math.max(2, Math.min(200, parseInt($('#arN').value, 10) || 2)), ax = +$('#arAx').value, mode = $('#arMode').value;
        var size = ob.max[ax] - ob.min[ax];
        var step = mode === 'fill' ? (val - size) / (n - 1) : val;
        if (!(step > 0)) return toast('Spacing must be positive');
        var all = [];
        for (var i = 1; i < n; i++) ps.forEach(function (p) { var q = clone(p); q.id = M.uid(); q.pos[ax] += step * i; q.name = p.name.replace(/ #\d+$/, '') + ' #' + (i + 1); all.push(q); });
        closeModal(); addParts(all, [], false); toast('Added ' + all.length + ' copies');
      };
    });
  }

  // ---------- add part ----------
  function addPartMenu() {
    modal('Add a part', '<div class="menu">' +
      '<button class="btn" data-add="wood">Wood board <small>1x6, 2x4, 5/4 hardwood…</small></button>' +
      '<button class="btn" data-add="sheet">Plywood / sheet panel <small>birch, walnut, MDF…</small></button>' +
      '<button class="btn" data-add="metal">Metal tube / bar / angle / pipe <small>steel, aluminum, copper…</small></button>' +
      '<button class="btn" data-add="sm">Sheet metal <small>flat or brake-formed</small></button>' +
      '<button class="btn" data-add="led">LED strip <small>with optional channel</small></button>' +
      '</div>', function (b) { $$('[data-add]', b).forEach(function (x) { x.onclick = function () { closeModal(); addPart(x.dataset.add); }; }); });
  }
  function nextPos() { var ob = M.overallBox(S.project.parts); return S.project.parts.length ? [ob.max[0] + 6, ob.min[1], 0] : [0, 0, 0]; }
  function addPart(kind) {
    var p, pos = nextPos(), last = S.ui.last || {};
    if (kind === 'wood') p = M.makePart('linear', last.wood || { family: 'wood', species: 'white_oak', thick: '1x', width: 5.5 }, 36, { pos: pos });
    if (kind === 'sheet') p = M.makePart('panel', last.sheet || { family: 'sheet', product: 'birch_ply', thick: '3/4' }, 24, { W: 12, pos: pos });
    if (kind === 'metal') p = M.makePart('linear', last.metal || { family: 'metal', alloy: 'steel', profile: 'SQ1.5x14ga' }, 36, { pos: pos, rot: 'ZXY' });
    if (kind === 'sm') p = M.makePart('panel', last.sm || { family: 'sm', alloy: 'steel', gauge: '16ga' }, 24, { W: 12, pos: pos });
    if (kind === 'led') p = M.makePart('led', last.led || { family: 'led', product: 'cob24_3', channel: 'surface' }, 36, { pos: pos, feedFt: 10 });
    addParts([p], [], true);
    if (window.innerWidth <= 860) $('#panel').classList.add('open');
    if (S.view !== '3d' && S.project.parts.length === 1) fitView();
  }

  // =====================================================================
  // Templates wizard
  // =====================================================================
  function tplThumb(id) {
    var s = '<svg viewBox="0 0 120 84" aria-hidden="true">', ink = 'currentColor';
    var m = { bookshelf: '<rect x="40" y="6" width="40" height="72" fill="none" stroke="' + ink + '" stroke-width="3"/>' + [18, 33, 48, 63, 76].map(function (y) { return '<rect x="40" y="' + y + '" width="40" height="3" fill="#bf9b6a"/>'; }).join(''),
      wallshelf: '<rect x="20" y="30" width="80" height="6" fill="#5e3b26"/><path d="M34 36v14M86 36v14" stroke="' + ink + '" stroke-width="3"/>',
      table: '<rect x="14" y="26" width="92" height="7" fill="#5e3b26"/><path d="M20 33v40M100 33v40M20 66h80" stroke="' + ink + '" stroke-width="3" fill="none"/>',
      cabinet: '<rect x="34" y="14" width="52" height="60" fill="#e6cf9f" stroke="' + ink + '" stroke-width="3"/><path d="M34 44h52" stroke="' + ink + '" stroke-width="2"/>',
      ledframe: '<rect x="22" y="20" width="76" height="44" fill="none" stroke="#ffcf7a" stroke-width="10" opacity=".35"/><rect x="22" y="20" width="76" height="44" fill="none" stroke="' + ink + '" stroke-width="3"/>',
      playhouse: '<path d="M30 30 L94 20 L94 26 L30 36 Z" fill="#3d4146"/><rect x="36" y="33" width="50" height="36" fill="#efe8da"/><path d="M36 33 L86 25 L86 33 Z" fill="#efe8da"/><rect x="36" y="31" width="22" height="38" fill="#d8642b"/><rect x="41" y="46" width="9" height="23" fill="#2e3134"/><path d="M10 74h100M14 62v12M24 62v12M96 62v12M106 62v12M14 64h20M86 64h24" stroke="' + ink + '" stroke-width="2"/>',
      pipeshelf: '<rect x="20" y="28" width="80" height="5" fill="#d8b57d"/><path d="M34 33v0h0M30 33h0" /><rect x="30" y="34" width="6" height="16" fill="' + ink + '"/><rect x="84" y="34" width="6" height="16" fill="' + ink + '"/><rect x="26" y="50" width="14" height="4" fill="' + ink + '"/><rect x="80" y="50" width="14" height="4" fill="' + ink + '"/>' };
    return s + (m[id] || '') + '</svg>';
  }
  function templateModal() {
    modal('Start from a template', '<div class="tpl-grid">' + Tm.LIST.map(function (t) { return '<button class="tpl" data-tpl="' + t.id + '">' + tplThumb(t.id) + '<b>' + esc(t.label) + '</b></button>'; }).join('') + '</div>',
      function (b) { $$('[data-tpl]', b).forEach(function (x) { x.onclick = function () { templateForm(x.dataset.tpl); }; }); });
  }
  function paramInput(p, val, vals) {
    var id = 'tp_' + p.k, sel;
    switch (p.type) {
      case 'len': return lenField(p.label, p.k, val);
      case 'int': case 'num': return '<label class="f"><span>' + esc(p.label) + '</span><input type="number" id="' + id + '" data-p="' + p.k + '" value="' + esc(val) + '"' + (p.min != null ? ' min="' + p.min + '"' : '') + (p.max != null ? ' max="' + p.max + '"' : '') + ' step="' + (p.type === 'int' ? 1 : 'any') + '"></label>';
      case 'select': sel = p.options.map(function (o) { return opt(o[0], o[1], val); }).join(''); break;
      case 'species': sel = Object.keys(C.WOOD).map(function (k) { return opt(k, C.WOOD[k].label, val); }).join(''); break;
      case 'woodthick': sel = Object.keys(C.WOOD_THICK).map(function (k) { return opt(k, C.WOOD_THICK[k].label, val); }).join(''); break;
      case 'sheet': sel = Object.keys(C.SHEETS).map(function (k) { return opt(k, C.SHEETS[k].label, val); }).join(''); break;
      case 'sheetthick': { var prod = vals.product || 'birch_ply'; sel = Object.keys(C.SHEETS[prod].prices).map(function (k) { return opt(k, C.SHEET_THICK[k].label, val); }).join(''); break; }
      case 'alloy': sel = Object.keys(C.METALS).map(function (k) { return opt(k, C.METALS[k].label, val); }).join(''); break;
      case 'profile': sel = profileOptions(val); break;
      case 'led': sel = Object.keys(C.LED).map(function (k) { return opt(k, C.LED[k].label, val); }).join(''); break;
      case 'channel': sel = Object.keys(C.CHANNELS).map(function (k) { return opt(k, C.CHANNELS[k].label, val); }).join(''); break;
    }
    return '<label class="f"><span>' + esc(p.label) + '</span><select id="' + id + '" data-p="' + p.k + '">' + sel + '</select></label>';
  }
  function profileOptions(cur, shapeFilter) {
    var by = {};
    Object.keys(C.PROFILES).forEach(function (id) { var p = C.PROFILES[id]; if (shapeFilter && p.shape !== shapeFilter) return; (by[p.shape] = by[p.shape] || []).push(p); });
    return Object.keys(by).map(function (sh) { return '<optgroup label="' + esc(C.SHAPES[sh]) + '">' + by[sh].map(function (p) { return opt(p.id, p.label, cur); }).join('') + '</optgroup>'; }).join('');
  }
  function templateForm(id) {
    var t = Tm.BY_ID[id], vals = Object.assign(Tm.defaults(id), (S.ui.tplVals || {})[id] || {});
    var placeAt = S.project.parts.length ? M.overallBox(S.project.parts).max[0] + 12 : 0;
    function body() {
      return '<p class="muted small">All sizes are finished outside dimensions. Fractions, feet-inches (8\' 6-1/2") and mm all work.</p><div class="grid2">' +
        t.params.filter(function (p) { if (!p.when) return true; return Object.keys(p.when).every(function (k) { var w = p.when[k]; return Array.isArray(w) ? w.indexOf(vals[k]) >= 0 : vals[k] === w; }); }).map(function (p) { return paramInput(p, vals[p.k], vals); }).join('') +
        lenField('Place at X (from left)', '__x', placeAt) + '</div>' +
        '<div class="modal-foot"><button class="btn" data-x="back">Back</button><button class="btn primary" data-x="go">Build it</button></div>';
    }
    function mount(b) {
      $$('[data-p]', b).forEach(function (inp) {
        inp.addEventListener('change', function () {
          var p = t.params.filter(function (q) { return q.k === inp.dataset.p; })[0];
          vals[p.k] = p.type === 'int' ? parseInt(inp.value, 10) : p.type === 'num' ? parseFloat(inp.value) : inp.value;
          if (p.type === 'sheet') { var th = Object.keys(C.SHEETS[vals[p.k]].prices); if (th.indexOf(vals.sthick) < 0) vals.sthick = th[th.length - 1]; }
          if (p.type === 'select' || p.type === 'sheet') { $('#modalBody').innerHTML = body(); mount($('#modalBody')); }
        });
      });
      $$('[data-len]', b).forEach(function (inp) { bindLen(inp, function (v) { if (inp.dataset.len === '__x') placeAt = v; else vals[inp.dataset.len] = v; }); });
      $('[data-x=back]', b).onclick = templateModal;
      $('[data-x=go]', b).onclick = function () {
        if ($('.bad', b)) return toast('Fix the highlighted size first');
        try {
          var o = clone(vals); o.origin = [placeAt, 0, 0];
          var r = t.build(o);
          var base = (r.parts[0] && r.parts[0].group || t.label).replace(/ \w{4}$/, ''), used = {};
          S.project.parts.forEach(function (q) { if (q.group) used[q.group] = 1; });
          var n = 1; while (used[base + ' ' + n]) n++;
          var oldG = r.parts[0] && r.parts[0].group, newG = base + ' ' + n;
          r.parts.forEach(function (q) { if (q.group && q.group.indexOf(oldG) === 0) q.group = newG + q.group.slice(oldG.length); if (q.circuit && q.kind === 'led') q.circuit = newG + ' LEDs'; });
          var ov = M.findOverlaps(r.parts);
          S.ui.tplVals = S.ui.tplVals || {}; S.ui.tplVals[id] = vals; Store.set('ui', S.ui);
          closeModal(); addParts(r.parts, r.extras, true);
          S.cam3 = R.fit3D(S.project.parts, S.project.site, CW / Math.max(1, CH)); ['front', 'top', 'side'].forEach(function (v) { S.cams[v] = R.fit2D(v, S.project.parts, CW, CH, S.project.site); }); draw();
          if (r.notes && r.notes.length > 2) {
            S.project.notes = (S.project.notes ? S.project.notes + '\n\n' : '') + newG + ' — build notes:\n• ' + r.notes.join('\n• ');
            markDirty();
            modal(newG + ' — build notes', '<p class="muted small">Saved to the project notes (they print with the shop packet).</p><ul class="notes">' + r.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul><div class="modal-foot"><button class="btn primary" id="nOk">Got it</button></div>', function (b) { $('#nOk', b).onclick = closeModal; });
          } else toast((r.notes && r.notes[0]) || ('Added ' + r.parts.length + ' parts'), 4200);
          if (ov.length) toast('Check: ' + ov.length + ' overlapping parts (' + ov[0][0].name + ' × ' + ov[0][1].name + ')', 5000);
        } catch (e) { console.error(e); toast('Could not build: ' + e.message); }
      };
    }
    modal(t.label, body(), mount);
  }

  // =====================================================================
  // Properties panel
  // =====================================================================
  function renderPanel() {
    if (!S.project) return;
    var ps = selParts(), html;
    if (!ps.length) html = panelSummary();
    else if (ps.length === 1) html = panelPart(ps[0]);
    else html = panelMulti(ps);
    $('#panelBody').innerHTML = html;
    mountPanel(ps);
  }
  function renderPanelSummaryCost() { var el = $('#sumCost'); if (el && S.calc) el.textContent = money(S.calc.totals.total); }
  function panelSummary() {
    var ps = S.project.parts, ob = M.overallBox(ps), site = S.project.site;
    var groups = {}; ps.forEach(function (p) { var g = p.group || '(loose parts)'; (groups[g] = groups[g] || []).push(p); });
    var ov = M.findOverlaps(ps);
    return '<h3>Design</h3>' +
      (ps.length ? '<div class="stat"><span>Overall W × D × H</span><b>' + fmtL(ob.max[0] - ob.min[0]) + ' × ' + fmtL(ob.max[1] - ob.min[1]) + ' × ' + fmtL(ob.max[2] - ob.min[2]) + '</b>' +
        '<span>Parts</span><b>' + ps.length + '</b><span>Estimated total</span><b id="sumCost">' + (S.calc ? money(S.calc.totals.total) : '…') + '</b></div>' : '<p class="muted">Empty design. Start with a template, or add parts one at a time.</p>') +
      (ov.length ? '<div class="alert warn" style="margin-top:10px">' + ov.length + ' part overlap' + (ov.length > 1 ? 's' : '') + ': ' + esc(ov.slice(0, 3).map(function (o) { return o[0].name + ' × ' + o[1].name; }).join('; ')) + '</div>' : '') +
      '<div class="btn-row" style="margin:12px 0"><button class="btn primary" data-act="template">Template</button><button class="btn" data-act="add">Add part</button></div>' +
      '<h3>Room / site</h3>' +
      '<label class="check"><input type="checkbox" data-site="show"' + (site.show ? ' checked' : '') + '> Show wall, floor & ceiling</label>' +
      (site.show ? '<div class="grid3">' + lenField('Wall width', 'site.wallW', site.wallW) + lenField('Ceiling', 'site.ceilingH', site.ceilingH) + lenField('Floor depth', 'site.floorD', site.floorD) + '</div>' +
        '<p class="muted small" style="margin-top:-4px">Wall runs from X = 0. Openings (outlets, windows, switches):</p>' +
        (site.openings || []).map(function (o, i) { return '<div class="grid3" style="align-items:end"><label class="f"><span>Name</span><input data-open="' + i + '.name" value="' + esc(o.name) + '"></label>' + lenField('X', 'open.' + i + '.x', o.x) + lenField('Z (bottom)', 'open.' + i + '.z', o.z) + lenField('W', 'open.' + i + '.w', o.w) + lenField('H', 'open.' + i + '.h', o.h) + '<button class="btn sm danger" data-open-del="' + i + '" style="margin-bottom:10px">Remove</button></div>'; }).join('') +
        '<button class="btn sm" data-act="addOpening">+ Opening</button>' : '') +
      (ps.length ? '<h3>Parts</h3><ul class="partlist">' + Object.keys(groups).map(function (g) {
        return '<li class="grp" data-selgroup="' + esc(g) + '">' + esc(g) + ' <span class="dim">' + groups[g].length + '</span></li>' + groups[g].map(function (p) {
          return '<li data-sel="' + p.id + '"><span class="swatch" style="background:' + M.partColor(p) + '"></span>' + esc(p.name) + '<span class="dim">' + fmtL(p.L) + '</span></li>';
        }).join('');
      }).join('') + '</ul>' : '');
  }

  function rotSeg(p) {
    var ax = p.rot[0];
    return '<div class="f"><span class="small muted" style="display:block;font-weight:600;text-transform:uppercase;font-size:12px;margin-bottom:4px">Orientation (length runs…)</span><div class="seg">' +
      [['X', 'Left–right'], ['Y', 'Front–back'], ['Z', 'Vertical']].map(function (a) { return '<button data-rot="' + a[0] + '" class="' + (ax === a[0] ? 'on' : '') + '">' + a[1] + '</button>'; }).join('') +
      '<button data-act="turn" title="Turn 90° about its length">Turn ⟳</button></div></div>';
  }
  function materialFields(p) {
    var m = p.mat, h = '';
    if (m.family === 'wood') {
      var nw = C.woodNominalWidthFor(m.width), std = nw && Math.abs(C.WOOD_WIDTH[nw] - m.width) < 1e-6;
      var sp = C.WOOD[m.species];
      h += '<label class="f"><span>Species</span><select data-mat="species">' + Object.keys(C.WOOD).map(function (k) { return opt(k, C.WOOD[k].label + ' — $' + S.prices.wood[k] + '/BF', m.species); }).join('') + '</select></label>';
      h += '<div class="grid2"><label class="f"><span>Thickness</span><select data-mat="thick">' + Object.keys(C.WOOD_THICK).map(function (k) { return opt(k, C.WOOD_THICK[k].label + (sp.thick.indexOf(k) < 0 ? ' (special order)' : ''), m.thick); }).join('') + '</select></label>';
      h += '<label class="f"><span>Board width</span><select data-mat="widthsel">' + Object.keys(C.WOOD_WIDTH).map(function (k) { return opt(C.WOOD_WIDTH[k], m.thick.replace('x', '') + 'x' + k + ' (' + U.fmt(C.WOOD_WIDTH[k], { style: 'in' }) + ')', std ? m.width : null); }).join('') + opt('custom', 'Custom rip width…', std ? null : 'custom') + '</select></label></div>';
      if (!std) h += lenField('Rip width', 'mat.width', m.width);
      if (!nw) h += '<div class="alert bad">Wider than 11-1/4" — use a panel or split into boards.</div>';
    } else if (m.family === 'metal') {
      var pr = C.PROFILES[m.profile] || {}, common = (C.METALS[m.alloy].common || []).indexOf(pr.shape) >= 0;
      h += '<label class="f"><span>Metal</span><select data-mat="alloy">' + Object.keys(C.METALS).map(function (k) { return opt(k, C.METALS[k].label + ' — $' + S.prices.metal[k] + '/lb', m.alloy); }).join('') + '</select></label>';
      h += '<div class="grid2"><label class="f"><span>Shape</span><select data-mat="shape">' + Object.keys(C.SHAPES).map(function (k) { return opt(k, C.SHAPES[k], pr.shape); }).join('') + '</select></label>';
      h += '<label class="f"><span>Size</span><select data-mat="profile">' + profileOptions(m.profile, pr.shape) + '</select></label></div>';
      h += '<p class="small muted" style="margin:-4px 0 10px">' + C.lbPerFt(m.profile, m.alloy).toFixed(3) + ' lb/ft · ' + (C.lbPerFt(m.profile, m.alloy) * p.L / 12).toFixed(2) + ' lb this part' + (common ? '' : ' · <span class="tag high">uncommon stock — verify</span>') + '</p>';
    } else if (m.family === 'sheet') {
      h += '<div class="grid2"><label class="f"><span>Sheet product</span><select data-mat="product">' + Object.keys(C.SHEETS).map(function (k) { return opt(k, C.SHEETS[k].label, m.product); }).join('') + '</select></label>';
      h += '<label class="f"><span>Thickness</span><select data-mat="thick">' + Object.keys(C.SHEETS[m.product].prices).map(function (k) { return opt(k, C.SHEET_THICK[k].label + ' (' + C.sheetActualThick(m.product, k).toFixed(3) + '")', m.thick); }).join('') + '</select></label></div>';
      if (C.SHEETS[m.product].grain) h += '<label class="check"><input type="checkbox" data-grain' + (p.grainLock !== false ? ' checked' : '') + '> Grain runs along the length (no rotating on the sheet)</label>';
    } else if (m.family === 'sm') {
      var gauges = C.SM_THICK[m.alloy] || C.SM_THICK.steel, form = p.form && p.form.legs ? (p.form.legs.length === 2 ? 'L' : 'U') : 'flat';
      h += '<div class="grid2"><label class="f"><span>Metal</span><select data-mat="alloy">' + Object.keys(C.METALS).map(function (k) { return opt(k, C.METALS[k].label, m.alloy); }).join('') + '</select></label>';
      h += '<label class="f"><span>Gauge / thickness</span><select data-mat="gauge">' + Object.keys(gauges).map(function (k) { return opt(k, k + ' (' + gauges[k] + '")', m.gauge); }).join('') + '</select></label></div>';
      h += '<label class="f"><span>Form</span><select data-form>' + opt('flat', 'Flat', form) + opt('L', 'Brake-formed L (angle)', form) + opt('U', 'Brake-formed U (channel)', form) + '</select></label>';
      if (form !== 'flat') {
        var legs = p.form.legs, t = M.smThick(m.alloy, m.gauge);
        h += '<div class="grid3">' + legs.map(function (v, i) { return lenField((form === 'L' ? ['Base leg', 'Flange'] : ['Flange', 'Base', 'Flange'])[i] + ' (outside)', 'leg.' + i, v); }).join('') + '</div>';
        h += '<div class="grid2">' + lenField('Inside bend radius', 'form.r', p.form.r == null ? t : p.form.r) + '<label class="f"><span>K-factor</span><input type="number" step="0.01" min="0.2" max="0.5" data-kf value="' + (p.form.k == null ? 0.44 : p.form.k) + '"></label></div>';
        h += '<p class="small muted" style="margin:-4px 0 10px">Flat blank width: <b class="num">' + fmtL(M.flatWidth(legs, t, p.form.r == null ? t : p.form.r, p.form.k == null ? 0.44 : p.form.k)) + '</b> · bend deduction ' + M.bendDeduction(t, p.form.r == null ? t : p.form.r, p.form.k == null ? 0.44 : p.form.k).toFixed(4) + '" per 90°</p>';
      }
    } else if (m.family === 'led') {
      var lp = C.LED[m.product];
      h += '<label class="f"><span>LED strip</span><select data-mat="product">' + Object.keys(C.LED).map(function (k) { return opt(k, C.LED[k].label, m.product); }).join('') + '</select></label>';
      h += '<div class="grid2"><label class="f"><span>Channel</span><select data-mat="channel">' + Object.keys(C.CHANNELS).map(function (k) { return opt(k, C.CHANNELS[k].label, m.channel || 'none'); }).join('') + '</select></label>';
      h += '<label class="f"><span>Feed wire to driver (ft)</span><input type="number" min="0" step="0.5" data-feed value="' + (p.feedFt || 0) + '"></label></div>';
      h += '<label class="f"><span>Circuit (same name = one wired run)</span><input data-circuit value="' + esc(p.circuit || '') + '" placeholder="e.g. Shelf glow"></label>';
      var lit = Math.floor((p.L + 1e-6) / lp.cutIn) * lp.cutIn;
      h += '<p class="small muted" style="margin:-4px 0 10px">Cut every ' + U.fmt(lp.cutIn, { style: 'in', denom: 32 }) + ' → lit ' + fmtL(lit) + ' · ' + (lit / 12 * lp.wPerFt).toFixed(1) + ' W @ ' + lp.volts + ' V</p>';
    }
    return h;
  }
  function panelPart(p) {
    var b = M.bbox(p), isPanel = p.kind === 'panel', formed = p.form && p.form.legs;
    var h = '<div class="sel-title"><span class="swatch" style="background:' + M.partColor(p) + '"></span><input data-name value="' + esc(p.name) + '" style="font-weight:700"></div>';
    h += '<p class="small muted" style="margin:-4px 0 10px">' + esc(M.materialLabel(p.mat)) + (p.group ? ' · ' + esc(p.group) : '') + '</p>';
    h += materialFields(p);
    h += '<div class="grid2">' + lenField(isPanel ? 'Length' : 'Length', 'L', p.L) + (isPanel && !formed ? lenField('Width', 'W', p.W) : '') + '</div>';
    h += rotSeg(p);
    h += '<div class="grid3">' + lenField('X (left)', 'pos.0', b.min[0]) + lenField('Y (front)', 'pos.1', b.min[1]) + lenField('Z (bottom)', 'pos.2', b.min[2]) + '</div>';
    var tiltDeg = p.tilt || 0, pitch = Math.abs(Math.tan(tiltDeg * Math.PI / 180)) * 12;
    h += '<div class="grid2"><label class="f"><span>Slope front–back (°)</span><input type="number" step="0.5" min="-75" max="75" data-tilt value="' + (Math.round(tiltDeg * 100) / 100) + '"></label><div class="f"><span class="small muted" style="display:block;font-weight:600;text-transform:uppercase;font-size:12px;margin-bottom:4px">Paint</span><div style="display:flex;gap:6px;align-items:center"><input type="color" data-paint value="' + (p.paint || M.partColor(p)) + '" style="width:52px;min-height:40px;padding:2px">' + (p.paint ? '<button class="btn sm" data-act="unpaint">Natural</button>' : '<span class="small muted">natural</span>') + '</div></div></div>';
    if (tiltDeg) h += '<p class="small muted" style="margin:-4px 0 10px">≈ ' + pitch.toFixed(2) + ':12 pitch</p>';
    if (p.taper) h += '<p class="small muted" style="margin:-4px 0 10px">Angle-cut: ' + fmtL(p.taper.a) + ' → ' + fmtL(p.taper.b) + '</p>';
    if (p.roofing) h += '<label class="f"><span>Roofing on this deck</span><select data-roofing>' + opt('shingle', 'Asphalt shingles', p.roofing.type) + opt('metal', 'Corrugated metal', p.roofing.type) + opt('none', 'None (just the deck)') + '</select></label>';
    else if (p.kind === 'panel' && p.mat.family === 'sheet') h += '<label class="check"><input type="checkbox" data-isroof> This panel is a roof deck (add roofing)</label>';
    if (p.kind === 'linear') h += '<label class="f"><span>Ends</span><select data-ends>' + opt('', 'Square cut', p.ends || '') + opt('miter1', '45° one end', p.ends) + opt('miter2', '45° both ends (length = long point)', p.ends) + '</select></label>';
    h += '<label class="f"><span>Note (prints on cut list)</span><input data-note value="' + esc(p.note || '') + '"></label>';
    h += '<div class="btn-row"><button class="btn" data-act="dup">Duplicate</button><button class="btn" data-act="array">Array…</button><button class="btn" data-act="rotz">Rotate 90°</button>' + (p.group ? '<button class="btn" data-act="selgroup">Select group</button>' : '') + '<button class="btn danger" data-act="del">Delete</button></div>';
    return h;
  }
  function panelMulti(ps) {
    var ob = M.overallBox(ps);
    var fams = {}; ps.forEach(function (p) { fams[p.mat.family] = 1; });
    var h = '<h3>' + ps.length + ' parts selected</h3>';
    h += '<div class="stat"><span>W × D × H</span><b>' + fmtL(ob.max[0] - ob.min[0]) + ' × ' + fmtL(ob.max[1] - ob.min[1]) + ' × ' + fmtL(ob.max[2] - ob.min[2]) + '</b></div>';
    h += '<h3>Move selection to</h3><div class="grid3">' + lenField('X (left)', 'gpos.0', ob.min[0]) + lenField('Y (front)', 'gpos.1', ob.min[1]) + lenField('Z (bottom)', 'gpos.2', ob.min[2]) + '</div>';
    h += '<h3>Swap material in selection</h3>';
    if (fams.wood) h += '<label class="f"><span>All wood → </span><select data-gswap="wood"><option value="">choose species…</option>' + Object.keys(C.WOOD).map(function (k) { return opt(k, C.WOOD[k].label); }).join('') + '</select></label>';
    if (fams.sheet) h += '<label class="f"><span>All sheet goods → </span><select data-gswap="sheet"><option value="">choose product…</option>' + Object.keys(C.SHEETS).map(function (k) { return opt(k, C.SHEETS[k].label); }).join('') + '</select></label>';
    if (fams.metal || fams.sm) h += '<label class="f"><span>All metal → </span><select data-gswap="metal"><option value="">choose metal…</option>' + Object.keys(C.METALS).map(function (k) { return opt(k, C.METALS[k].label); }).join('') + '</select></label>';
    h += '<div class="btn-row" style="margin-top:8px"><button class="btn" data-act="dup">Duplicate</button><button class="btn" data-act="array">Array…</button><button class="btn" data-act="rotz">Rotate 90°</button><button class="btn" data-act="clearsel">Deselect</button><button class="btn danger" data-act="del">Delete</button></div>';
    h += '<h3>Parts</h3><ul class="partlist">' + ps.map(function (p) { return '<li data-sel="' + p.id + '"><span class="swatch" style="background:' + M.partColor(p) + '"></span>' + esc(p.name) + '<span class="dim">' + fmtL(p.L) + '</span></li>'; }).join('') + '</ul>';
    return h;
  }
  function mountPanel(ps) {
    var body = $('#panelBody'), p = ps.length === 1 ? ps[0] : null;
    function edit(fn, keepPanel) { pushUndo(); fn(); changed({ keepPanel: keepPanel }); }
    $$('[data-len]', body).forEach(function (inp) {
      var k = inp.dataset.len;
      bindLen(inp, function (v) {
        if (k.indexOf('site.') === 0) { edit(function () { S.project.site[k.slice(5)] = Math.max(1, v); }, true); fitAll(); return; }
        if (k.indexOf('open.') === 0) { var a = k.split('.'); edit(function () { S.project.site.openings[+a[1]][a[2]] = v; }, true); return; }
        if (k.indexOf('gpos.') === 0) { var ax = +k.slice(5), ob = M.overallBox(ps), d = v - ob.min[ax]; edit(function () { ps.forEach(function (q) { q.pos[ax] += d; }); }, true); return; }
        if (!p) return;
        if (k === 'L' || k === 'W') { if (v <= 0) return toast('Must be greater than zero'); edit(function () { p[k] = v; }); return; }
        if (k.indexOf('pos.') === 0) { var ax2 = +k.slice(4), bm = M.bbox(p).min[ax2]; edit(function () { p.pos[ax2] += v - bm; }, true); return; }
        if (k === 'mat.width') { if (v <= 0) return; edit(function () { p.mat.width = v; }); return; }
        if (k.indexOf('leg.') === 0) { var i = +k.slice(4); if (v <= 0) return; edit(function () { p.form.legs[i] = v; }); return; }
        if (k === 'form.r') { edit(function () { p.form.r = Math.max(0, v); }); return; }
      });
    });
    $$('[data-act]', body).forEach(function (b) { b.addEventListener('click', function () { act(b.dataset.act); }); });
    $$('[data-sel]', body).forEach(function (li) { li.onclick = function () { S.selected.clear(); S.selected.add(li.dataset.sel); renderPanel(); draw(); }; });
    $$('[data-selgroup]', body).forEach(function (li) { li.onclick = function () { var g = li.dataset.selgroup; S.selected.clear(); S.project.parts.forEach(function (q) { if ((q.group || '(loose parts)') === g) S.selected.add(q.id); }); renderPanel(); draw(); }; });
    var siteShow = $('[data-site=show]', body); if (siteShow) siteShow.onchange = function () { edit(function () { S.project.site.show = siteShow.checked; }); fitAll(); renderToolbar(); draw(); };
    $$('[data-open]', body).forEach(function (inp) { inp.onchange = function () { var a = inp.dataset.open.split('.'); edit(function () { S.project.site.openings[+a[0]][a[1]] = inp.value; }, true); }; });
    $$('[data-open-del]', body).forEach(function (b) { b.onclick = function () { edit(function () { S.project.site.openings.splice(+b.dataset.openDel, 1); }); }; });
    $$('[data-gswap]', body).forEach(function (sel) { sel.onchange = function () { if (!sel.value) return; var r; edit(function () { r = M.swapMaterial(ps, { family: sel.dataset.gswap, from: '*', to: sel.value }); }); toast('Changed ' + r.changed + ' parts' + (r.warnings.length ? ' — ' + r.warnings[0] : ''), 4000); }; });
    if (!p) return;
    var nm = $('[data-name]', body); nm.onchange = function () { edit(function () { p.name = nm.value || 'Part'; }, true); };
    var note = $('[data-note]', body); if (note) note.onchange = function () { edit(function () { p.note = note.value; }, true); };
    var ends = $('[data-ends]', body); if (ends) ends.onchange = function () { edit(function () { p.ends = ends.value; }, true); };
    $$('[data-rot]', body).forEach(function (b) { b.onclick = function () { var a = b.dataset.rot; edit(function () { var rest = 'XYZ'.replace(a, ''); if (p.kind === 'panel' && a === 'Z') rest = p.rot.indexOf('X') > p.rot.indexOf('Y') ? 'YX' : 'XY'; p.rot = a + rest; }); }; });
    $$('[data-mat]', body).forEach(function (sel) {
      sel.onchange = function () {
        var k = sel.dataset.mat, v = sel.value;
        edit(function () {
          if (k === 'widthsel') { if (v !== 'custom') p.mat.width = parseFloat(v); else p.mat.width = Math.max(0.5, p.mat.width - 0.25); }
          else if (k === 'shape') { var first = Object.keys(C.PROFILES).filter(function (id) { return C.PROFILES[id].shape === v; }); var cur = C.PROFILES[p.mat.profile]; var best = first.reduce(function (b, id) { return Math.abs(C.PROFILES[id].d.w - cur.d.w) < Math.abs(C.PROFILES[b].d.w - cur.d.w) ? id : b; }, first[0]); p.mat.profile = best; }
          else if (k === 'product' && p.mat.family === 'sheet') { p.mat.product = v; var th = Object.keys(C.SHEETS[v].prices); if (th.indexOf(p.mat.thick) < 0) p.mat.thick = th[th.length - 1]; }
          else if (k === 'alloy' && p.mat.family === 'sm') { var oldT = M.smThick(p.mat.alloy, p.mat.gauge); p.mat.alloy = v; var tb = C.SM_THICK[v] || C.SM_THICK.steel; if (tb[p.mat.gauge] == null) p.mat.gauge = Object.keys(tb).reduce(function (b, g) { return Math.abs(tb[g] - oldT) < Math.abs(tb[b] - oldT) ? g : b; }, Object.keys(tb)[0]); }
          else p.mat[k] = v;
          S.ui.last = S.ui.last || {}; S.ui.last[p.mat.family] = clone(p.mat); Store.set('ui', S.ui);
        });
      };
    });
    var form = $('[data-form]', body); if (form) form.onchange = function () { edit(function () { var t = M.smThick(p.mat.alloy, p.mat.gauge); if (form.value === 'flat') delete p.form; else if (form.value === 'L') p.form = { legs: [2, 2], r: t, k: 0.44 }; else p.form = { legs: [1, 2, 1], r: t, k: 0.44 }; }); };
    var kf = $('[data-kf]', body); if (kf) kf.onchange = function () { var v = parseFloat(kf.value); if (v > 0 && v < 1) edit(function () { p.form.k = v; }); };
    var grain = $('[data-grain]', body); if (grain) grain.onchange = function () { edit(function () { p.grainLock = grain.checked; }, true); };
    var feed = $('[data-feed]', body); if (feed) feed.onchange = function () { edit(function () { p.feedFt = Math.max(0, parseFloat(feed.value) || 0); }, true); };
    var tiltIn = $('[data-tilt]', body); if (tiltIn) tiltIn.onchange = function () { var v = parseFloat(tiltIn.value); if (!(Math.abs(v) <= 75)) { tiltIn.classList.add('bad'); return; } edit(function () { if (v) p.tilt = v; else delete p.tilt; }); };
    var paintIn = $('[data-paint]', body); if (paintIn) paintIn.onchange = function () { edit(function () { p.paint = paintIn.value; }); };
    var roofSel = $('[data-roofing]', body); if (roofSel) roofSel.onchange = function () { edit(function () { if (roofSel.value === 'none') delete p.roofing; else p.roofing.type = roofSel.value; }); };
    var isRoof = $('[data-isroof]', body); if (isRoof) isRoof.onchange = function () { edit(function () { if (isRoof.checked) p.roofing = { type: 'shingle' }; }); };
    var circ = $('[data-circuit]', body); if (circ) circ.onchange = function () { edit(function () { p.circuit = circ.value.trim() || undefined; }, true); };
  }

  function act(a) {
    switch (a) {
      case 'template': templateModal(); break;
      case 'add': addPartMenu(); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'dup': duplicateSel(); break;
      case 'del': deleteSel(); break;
      case 'array': arrayModal(); break;
      case 'rotz': rotateSelZ(); break;
      case 'fit': fitView(); break;
      case 'room': pushUndo(); S.project.site.show = !S.project.site.show; fitAll(); changed(); renderToolbar(); break;
      case 'clientshot': clientRenderModal(); break;
      case 'turn': { var p = selParts()[0]; if (p) { pushUndo(); p.rot = p.rot[0] + p.rot[2] + p.rot[1]; changed(); } break; }
      case 'selgroup': { var q = selParts()[0]; if (q && q.group) { S.project.parts.forEach(function (x) { if (x.group === q.group) S.selected.add(x.id); }); renderPanel(); draw(); } break; }
      case 'unpaint': { var u = selParts()[0]; if (u) { pushUndo(); delete u.paint; changed(); } break; }
      case 'clearsel': S.selected.clear(); renderPanel(); draw(); break;
      case 'addOpening': pushUndo(); S.project.site.openings.push({ name: 'Outlet', x: 12, z: 12, w: 3, h: 4.5 }); changed(); break;
    }
  }

  // =====================================================================
  // Cut list tab
  // =====================================================================
  var PALETTE = ['#e0592a', '#2f6f8f', '#7a8f2f', '#8f2f6f', '#b7791f', '#2f8f6a', '#5b4bb5', '#8f4a2f', '#3f7fbf', '#a33d5a', '#6b6b2f', '#2f5f4f'];
  function markMap(g) {
    var marks = {}, list = [];
    g.pieces.forEach(function (pc) {
      var key = g.type === 'linear' ? pc.len.toFixed(4) + '|' + (pc.ends || '') + '|' + (pc.note || '') : [Math.max(pc.w, pc.h).toFixed(4), Math.min(pc.w, pc.h).toFixed(4), pc.canRotate ? 1 : 0, pc.note || ''].join('|');
      if (!marks[key]) { marks[key] = { mark: String.fromCharCode(65 + (list.length % 26)) + (list.length >= 26 ? Math.floor(list.length / 26) : ''), pcs: [], color: PALETTE[list.length % PALETTE.length], sample: pc }; list.push(marks[key]); }
      marks[key].pcs.push(pc);
    });
    var byId = {}; list.forEach(function (m) { m.pcs.forEach(function (pc) { byId[pc.id] = m; }); });
    return { list: list, byId: byId };
  }
  function endsLabel(e) { return e === 'miter2' ? '45° both ends' : e === 'miter1' ? '45° one end' : ''; }
  function barSVG(bar, mm, g) {
    var L = bar.stock.len, W = 1000, H = 46, s = W / L, out = '<svg class="diagram" viewBox="0 0 ' + W + ' ' + H + '" role="img"><rect x="0.5" y="6.5" width="' + (W - 1) + '" height="30" fill="none" stroke="currentColor" stroke-opacity=".5"/>';
    if (g.result.trim) { out += '<rect x="0" y="7" width="' + (g.result.trim * s) + '" height="29" fill="currentColor" fill-opacity=".25"/><rect x="' + (W - g.result.trim * s) + '" y="7" width="' + (g.result.trim * s) + '" height="29" fill="currentColor" fill-opacity=".25"/>'; }
    bar.cuts.forEach(function (c) {
      var m = mm.byId[c.piece.id], x = c.offset * s, w = Math.max(1, c.piece.len * s);
      out += '<rect x="' + x.toFixed(2) + '" y="7" width="' + w.toFixed(2) + '" height="29" fill="' + m.color + '" fill-opacity=".85"/>';
      var lbl = m.mark + '  ' + U.fmt(c.piece.len, fmtOpts());
      if (w > lbl.length * 7.2 + 6) out += '<text x="' + (x + w / 2).toFixed(1) + '" y="26" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">' + esc(lbl) + '</text>';
      else if (w > 14) out += '<text x="' + (x + w / 2).toFixed(1) + '" y="26" text-anchor="middle" fill="#fff" font-size="12" font-weight="700">' + m.mark + '</text>';
    });
    if (bar.leftover > 0.01) {
      var lx = (L - g.result.trim - bar.leftover) * s;
      out += '<rect x="' + lx.toFixed(2) + '" y="7" width="' + (bar.leftover * s).toFixed(2) + '" height="29" fill="url(#hatch)" />';
      if (bar.leftover * s > 60) out += '<text x="' + (lx + bar.leftover * s / 2).toFixed(1) + '" y="26" text-anchor="middle" fill="currentColor" font-size="12">' + (bar.offcut ? 'offcut ' : 'waste ') + esc(U.fmt(bar.leftover, fmtOpts())) + '</text>';
    }
    return out + '<defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="currentColor" stroke-opacity=".3" stroke-width="3"/></pattern></defs></svg>';
  }
  function sheetSVG(sh, mm, grain) {
    var W = sh.stock.w, H = sh.stock.h, sc = 600 / W, out = '<svg class="diagram" viewBox="-2 -2 ' + (W * sc + 4) + ' ' + (H * sc + 4) + '" role="img"><rect x="0" y="0" width="' + (W * sc) + '" height="' + (H * sc) + '" fill="url(#hatch2)" stroke="currentColor" stroke-opacity=".5"/>';
    out += '<defs><pattern id="hatch2" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="currentColor" stroke-opacity=".15" stroke-width="3"/></pattern></defs>';
    sh.placed.forEach(function (q) {
      var m = mm.byId[q.piece.id], x = q.x * sc, y = q.y * sc, w = q.w * sc, h = q.h * sc;
      out += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + m.color + '" fill-opacity=".85" stroke="#fff" stroke-width="1"/>';
      var fs = Math.max(9, Math.min(16, Math.min(w, h) / 3));
      if (w > 22 && h > 14) out += '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (y + h / 2 + fs / 3).toFixed(1) + '" text-anchor="middle" fill="#fff" font-size="' + fs.toFixed(0) + '" font-weight="700">' + m.mark + (w > 110 ? ' ' + esc(U.fmt(q.w, fmtOpts()) + '×' + U.fmt(q.h, fmtOpts())) : '') + '</text>';
    });
    if (grain) out += '<text x="6" y="' + (H * sc - 6) + '" fill="currentColor" fill-opacity=".6" font-size="11">grain →</text>';
    return out + '</svg>';
  }
  function cutsHTML(calc, forPrint) {
    if (!calc) return '<p class="muted">Calculating…</p>';
    var h = '';
    if (!calc.groups.length) return '<div class="card"><p class="muted">No parts yet. Add a template or parts on the Design tab.</p></div>';
    calc.groups.forEach(function (g) {
      var mm = markMap(g), res = g.result, isLin = g.type === 'linear';
      var yieldPct = isLin ? (res.stockLen ? (res.usedLen / res.stockLen * 100) : 0) : (res.areaStock ? res.areaUsed / res.areaStock * 100 : 0);
      var count = isLin ? res.bars.length : res.sheets.length;
      var fam = Pr.parseKey(g.key).family, grain = fam === 'sheet' && (C.SHEETS[Pr.parseKey(g.key).a] || {}).grain;
      h += '<div class="card"><div class="card-head"><h3 style="margin:0">' + esc(g.label) + '</h3><span class="small muted">' + count + ' ' + (isLin ? (fam === 'led' ? 'reel' : 'stick') : 'sheet') + (count === 1 ? '' : 's') + ' · ' + yieldPct.toFixed(0) + '% yield · kerf ' + U.fmt(res.kerf, { style: 'in', denom: 64 }) + (g.from === 'supplier' ? ' · <span class="tag sup">supplier stock</span>' : '') + '</span></div>';
      h += '<div class="tablewrap"><table class="t"><thead><tr><th>Mark</th><th class="n">Qty</th><th class="n">' + (isLin ? 'Length' : 'L × W') + '</th><th>Parts</th><th>Notes</th></tr></thead><tbody>';
      mm.list.forEach(function (m) {
        var pc = m.sample, names = {}; m.pcs.forEach(function (x) { names[x.name] = (names[x.name] || 0) + 1; });
        var nl = Object.keys(names).map(function (n) { return esc(n) + (names[n] > 1 ? ' ×' + names[n] : ''); }).join(', ');
        h += '<tr><td><span class="mark" style="background:' + m.color + '">' + m.mark + '</span></td><td class="n">' + m.pcs.length + '</td><td class="n">' + (isLin ? fmtL(pc.len) : fmtL(pc.w) + ' × ' + fmtL(pc.h)) + '</td><td class="small">' + nl + '</td><td class="small">' + esc([endsLabel(pc.ends), pc.note].filter(Boolean).join('; ')) + '</td></tr>';
      });
      h += '</tbody></table></div>';
      if (isLin) res.bars.forEach(function (b, i) {
        h += '<div class="bar-row"><div class="meta"><span>#' + (i + 1) + ' · ' + esc(b.stock.label) + ' · ' + esc(b.stock.source) + ' · ' + money(b.stock.price) + '</span><span>' + b.cuts.length + ' cut' + (b.cuts.length > 1 ? 's' : '') + '</span></div>' + barSVG(b, mm, g) + '</div>';
      });
      else h += '<div class="sheets" style="margin-top:12px">' + res.sheets.map(function (sh, i) { return '<div><div class="bar-row"><div class="meta"><span>Sheet ' + (i + 1) + ' · ' + esc(sh.stock.label) + ' · ' + esc(sh.stock.source) + '</span><span>' + (sh.usedArea / (sh.stock.w * sh.stock.h) * 100).toFixed(0) + '% used</span></div>' + sheetSVG(sh, mm, grain) + '</div></div>'; }).join('') + '</div>';
      if (res.unplaced.length) h += '<div class="alert bad">Won\'t fit any stock: ' + res.unplaced.map(function (u) { return esc(u.name); }).join(', ') + '</div>';
      h += '</div>';
    });
    return h;
  }
  function renderCuts() {
    var c = S.calc, s = settings();
    var h = '<div class="page-inner"><div class="pagehead"><h2>Cut list</h2><div class="btn-row noprint"><button class="btn" data-x="csv">CSV</button><button class="btn" data-x="print">Print / PDF</button></div></div>';
    h += '<p class="small muted noprint">Cuts are optimized for lowest material cost across available stock lengths, with ' + U.fmt(s.kerfWood, { style: 'in', denom: 64 }) + ' wood / ' + U.fmt(s.kerfMetal, { style: 'in', denom: 64 }) + ' metal kerf and end trim (change in Settings). Cut the longest marks first.</p>';
    if (c && c.errors.length) h += '<div class="alert bad"><b>Needs attention</b><ul>' + c.errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';
    h += cutsHTML(c) + '</div>';
    var v = $('#view-cuts'); v.innerHTML = h;
    $('[data-x=csv]', v).onclick = exportCutCSV; $('[data-x=print]', v).onclick = printPacket;
  }

  // =====================================================================
  // Buy list tab
  // =====================================================================
  function buyRows(c) {
    var rows = [];
    c.groups.forEach(function (g) { g.buy.forEach(function (l) { rows.push({ cat: g.category, desc: l.desc, qty: l.qty, unit: l.unit, total: l.total, source: l.source }); }); });
    c.lighting.buy.forEach(function (l) { rows.push({ cat: 'lighting', desc: l.desc, qty: l.qty, unit: l.unit, total: l.total, source: l.source, perFt: l.perFt }); });
    (c.roofing ? c.roofing.buy : []).forEach(function (l) { rows.push({ cat: 'roofing', desc: l.desc + (l.note ? ' (' + l.note + ')' : ''), qty: l.qty, unit: l.unit, total: l.total, source: l.source }); });
    if (c.finish) c.finish.lines.forEach(function (l) { rows.push({ cat: 'finish', desc: l.desc + ' (' + c.finish.sqft + ' sq ft × ' + c.finish.coats + ' coats)', qty: l.qty, unit: l.unit, total: l.total, source: 'Market est.', unitLbl: l.unitLbl }); });
    return rows;
  }
  function renderBuy() {
    var c = S.calc, s = settings(), v = $('#view-buy');
    if (!c) { v.innerHTML = '<p class="muted">Calculating…</p>'; return; }
    var t = c.totals;
    var h = '<div class="page-inner"><div class="pagehead"><h2>Buy list</h2><div class="btn-row noprint"><button class="btn" data-x="copy">Copy as text</button><button class="btn" data-x="csv">CSV</button><button class="btn" data-x="print">Print / PDF</button></div></div>';
    if (c.errors.length) h += '<div class="alert bad"><b>Needs attention</b><ul>' + c.errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';
    if (c.warnings.length) h += '<div class="alert warn"><ul>' + c.warnings.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';
    h += '<div class="card"><div class="tablewrap"><table class="t buy"><thead><tr><th>Item</th><th class="n">Qty</th><th class="n hide-m">Each</th><th class="n">Total</th><th class="hide-m">Source</th></tr></thead><tbody>';
    buyRows(c).forEach(function (r) {
      var src = r.source === 'Market est.' ? '<span class="tag">market est.</span>' : '<span class="tag sup">' + esc(r.source) + '</span>';
      h += '<tr><td>' + esc(r.desc) + '<span class="m-only small muted">' + money(r.unit) + ' each · ' + src + '</span></td><td class="n">' + r.qty + (r.perFt ? ' ft' : r.unitLbl ? ' ' + r.unitLbl : '') + '</td><td class="n hide-m">' + money(r.unit) + '</td><td class="n">' + money(r.total) + '</td><td class="hide-m">' + src + '</td></tr>';
    });
    h += '</tbody></table></div></div>';
    // extras editor
    h += '<div class="card"><div class="card-head"><h3>Hardware, fittings & other items</h3><div class="btn-row"><button class="btn sm" data-x="addhw">+ Hardware</button><button class="btn sm" data-x="addfit">+ Pipe fitting</button><button class="btn sm" data-x="addcustom">+ Custom</button></div></div>';
    if (!S.project.extras.length) h += '<p class="muted small">None yet. Templates add anchors, screws and fittings automatically.</p>';
    else h += '<div class="tablewrap"><table class="t"><thead><tr><th>Item</th><th class="n" style="width:90px">Qty</th><th class="n" style="width:120px">Each $</th><th class="n">Total</th><th></th></tr></thead><tbody>' + S.project.extras.map(function (e, i) {
      return '<tr><td><input data-ex="' + i + '.name" value="' + esc(e.name) + '"></td><td><input type="number" min="0" step="1" data-ex="' + i + '.qty" value="' + esc(e.qty) + '"></td><td><input type="number" min="0" step="0.01" data-ex="' + i + '.price" value="' + esc(e.price) + '"></td><td class="n">' + money((+e.qty || 0) * (+e.price || 0)) + '</td><td><button class="btn sm icon danger" data-exdel="' + i + '" aria-label="Remove">✕</button></td></tr>';
    }).join('') + '</tbody></table></div>';
    h += '</div>';
    // totals + quick toggles
    var reg = C.REGIONS[s.region];
    h += '<div class="card"><div class="grid2" style="align-items:start"><div>' +
      '<label class="check"><input type="checkbox" data-s="useLocation"' + (s.useLocation ? ' checked' : '') + '> Location pricing</label>' +
      (s.useLocation ? '<label class="f"><span>Region</span><select data-s="region">' + Object.keys(C.REGIONS).map(function (k) { return opt(k, C.REGIONS[k].label, s.region); }).join('') + '</select></label>' : '') +
      '<label class="check"><input type="checkbox" data-s="useTax"' + (s.useTax ? ' checked' : '') + '> Sales tax</label>' +
      (s.useTax ? '<label class="f"><span>Tax rate %' + (s.useLocation && reg ? ' (' + esc(reg.label) + ' default ' + reg.tax + '%)' : '') + '</span><input type="number" step="0.01" min="0" data-s="taxRate" value="' + s.taxRate + '"></label>' : '') +
      '<div class="grid2"><label class="f"><span>Contingency %</span><input type="number" step="1" min="0" data-s="contingency" value="' + s.contingency + '"></label><label class="f"><span>Markup %</span><input type="number" step="1" min="0" data-s="markup" value="' + s.markup + '"></label>' +
      '<label class="f"><span>Labor hours</span><input type="number" step="0.5" min="0" data-s="laborHours" value="' + s.laborHours + '"></label><label class="f"><span>Labor $/hr</span><input type="number" step="1" min="0" data-s="laborRate" value="' + s.laborRate + '"></label></div>' +
      '</div><div class="totals">' +
      row('Lumber, sheet & metal stock', t.materials) + (t.lighting ? row('Lighting (drivers, wire)', t.lighting) : '') + (t.roofing ? row('Roofing', t.roofing) : '') + (t.finish ? row('Finish', t.finish) : '') + (t.extras ? row('Hardware & other', t.extras) : '') +
      row('Subtotal', t.subtotal) + (t.contingency ? row('Contingency ' + s.contingency + '%', t.contingency) : '') + (s.useTax ? row('Sales tax ' + t.taxRate + '%', t.tax) : '') + (t.delivery ? row('Supplier delivery', t.delivery) : '') +
      row('Materials total', t.materialTotal) + (t.labor ? row('Labor ' + s.laborHours + ' h × ' + money(s.laborRate), t.labor) : '') + (t.markup ? row('Markup ' + s.markup + '%', t.markup) : '') +
      '<div class="row grand"><span>' + (t.labor || t.markup ? 'Quote total' : 'Total') + '</span><b>' + money(t.total) + '</b></div></div></div>' +
      '<p class="small muted">Market prices are ' + esc(C.PRICE_DATE) + ' estimates for small-quantity retail in Maricopa County' + (s.useLocation && s.region.indexOf('az-') !== 0 ? ', scaled for ' + esc(reg ? reg.label : '') : '') + '. Add your suppliers to replace them with real quotes. Tax rates: verify with your state/city.</p></div>';
    h += '</div>';
    v.innerHTML = h;
    function row(l, val) { return '<div class="row"><span>' + esc(l) + '</span><b>' + money(val) + '</b></div>'; }
    mountSettingsInputs(v);
    $('[data-x=csv]', v).onclick = exportBuyCSV; $('[data-x=print]', v).onclick = printPacket;
    $('[data-x=copy]', v).onclick = function () { copyText(buyText()); };
    $$('[data-ex]', v).forEach(function (inp) { inp.onchange = function () { var a = inp.dataset.ex.split('.'); pushUndo(); S.project.extras[+a[0]][a[1]] = a[1] === 'name' ? inp.value : Math.max(0, parseFloat(inp.value) || 0); markDirty(); }; });
    $$('[data-exdel]', v).forEach(function (b) { b.onclick = function () { pushUndo(); S.project.extras.splice(+b.dataset.exdel, 1); markDirty(); renderBuy(); }; });
    $('[data-x=addcustom]', v).onclick = function () { pushUndo(); S.project.extras.push({ name: 'Item', qty: 1, price: 0, kind: 'custom' }); markDirty(); renderBuy(); };
    $('[data-x=addhw]', v).onclick = function () {
      modal('Add hardware', '<div class="menu">' + Object.keys(C.HARDWARE).map(function (k) { return '<button class="btn" data-hw="' + k + '">' + esc(C.HARDWARE[k].label) + '<small>' + money(S.prices.hardware[k]) + '</small></button>'; }).join('') + '</div>', function (b) {
        $$('[data-hw]', b).forEach(function (x) { x.onclick = function () { var k = x.dataset.hw; pushUndo(); S.project.extras.push({ name: C.HARDWARE[k].label, qty: 1, price: S.prices.hardware[k], ref: k, kind: 'hardware' }); closeModal(); markDirty(); renderBuy(); }; });
      });
    };
    $('[data-x=addfit]', v).onclick = function () {
      modal('Add pipe fitting', '<div class="grid3"><label class="f"><span>Fitting</span><select id="fk">' + Object.keys(C.FITTINGS).map(function (k) { return opt(k, C.FITTINGS[k].label); }).join('') + '</select></label><label class="f"><span>Size (NPS)</span><select id="fn">' + Object.keys(C.PIPE40).map(function (k) { return opt(k, k + '"', '3/4'); }).join('') + '</select></label><label class="f"><span>Qty</span><input type="number" id="fq" value="4" min="1"></label></div><div class="modal-foot"><button class="btn primary" id="fok">Add</button></div>', function (b) {
        $('#fok', b).onclick = function () { var k = $('#fk').value, n = $('#fn').value; pushUndo(); S.project.extras.push({ name: C.FITTINGS[k].label + ' ' + n + '"', qty: Math.max(1, parseInt($('#fq').value, 10) || 1), price: S.prices.fitting[k][n], ref: k, nps: n, kind: 'fitting' }); closeModal(); markDirty(); renderBuy(); };
      });
    };
  }
  function buyText() {
    var c = S.calc; if (!c) return '';
    var lines = [S.project.name + ' — materials'];
    buyRows(c).forEach(function (r) { lines.push(r.qty + (r.perFt ? ' ft' : '') + ' × ' + r.desc); });
    S.project.extras.forEach(function (e) { lines.push(e.qty + ' × ' + e.name); });
    return lines.join('\n');
  }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast('Copied — paste into a text or email to your supplier'); }, function () { fallback(); });
    else fallback();
    function fallback() { modal('Copy', '<textarea style="width:100%;min-height:240px">' + esc(t) + '</textarea>'); }
  }

  // =====================================================================
  // Lighting tab
  // =====================================================================
  function renderLight() {
    var c = S.calc, v = $('#view-light');
    if (!c) { v.innerHTML = '<p class="muted">Calculating…</p>'; return; }
    var L = c.lighting;
    var h = '<div class="page-inner"><div class="pagehead"><h2>Lighting</h2><button class="btn" data-x="addled">+ LED strip</button></div>';
    if (!L.runs.length) { h += '<div class="card"><p>No LED strips in this design.</p><p class="muted small">Add an LED strip part, or use the "LED halo frame" template. Strips are cut to the manufacturer\'s cut marks, grouped into circuits, sized for drivers at 80% load (Class 2 where possible) and checked for voltage drop.</p></div></div>'; v.innerHTML = h; $('[data-x=addled]', v).onclick = function () { go('design'); addPart('led'); }; return; }
    if (L.warnings.length) h += '<div class="alert warn"><ul>' + L.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul></div>';
    var T = L.totals;
    h += '<div class="card"><div class="stat"><span>Connected LED load</span><b>' + T.watts + ' W</b><span>Driver input (≈88% eff.)</span><b>' + T.inputWatts + ' W · ' + T.inputAmps + ' A @ 120 V</b><span>Share of a 15 A circuit (80% continuous = 12 A)</span><b>' + T.circuitPct + '%</b></div>' +
      '<div class="cmp-bar" style="margin-top:8px"><i style="width:' + Math.min(100, T.circuitPct) + '%;background:' + (T.circuitPct > 100 ? 'var(--bad)' : T.circuitPct > 80 ? 'var(--warn)' : 'var(--good)') + '"></i></div></div>';
    h += '<div class="card"><h3 style="margin-top:0">Runs (circuits)</h3><div class="tablewrap"><table class="t"><thead><tr><th>Run</th><th>Strip</th><th class="n">Lit length</th><th class="n">Watts</th><th class="n">Amps</th><th class="n">Feed (ft)</th><th class="n">Wire</th><th class="n">Drop</th></tr></thead><tbody>' +
      L.runs.map(function (r) {
        return '<tr><td>' + esc(r.name) + (r.segments > 1 ? ' <span class="muted small">(' + r.segments + ' segments)</span>' : '') + (r.inject ? ' <span class="tag high">inject power</span>' : '') + '</td><td class="small">' + esc(C.LED[r.product].label) + '</td><td class="n">' + fmtL(r.litIn) + '</td><td class="n">' + r.watts + '</td><td class="n">' + r.amps + '</td><td class="n"><input type="number" min="0" step="0.5" style="width:80px" data-feedrun="' + esc(r.id) + '" value="' + r.feedFt + '"></td><td class="n">' + r.awg + ' AWG</td><td class="n"><span class="tag ' + (r.dropPct > 3 ? 'high' : 'good') + '">' + r.dropPct + '%</span></td></tr>';
      }).join('') + '</tbody></table></div></div>';
    h += '<div class="card"><h3 style="margin-top:0">Driver plan</h3><div class="tablewrap"><table class="t"><thead><tr><th>Driver</th><th class="n">Load</th><th class="n">Loaded</th><th>Runs</th></tr></thead><tbody>' +
      L.drivers.map(function (d) { return '<tr><td>' + d.volts + ' V ' + d.rating + ' W ' + (d.class2 ? '<span class="tag good">Class 2</span>' : '<span class="tag high">not Class 2</span>') + '</td><td class="n">' + d.watts + ' W</td><td class="n">' + d.loadPct + '%</td><td class="small">' + d.runs.map(esc).join(', ') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<p class="small muted">Drivers are sized so the load is no more than 80% of rating. Wire gauge is the lightest that keeps the feed under 3% voltage drop (copper, 2-conductor). Mains work (120 V to drivers, boxes and switching) must follow NEC and local code — use a licensed electrician where required.</p></div></div>';
    v.innerHTML = h;
    $('[data-x=addled]', v).onclick = function () { go('design'); addPart('led'); };
    $$('[data-feedrun]', v).forEach(function (inp) {
      inp.onchange = function () {
        var id = inp.dataset.feedrun, val = Math.max(0, parseFloat(inp.value) || 0); pushUndo();
        S.project.parts.forEach(function (p) { if (p.kind !== 'led') return; var ck = p.circuit ? 'c:' + p.circuit + '|' + p.mat.product : 'p:' + p.id; if (ck === id) p.feedFt = val; });
        markDirty();
      };
    });
  }

  // =====================================================================
  // Compare tab
  // =====================================================================
  function renderCompare() {
    var v = $('#view-compare'), ps = S.project.parts;
    if (!ps.length) { v.innerHTML = '<div class="page-inner"><h2>Compare</h2><div class="card muted">Add parts to compare materials and regions.</div></div>'; return; }
    var cur = S.calc ? S.calc.totals.total : 0;
    var classes = [];
    var woods = {}, sheets = {}, metals = {};
    ps.forEach(function (p) { if (p.mat.family === 'wood') woods[p.mat.species] = 1; if (p.mat.family === 'sheet') sheets[p.mat.product] = 1; if (p.mat.family === 'metal' || p.mat.family === 'sm') metals[p.mat.alloy] = 1; });
    Object.keys(woods).forEach(function (k) { classes.push({ fam: 'wood', from: k, label: 'Wood: ' + C.WOOD[k].label }); });
    Object.keys(sheets).forEach(function (k) { classes.push({ fam: 'sheet', from: k, label: 'Sheet: ' + C.SHEETS[k].label }); });
    Object.keys(metals).forEach(function (k) { classes.push({ fam: 'metal', from: k, label: 'Metal: ' + C.METALS[k].label }); });
    var h = '<div class="page-inner"><h2>Compare</h2><p class="small muted">What the whole build costs if you swap one material — cut lists and stock are re-optimized for each option. Tap “Use” to apply.</p>';
    v.innerHTML = h + '<p class="muted">Crunching options…</p></div>';
    setTimeout(function () {
      classes.forEach(function (cl) {
        var rows = Pr.compareSwaps(S.project, ctx(), cl.fam, cl.from), max = Math.max.apply(null, rows.map(function (r) { return r.total; })) || 1;
        h += '<div class="card"><h3 style="margin-top:0">' + esc(cl.label) + '</h3>' + rows.map(function (r) {
          var isCur = r.to === cl.from, d = r.total - cur;
          return '<div class="cmp-row' + (isCur ? ' cur' : '') + '"><span>' + esc(r.label) + (r.warnings.length ? ' <span class="tag high" title="' + esc(r.warnings.join('\n')) + '">check stock</span>' : '') + '</span><div class="cmp-bar"><i style="width:' + (r.total / max * 100).toFixed(1) + '%"></i></div><b class="num">' + money(r.total) + (isCur ? '' : ' <span class="small ' + (d > 0 ? '' : '') + '" style="color:' + (d > 0 ? 'var(--bad)' : 'var(--good)') + '">' + (d > 0 ? '+' : '') + money(d) + '</span>') + '</b>' + (isCur ? '<span class="tag">current</span>' : '<button class="btn sm" data-use="' + cl.fam + '|' + cl.from + '|' + r.to + '">Use</button>') + '</div>';
        }).join('') + '</div>';
      });
      var reg = Pr.compareRegions(S.project, ctx()), rmax = Math.max.apply(null, reg.map(function (r) { return r.total; })) || 1;
      h += '<div class="card"><h3 style="margin-top:0">Same build in other regions</h3><p class="small muted">Materials + sales tax at market estimates (your supplier prices are local, so they’re left out here). Regional factors are rough indexes vs. Maricopa County — edit in Settings.</p>' + reg.map(function (r) {
        var isCur = settings().useLocation && r.region === settings().region;
        return '<div class="cmp-row' + (isCur ? ' cur' : '') + '"><span>' + esc(r.label) + ' <span class="muted small">' + r.tax + '% tax</span></span><div class="cmp-bar"><i style="width:' + (r.total / rmax * 100).toFixed(1) + '%"></i></div><b class="num">' + money(r.total) + '</b><span class="small muted num">' + money(r.subtotal) + ' pre-tax</span></div>';
      }).join('') + '</div></div>';
      v.innerHTML = h;
      $$('[data-use]', v).forEach(function (b) { b.onclick = function () { var a = b.dataset.use.split('|'); pushUndo(); var r = M.swapMaterial(S.project.parts, { family: a[0], from: a[1], to: a[2] }); markDirty(); toast('Swapped ' + r.changed + ' parts' + (r.warnings.length ? ' — ' + r.warnings[0] : ''), 4000); }; });
    }, 30);
  }

  // =====================================================================
  // Suppliers tab
  // =====================================================================
  function saveSuppliers() { Store.set('suppliers', S.suppliers); scheduleCalc(); }
  function keyBuilder(fam, st) {
    st = st || {};
    var h = '';
    if (fam === 'wood') h += '<label class="f"><span>Species</span><select data-kb="a">' + Object.keys(C.WOOD).map(function (k) { return opt(k, C.WOOD[k].label, st.a); }).join('') + '</select></label><label class="f"><span>Thickness</span><select data-kb="b">' + Object.keys(C.WOOD_THICK).map(function (k) { return opt(k, C.WOOD_THICK[k].label, st.b); }).join('') + '</select></label><label class="f"><span>Nominal width</span><select data-kb="c">' + Object.keys(C.WOOD_WIDTH).map(function (k) { return opt(k, k + '" nominal (' + C.WOOD_WIDTH[k] + '")', st.c || 6); }).join('') + '</select></label>';
    if (fam === 'metal') h += '<label class="f"><span>Metal</span><select data-kb="a">' + Object.keys(C.METALS).map(function (k) { return opt(k, C.METALS[k].label, st.a); }).join('') + '</select></label><label class="f"><span>Profile</span><select data-kb="b">' + profileOptions(st.b || 'SQ1.5x14ga') + '</select></label>';
    if (fam === 'sheet') { var pa = st.a || 'birch_ply'; h += '<label class="f"><span>Product</span><select data-kb="a">' + Object.keys(C.SHEETS).map(function (k) { return opt(k, C.SHEETS[k].label, pa); }).join('') + '</select></label><label class="f"><span>Thickness</span><select data-kb="b">' + Object.keys(C.SHEETS[pa].prices).map(function (k) { return opt(k, C.SHEET_THICK[k].label, st.b); }).join('') + '</select></label>'; }
    if (fam === 'sm') { var al = st.a || 'steel'; h += '<label class="f"><span>Metal</span><select data-kb="a">' + Object.keys(C.METALS).map(function (k) { return opt(k, C.METALS[k].label, al); }).join('') + '</select></label><label class="f"><span>Gauge</span><select data-kb="b">' + Object.keys(C.SM_THICK[al] || C.SM_THICK.steel).map(function (k) { return opt(k, k, st.b); }).join('') + '</select></label>'; }
    if (fam === 'led') h += '<label class="f"><span>Strip</span><select data-kb="a">' + Object.keys(C.LED).map(function (k) { return opt(k, C.LED[k].label, st.a); }).join('') + '</select></label>';
    if (fam === 'chan') h += '<label class="f"><span>Channel</span><select data-kb="a">' + Object.keys(C.CHANNELS).filter(function (k) { return C.CHANNELS[k].price; }).map(function (k) { return opt(k, C.CHANNELS[k].label, st.a); }).join('') + '</select></label>';
    return h;
  }
  function itemSizeLabel(it) { return it.w ? fmtL(it.h) + ' × ' + fmtL(it.w) : fmtL(it.len); }
  function renderSuppliers() {
    var v = $('#view-suppliers'), s = settings();
    var h = '<div class="page-inner"><div class="pagehead"><h2>Suppliers</h2><div class="btn-row"><button class="btn primary" data-x="add">+ Supplier</button><button class="btn" data-x="export">Export</button><label class="btn">Import<input type="file" accept=".json,application/json" data-x="import" hidden></label></div></div>';
    h += '<p class="small muted">Enter what your yards and metal suppliers actually stock and charge. When a supplier carries a material, its stock sizes become the default for cut optimization and pricing (toggle in Settings → Price source). Each price is compared with the market estimate for the same size.</p>';
    h += '<label class="check"><input type="checkbox" data-s="priceSource" ' + (s.priceSource !== 'market' ? 'checked' : '') + '> Use my supplier stock & prices when available</label>';
    if (!S.suppliers.length) h += '<div class="card"><p class="muted">No suppliers yet. Add one, then use “Add this design’s materials” to pre-fill the sizes you need — you just type prices.</p></div>';
    S.suppliers.forEach(function (sp, si) {
      h += '<div class="card"><div class="card-head"><div style="display:flex;gap:8px;align-items:center;flex:1;min-width:220px"><input data-sp="' + si + '.name" value="' + esc(sp.name) + '" style="font-weight:700;max-width:280px"><label class="check small"><input type="checkbox" data-sp="' + si + '.enabled"' + (sp.enabled !== false ? ' checked' : '') + '> active</label></div><div class="btn-row"><button class="btn sm" data-fill="' + si + '">Add this design’s materials</button><button class="btn sm danger" data-spdel="' + si + '">Remove</button></div></div>';
      h += '<div class="grid3"><label class="f"><span>Phone / contact</span><input data-sp="' + si + '.contact" value="' + esc(sp.contact || '') + '"></label><label class="f"><span>Website</span><input data-sp="' + si + '.url" value="' + esc(sp.url || '') + '"></label><label class="f"><span>Delivery fee $</span><input type="number" min="0" step="1" data-sp="' + si + '.delivery" value="' + esc(sp.delivery || 0) + '"></label></div>';
      if ((sp.items || []).length) {
        h += '<div class="tablewrap"><table class="t"><thead><tr><th>Material</th><th class="n">Stock size</th><th class="n" style="width:110px">Price</th><th style="width:90px">Per</th><th class="n">= each</th><th class="n">Market</th><th>Deal</th><th></th></tr></thead><tbody>';
        sp.items.forEach(function (it, ii) {
          var d = Pr.dealRating(it, S.prices, s);
          h += '<tr><td class="small">' + esc(Pr.keyLabel(it.key)) + '</td><td class="n">' + itemSizeLabel(it) + '</td><td><input type="number" min="0" step="0.01" data-it="' + si + '.' + ii + '.price" value="' + esc(it.price || '') + '" placeholder="enter"></td><td><select data-it="' + si + '.' + ii + '.unit">' + [['each', 'piece'], ['ft', 'ft'], ['lb', 'lb'], ['bf', 'BF'], ['sqft', 'sq ft']].map(function (u) { return opt(u[0], u[1], it.unit || 'each'); }).join('') + '</select></td><td class="n">' + (isFinite(d.supplier) && d.supplier > 0 ? money(d.supplier) : '—') + '</td><td class="n">' + money(d.market) + '</td><td>' + (it.price > 0 && d.rating !== 'n/a' ? '<span class="tag ' + d.rating + '">' + (d.rating === 'good' ? 'good deal' : d.rating === 'high' ? 'high' : 'fair') + ' ' + (d.diffPct > 0 ? '+' : '') + d.diffPct + '%</span>' : '') + '</td><td><button class="btn sm icon danger" data-itdel="' + si + '.' + ii + '" aria-label="Remove">✕</button></td></tr>';
        });
        h += '</tbody></table></div>';
      }
      h += '<details style="margin-top:10px"><summary class="btn sm" style="display:inline-flex">+ Add stock item</summary><div class="card" style="margin-top:8px" data-newitem="' + si + '"><label class="f"><span>Type</span><select data-nf>' + [['wood', 'Lumber'], ['sheet', 'Plywood / sheet'], ['metal', 'Metal tube/bar/pipe'], ['sm', 'Sheet metal'], ['led', 'LED strip'], ['chan', 'LED channel']].map(function (o) { return opt(o[0], o[1], 'metal'); }).join('') + '</select></label><div class="grid3" data-kbwrap>' + keyBuilder('metal') + '</div><div class="grid3" data-sizewrap></div><div class="grid3"><label class="f"><span>Price $</span><input type="number" step="0.01" min="0" data-np></label><label class="f"><span>Per</span><select data-nu>' + [['each', 'piece'], ['ft', 'ft'], ['lb', 'lb'], ['bf', 'BF'], ['sqft', 'sq ft']].map(function (u) { return opt(u[0], u[1], 'each'); }).join('') + '</select></label><div class="f" style="display:flex;align-items:end"><button class="btn primary" data-additem>Add item</button></div></div></div></details>';
      h += '</div>';
    });
    h += '</div>';
    v.innerHTML = h;
    mountSettingsInputs(v);
    var ps = $('[data-s=priceSource]', v); if (ps) ps.onchange = function () { settings().priceSource = ps.checked ? 'suppliers' : 'market'; markDirty(); };
    $('[data-x=add]', v).onclick = function () { S.suppliers.push({ id: M.uid('sup'), name: 'New supplier', enabled: true, delivery: 0, items: [] }); saveSuppliers(); renderSuppliers(); };
    $('[data-x=export]', v).onclick = function () { download('fabcalc-suppliers.json', JSON.stringify(S.suppliers, null, 1), 'application/json'); };
    $('[data-x=import]', v).onchange = function (e) { readFile(e.target.files[0], function (txt) { try { var a = JSON.parse(txt); if (!Array.isArray(a)) throw new Error('not a supplier list'); a.forEach(function (x) { x.id = x.id || M.uid('sup'); x.items = x.items || []; }); S.suppliers = S.suppliers.concat(a); saveSuppliers(); renderSuppliers(); toast('Imported ' + a.length + ' suppliers'); } catch (err) { toast('Import failed: ' + err.message); } }); };
    $$('[data-sp]', v).forEach(function (inp) { inp.onchange = function () { var a = inp.dataset.sp.split('.'), sp = S.suppliers[+a[0]]; sp[a[1]] = inp.type === 'checkbox' ? inp.checked : a[1] === 'delivery' ? Math.max(0, parseFloat(inp.value) || 0) : inp.value; saveSuppliers(); }; });
    $$('[data-spdel]', v).forEach(function (b) { b.onclick = function () { if (!confirm('Remove this supplier and its prices?')) return; S.suppliers.splice(+b.dataset.spdel, 1); saveSuppliers(); renderSuppliers(); }; });
    $$('[data-it]', v).forEach(function (inp) { inp.onchange = function () { var a = inp.dataset.it.split('.'), it = S.suppliers[+a[0]].items[+a[1]]; it[a[2]] = a[2] === 'price' ? Math.max(0, parseFloat(inp.value) || 0) : inp.value; saveSuppliers(); renderSuppliers(); }; });
    $$('[data-itdel]', v).forEach(function (b) { b.onclick = function () { var a = b.dataset.itdel.split('.'); S.suppliers[+a[0]].items.splice(+a[1], 1); saveSuppliers(); renderSuppliers(); }; });
    $$('[data-fill]', v).forEach(function (b) {
      b.onclick = function () {
        var sp = S.suppliers[+b.dataset.fill], have = {}; sp.items.forEach(function (it) { have[it.key + '|' + (it.len || it.w + 'x' + it.h)] = 1; });
        var n = 0;
        (S.calc ? S.calc.groups : []).forEach(function (g) {
          Pr.marketOptions(g.key, S.prices, settings()).forEach(function (o) {
            var id = g.key + '|' + (o.len || o.w + 'x' + o.h); if (have[id]) return;
            sp.items.push(o.len ? { key: g.key, len: o.len, unit: 'each', price: 0 } : { key: g.key, w: o.w, h: o.h, unit: 'each', price: 0 }); n++;
          });
        });
        saveSuppliers(); renderSuppliers(); toast(n ? 'Added ' + n + ' sizes — type in this supplier’s prices' : 'Nothing new to add');
      };
    });
    $$('[data-newitem]', v).forEach(function (box) {
      var si = +box.dataset.newitem, famSel = $('[data-nf]', box);
      function sizeFields() {
        var f = famSel.value, sw = $('[data-sizewrap]', box);
        if (f === 'sheet' || f === 'sm') sw.innerHTML = lenField('Sheet length', 'nw', 96) + lenField('Sheet width', 'nh', 48);
        else sw.innerHTML = lenField('Stock length', 'nl', f === 'metal' ? 240 : f === 'wood' ? 96 : f === 'led' ? 196.8 : 78.74);
        $$('[data-len]', sw).forEach(function (i) { bindLen(i, function () { }); });
      }
      function kbBind() {
        var w = $('[data-kbwrap]', box);
        $$('[data-kb=a]', w).forEach(function (a) { a.onchange = function () { if (famSel.value === 'sheet' || famSel.value === 'sm') { w.innerHTML = keyBuilder(famSel.value, { a: a.value }); kbBind(); } }; });
      }
      famSel.onchange = function () { $('[data-kbwrap]', box).innerHTML = keyBuilder(famSel.value); kbBind(); sizeFields(); };
      kbBind(); sizeFields();
      $('[data-additem]', box).onclick = function () {
        var f = famSel.value, parts = [f]; ['a', 'b', 'c'].forEach(function (k) { var e = $('[data-kb=' + k + ']', box); if (e) parts.push(e.value); });
        var key = parts.join('|'), it = { key: key, unit: $('[data-nu]', box).value, price: Math.max(0, parseFloat($('[data-np]', box).value) || 0) };
        if (f === 'sheet' || f === 'sm') { it.w = parseL($('[data-len=nw]', box).value); it.h = parseL($('[data-len=nh]', box).value); if (!(it.w > 0 && it.h > 0)) return toast('Enter the sheet size'); if (it.h > it.w) { var t = it.w; it.w = it.h; it.h = t; } }
        else { it.len = parseL($('[data-len=nl]', box).value); if (!(it.len > 0)) return toast('Enter the stock length'); }
        S.suppliers[si].items.push(it); saveSuppliers(); renderSuppliers(); toast('Added');
      };
    });
  }

  // =====================================================================
  // Prices tab
  // =====================================================================
  function savePrices() { Store.set('prices', S.prices); scheduleCalc(); }
  function renderPrices() {
    var v = $('#view-prices'), P = S.prices;
    function inp(path, val, step) { return '<input type="number" min="0" step="' + (step || 0.01) + '" data-pr="' + path + '" value="' + val + '" style="max-width:120px">'; }
    var h = '<div class="page-inner"><div class="pagehead"><h2>Market prices</h2><div class="btn-row"><button class="btn" data-x="reset">Reset to defaults</button><button class="btn" data-x="exp">Export</button><label class="btn">Import<input type="file" accept=".json" data-x="imp" hidden></label></div></div>';
    h += '<p class="small muted">Baseline small-quantity retail estimates for Maricopa County, AZ (' + esc(C.PRICE_DATE) + '). Edit any number to match what you see locally — every estimate, cut plan and comparison updates. Region factors (Settings) scale these for other areas. Reference: US hot-rolled steel was about $1,300–1,400/short ton and COMEX copper about $5.70–6.30/lb in November 2026; retail stock runs well above mill/commodity prices.</p>';
    h += '<div class="card"><h3 style="margin-top:0">Lumber — $ per board foot</h3><div class="tablewrap"><table class="t"><tbody>' + Object.keys(C.WOOD).map(function (k) { return '<tr><td>' + esc(C.WOOD[k].label) + '</td><td class="n">' + inp('wood.' + k, P.wood[k]) + '</td><td class="small muted">1x6×8\' ≈ ' + money(C.boardFeet('1x', 6, 96) * P.wood[k]) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
    h += '<div class="card"><h3 style="margin-top:0">Sheet goods — $ per full sheet</h3><div class="tablewrap"><table class="t"><thead><tr><th>Product</th>' + Object.keys(C.SHEET_THICK).map(function (t) { return '<th class="n">' + esc(C.SHEET_THICK[t].label) + '</th>'; }).join('') + '</tr></thead><tbody>' + Object.keys(C.SHEETS).map(function (k) { return '<tr><td>' + esc(C.SHEETS[k].label) + ' <span class="muted small">' + C.SHEETS[k].sizes[0][1] / 12 + '×' + C.SHEETS[k].sizes[0][0] / 12 + '</span></td>' + Object.keys(C.SHEET_THICK).map(function (t) { return '<td class="n">' + (P.sheet[k][t] != null ? inp('sheet.' + k + '.' + t, P.sheet[k][t], 1) : '') + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></div>';
    h += '<div class="card"><h3 style="margin-top:0">Metal — $ per pound (bar, tube, pipe & sheet)</h3><div class="tablewrap"><table class="t"><tbody>' + Object.keys(C.METALS).map(function (k) { return '<tr><td>' + esc(C.METALS[k].label) + '</td><td class="n">' + inp('metal.' + k, P.metal[k]) + '</td><td class="small muted">1-1/2" sq 14ga ×20\' ≈ ' + money(C.lbPerFt('SQ1.5x14ga', k) * 20 * P.metal[k]) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
    h += '<div class="card"><h3 style="margin-top:0">Lighting & electrical</h3><div class="tablewrap"><table class="t"><tbody>' +
      Object.keys(C.LED).map(function (k) { return '<tr><td>' + esc(C.LED[k].label) + ' — 16.4\' reel</td><td class="n">' + inp('led.' + k, P.led[k]) + '</td></tr>'; }).join('') +
      Object.keys(P.channel).map(function (k) { return '<tr><td>' + esc(C.CHANNELS[k].label) + ' — 2 m</td><td class="n">' + inp('channel.' + k, P.channel[k]) + '</td></tr>'; }).join('') +
      Object.keys(P.driver).map(function (k) { return '<tr><td>LED driver ' + k + ' W</td><td class="n">' + inp('driver.' + k, P.driver[k]) + '</td></tr>'; }).join('') +
      Object.keys(P.wire).map(function (k) { return '<tr><td>' + k + '/2 LV wire per ft</td><td class="n">' + inp('wire.' + k, P.wire[k]) + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>';
    h += '<div class="card"><h3 style="margin-top:0">Pipe fittings (black / galvanized), each</h3><div class="tablewrap"><table class="t"><thead><tr><th>Fitting</th>' + Object.keys(C.PIPE40).map(function (n) { return '<th class="n">' + n + '"</th>'; }).join('') + '</tr></thead><tbody>' + Object.keys(C.FITTINGS).map(function (k) { return '<tr><td>' + esc(C.FITTINGS[k].label) + '</td>' + Object.keys(C.PIPE40).map(function (n) { return '<td class="n">' + inp('fitting.' + k + '.' + n, P.fitting[k][n]) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></div>';
    h += '<div class="card"><h3 style="margin-top:0">Hardware & finish</h3><div class="tablewrap"><table class="t"><tbody>' + Object.keys(C.HARDWARE).map(function (k) { return '<tr><td>' + esc(C.HARDWARE[k].label) + '</td><td class="n">' + inp('hardware.' + k, P.hardware[k]) + '</td></tr>'; }).join('') + '<tr><td>Finish / exterior paint — quart (~100 sq ft/coat)</td><td class="n">' + inp('finish.pricePerQt', P.finish.pricePerQt) + '</td></tr><tr><td>Finish / exterior paint — gallon</td><td class="n">' + inp('finish.pricePerGal', P.finish.pricePerGal != null ? P.finish.pricePerGal : C.FINISH.pricePerGal) + '</td></tr></tbody></table></div></div>' +
      '<div class="card"><h3 style="margin-top:0">Roofing</h3><div class="tablewrap"><table class="t"><tbody>' + Object.keys(C.ROOFING).map(function (k) { return '<tr><td>' + esc(C.ROOFING[k].label) + '</td><td class="n">' + inp('roofing.' + k, P.roofing && P.roofing[k] != null ? P.roofing[k] : C.ROOFING[k].price) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
    h += '</div>';
    v.innerHTML = h;
    $$('[data-pr]', v).forEach(function (i) {
      i.onchange = function () { var a = i.dataset.pr.split('.'), o = S.prices; for (var k = 0; k < a.length - 1; k++) o = o[a[k]]; var val = parseFloat(i.value); if (!(val >= 0)) { i.classList.add('bad'); return; } i.classList.remove('bad'); o[a[a.length - 1]] = val; savePrices(); };
    });
    $('[data-x=reset]', v).onclick = function () { if (!confirm('Reset all market prices to the built-in defaults?')) return; S.prices = C.defaultPrices(); savePrices(); renderPrices(); };
    $('[data-x=exp]', v).onclick = function () { download('fabcalc-prices.json', JSON.stringify(S.prices, null, 1), 'application/json'); };
    $('[data-x=imp]', v).onchange = function (e) { readFile(e.target.files[0], function (t) { try { var o = JSON.parse(t); var d = C.defaultPrices(); Object.keys(d).forEach(function (k) { if (o[k] && typeof d[k] === 'object') d[k] = Object.assign(d[k], o[k]); }); S.prices = d; savePrices(); renderPrices(); toast('Prices imported'); } catch (err) { toast('Import failed: ' + err.message); } }); };
  }

  // =====================================================================
  // Settings tab
  // =====================================================================
  function mountSettingsInputs(root) {
    $$('[data-s]', root).forEach(function (inp) {
      if (inp.dataset.s === 'priceSource') return;
      var k = inp.dataset.s;
      var handler = function () {
        var s = settings(), v;
        if (inp.type === 'checkbox') v = inp.checked;
        else if (inp.type === 'number') { v = parseFloat(inp.value); if (!(v >= 0)) { inp.classList.add('bad'); return; } inp.classList.remove('bad'); }
        else v = inp.value;
        s[k] = v;
        if (k === 'region' && C.REGIONS[v]) s.taxRate = C.REGIONS[v].tax;
        if (k === 'useLocation' && v && C.REGIONS[s.region]) s.taxRate = C.REGIONS[s.region].tax;
        Store.set('lastSettings', pickPersistent(s));
        if (k === 'theme') applyTheme();
        if (k === 'units' || k === 'denom') { renderPanel(); draw(); }
        if (inp.type === 'checkbox' || inp.tagName === 'SELECT') { markDirty(); if (S.tab !== 'design') setTimeout(function () { renderTab(S.tab); }, 0); }
        else markDirty();
      };
      inp.addEventListener('change', handler);
    });
    $$('[data-slen]', root).forEach(function (inp) { bindLen(inp, function (v) { settings()[inp.dataset.slen] = Math.max(0, v); Store.set('lastSettings', pickPersistent(settings())); markDirty(); }); });
  }
  function pickPersistent(s) { var o = clone(s); delete o.laborHours; return o; }
  function sLen(label, k) { return '<label class="f"><span>' + esc(label) + '</span><input class="len" data-slen="' + k + '" value="' + esc(U.fmt(settings()[k], { style: settings().units === 'mm' ? 'mm' : 'in', denom: 64 })) + '"></label>'; }
  function renderSettings() {
    var v = $('#view-settings'), s = settings();
    var used = Store.usage();
    var h = '<div class="page-inner"><h2>Settings</h2>';
    h += '<div class="card"><h3 style="margin-top:0">Units & display</h3><div class="grid3"><label class="f"><span>Units</span><select data-s="units">' + opt('ftin', 'Feet-inches (8\' 6-1/2")', s.units) + opt('in', 'Inches (102-1/2")', s.units) + opt('mm', 'Millimeters', s.units) + '</select></label><label class="f"><span>Fraction precision</span><select data-s="denom">' + [8, 16, 32, 64].map(function (d) { return opt(d, '1/' + d + '"', s.denom); }).join('') + '</select></label><label class="f"><span>Theme</span><select data-s="theme">' + opt('auto', 'Match device', s.theme) + opt('light', 'Light', s.theme) + opt('dark', 'Dark', s.theme) + '</select></label></div></div>';
    h += '<div class="card"><h3 style="margin-top:0">Location & tax</h3><label class="check"><input type="checkbox" data-s="useLocation"' + (s.useLocation ? ' checked' : '') + '> Use location (regional price factor + local tax default)</label>' +
      (s.useLocation ? '<label class="f"><span>Region</span><select data-s="region">' + Object.keys(C.REGIONS).map(function (k) { return opt(k, C.REGIONS[k].label + ' — ' + C.REGIONS[k].tax + '%', s.region); }).join('') + '</select></label>' : '') +
      '<label class="check"><input type="checkbox" data-s="useTax"' + (s.useTax ? ' checked' : '') + '> Add sales tax</label>' + (s.useTax ? '<label class="f" style="max-width:220px"><span>Tax rate %</span><input type="number" step="0.01" min="0" data-s="taxRate" value="' + s.taxRate + '"></label>' : '') +
      '<p class="small muted">Arizona rates are combined state 5.6% + Maricopa County 0.7% + city. Rates change — confirm with AZ DOR (or your state) before quoting.</p></div>';
    h += '<div class="card"><h3 style="margin-top:0">Saw kerf & trim</h3><div class="grid3">' + sLen('Wood kerf', 'kerfWood') + sLen('Metal kerf', 'kerfMetal') + sLen('Sheet goods kerf', 'kerfSheet') + sLen('Sheet metal kerf', 'kerfSM') + sLen('Lumber end trim (each end)', 'trimWood') + sLen('Metal end trim (each end)', 'trimMetal') + sLen('Sheet edge trim', 'trimSheet') + sLen('Keepable offcut ≥', 'minOffcut') + '</div><p class="small muted">Typical: 1/8" table/miter saw or track saw; 1/16"–3/32" metal bandsaw or cold saw; 1/8" abrasive chop saw. End trim squares checked or mill ends.</p></div>';
    h += '<div class="card"><h3 style="margin-top:0">Estimating</h3><div class="grid3"><label class="f"><span>Price source</span><select data-s="priceSource">' + opt('suppliers', 'My suppliers, else market', s.priceSource) + opt('market', 'Market estimates only', s.priceSource) + '</select></label><label class="f"><span>Contingency %</span><input type="number" min="0" step="1" data-s="contingency" value="' + s.contingency + '"></label><label class="f"><span>Markup %</span><input type="number" min="0" step="1" data-s="markup" value="' + s.markup + '"></label><label class="f"><span>Labor $/hr</span><input type="number" min="0" step="1" data-s="laborRate" value="' + s.laborRate + '"></label><label class="f"><span>Finish coats</span><input type="number" min="1" step="1" data-s="finishCoats" value="' + s.finishCoats + '"></label></div><label class="check"><input type="checkbox" data-s="includeFinish"' + (s.includeFinish ? ' checked' : '') + '> Include finish estimate for wood</label></div>';
    h += '<div class="card"><h3 style="margin-top:0">Region price factors</h3><p class="small muted">Rough materials-cost index vs. Maricopa County (1.00). Saved in this browser.</p><div class="tablewrap"><table class="t"><thead><tr><th>Region</th><th class="n">Wood</th><th class="n">Sheet</th><th class="n">Metal</th><th class="n">Lighting</th><th class="n">Tax %</th></tr></thead><tbody>' + Object.keys(C.REGIONS).map(function (k) { var r = C.REGIONS[k]; return '<tr><td>' + esc(r.label) + '</td>' + ['wood', 'sheet', 'metal', 'led'].map(function (c) { return '<td class="n"><input type="number" step="0.01" min="0.5" max="2" style="max-width:80px" data-rg="' + k + '.' + c + '" value="' + r.mult[c] + '"></td>'; }).join('') + '<td class="n"><input type="number" step="0.01" min="0" style="max-width:80px" data-rg="' + k + '.tax" value="' + r.tax + '"></td></tr>'; }).join('') + '</tbody></table></div></div>';
    h += '<div class="card"><h3 style="margin-top:0">Data & self-check</h3><p class="small">Everything saves automatically in this browser (' + (used / 1024).toFixed(0) + ' KB used). Clearing browser data erases it, so export a backup now and then.</p><div class="btn-row"><button class="btn" data-x="backup">Download full backup</button><label class="btn">Restore backup<input type="file" accept=".json" data-x="restore" hidden></label><a class="btn" href="tests/test.html" target="_blank" rel="noopener">Run self-tests</a><button class="btn" data-x="check">Check this design</button></div></div>';
    h += '</div>';
    v.innerHTML = h;
    mountSettingsInputs(v);
    $$('[data-rg]', v).forEach(function (i) { i.onchange = function () { var a = i.dataset.rg.split('.'), val = parseFloat(i.value); if (!(val >= 0)) return; if (a[1] === 'tax') C.REGIONS[a[0]].tax = val; else C.REGIONS[a[0]].mult[a[1]] = val; Store.set('regions', C.REGIONS); markDirty(); }; });
    $('[data-x=backup]', v).onclick = backupAll;
    $('[data-x=restore]', v).onchange = function (e) { readFile(e.target.files[0], restoreAll); };
    $('[data-x=check]', v).onclick = checkDesign;
  }
  function checkDesign() {
    var issues = [], c = S.calc;
    M.findOverlaps(S.project.parts).forEach(function (o) { issues.push('Overlap: ' + o[0].name + ' × ' + o[1].name); });
    if (c) {
      c.errors.forEach(function (e) { issues.push(e); });
      c.groups.forEach(function (g) { var errs = g.type === 'linear' ? FC.cutopt.validateLinear(g.pieces, g.result) : FC.cutopt.validateSheets(g.pieces, g.result); errs.forEach(function (e) { issues.push(g.label + ': ' + e); }); });
    }
    S.project.parts.forEach(function (p) { var z = M.localSize(p); if (!(z[0] > 0 && z[1] > 0 && z[2] > 0)) issues.push(p.name + ': zero or invalid size'); });
    modal('Design check', issues.length ? '<div class="alert warn"><ul>' + issues.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul></div>' : '<p>✓ No overlaps, every part has a valid size, every cut is placed on stock within length/kerf limits, and every sheet layout is collision-free.</p>');
  }
  function applyTheme() {
    var t = S.project ? settings().theme : 'auto';
    var dark = t === 'dark' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    draw();
  }

  // =====================================================================
  // Projects, import/export
  // =====================================================================
  function readFile(f, cb) { if (!f) return; var r = new FileReader(); r.onload = function () { cb(String(r.result)); }; r.onerror = function () { toast('Could not read file'); }; r.readAsText(f); }
  function projectsModal() {
    var idx = projectIndex();
    modal('Projects', '<div class="btn-row" style="margin-bottom:12px"><button class="btn primary" data-x="new">New project</button><label class="btn">Open file…<input type="file" accept=".json,.fabcalc" data-x="open" hidden></label></div>' +
      '<div class="tablewrap"><table class="t"><thead><tr><th>Project</th><th>Modified</th><th class="n">Est.</th><th></th></tr></thead><tbody>' + idx.map(function (e) {
        return '<tr><td><b>' + esc(e.name) + '</b>' + (e.client ? '<br><span class="small muted">' + esc(e.client) + '</span>' : '') + (e.id === S.project.id ? ' <span class="tag sup">open</span>' : '') + '</td><td class="small">' + new Date(e.modified).toLocaleString() + '</td><td class="n">' + (e.total != null ? money(e.total) : '') + '</td><td class="n" style="white-space:nowrap"><button class="btn sm" data-open="' + e.id + '">Open</button> <button class="btn sm" data-copy="' + e.id + '">Copy</button> <button class="btn sm danger" data-del="' + e.id + '">✕</button></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<h3>Project details</h3><div class="grid2"><label class="f"><span>Client</span><input data-pd="client" value="' + esc(S.project.client) + '"></label><label class="f"><span>Install location</span><input data-pd="location" value="' + esc(S.project.location) + '" placeholder="e.g. Dining room, north wall"></label></div><label class="f"><span>Notes</span><textarea data-pd="notes" rows="3">' + esc(S.project.notes) + '</textarea></label>',
      function (b) {
        $('[data-x=new]', b).onclick = function () { saveNow(); closeModal(); newProject(); toast('New project'); };
        $('[data-x=open]', b).onchange = function (e) { readFile(e.target.files[0], function (t) { try { var p = M.deserialize(t); if (projectIndex().some(function (x) { return x.id === p.id; })) p.id = M.uid('prj'); saveNow(); closeModal(); openProject(p); saveNow(); toast('Opened ' + p.name); } catch (err) { toast('Not a FabCalc project: ' + err.message); } }); };
        $$('[data-open]', b).forEach(function (x) { x.onclick = function () { var p = Store.get('p.' + x.dataset.open, null); if (!p) return toast('Project data missing'); saveNow(); closeModal(); openProject(p); }; });
        $$('[data-copy]', b).forEach(function (x) { x.onclick = function () { var p = Store.get('p.' + x.dataset.copy, null); if (!p) return; p = clone(p); p.id = M.uid('prj'); p.name = p.name + ' (copy)'; saveNow(); closeModal(); openProject(p); saveNow(); toast('Copied'); }; });
        $$('[data-del]', b).forEach(function (x) {
          x.onclick = function () {
            var id = x.dataset.del; if (!confirm('Delete this project from this browser? Export it first if you want to keep it.')) return;
            Store.del('p.' + id); Store.set('index', projectIndex().filter(function (e) { return e.id !== id; }));
            if (id === S.project.id) { var rest = projectIndex(); if (rest.length) openProject(Store.get('p.' + rest[0].id)); else newProject(); }
            projectsModal();
          };
        });
        $$('[data-pd]', b).forEach(function (i) { i.onchange = function () { S.project[i.dataset.pd] = i.value; markDirty(); }; });
      });
  }
  function backupAll() {
    var data = { fabcalcBackup: 1, date: new Date().toISOString(), projects: projectIndex().map(function (e) { return Store.get('p.' + e.id, null); }).filter(Boolean), prices: S.prices, suppliers: S.suppliers, regions: C.REGIONS };
    download('fabcalc-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(data), 'application/json');
  }
  function restoreAll(t) {
    try {
      var d = JSON.parse(t); if (!d.fabcalcBackup) throw new Error('not a FabCalc backup');
      if (!confirm('Restore ' + d.projects.length + ' projects, prices and suppliers? Projects with the same ID will be replaced.')) return;
      d.projects.forEach(function (p) { p = M.migrate(p); Store.set('p.' + p.id, p); saveIndexEntry(p, null); });
      if (d.prices) { S.prices = Object.assign(C.defaultPrices(), d.prices); Store.set('prices', S.prices); }
      if (d.suppliers) { S.suppliers = d.suppliers; Store.set('suppliers', S.suppliers); }
      if (d.regions) { Store.set('regions', d.regions); loadRegions(); }
      toast('Restored'); projectsModal();
    } catch (e) { toast('Restore failed: ' + e.message); }
  }
  function loadRegions() { var r = Store.get('regions', null); if (r) Object.keys(r).forEach(function (k) { if (C.REGIONS[k]) { C.REGIONS[k].tax = r[k].tax; Object.assign(C.REGIONS[k].mult, r[k].mult); } }); }

  function exportModal() {
    modal('Export & share', '<div class="menu">' +
      '<button class="btn" data-x="render">Client rendering (PNG) <small>3D view + dimensioned elevation</small></button>' +
      '<button class="btn" data-x="print">Shop packet (print / PDF) <small>cut list, diagrams, buy list</small></button>' +
      '<button class="btn" data-x="json">Project file (.json) <small>open on any device</small></button>' +
      '<button class="btn" data-x="cutcsv">Cut list (CSV)</button>' +
      '<button class="btn" data-x="buycsv">Buy list (CSV)</button>' +
      '<button class="btn" data-x="projects">Projects & import…</button></div>', function (b) {
      $('[data-x=render]', b).onclick = clientRenderModal;
      $('[data-x=print]', b).onclick = function () { closeModal(); printPacket(); };
      $('[data-x=json]', b).onclick = function () { download(safeName(S.project.name) + '.fabcalc.json', M.serialize(S.project), 'application/json'); };
      $('[data-x=cutcsv]', b).onclick = exportCutCSV; $('[data-x=buycsv]', b).onclick = exportBuyCSV;
      $('[data-x=projects]', b).onclick = projectsModal;
    });
  }
  function exportCutCSV() {
    if (!S.calc) return;
    var rows = [['Material', 'Mark', 'Qty', 'Length (in)', 'Length', 'Width (in)', 'Parts', 'Notes', 'Stock #', 'Stock']];
    S.calc.groups.forEach(function (g) {
      var mm = markMap(g);
      if (g.type === 'linear') g.result.bars.forEach(function (b, i) { b.cuts.forEach(function (c) { var m = mm.byId[c.piece.id]; rows.push([g.label, m.mark, 1, c.piece.len.toFixed(4), fmtL(c.piece.len), '', c.piece.name, [endsLabel(c.piece.ends), c.piece.note].filter(Boolean).join('; '), i + 1, b.stock.label + ' ' + b.stock.source]); }); });
      else g.result.sheets.forEach(function (sh, i) { sh.placed.forEach(function (q) { var m = mm.byId[q.piece.id]; rows.push([g.label, m.mark, 1, q.piece.w.toFixed(4), fmtL(q.piece.w), q.piece.h.toFixed(4), q.piece.name, q.piece.note || '', i + 1, sh.stock.label + ' ' + sh.stock.source]); }); });
    });
    download(safeName(S.project.name) + '-cutlist.csv', csv(rows), 'text/csv');
  }
  function exportBuyCSV() {
    if (!S.calc) return;
    var rows = [['Item', 'Qty', 'Each', 'Total', 'Source']];
    buyRows(S.calc).forEach(function (r) { rows.push([r.desc, r.qty, r.unit.toFixed(2), r.total.toFixed(2), r.source]); });
    S.calc.extras.forEach(function (e) { rows.push([e.desc, e.qty, e.unit.toFixed(2), e.total.toFixed(2), '']); });
    var t = S.calc.totals; rows.push([]); rows.push(['Subtotal', '', '', t.subtotal.toFixed(2)]); if (t.tax) rows.push(['Tax ' + t.taxRate + '%', '', '', t.tax.toFixed(2)]); rows.push(['Total', '', '', t.total.toFixed(2)]);
    download(safeName(S.project.name) + '-buylist.csv', csv(rows), 'text/csv');
  }
  function printPacket() {
    if (!S.calc) runCalc();
    var c = S.calc, ob = M.overallBox(S.project.parts), t = c.totals;
    var shot = renderClientCanvas({ w: 1400, h: 760, price: false, compact: true }).toDataURL('image/png');
    var cssText = Array.prototype.map.call(document.styleSheets, function (ss) { try { return Array.prototype.map.call(ss.cssRules, function (r) { return r.cssText; }).join('\n'); } catch (e) { return ''; } }).join('\n');
    var html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(S.project.name) + ' — shop packet</title><style>' + cssText + ' body{background:#fff;color:#111;padding:18px;font-size:13px} .card{box-shadow:none;border-color:#bbb} @page{margin:12mm} .pb{break-before:page}</style></head><body data-theme="light">' +
      '<div class="pagehead"><h2>' + esc(S.project.name) + '</h2><button class="btn noprint" onclick="print()">Print / Save PDF</button></div>' +
      '<p class="small">' + [S.project.client && 'Client: ' + esc(S.project.client), S.project.location && 'Location: ' + esc(S.project.location), new Date().toLocaleDateString(), 'Overall ' + fmtL(ob.max[0] - ob.min[0]) + ' W × ' + fmtL(ob.max[1] - ob.min[1]) + ' D × ' + fmtL(ob.max[2] - ob.min[2]) + ' H'].filter(Boolean).join(' · ') + '</p>' +
      '<img src="' + shot + '" style="width:100%;border:1px solid #ccc;border-radius:8px">' +
      '<h2 class="pb">Cut list</h2>' + cutsHTML(c, true) +
      '<h2 class="pb">Buy list</h2><table class="t"><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Each</th><th class="n">Total</th><th>Source</th></tr></thead><tbody>' +
      buyRows(c).map(function (r) { return '<tr><td>' + esc(r.desc) + '</td><td class="n">' + r.qty + (r.perFt ? ' ft' : '') + '</td><td class="n">' + money(r.unit) + '</td><td class="n">' + money(r.total) + '</td><td>' + esc(r.source) + '</td></tr>'; }).join('') +
      c.extras.map(function (r) { return '<tr><td>' + esc(r.desc) + '</td><td class="n">' + r.qty + '</td><td class="n">' + money(r.unit) + '</td><td class="n">' + money(r.total) + '</td><td></td></tr>'; }).join('') +
      '<tr class="total"><td>Subtotal</td><td></td><td></td><td class="n">' + money(t.subtotal) + '</td><td></td></tr>' + (t.tax ? '<tr><td>Sales tax ' + t.taxRate + '%</td><td></td><td></td><td class="n">' + money(t.tax) + '</td><td></td></tr>' : '') + '<tr class="total"><td>Total</td><td></td><td></td><td class="n">' + money(t.total) + '</td><td></td></tr></tbody></table>' +
      (c.lighting.runs.length ? '<h2>Lighting</h2><p>' + c.lighting.totals.watts + ' W connected · ' + c.lighting.drivers.map(function (d) { return d.volts + 'V ' + d.rating + 'W driver (' + d.loadPct + '%)'; }).join(', ') + '</p>' : '') +
      (S.project.notes ? '<h2>Notes</h2><p>' + esc(S.project.notes) + '</p>' : '') + '</body></html>';
    var w = window.open('', '_blank');
    if (!w) { download(safeName(S.project.name) + '-shop-packet.html', html, 'text/html'); toast('Pop-up blocked — downloaded the packet instead'); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }

  // ---------- client rendering ----------
  function renderClientCanvas(o) {
    var W = o.w || 1600, H = o.h || 1000, cnv = document.createElement('canvas'); cnv.width = W; cnv.height = H;
    var g = cnv.getContext('2d'), ps = S.project.parts, ob = M.overallBox(ps);
    var light = document.documentElement.dataset.theme; document.documentElement.dataset.theme = 'light';
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, W, H);
    var head = o.compact ? 0 : 86, foot = o.compact ? 0 : 70;
    if (!o.compact) {
      g.fillStyle = '#1f2421'; g.fillRect(0, 0, W, head);
      g.fillStyle = '#f1ede4'; g.font = '700 34px ' + getComputedStyle(document.body).fontFamily; g.fillText(o.title || S.project.name, 28, 52);
      g.font = '18px ' + getComputedStyle(document.body).fontFamily; g.fillStyle = '#b8bbb3';
      g.fillText([o.client || S.project.client, S.project.location, new Date().toLocaleDateString()].filter(Boolean).join('  ·  '), 28, 76);
      g.fillStyle = '#e0592a'; g.fillRect(0, head - 4, W, 4);
    }
    var leftW = Math.round(W * 0.62), bodyH = H - head - foot;
    // 3D
    var k = Math.max(1, W / 1000); // logical → output scale so text & lines stay legible
    var c3 = document.createElement('canvas'); c3.width = leftW; c3.height = bodyH; var g3 = c3.getContext('2d'); g3.scale(k, k);
    var cam = clone(S.cam3 || R.fit3D(ps)); var fc = R.fit3D(ps, S.project.site, leftW / bodyH); cam.target = fc.target; cam.dist = fc.dist;
    R.draw3D(g3, leftW / k, bodyH / k, { parts: ps, selected: new Set(), site: S.project.site, cam3: cam }, { clean: true, background: '#f6f3ec', glowScale: 1.2 });
    g.drawImage(c3, 0, head, leftW, bodyH);
    // front elevation with dims
    var rx = leftW, rw = W - leftW, eh = Math.round(bodyH * (o.compact ? 1 : 0.62));
    var c2 = document.createElement('canvas'); c2.width = rw; c2.height = eh; var g2 = c2.getContext('2d'); g2.scale(k, k);
    var cam2 = R.fit2D('front', ps, rw / k, eh / k, { show: false }, 60);
    R.draw2D(g2, rw / k, eh / k, { view: 'front', cam: cam2, parts: ps, selected: new Set(), site: { show: false }, fmtOpts: fmtOpts(), clipGround: true });
    g.drawImage(c2, rx, head, rw, eh);
    g.strokeStyle = '#d6d0c3'; g.lineWidth = 2; g.beginPath(); g.moveTo(leftW, head); g.lineTo(leftW, head + bodyH); g.stroke();
    if (!o.compact) {
      var y = head + eh + 34, fam = getComputedStyle(document.body).fontFamily;
      g.fillStyle = '#1f2421'; g.font = '700 22px ' + fam; g.fillText('Overall  ' + fmtL(ob.max[0] - ob.min[0]) + ' W × ' + fmtL(ob.max[1] - ob.min[1]) + ' D × ' + fmtL(ob.max[2] - ob.min[2]) + ' H', rx + 24, y);
      g.font = '18px ' + fam; g.fillStyle = '#4f5650';
      var mats = {}; ps.forEach(function (p) {
        if (p.noFinish) return; // hidden framing isn't something the client sees
        var l = p.roofing ? (p.roofing.type === 'metal' ? 'Corrugated metal roof' : 'Asphalt shingle roof') : M.materialLabel(p.mat).replace(/ — .*$/, '').replace(/ \(ground contact\)/, '').replace(/ \d+x\d+$/, '') + (p.paint ? ', painted' : '');
        var col = M.partColor(p); if (!Object.keys(mats).some(function (k) { return k.split('|')[0] === l && mats[k] === col; })) mats[l + '|' + col] = col;
      });
      Object.keys(mats).slice(0, 7).forEach(function (l, i) { var yy = y + 34 + i * 28; g.fillStyle = mats[l]; g.fillRect(rx + 24, yy - 15, 18, 18); g.strokeStyle = 'rgba(0,0,0,.25)'; g.strokeRect(rx + 24.5, yy - 14.5, 17, 17); g.fillStyle = '#4f5650'; g.fillText(l.split('|')[0], rx + 52, yy); });
      g.fillStyle = '#1f2421'; g.fillRect(0, H - foot, W, foot);
      g.fillStyle = '#f1ede4'; g.font = '600 20px ' + fam;
      if (o.price && S.calc) g.fillText((o.priceLabel || 'Estimate') + ':  ' + money(o.priceKind === 'materials' ? S.calc.totals.materialTotal : S.calc.totals.total), 28, H - foot / 2 + 7);
      g.font = '15px ' + fam; g.fillStyle = '#8a908a'; var note = 'Concept rendering — final dimensions per shop drawings'; g.fillText(note, W - g.measureText(note).width - 28, H - foot / 2 + 6);
    }
    document.documentElement.dataset.theme = light;
    return cnv;
  }
  function clientRenderModal() {
    if (!S.project.parts.length) return toast('Add something to render first');
    if (!S.calc) runCalc();
    var o = { title: S.project.name, client: S.project.client, price: false, priceKind: 'total', priceLabel: 'Estimate' };
    function body() {
      return '<div class="grid2"><label class="f"><span>Title</span><input id="crT" value="' + esc(o.title) + '"></label><label class="f"><span>Client</span><input id="crC" value="' + esc(o.client) + '"></label></div>' +
        '<label class="check"><input type="checkbox" id="crP"' + (o.price ? ' checked' : '') + '> Show price</label>' + (o.price ? '<div class="grid2"><label class="f"><span>Price shown</span><select id="crK">' + opt('total', 'Quote total', o.priceKind) + opt('materials', 'Materials total', o.priceKind) + '</select></label><label class="f"><span>Label</span><input id="crL" value="' + esc(o.priceLabel) + '"></label></div>' : '') +
        '<p class="small muted">Uses your current 3D angle — orbit the 3D view first to pick the shot. Turn on Room to show the wall.</p><img id="crImg" style="width:100%;border-radius:8px;border:1px solid var(--line)">' +
        '<div class="modal-foot"><button class="btn" id="crShare" hidden>Share</button><button class="btn primary" id="crDl">Download PNG</button></div>';
    }
    function mount(b) {
      var cnv = renderClientCanvas(Object.assign({ w: 1600, h: 1000 }, o)); $('#crImg', b).src = cnv.toDataURL('image/png');
      ['crT', 'crC', 'crL'].forEach(function (id) { var e = $('#' + id, b); if (e) e.onchange = function () { o[{ crT: 'title', crC: 'client', crL: 'priceLabel' }[id]] = e.value; refresh(); }; });
      $('#crP', b).onchange = function () { o.price = this.checked; refresh(); };
      var k = $('#crK', b); if (k) k.onchange = function () { o.priceKind = k.value; refresh(); };
      $('#crDl', b).onclick = function () { cnv.toBlob(function (bl) { download(safeName(o.title) + '-render.png', bl); }, 'image/png'); };
      var sh = $('#crShare', b);
      if (navigator.canShare) cnv.toBlob(function (bl) { var f = new File([bl], safeName(o.title) + '.png', { type: 'image/png' }); if (navigator.canShare({ files: [f] })) { sh.hidden = false; sh.onclick = function () { navigator.share({ files: [f], title: o.title }).catch(function () { }); }; } });
    }
    function refresh() { $('#modalBody').innerHTML = body(); mount($('#modalBody')); }
    modal('Client rendering', body(), mount);
  }

  // =====================================================================
  // Keyboard
  // =====================================================================
  function onKey(e) {
    var tag = (e.target.tagName || '').toLowerCase(); if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (!$('#modal').hidden) { if (e.key === 'Escape') closeModal(); return; }
    var mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (S.tab !== 'design') return;
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSel(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (S.selected.size) { e.preventDefault(); deleteSel(); } return; }
    if (e.key === 'Escape') { S.selected.clear(); renderPanel(); draw(); return; }
    if (e.key === 'f' && !mod) { fitView(); return; }
    var map = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (map && S.selected.size && S.view !== '3d') {
      e.preventDefault();
      var V = R.view2D(S.view), step = e.shiftKey ? 1 : e.altKey ? 1 / 16 : (settings().snap || 0.25);
      pushUndo(); selParts().forEach(function (p) { p.pos[V.u] += map[0] * step; p.pos[V.v] += map[1] * step; }); changed();
    }
    var vk = { '1': '3d', '2': 'front', '3': 'top', '4': 'side' }[e.key]; if (vk && !mod) { S.view = vk; renderViewSwitch(); draw(); }
  }

  // =====================================================================
  // Boot
  // =====================================================================
  function boot() {
    loadRegions();
    buildNav();
    cv = $('#cv'); cx2 = cv.getContext('2d');
    cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove); cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('dblclick', function () { if (S.view === '3d') return; var p = selParts()[0]; if (p && p.group) { S.project.parts.forEach(function (q) { if (q.group === p.group) S.selected.add(q.id); }); renderPanel(); draw(); } });
    if (window.ResizeObserver) new ResizeObserver(resize).observe($('#stage')); else window.addEventListener('resize', resize);
    document.addEventListener('keydown', onKey);
    $('#toolbar').addEventListener('click', function (e) { var b = e.target.closest('[data-act]'); if (b && b.tagName === 'BUTTON') act(b.dataset.act); });
    $('#toolbar').addEventListener('change', function (e) { if (e.target.dataset.act === 'snap') { settings().snap = parseFloat(e.target.value); markDirty(); } });
    $('#viewSwitch').addEventListener('click', function (e) { var b = e.target.closest('[data-view]'); if (!b) return; S.view = b.dataset.view; S.ui.view = S.view; Store.set('ui', S.ui); renderViewSwitch(); draw(); });
    $('#panelHandle').onclick = function () { $('#panel').classList.toggle('open'); };
    $('#modalClose').onclick = closeModal; $('#modal').addEventListener('click', function (e) { if (e.target.id === 'modal') closeModal(); });
    $('#btnProjects').onclick = projectsModal; $('#btnExport').onclick = exportModal; $('#costPill').onclick = function () { go('buy'); };
    $('#projName').addEventListener('change', function () { S.project.name = this.value.trim() || 'Untitled build'; markDirty(); });
    if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
    window.addEventListener('beforeunload', saveNow);
    document.addEventListener('visibilitychange', function () { if (document.hidden) saveNow(); });

    var cur = Store.get('current', null), p = cur ? Store.get('p.' + cur, null) : null;
    if (p) openProject(p);
    else { newProject('Walnut & steel bookshelf'); var b = Tm.build('bookshelf', { species: 'walnut' }); b.parts.forEach(function (q) { q.group = 'Bookshelf 1'; }); S.project.parts = b.parts; S.project.extras = b.extras; S.undo = []; fitAll(); changed(); saveNow(); }
    if (S.ui.view) S.view = S.ui.view;
    renderViewSwitch();
    go(S.ui.tab && S.ui.tab !== 'more' ? S.ui.tab : 'design');
    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(function () { });
    window.FabCalcApp = { state: S, runCalc: runCalc, go: go, act: act }; // for tests & debugging
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
