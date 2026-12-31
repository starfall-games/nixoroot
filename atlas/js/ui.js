// ===== ui.js : 画面（世界えらび・世界づくり・地図・数字・入力バー・報告書）=====
// ゲームのルールは world-*.js / engine.js 。ここは「見せる・さわる」だけ。どの世界でも同じ画面で動く。
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var W = null, S = null, queue = [], view = 'all', pick = null, startId = null, draft = null, draftType = null;
  var cv = $('map'), cx = cv.getContext('2d'), T = null, dash = 0, lastMap = null;
  var BUILTIN = ['rail46', 'pref', 'sengoku'];
  var BLURB = { rail46: '1946年。焼け野原から、鉄道会社を日本じゅうに広げる。', pref: '分かれた47の県を、話し合いと産業でひとつにまとめる。', sengoku: '1560年。小さな家の当主から、天下統一をめざす。' };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function show(id, on) { $(id).classList.toggle('on', on !== false); }

  // ---------- 世界のよみこみ ----------
  function registerCustoms() {
    if (!window.Gen) return;
    Core.listCustom().forEach(function (d) { try { Core.register(Gen.buildWorld(d)); } catch (e) { /* こわれたデータは、とばす */ } });
  }
  function worldOf(id) { return Core.worlds[id] || null; }

  // ---------- 世界えらび ----------
  function renderWorlds() {
    var box = $('worldlist'); box.innerHTML = '';
    function card(w, custom) {
      var sv = Core.load(w.id), c = el('div', 'wcard');
      var main = el('button', 'wmain'); main.appendChild(el('b', '', w.short || w.title));
      main.appendChild(el('small', '', custom ? (Gen.TYPES[w.kind] ? Gen.TYPES[w.kind].name + 'の世界（自分で作った）' : '自分で作った世界') : BLURB[w.id] || w.title));
      if (sv) main.appendChild(el('span', 'badge', sv.over ? (sv.over.win ? '🏆 クリア' : '終了') : 'つづきあり ' + w.dateLabel(sv)));
      main.onclick = function () { openStart(w.id); }; c.appendChild(main);
      if (custom) {
        var tools = el('div', 'wtools');
        var rn = el('button', '', '名前'); rn.onclick = function () { var nm = window.prompt('世界の新しい名前', w.short); if (nm && nm.trim()) { nm = nm.trim().slice(0, 16); Core.renameCustom(w.id, nm); w.short = w.title = nm; if (w.def) { w.def.short = w.def.title = nm; } renderWorlds(); } };
        var dl = el('button', 'del', '消す'); dl.onclick = function () { if (window.confirm('「' + w.short + '」を消す？ セーブも消えます。')) { Core.deleteCustom(w.id); renderWorlds(); } };
        tools.appendChild(rn); tools.appendChild(dl); c.appendChild(tools);
      }
      box.appendChild(c);
    }
    BUILTIN.forEach(function (id) { if (worldOf(id)) card(worldOf(id), false); });
    Core.listCustom().forEach(function (d) { if (worldOf(d.id)) card(worldOf(d.id), true); });
  }
  function openWorlds() { show('ovStart', false); show('ovCreate', false); show('ovMenu', false); renderWorlds(); show('ovWorld', true); }
  $('bNew').onclick = function () { openCreate(); };

  // ---------- 世界ごとの はじまり画面（世界のじゅんび）----------
  // はじめる場所・年・お金などは、ぜんぶプレイヤーが決める。「おまかせ」は、世界が決めた始まりのまま。
  var su = null, pkSlot = 0, pkPts = [], pkView = 'all', pkT = null;
  function openStart(id) {
    W = worldOf(id); if (!W) return;
    startId = W.starts[0].id; su = W.setup ? W.setup.fromStart(startId) : null; pkSlot = 0; pkView = 'all'; $('coName').dataset.touched = '';
    $('stTitle').textContent = W.short || W.title; show('ovWorld', false); show('ovStart', true); initStart();
  }
  function initStart() {
    $('stIntro').textContent = W.intro;
    var box = $('startlist'); box.innerHTML = '';
    W.starts.forEach(function (s) {
      var b = el('button', s.id === startId ? 'on' : '', ''); b.innerHTML = '<b></b><br><small></small>'; b.firstChild.textContent = s.name + '：' + s.text; b.lastChild.textContent = s.rivalNote;
      b.onclick = function () { startId = s.id; if (W.setup) su = W.setup.fromStart(startId); pkSlot = 0; $('coName').dataset.touched = ''; setDefName(); initStart(); }; box.appendChild(b);
    });
    $('nameLabel').textContent = W.nameLabel || '名前';
    if (!$('coName').dataset.touched) setDefName();
    var sv = Core.load(W.id);
    $('bResume').style.display = sv && !sv.over ? 'block' : 'none';
    renderSetup();
  }
  function setDefName() {
    var st = W.starts.filter(function (s) { return s.id === startId; })[0];
    $('coName').value = (st && st.defName) || W.defName || 'わたしたち';
  }
  $('coName').addEventListener('input', function () { $('coName').dataset.touched = '1'; });
  function setupErr() { return W && W.setup && su ? W.setup.check(su) : ''; }
  function renderSetup() {
    var sp = W.setup, has = !!sp; ['pkHint', 'pkSlots', 'pkViews', 'pkMap', 'pkSel', 'pkFields', 'pkErr'].forEach(function (i) { $(i).style.display = has ? '' : 'none'; });
    if (!has) { $('bBegin').disabled = false; return; }
    pkPts = sp.points();
    $('pkHint').textContent = sp.mode === 'pair' ? '地図の町をタップして、「' + sp.labels.join('」と「') + '」を決めよう。いま えらぶほうを下のボタンで切りかえられる。' : '地図の' + sp.label + 'をタップしてえらぼう（' + sp.min + '〜' + sp.max + 'か所。さいしょの1つが本拠地）。もう一度タップするとはずれる。';
    var sl = $('pkSlots'); sl.innerHTML = '';
    if (sp.mode === 'pair') sp.labels.forEach(function (lb, i) {
      var nm = su.pick[i] ? (pkPts.filter(function (p) { return p.id === su.pick[i]; })[0] || {}).name : '（まだ）';
      var b = el('button', i === pkSlot ? 'on' : '', lb + '：' + nm); b.type = 'button'; b.onclick = function () { pkSlot = i; renderSetup(); }; sl.appendChild(b);
    });
    var vv = $('pkViews'); vv.innerHTML = '';
    var views = { all: { name: '全体', box: boundsOf(pkPts) } }; if (sp.views) Object.keys(sp.views).forEach(function (k) { if (k !== 'all') views[k] = sp.views[k]; });
    if (!views[pkView]) pkView = 'all';
    if (Object.keys(views).length > 1) Object.keys(views).forEach(function (k) { var b = el('button', k === pkView ? 'on' : '', views[k].name); b.type = 'button'; b.onclick = function () { pkView = k; renderSetup(); }; vv.appendChild(b); });
    var se = $('pkSel'); se.innerHTML = '';
    if (sp.mode === 'nodes') su.pick.forEach(function (id, i) {
      var p = pkPts.filter(function (q) { return q.id === id; })[0]; if (!p) return;
      var c = el('span', '', (i === 0 ? '★本拠地 ' : '') + p.name), x = el('i', '', '✕'); x.onclick = function () { su.pick.splice(i, 1); renderSetup(); }; c.appendChild(x); se.appendChild(c);
    });
    var inf = sp.info(su); if (inf) se.appendChild(el('span', '', inf));
    var fb = $('pkFields'); fb.innerHTML = '';
    sp.fields.forEach(function (fl) {
      var d = el('div', 'pkf'), lb = el('label', '', fl.label); d.appendChild(lb);
      if (fl.type === 'select') {
        var sel = document.createElement('select'); fl.options.forEach(function (o) { var op = el('option', '', o.t); op.value = o.v; sel.appendChild(op); }); sel.value = su.f[fl.id] != null ? su.f[fl.id] : fl.def;
        sel.onchange = function () { su.f[fl.id] = +sel.value; }; d.appendChild(sel);
      } else {
        var r = document.createElement('input'); r.type = 'range'; r.min = fl.min; r.max = fl.max; r.step = fl.step; r.value = su.f[fl.id] != null ? su.f[fl.id] : fl.def;
        var out = el('span', '', ' ' + r.value + fl.unit); lb.appendChild(out);
        r.oninput = function () { su.f[fl.id] = +r.value; out.textContent = ' ' + r.value + fl.unit; }; d.appendChild(r);
      }
      fb.appendChild(d);
    });
    var er = setupErr(); $('pkErr').textContent = er; $('bBegin').disabled = !!er;
    pkDraw(views[pkView].box);
  }
  function boundsOf(pts) {
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; pts.forEach(function (n) { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    var mx = Math.max(0.4, (x1 - x0) * 0.06), my = Math.max(0.4, (y1 - y0) * 0.06); return [x0 - mx, y1 + my, x1 + mx, y0 - my];
  }
  function pkDraw(vw) {
    var c = $('pkMap'), g = c.getContext('2d'), sp = W.setup, r = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
    c.width = Math.round(w * r); c.height = Math.round(h * r); g.setTransform(r, 0, 0, r, 0, 0);
    var lat0 = (vw[1] + vw[3]) / 2, kx = sp.geo ? Math.cos(lat0 * Math.PI / 180) : 1, sw = (vw[2] - vw[0]) * kx, sh = vw[1] - vw[3], s = Math.min(w / sw, h / sh) * 0.96;
    var ox = w / 2 - ((vw[0] + vw[2]) / 2) * kx * s, oy = h / 2 + ((vw[1] + vw[3]) / 2) * s;
    pkT = { x: function (v) { return ox + v * kx * s; }, y: function (v) { return oy - v * s; } };
    g.fillStyle = sp.sea; g.fillRect(0, 0, w, h); g.lineJoin = 'round';
    if (sp.land) Object.keys(sp.land).forEach(function (k) { g.beginPath(); sp.land[k].forEach(function (p, i) { var x = pkT.x(p[0]), y = pkT.y(p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.fillStyle = sp.landColor; g.fill(); g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 1; g.stroke(); });
    else { g.fillStyle = sp.landColor; pkPts.forEach(function (p) { g.beginPath(); g.arc(pkT.x(p.x), pkT.y(p.y), 22, 0, 7); g.fill(); }); }
    var boxes = [], sel = su.pick;
    pkPts.forEach(function (p) { p._x = pkT.x(p.x); p._y = pkT.y(p.y); });
    pkPts.forEach(function (p) {
      if (p._x < -8 || p._y < -8 || p._x > w + 8 || p._y > h + 8) return;
      g.beginPath(); g.arc(p._x, p._y, 3.5 + Math.min(4, Math.sqrt(p.w || 1) * 0.6), 0, 7); g.fillStyle = p.color; g.fill();
    });
    g.textBaseline = 'middle'; g.textAlign = 'left';
    var order = pkPts.slice().sort(function (a, b) { return ((sel.indexOf(b.id) >= 0) - (sel.indexOf(a.id) >= 0)) || ((b.w || 0) - (a.w || 0)); });
    order.forEach(function (p) {
      if (p._x < -8 || p._y < -8 || p._x > w + 8 || p._y > h + 8) return;
      var on = sel.indexOf(p.id) >= 0; g.font = (on ? 'bold ' : '') + '11px sans-serif';
      var tw = g.measureText(p.name).width, lx = p._x + 7, ly = p._y - 7, rc = [lx - 1, ly - 7, lx + tw + 1, ly + 7];
      if (!on && boxes.some(function (b) { return !(rc[2] < b[0] || rc[0] > b[2] || rc[3] < b[1] || rc[1] > b[3]); })) return;
      boxes.push(rc); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.8)'; g.strokeText(p.name, lx, ly); g.fillStyle = on ? '#a3261b' : '#3a2f20'; g.fillText(p.name, lx, ly);
    });
    sel.forEach(function (id, i) {
      var p = pkPts.filter(function (q) { return q.id === id; })[0]; if (!p) return;
      g.beginPath(); g.arc(p._x, p._y, 11, 0, 7); g.strokeStyle = '#c0392b'; g.lineWidth = 3; g.stroke();
      g.fillStyle = '#c0392b'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.fillText(W.setup.mode === 'pair' ? (i === 0 ? '始' : '終') : (i === 0 ? '★' : String(i + 1)), p._x, p._y - 19); g.textAlign = 'left';
    });
  }
  $('pkMap').addEventListener('click', function (e) {
    if (!W || !W.setup || !su) return;
    var rc = $('pkMap').getBoundingClientRect(), x = e.clientX - rc.left, y = e.clientY - rc.top, best = null, bd = 30;
    pkPts.forEach(function (p) { var d = Math.hypot(p._x - x, p._y - y); if (d < bd) { bd = d; best = p; } });
    if (!best) return;
    if (W.setup.mode === 'pair') {
      su.pick = [su.pick[0] || '', su.pick[1] || ''];
      var other = 1 - pkSlot; if (su.pick[other] === best.id) su.pick[other] = '';
      su.pick[pkSlot] = best.id; if (!su.pick[other]) pkSlot = other; else if (pkSlot === 0 && su.pick[1]) pkSlot = 1; else pkSlot = 0;
    } else {
      var i = su.pick.indexOf(best.id);
      if (i >= 0) su.pick.splice(i, 1); else { if (su.pick.length >= W.setup.max) su.pick.pop(); su.pick.push(best.id); }
    }
    renderSetup();
  });
  function begin(start, name, seed, setup) {
    S = Core.newGame(W, { start: start, seed: seed, name: name, setup: setup }); queue = []; pick = null; view = W.defaultView(S);
    Core.save(S); enterGame();
  }
  function enterGame() { show('ovStart', false); show('ovWorld', false); show('ovReport', false); refresh(); }
  $('bBegin').onclick = function () { if (setupErr()) return; begin(startId, $('coName').value.trim() || W.defName, params.get('seed'), su && W.setup ? JSON.parse(JSON.stringify(su)) : null); };
  $('bOmakase').onclick = function () { var st = W.starts.filter(function (s) { return s.id === startId; })[0]; begin(startId, st.defName || W.defName, params.get('seed'), null); };
  $('bResume').onclick = function () { S = Core.load(W.id); queue = []; pick = null; view = W.defaultView(S); enterGame(); };
  $('bHelp0').onclick = showHelp;
  $('bBack0').onclick = openWorlds;
  window.addEventListener('resize', function () { if ($('ovStart').classList.contains('on') && W && W.setup) renderSetup(); });

  // ---------- 数字 ----------
  function chip(c) {
    var d = el('div', 'chip'); d.appendChild(el('div', 'k', c.k)); d.appendChild(el('div', 'v' + (c.neg ? ' neg' : ''), c.v));
    if (c.bar != null) { var b = el('div', 'bar'), i = el('i'); i.style.width = Math.max(0, Math.min(100, c.bar)) + '%'; b.appendChild(i); d.appendChild(b); }
    return d;
  }
  function renderHud() { var hud = $('hud'); hud.innerHTML = ''; W.hud(S).forEach(function (c) { hud.appendChild(chip(c)); }); }

  // ---------- 地図 ----------
  function curViews() { return W.viewList(S); }
  function setupView() {
    var vs = curViews(); if (!vs[view]) view = vs.mine ? 'mine' : 'all';
    var vw = vs[view].box, w = cv.clientWidth, h = cv.clientHeight, lat0 = (vw[1] + vw[3]) / 2, kx = W.geo ? Math.cos(lat0 * Math.PI / 180) : 1;
    var sw = (vw[2] - vw[0]) * kx, sh = (vw[1] - vw[3]), s = Math.min(w / sw, h / sh) * 0.96;
    var ox = w / 2 - ((vw[0] + vw[2]) / 2) * kx * s, oy = h / 2 + ((vw[1] + vw[3]) / 2) * s;
    T = { x: function (lon) { return ox + lon * kx * s; }, y: function (lat) { return oy - lat * s; }, s: s, kx: kx };
  }
  function sizeCanvas() {
    var r = window.devicePixelRatio || 1, w = cv.parentNode.clientWidth;
    var land = window.matchMedia('(orientation:landscape) and (min-width:720px)').matches;
    var hh = land ? Math.max(260, cv.parentNode.parentNode.clientHeight - $('hud').offsetHeight - 40) : Math.min(window.innerHeight * 0.36, w * 1.0);
    cv.style.height = Math.round(hh) + 'px'; cv.width = Math.round(w * r); cv.height = Math.round(hh * r); cx.setTransform(r, 0, 0, r, 0, 0);
  }
  function draw() {
    if (!S || !W) return;
    var w = cv.clientWidth, h = cv.clientHeight; setupView();
    var M = lastMap = W.mapData(S), wide = view === 'all';
    cx.fillStyle = W.sea || '#bcd5de'; cx.fillRect(0, 0, w, h);
    cx.lineJoin = 'round'; cx.lineCap = 'round';
    var landC = W.landColor || '#efe5c8';
    if (M.land) Object.keys(M.land).forEach(function (k) {
      cx.beginPath(); M.land[k].forEach(function (p, i) { var x = T.x(p[0]), y = T.y(p[1]); i ? cx.lineTo(x, y) : cx.moveTo(x, y); }); cx.closePath();
      cx.fillStyle = landC; cx.fill(); cx.strokeStyle = landC; cx.lineWidth = Math.max(6, T.s * 0.35); cx.stroke();
      cx.strokeStyle = 'rgba(0,0,0,.28)'; cx.lineWidth = 1; cx.stroke();
    });
    M.blobs.forEach(function (b) { cx.beginPath(); cx.ellipse(T.x(b.x), T.y(b.y), b.r * T.kx * T.s, b.r * T.s, 0, 0, 7); cx.fillStyle = landC; cx.fill(); });
    var anim = false;
    function seg(e) { cx.beginPath(); cx.moveTo(T.x(e.a[0]), T.y(e.a[1])); cx.lineTo(T.x(e.b[0]), T.y(e.b[1])); cx.stroke(); }
    M.edges.forEach(function (e) {
      cx.strokeStyle = e.color; cx.lineWidth = e.w;
      if (e.dash === 2) cx.setLineDash([2, 3]); else if (e.dash === 1) { cx.setLineDash([7, 5]); if (e.anim) { cx.lineDashOffset = -dash; anim = true; } } else cx.setLineDash([]);
      seg(e); cx.setLineDash([]);
      if (e.rail) { cx.strokeStyle = '#fff'; cx.lineWidth = 1.6; cx.setLineDash([5, 5]); seg(e); cx.setLineDash([]); }
    });
    M.hasAnim = anim;
    // 町（ふくらむ）
    M.nodes.forEach(function (n) {
      var x = T.x(n.x), y = T.y(n.y); n._x = x; n._y = y;
      if (x < -10 || y < -10 || x > w + 10 || y > h + 10) return;
      for (var i = 0; i < (n.sat || 0); i++) { var a = i * 2.4 + 0.6; cx.beginPath(); cx.arc(x + Math.cos(a) * (n.r + 5), y + Math.sin(a) * (n.r + 5), 2, 0, 7); cx.fillStyle = n.fill; cx.fill(); }
      cx.beginPath(); cx.arc(x, y, n.r, 0, 7); cx.fillStyle = n.fill; cx.fill();
      if (n.stroke) { cx.strokeStyle = n.stroke; cx.lineWidth = 2; cx.stroke(); }
    });
    // しるし（工場・空港・城・災害など）
    cx.textAlign = 'center'; cx.textBaseline = 'middle';
    M.marks.forEach(function (m) {
      var x = T.x(m.x) + (m.dx || 0), y = T.y(m.y) + (m.dy || 0);
      if (x < -10 || y < -10 || x > w + 10 || y > h + 10) return;
      cx.font = (m.big ? 20 : 12) + 'px sans-serif'; cx.fillText(m.ch, x, y);
    });
    // ラベル（かさならないものだけ）
    cx.textAlign = 'left';
    var fs = wide ? 10 : 12, boxes = [], cand = M.nodes.filter(function (n) { return n._x > -10 && n._y > -10 && n._x < w + 10 && n._y < h + 10 && (n.important || !wide || pick === n.id); });
    cand.sort(function (a, b) { return ((pick === b.id) - (pick === a.id)) || ((b.bold ? 1 : 0) - (a.bold ? 1 : 0)) || ((b.important ? 1 : 0) - (a.important ? 1 : 0)) || (b.r - a.r); });
    cand.forEach(function (n) {
      cx.font = (n.bold ? 'bold ' : '') + fs + 'px sans-serif';
      var tw = cx.measureText(n.label).width, lx = n._x + 6, ly = n._y - 6, r = [lx - 1, ly - fs / 2 - 1, lx + tw + 1, ly + fs / 2 + 1];
      if (pick !== n.id && boxes.some(function (b) { return !(r[2] < b[0] || r[0] > b[2] || r[3] < b[1] || r[1] > b[3]); })) return;
      boxes.push(r);
      cx.lineWidth = 3; cx.strokeStyle = 'rgba(255,255,255,.75)'; cx.strokeText(n.label, lx, ly);
      cx.fillStyle = n.bold ? '#7a1f16' : '#3a2f20'; cx.fillText(n.label, lx, ly);
    });
    if (pick) { var pn = M.nodes.filter(function (n) { return n.id === pick; })[0]; if (pn) { cx.beginPath(); cx.arc(pn._x, pn._y, pn.r + 7, 0, 7); cx.strokeStyle = '#1f5f8a'; cx.lineWidth = 2.5; cx.stroke(); } }
  }
  function renderViews() {
    var v = $('views'); v.innerHTML = ''; var vs = curViews();
    Object.keys(vs).forEach(function (k) { var b = el('button', k === view ? 'on' : '', vs[k].name); b.onclick = function () { view = k; renderViews(); draw(); }; v.appendChild(b); });
  }
  cv.addEventListener('click', function (e) {
    if (!lastMap) return;
    var r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, best = null, bd = 28;
    lastMap.nodes.forEach(function (n) { var d = Math.hypot(n._x - x, n._y - y); if (d < bd) { bd = d; best = n; } });
    pick = best ? best.id : null; draw(); showCity();
  });
  function showCity() {
    var b = $('cityinfo'); if (!pick) { b.style.display = 'none'; return; }
    var inf = W.nodeInfo(S, pick); if (!inf) { b.style.display = 'none'; return; }
    b.innerHTML = ''; var t = el('span'); t.innerHTML = '<b></b> '; t.firstChild.textContent = inf.title; t.appendChild(document.createTextNode(inf.text)); b.appendChild(t);
    var bt = el('button', '', '指示に入れる'); bt.onclick = function () { var i = $('inp'); i.value += inf.insert; i.focus(); }; b.appendChild(bt);
    b.style.display = 'block';
  }

  // ---------- 指示 ----------
  function renderQueue() {
    var q = $('queue'); q.innerHTML = ''; var max = W.slots(S);
    queue.forEach(function (it, i) {
      var d = el('div', 'q'), t = el('div', 't'); t.appendChild(el('div', '', it.label)); t.appendChild(el('small', '', '「' + it.text + '」'));
      var x = el('button', '', '✕'); x.onclick = function () { queue.splice(i, 1); renderQueue(); }; d.appendChild(t); d.appendChild(x); q.appendChild(d);
    });
    $('slots').textContent = '今回の指示 ' + queue.length + ' / ' + max + '（いくつか書いたら「完了」）';
    $('add').disabled = queue.length >= max;
    var sg = $('sugg'); sg.innerHTML = '';
    W.suggest(S).forEach(function (s) { var b = el('button', '', s); b.onclick = function () { $('inp').value = s; addCmd(); }; sg.appendChild(b); });
  }
  function addCmd() {
    var text = $('inp').value.trim(); if (!text) return;
    if (queue.length >= W.slots(S)) { $('msg').textContent = 'この期の指示は、もういっぱい。「完了」を押そう。'; return; }
    var act = W.parse(text, S), m = $('msg');
    if (!act) { m.textContent = 'うまく読み取れなかった… こう言ってみて：「' + W.suggest(S).slice(0, 3).join('」「') + '」（くわしくは メニュー → 遊び方）'; return; }
    if (act.err) { m.textContent = act.err; return; }
    if (act.node && W.nodeInfo) { var ni = W.nodeInfo(S, act.node); if (ni) act._name = ni.title; }
    queue.push({ text: text, label: W.describe(act) }); $('inp').value = ''; m.textContent = ''; renderQueue();
  }
  $('form').addEventListener('submit', function (e) { e.preventDefault(); addCmd(); });
  $('done').onclick = function () { if ($('inp').value.trim()) addCmd(); finishTurn(); };

  function finishTurn() {
    if (!S || S.over) return;
    var rep = Core.endTurn(W, S, queue.map(function (q) { return q.text; })); queue = []; Core.save(S);
    renderReport(rep); refresh();
  }

  // ---------- 報告書 ----------
  function renderReport(rep) {
    var c = $('repCard'); c.innerHTML = '';
    c.appendChild(el('h2', '', '📰 ' + rep.title));
    if (rep.results.length) {
      c.appendChild(el('h3', '', '指示の結果'));
      rep.results.forEach(function (r) {
        var d = el('div', 'res ' + r.outcome); d.appendChild(el('div', 'cmd', '「' + r.cmd + '」'));
        var l = el('div'); l.appendChild(el('span', 'tag', W.outcomeLabel[r.outcome])); l.appendChild(document.createTextNode(r.text)); d.appendChild(l);
        if (r.why && r.why.length) d.appendChild(el('div', 'why', 'りゆう：' + r.why.join('／')));
        if (r.hint) d.appendChild(el('div', 'hint', '💡 ' + r.hint));
        c.appendChild(d);
      });
    }
    c.appendChild(el('h3', '', 'ニュース'));
    rep.news.forEach(function (n) { var d = el('div', 'paper ' + n.tone); d.appendChild(el('div', 'hd', n.head)); d.appendChild(el('div', '', n.body)); c.appendChild(d); });
    c.appendChild(el('h3', '', 'この期のまとめ'));
    var t = el('table', 'fin');
    W.reportRows(rep).forEach(function (r) { var tr = el('tr'); tr.appendChild(el('td', '', r[0])); tr.appendChild(el('td', '', r[1])); t.appendChild(tr); });
    c.appendChild(t);
    if (rep.ending) { c.appendChild(el('h3', '', '🏁 ' + (rep.ending.title || 'これまでのあゆみ'))); c.appendChild(el('p', '', rep.ending.text)); c.appendChild(el('p', '', 'ランク：【' + rep.ending.rank + '】　スコア ' + rep.ending.score)); }
    if (S.over) { c.appendChild(el('h3', '', S.over.win ? '🏆 クリア！' : '💥 おしまい')); c.appendChild(el('p', '', S.over.text)); }
    var b = el('button', 'btn', S.over ? '世界えらびにもどる' : 'つぎへ');
    b.onclick = function () { show('ovReport', false); if (S.over) { Core.clearSave(W.id); S = null; openWorlds(); } };
    c.appendChild(b); show('ovReport', true); $('ovReport').scrollTop = 0;
  }

  // ---------- メニュー・ヘルプ ----------
  function showHelp() {
    var c = $('helpCard'); c.innerHTML = '<h2>遊び方</h2>';
    [['1', '入力バーに「やりたいこと」を日本語で書いて「追加」。1回に3つ（大きくなると4〜5つ）まで。'], ['2', '「完了」を押すと時間がすすみ、結果がニュースと報告書で出る。'], ['3', '指示は、いつも成功するとはかぎらない。お金・人望・力・時代・ライバル・天気で変わる。失敗したら「りゆう」と「💡ヒント」を読もう。'], ['4', '地図の場所をタップすると、くわしい情報が出る。「指示に入れる」で名前を入力できる。時代がすすむと、地図の町や線も変わっていく。']].forEach(function (r) { var p = el('p'); p.innerHTML = '<b>' + r[0] + '.</b> '; p.appendChild(document.createTextNode(r[1])); c.appendChild(p); });
    c.appendChild(el('h3', '', '指示の例（このまま打ってもOK）'));
    W.examples.forEach(function (e) { var p = el('p'); p.innerHTML = '<b></b>：'; p.firstChild.textContent = e[0]; p.appendChild(document.createTextNode(e[1])); c.appendChild(p); });
    var b = el('button', 'btn', 'とじる'); b.onclick = function () { show('ovHelp', false); }; c.appendChild(b); show('ovHelp', true);
  }
  $('bMenu').onclick = function () { show('ovMenu', true); };
  $('mClose').onclick = function () { show('ovMenu', false); };
  $('mHelp').onclick = function () { show('ovMenu', false); showHelp(); };
  $('mWorlds').onclick = function () { if (S) Core.save(S); S = null; openWorlds(); };
  $('mRetry').onclick = function () { if (window.confirm('この世界のセーブを消して、はじめからやりなおす？（ほかの世界のセーブは消えません）')) { Core.clearSave(W.id); S = null; show('ovMenu', false); openStart(W.id); } };
  $('mLines').onclick = function () {
    show('ovMenu', false); var c = $('helpCard'), L = W.menuList(S); c.innerHTML = ''; c.appendChild(el('h2', '', L.title));
    L.lines.forEach(function (t) { c.appendChild(el('p', '', t)); });
    var b = el('button', 'btn', 'とじる'); b.onclick = function () { show('ovHelp', false); }; c.appendChild(b); show('ovHelp', true);
  };

  function refresh() {
    $('hName').textContent = S.name; $('hDate').textContent = W.dateLabel(S); renderHud(); renderViews(); renderQueue(); sizeCanvas(); draw(); showCity();
    var s0 = W.suggest(S)[0]; $('inp').placeholder = '指示を書く（例：' + (s0 || '様子を見る') + '）';
  }
  window.addEventListener('resize', function () { if (S) { sizeCanvas(); draw(); } });
  window.addEventListener('orientationchange', function () { setTimeout(function () { if (S) { sizeCanvas(); draw(); } }, 200); });
  setInterval(function () { if (S && lastMap && lastMap.hasAnim && !document.hidden) { dash = (dash + 1) % 12; draw(); } }, 120);

  // ---------- 新しい世界を作る ----------
  var EXAMPLES = ['宇宙の植民地を生きのびる', '江戸のそば屋を広げる', '未来の東京の電力会社', '魔法の王国を統一する', '海の島の町を育てる'];
  function openCreate() {
    draft = null; draftType = null; $('themeIn').value = ''; $('createPrev').innerHTML = ''; $('bSaveWorld').style.display = 'none';
    var ex = $('themeEx'); ex.innerHTML = '';
    EXAMPLES.forEach(function (t) { var b = el('button', '', t); b.type = 'button'; b.onclick = function () { $('themeIn').value = t; }; ex.appendChild(b); });
    var ty = $('typeSel'); ty.innerHTML = '';
    [[null, 'おまかせ']].concat(Object.keys(Gen.TYPES).map(function (k) { return [k, Gen.TYPES[k].name]; })).forEach(function (p) {
      var b = el('button', p[0] === draftType ? 'on' : '', p[1]); b.type = 'button'; b.onclick = function () { draftType = p[0]; Array.prototype.forEach.call(ty.children, function (x) { x.classList.remove('on'); }); b.classList.add('on'); }; ty.appendChild(b);
    });
    ty.firstChild.classList.add('on');
    show('ovWorld', false); show('ovCreate', true);
  }
  function makeDraft() {
    var text = $('themeIn').value.trim(); if (!text) { $('createPrev').textContent = 'テーマを入力してね（例：「' + EXAMPLES[0] + '」）'; return; }
    draft = Gen.make(text, { type: draftType || undefined, id: 'preview' });
    var d = draft.def, i = draft.info, box = $('createPrev'); box.innerHTML = '';
    var h = el('div', 'prevcard'); h.appendChild(el('h3', '', '「' + d.title + '」'));
    h.appendChild(el('p', '', '型：' + i.typeName + (i.guessedType ? '（おまかせで決めました）' : i.forced ? '（えらんだ型）' : '（ことばから決めました）') + ' ／ ようす：' + i.themeName));
    h.appendChild(el('p', '', d.intro));
    h.appendChild(el('p', '', '場所：' + d.nodes.slice(0, 8).map(function (n) { return n.name; }).join('・') + '…（全部で' + d.nodes.length + 'か所）'));
    h.appendChild(el('p', '', 'ライバル：' + d.factions.map(function (f) { return f.name; }).join('・')));
    if (i.hint.length) { var hb = el('div', 'hintbox'); hb.appendChild(el('b', '', '💡 こう書くともっとくわしくなる')); i.hint.forEach(function (t) { hb.appendChild(el('p', '', t)); }); h.appendChild(hb); }
    else h.appendChild(el('p', 'hintbox', '💡 この型の書きかた：' + i.typeExample));
    box.appendChild(h); $('bSaveWorld').style.display = 'block';
  }
  $('bMake').onclick = makeDraft;
  $('bSaveWorld').onclick = function () {
    if (!draft) return;
    var d = JSON.parse(JSON.stringify(draft.def)); d.id = Core.newCustomId();
    if (!Core.saveCustom(d)) { $('createPrev').textContent = '保存できませんでした（ブラウザの保存がいっぱいかも）。'; return; }
    Core.register(Gen.buildWorld(d)); show('ovCreate', false); openWorlds();
  };
  $('bCancelCreate').onclick = openWorlds;

  // ---------- テスト用 ----------
  window.G = {
    get S() { return S; }, get W() { return W; }, Core: Core, add: function (t) { $('inp').value = t; addCmd(); }, done: finishTurn, begin: begin, setWorld: function (id) { openStart(id); },
    auto: function (n) { for (var i = 0; i < n && !S.over; i++) { var sg = W.suggest(S); Core.endTurn(W, S, sg.slice(0, W.slots(S))); } Core.save(S); queue = []; refresh(); }
  };

  // ---------- はじまり ----------
  registerCustoms();
  var wid = params.get('world');
  if (!wid && (params.get('auto') != null || params.get('go') === '1' || params.get('start') || params.get('fresh'))) wid = 'rail46'; // 1代目からのURLもそのまま使える
  if (wid && worldOf(wid)) {
    W = worldOf(wid); startId = params.get('start') || W.starts[0].id;
    if (params.get('fresh') === '1') Core.clearSave(W.id);
    if (params.get('auto') != null || params.get('go') === '1') {
      var st = W.starts.filter(function (s) { return s.id === startId; })[0] || W.starts[0];
      begin(st.id, st.defName || W.defName, params.get('seed')); if (params.get('auto')) window.G.auto(+params.get('auto'));
    } else openStart(W.id);
  } else openWorlds();
})();
