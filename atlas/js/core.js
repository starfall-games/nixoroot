// ===== core.js : どの「世界」でも使う共通のしくみ =====
// ・乱数（?seed=N で同じ結果になる）
// ・日本語の読み取り（正規化・数字・地名さがし）
// ・ターンの流れ・セーブ
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SAVE_KEY = 'sekai-save-v1';
  var worlds = {};
  function register(w) { worlds[w.id] = w; }

  // ---- 乱数：状態(S.rngS)を進めながら使う。同じseedなら同じ結果 ----
  function makeRng(S) {
    return function () {
      S.rngS = (S.rngS + 0x6D2B79F5) | 0;
      var t = S.rngS;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ---- 日本語の下ごしらえ ----
  function norm(s) {
    s = String(s == null ? '' : s);
    try { s = s.normalize('NFKC'); } catch (e) {}
    s = s.toLowerCase().replace(/[\s、。，．,.!！?？「」『』()（）\[\]]/g, '');
    return s;
  }
  function toHira(s) { // カタカナ→ひらがな
    return s.replace(/[\u30a1-\u30f6]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
  }
  var DIG = { '〇': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  function seg(t) { // 「5千」「三百二十」「1200」→数
    if (!t) return 0;
    var total = 0, cur = '', m = { '千': 1000, '百': 100, '十': 10 };
    for (var i = 0; i < t.length; i++) {
      var ch = t[i];
      if (m[ch]) { total += (cur === '' ? 1 : parseInt(cur, 10)) * m[ch]; cur = ''; }
      else cur += (DIG[ch] !== undefined ? DIG[ch] : ch);
    }
    if (cur) total += parseInt(cur, 10) || 0;
    return total;
  }
  var NUMC = '[0-9〇一二三四五六七八九十百千]';
  // お金（万円で返す）。「5000万」「1億」「2億5000万」
  function parseMoney(h) {
    var re = new RegExp('(' + NUMC + '+億)?(' + NUMC + '+万)?(?:円|えん)?', 'g'), m;
    while ((m = re.exec(h)) !== null) {
      if (m[0] === '') { re.lastIndex++; continue; }
      if (m[1] || m[2]) {
        var oku = m[1] ? seg(m[1].slice(0, -1)) : 0, man = m[2] ? seg(m[2].slice(0, -1)) : 0;
        return oku * 10000 + man;
      }
    }
    return null;
  }
  // 数＋単位（両・人・台 など）
  function parseQty(h, units) {
    var m = new RegExp('(' + NUMC + '+)(?:' + units + ')').exec(h);
    return m ? seg(m[1]) : null;
  }
  function parsePct(h) {
    var m = new RegExp('(' + NUMC + '+)(?:%|パーセント|ぱーせんと|割|わり)').exec(h);
    if (!m) return null;
    var v = seg(m[1]);
    return /割|わり/.test(m[0]) ? v * 10 : v;
  }

  // ---- 地名さがし ----
  var idxCache = {};
  function placeIndex(world) {
    if (idxCache[world.id]) return idxCache[world.id];
    var list = [];
    world.places.forEach(function (p) {
      var keys = [p.name].concat(p.alias || []);
      if (p.kana) keys.push(p.kana);
      keys.forEach(function (k) {
        var key = toHira(norm(k));
        if (key) list.push({ key: key, p: p, short: /^[\u3041-\u3096]+$/.test(key) && key.length <= 2 });
      });
    });
    list.sort(function (a, b) { return b.key.length - a.key.length; });
    idxCache[world.id] = list;
    return list;
  }
  // 戻り値 {places:[p,...](文中の順), rest: 地名をのぞいた文}
  function findPlaces(world, h) {
    var list = placeIndex(world), t = h, found = [], seen = {};
    list.forEach(function (e) {
      var from = 0, i;
      while ((i = t.indexOf(e.key, from)) >= 0) {
        if (e.short) { // 2文字以下のひらがなは、前がひらがなだと別の言葉かもしれない
          var prev = i > 0 ? t[i - 1] : '';
          if (prev && /[\u3041-\u3096]/.test(prev)) { from = i + 1; continue; }
        }
        if (!seen[e.p.id]) { seen[e.p.id] = 1; found.push({ p: e.p, pos: i }); }
        t = t.slice(0, i) + new Array(e.key.length + 1).join('\u0001') + t.slice(i + e.key.length);
        from = i + e.key.length;
        break;
      }
    });
    found.sort(function (a, b) { return a.pos - b.pos; });
    return { places: found.map(function (f) { return f.p; }), rest: t.replace(/\u0001+/g, '') };
  }

  // ---- ゲームの始まり・ターン・セーブ ----
  function newGame(world, opts) {
    opts = opts || {};
    var seed = opts.seed != null && !isNaN(+opts.seed) ? (+opts.seed | 0) : ((Math.random() * 1e9) | 0);
    var S = world.newState(opts.start, opts);
    S.world = world.id; S.seed = seed; S.rngS = seed; S.turn = 0;
    return S;
  }
  // cmds: 指示のもじ列の配列。戻り値: 報告書
  function endTurn(world, S, cmds) {
    var rng = makeRng(S), results = [];
    var max = world.slots(S);
    cmds.slice(0, max).forEach(function (text) {
      var act = world.parse(text, S);
      var r = act && !act.err ? world.execute(S, act, rng) : { outcome: 'fail', text: (act && act.err) || 'うまく読み取れなかった', why: [], hint: '' };
      r.cmd = text; if (!r.type) r.type = 'unknown';
      results.push(r);
    });
    return world.advance(S, rng, results);
  }
  // ---- セーブ：世界ごとに分ける（sekai-save-v1:<世界のid>）----
  // 1代目の「戦後の鉄道」は、むかしのキー sekai-save-v1 にあった。こわさずに引きつぐ（読むだけ・消さない）
  var CUSTOM_KEY = 'sekai-custom-v1';
  function keyOf(id) { return SAVE_KEY + ':' + id; }
  function readKey(k) {
    try { var j = JSON.parse(localStorage.getItem(k) || 'null'); return j && j.v === 1 && j.S ? j.S : null; } catch (e) { return null; }
  }
  function save(S) {
    try { localStorage.setItem(keyOf(S.world), JSON.stringify({ v: 1, S: S })); return true; } catch (e) { return false; }
  }
  function load(id) {
    var S = readKey(keyOf(id));
    if (!S && id === 'rail46') { S = readKey(SAVE_KEY); if (S && !S.world) S.world = 'rail46'; }
    return S;
  }
  function clearSave(id) {
    try { localStorage.removeItem(keyOf(id)); if (id === 'rail46') localStorage.removeItem(SAVE_KEY); } catch (e) {}
  }
  // ---- 自分で作った世界の保存（名前・テーマ・中身のデータ）----
  function listCustom() {
    try { var a = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function writeCustom(a) { try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(a)); return true; } catch (e) { return false; } }
  function saveCustom(def) {
    var a = listCustom().filter(function (d) { return d.id !== def.id; }); a.push(def); return writeCustom(a);
  }
  function renameCustom(id, name) {
    var a = listCustom(); a.forEach(function (d) { if (d.id === id) { d.short = name; d.title = name; } }); writeCustom(a);
  }
  function deleteCustom(id) {
    writeCustom(listCustom().filter(function (d) { return d.id !== id; }));
    try { localStorage.removeItem(keyOf(id)); } catch (e) {}
    delete worlds[id];
  }
  function newCustomId() {
    var used = {}; listCustom().forEach(function (d) { used[d.id] = 1; });
    var n = 1; while (used['my' + n]) n++; return 'my' + n;
  }

  return { register: register, worlds: worlds, makeRng: makeRng, clamp: clamp, norm: norm, toHira: toHira,
    parseMoney: parseMoney, parseQty: parseQty, parsePct: parsePct, seg: seg, findPlaces: findPlaces,
    newGame: newGame, endTurn: endTurn, save: save, load: load, clearSave: clearSave, SAVE_KEY: SAVE_KEY,
    listCustom: listCustom, saveCustom: saveCustom, renameCustom: renameCustom, deleteCustom: deleteCustom, newCustomId: newCustomId, keyOf: keyOf };
});
