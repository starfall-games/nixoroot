// ===== world-rail.js : 世界①「戦後の日本で、鉄道会社を作って広げる」=====
// 【読みかた】
//  parse()   … 入力した日本語を、キーワードと地名で「どんな指示か」に直す（AIは使わない）
//  execute() … 指示がうまくいくか決める。理由（資金・信用・時代・反対・ライバル…）つき
//  advance() … 半年ぶん時間を進める（工事・お客さん・お金・ニュース・できごと）
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    var Core = require('./core.js'), D = require('./world-rail-data.js');
    module.exports = factory(Core, D);
  } else {
    root.RailWorld = factory(root.Core, root.RailData);
    if (root.Core) root.Core.register(root.RailWorld);
  }
})(typeof self !== 'undefined' ? self : this, function (Core, D) {
  'use strict';
  var clamp = Core.clamp;
  var P = {}; D.places.forEach(function (p) { P[p.id] = p; });
  var RIV = {}; D.rivals.forEach(function (r) { RIV[r.id] = r; });
  var REGNAME = { hokkaido: '北海道', tohoku: '東北', kanto: '関東', chubu: '中部', kansai: '近畿', chugoku: '中国', shikoku: '四国', kyushu: '九州' };

  // ---------- 小さな道具 ----------
  function fm(m) { // 万円 → 文字
    m = Math.round(m);
    var a = Math.abs(m);
    if (a >= 10000) return (m / 10000).toFixed(a >= 100000 ? 0 : 1) + '億円';
    return m.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '万円';
  }
  function rad(x) { return x * Math.PI / 180; }
  var kmCache = {};
  function distKm(a, b) { // 線路は曲がるので1.3倍
    var k = a < b ? a + '|' + b : b + '|' + a;
    if (kmCache[k] != null) return kmCache[k];
    var A = P[a], B = P[b];
    var dLat = rad(B.lat - A.lat), dLon = rad(B.lon - A.lon);
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(rad(A.lat)) * Math.cos(rad(B.lat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return (kmCache[k] = Math.max(5, Math.round(6371 * 2 * Math.asin(Math.sqrt(h)) * 1.3)));
  }
  function ptSegKm(c, a, b) { // 町cから線分a-bまでの直線きょり(km)
    var lat0 = rad((P[a].lat + P[b].lat) / 2), kx = 111 * Math.cos(lat0), ky = 111;
    var ax = P[a].lon * kx, ay = P[a].lat * ky, bx = P[b].lon * kx, by = P[b].lat * ky, cx = P[c].lon * kx, cy = P[c].lat * ky;
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? clamp(((cx - ax) * dx + (cy - ay) * dy) / l2, 0, 1) : 0;
    var px = ax + t * dx - cx, py = ay + t * dy - cy;
    return Math.sqrt(px * px + py * py);
  }
  function era(S) { // 年のとちゅうを、なめらかに
    var y = S.year + S.half * 0.5, k = D.eraKeys, i = 0;
    while (i < k.length - 2 && y >= k[i + 1][0]) i++;
    var a = k[i], b = k[i + 1], t = clamp((y - a[0]) / (b[0] - a[0]), 0, 1);
    function f(j) { return a[j] + (b[j] - a[j]) * t; }
    var sh = { econ: 0, mat: 0, bank: 0 };
    (S.shocks || []).forEach(function (s) { sh.econ += s.econ || 0; sh.mat += s.mat || 0; sh.bank += s.bank || 0; });
    return { econ: Math.max(0.3, f(1) + sh.econ), mat: clamp(f(2) + sh.mat, 0.05, 1), labor: f(3), permit: f(4) + (S.flags.ghq ? 0 : 0.05), bank: clamp(f(5) + sh.bank, 0.1, 1), price: f(6) * (S.priceMul || 1) };
  }
  function yrs(S) { return S.year - 1946 + S.half * 0.5; }
  function pop(S, id) {
    var p = P[id], g = 1 + [0.012, 0.03, 0.05][p.g] * Math.min(yrs(S), 26);
    return p.pop * g * (S.popAdj[id] || 1);
  }
  function dateLabel(S) { return S.year + '年' + (S.half === 0 ? '4月〜9月' : '10月〜' + (S.year + 1) + '年3月'); }
  function lineName(L) { return P[L.a].name + '〜' + P[L.b].name + '線'; }
  function openLines(S) { return S.lines.filter(function (l) { return l.st === 'open'; }); }
  function totalKm(S) { return openLines(S).reduce(function (s, l) { return s + l.km; }, 0); }
  function stationCount(S) { return Object.keys(S.stations).length; }
  function stLvl(S, id) { return S.stations[id] ? S.stations[id].lvl : 0; }
  function nearestOwned(S, id) {
    var best = null, bd = 1e9;
    Object.keys(S.stations).forEach(function (k) { if (k !== id) { var d = distKm(k, id); if (d < bd) { bd = d; best = k; } } });
    return best;
  }
  function assetValue(S) {
    var v = 0; S.lines.forEach(function (l) { v += (l.cost || 0) * 0.6; });
    return v + S.veh.n * 100 * era(S).price;
  }
  function loanLimit(S) { var E = era(S); return (assetValue(S) * 0.5 + (S.credit / 100) * 3000 * E.price) * (0.5 + E.bank); }
  // ライバルの線
  function rivalEdges(S) {
    var out = [];
    Object.keys(S.rivals).forEach(function (rid) { S.rivals[rid].lines.forEach(function (e) { out.push({ rid: rid, a: e[0], b: e[1] }); }); });
    return out;
  }
  var natEdges = [];
  D.nationalChains.forEach(function (ch) { for (var i = 0; i + 1 < ch.length; i++) natEdges.push([ch[i], ch[i + 1]]); });
  var natChainOf = {};
  D.nationalChains.forEach(function (ch, ci) { ch.forEach(function (c, i) { (natChainOf[c] = natChainOf[c] || []).push([ci, i]); }); });
  function natParallel(a, b) { // 国の鉄道と、ほぼ同じ区間か
    var A = natChainOf[a] || [], B = natChainOf[b] || [];
    for (var i = 0; i < A.length; i++) for (var j = 0; j < B.length; j++)
      if (A[i][0] === B[j][0] && Math.abs(A[i][1] - B[j][1]) <= 2) return true;
    return false;
  }
  function presence(S, c) { // その町にいるライバルの強さ
    var n = 0;
    rivalEdges(S).forEach(function (e) { if (e.a === c || e.b === c) n += 1; });
    natEdges.forEach(function (e) { if (e[0] === c || e[1] === c) n += 0.5; });
    return n;
  }
  function rivalOnEdge(S, a, b) {
    var f = rivalEdges(S).filter(function (e) { return (e.a === a && e.b === b) || (e.a === b && e.b === a); })[0];
    return f ? f.rid : null;
  }
  function findLine(S, places) { // 指示の地名から対象の線をさがす
    var open = S.lines;
    if (places.length >= 2) {
      var f = open.filter(function (l) { return (l.a === places[0] && l.b === places[1]) || (l.a === places[1] && l.b === places[0]); })[0];
      if (f) return f;
    }
    if (places.length >= 1) {
      var c = open.filter(function (l) { return l.a === places[0] || l.b === places[0] || l.stops.indexOf(places[0]) >= 0; });
      c.sort(function (x, y) { return y.km - x.km; });
      if (c[0]) return c[0];
    }
    return null;
  }

  // ---------- 新しいゲーム ----------
  function newState(startId, opts) {
    var st = D.starts.filter(function (s) { return s.id === startId; })[0] || D.starts[0];
    var su = opts && opts.setup, f = (su && su.f) || {};
    function fv(k, d, lo, hi) { var v = f[k]; return (v == null || isNaN(+v)) ? d : clamp(Math.round(+v), lo, hi); }
    // プレイヤーがえらんだ区間（始点・終点）。まちがいのときは、決まった始まり
    var pair = st.line, custom = false;
    if (su && su.pick && su.pick.length === 2 && su.pick[0] !== su.pick[1] && P[su.pick[0]] && P[su.pick[1]]) { pair = su.pick.slice(); custom = true; }
    var boost = st.boost || 1;
    if (custom) { // 決まった始まりと同じ区間ならそのまま、ちがう区間は ふつうの追い風
      var same = D.starts.filter(function (s) { return (s.line[0] === pair[0] && s.line[1] === pair[1]) || (s.line[0] === pair[1] && s.line[1] === pair[0]); })[0];
      boost = same ? same.boost : 1.3;
    }
    var year = fv('year', 1946, 1946, 1965);
    var S = {
      v: 1, year: year, half: 0, name: (opts && opts.name) || 'あけぼの電鉄', start: st.id,
      cash: fv('cash', 3000, 0, 1000000), debt: 0, credit: 40, staff: fv('staff', 28, 3, 500), eng: 0, tech: 20, morale: 60, wage: 1, fare: 1,
      veh: { n: 3, q: 45 }, mat: 25, adBoost: 0, saveMode: 0, priceMul: 1,
      rel: { gov: 0.3, union: 0.3, bank: 0.3 }, relRival: {}, opp: {}, surveyed: {}, stations: {}, lines: [], dev: {}, popAdj: {},
      rivals: {}, shocks: [], flags: { ghq: true, laborHot: 3, car: false, tv: false, expo: false }, dispute: 0, fareWar: null,
      cashNeg: 0, last: { rev: 0, cost: 0, profit: 0, pax: 0 }, hist: [], nextLine: 1, world: 'rail46', extra: [], hit: [], over: null, ended: false, ach: {}, paxTotal: 0
    };
    D.places.forEach(function (p) { S.opp[p.id] = p.opp; });
    D.rivals.forEach(function (r) { S.rivals[r.id] = { lines: r.lines.map(function (e) { return e.slice(); }) }; S.relRival[r.id] = 0.2; });
    // 1946年より あとから始めたときは、それまでの歴史（フラグ・人口・地図のできごと）を先に反映する
    if (year > 1946) {
      D.events.forEach(function (ev) {
        if (ev.y >= year) return;
        if (ev.ghqEnd) S.flags.ghq = false;
        if (ev.laborHot) S.flags.laborHot = ev.laborHot;
        if (ev.carStart) S.flags.car = true;
        if (ev.tvAge) S.flags.tv = true;
        if (ev.expo) S.flags.expo = true;
        if (ev.priceJump) S.priceMul = (S.priceMul || 1) * ev.priceJump;
        if (ev.boom) Object.keys(ev.boom).forEach(function (c) { S.popAdj[c] = (S.popAdj[c] || 1) * ev.boom[c]; });
      });
      EXTRA.forEach(function (ev) {
        if (ev.y >= year || !P[ev.near]) return;
        S.extra.push({ id: ev.id, name: ev.name, lon: P[ev.near].lon + ev.dx, lat: P[ev.near].lat + ev.dy, kind: ev.kind, near: ev.near, body: ev.body, since: ev.y });
        S.popAdj[ev.near] = (S.popAdj[ev.near] || 1) * ev.boost;
      });
      S.tech = 20 + Math.min(20, Math.round((year - 1946) * 1.2)); S.credit = 45;
    }
    var a = pair[0], b = pair[1], km = distKm(a, b);
    S.lines.push({ id: S.nextLine++, a: a, b: b, km: km, st: 'open', left: 0, dbl: 0, elec: 0, exp: 0, shin: 0, q: 55, dmg: 0, stops: [], cost: km * 60, boost: boost });
    S.stations[a] = { lvl: 1 }; S.stations[b] = { lvl: 1 };
    return S;
  }
  // ---------- 「世界のじゅんび」画面のための説明 ----------
  function setupSpecRail() {
    var yrs0 = []; [1946, 1950, 1955, 1960, 1965].forEach(function (y) { yrs0.push({ v: y, t: y + '年' + (y === 1946 ? '（はじまり・焼け野原）' : y === 1964 ? '' : '') }); });
    var fields = [
      { id: 'year', label: 'はじめる年（おわりは 1975年）', type: 'select', def: 1946, options: yrs0 },
      { id: 'cash', label: '最初のお金（万円）', type: 'range', def: 3000, min: 500, max: 20000, step: 500, unit: '万円' },
      { id: 'staff', label: '最初の社員', type: 'range', def: 28, min: 5, max: 150, step: 1, unit: '人' }
    ];
    return {
      mode: 'pair', labels: ['始点', '終点'], label: '最初の区間', geo: true, land: D.land, landColor: '#efe5c8', sea: '#bcd5de', views: D.views, fields: fields,
      points: function () { return D.places.map(function (p) { return { id: p.id, name: p.name, x: p.lon, y: p.lat, w: p.pop, color: '#6a5a44', sub: p.isl }; }); },
      fromStart: function (id) { var s0 = D.starts.filter(function (s) { return s.id === id; })[0] || D.starts[0], f = {}; fields.forEach(function (fl) { f[fl.id] = fl.def; }); return { pick: s0.line.slice(), f: f }; },
      check: function (su) {
        if (su.pick.length < 2 || !su.pick[0] || !su.pick[1]) return '始点と終点を、地図から1つずつえらんでね。';
        if (su.pick[0] === su.pick[1]) return '始点と終点は、ちがう町にしてね。';
        if (P[su.pick[0]].isl !== P[su.pick[1]].isl) return '最初の線は、同じ島の町どうしにしてね（海をこえる線は、あとから技術がそろえばできる）。';
        return '';
      },
      info: function (su) { if (su.pick.length < 2 || !su.pick[0] || !su.pick[1] || su.pick[0] === su.pick[1]) return ''; return P[su.pick[0]].name + '〜' + P[su.pick[1]].name + '（約' + distKm(su.pick[0], su.pick[1]) + 'km）'; }
    };
  }

  // ---------- 読み取り（キーワード辞書）----------
  var RX = {
    wait: /(様子を見る|ようすをみる|様子見|何もしない|なにもしない|待つ|まつ$|休む|やすむ|休憩|のんびり|ゆっくり)/,
    save: /(節約|せつやく|倹約|けんやく|経費を(削|へら|減)|むだをなくす|ムダをなくす|貯金|ためる|貯め)/,
    repay: /(返済|へんさい|返す|かえす|完済|借金を(減|へら)|ろーんを(減|へら)|借金をなくす)/,
    loan: /(借り|借入|借金|融資|ろーん|銀行|ぎんこう|出資|増資|資金(を|が)?(調達|集め|ください|ほし|欲し|たりな|足りな|貸)|お金(を|が)?(借|かり|ほし|欲し|貸|かし|たりな|足りな|ください)|かりる|かして|貸して|ようし|しきんぐり|資金繰)/,
    materials: /(資材|しざい|鉄材|てつざい|鋼材|こうざい|せめんと|石炭|せきたん|枕木|まくらぎ|やみ|闇)/,
    wage: /(給料|きゅうりょう|給与|賃金|ちんぎん|賃上げ|ちんあげ|ぼーなす|賞与|待遇|たいぐう|手当|てあて|べーすあっぷ|べあ)/,
    fare: /(運賃|うんちん|料金|りょうきん|切符|きっぷ|値段|ねだん)/,
    develop: /(沿線開発|えんせんかいはつ|住宅|じゅうたく|団地|だんち|にゅーたうん|ひゃっかてん|百貨店|でぱーと|ゆうえんち|遊園地|駅前|えきまえ|びる|商業施設|まんしょん|分譲|ぶんじょう|宅地|たくち)/,
    fire: /(解雇|かいこ|くび|首にする|りすとら|人(を|員を)?(減|へら|削)|人減らし|人員削減)/,
    hire: /(雇|やと|採用|さいよう|募集|ぼしゅう|人手|ひとで|駅員|えきいん|運転士|うんてんし|車掌|しゃしょう|職員|しょくいん|社員|しゃいん|従業員|じゅうぎょういん|技術者|ぎじゅつしゃ|えんじにあ|すたっふ|人(を|員を)?(増|ふや|集め|あつめ)|人材|じんざい|復員|ふくいん|求人|きゅうじん|人が(ほし|欲し|たりな|足りな))/,
    ad: /(宣伝|せんでん|広告|こうこく|ぽすたー|ちらし|きゃんぺーん|ぴーあーる|あぴーる|広報|こうほう|らじお|こまーしゃる|しーえむ|ぷれすりりーす|ちゃんと知らせ)/,
    negotiate: /(交渉|こうしょう|話し合|はなしあ|相談|そうだん|説得|せっとく|お願い|おねがい|陳情|ちんじょう|折衝|せっしょう|説明会|せつめいかい|説明|せつめい|あいさつ|挨拶|根回し|ねまわし|協力|きょうりょく|提携|ていけい|謝罪|しゃざい|おわび|お詫び|頼む|たのむ|話をつけ|はなしをつけ|会談|かいだん|会って|あって|話す|はなす|話を)/,
    survey: /(調査|ちょうさ|調べ|しらべ|視察|しさつ|下見|したみ|見に行|みにいく|測量|そくりょう|りさーち|あんけーと)/,
    acquire: /(買収|ばいしゅう|合併|がっぺい|吸収|きゅうしゅう|買い取|かいと|乗っ取|のっとり)/,
    scrap: /(廃線|はいせん|廃止|はいし|休止|きゅうし|撤去|てっきょ|閉鎖|へいさ|閉め|しめる|やめる|やめたい|やめよう)/,
    buy: /(車両|しゃりょう|電車|でんしゃ|汽車|きしゃ|列車|れっしゃ|気動車|きどうしゃ|機関車|きかんしゃ|客車|きゃくしゃ|でぃーぜる|新型車|新造車)/,
    buyV: /(買|かい|購入|こうにゅう|導入|どうにゅう|増や|ふや|増備|ぞうび|発注|はっちゅう|ほし|欲し|そろえ|揃え|入れ|いれ|調達|ちょうたつ|もらう|もらい|ゆずって|譲って)/,
    electrify: /(電化|でんか)/,
    dbl: /(複線|ふくせん|複々線|ふくふくせん)/,
    safety: /(安全|あんぜん|整備|せいび|点検|てんけん|保線|ほせん|修理|しゅうり|めんて|補修|ほしゅう|直す|なおす|踏切|ふみきり|ぶれーき|信号|しんごう)/,
    express: /(特急|とっきゅう|急行|きゅうこう|快速|かいそく|すぴーどあっぷ|高速化)/,
    research: /(技術|ぎじゅつ|研究|けんきゅう|研修|けんしゅう|勉強|べんきょう|学ぶ|まなぶ|近代化|きんだいか)/,
    station: /駅(?!員|長|前|名|弁)/,
    stationV: /(作|造|つく|新設|しんせつ|建|たて|設置|せっち|増|ふや|広|ひろ|改築|かいちく|立派|りっぱ|大きく|おおきく|拡張|かくちょう|増築|開設|かいせつ|設け|もうけ|置|おく|出来|でき)/,
    line: /(線|せん$|せんを|路線|ろせん|鉄道|てつどう|れーる|線路|せんろ|しんかんせん)/,
    lineV: /(引|ひく|ひき|ひこう|敷|しく|しき|作|造|つく|通|とお|延ば|のば|伸ば|延伸|延長|えんちょう|建設|けんせつ|開通|かいつう|つな|繋|結|むす|走らせ|はしらせ|開業|かいぎょう|工事|こうじ|広げ|ひろげ|拡大|かくだい)/,
    lineV2: /(延ば|のば|伸ば|延伸|延長|つな(ぐ|げ|ご|い)|結(ぶ|ぼ)|むす(ぶ|ぼ|び)|まで(通|引|敷|つな|のば|延|伸))/,
    shin: /(新幹線|しんかんせん|超特急|ちょうとっきゅう|高速鉄道)/
  };
  function t(rx, s) { return rx.test(s); }

  function parse(text, S) {
    var n = Core.norm(text); if (!n) return null;
    var h = Core.toHira(n), pf = Core.findPlaces(D2, h), pl = pf.places.map(function (p) { return p.id; }), r = pf.rest;
    var act = { type: null, places: pl, raw: text };
    function set(type, extra) { act.type = type; if (extra) for (var k in extra) act[k] = extra[k]; return act; }
    var money = Core.parseMoney(r), pct = Core.parsePct(r);
    if (t(RX.wait, r)) return set('wait');
    if (t(RX.save, r) && !t(RX.wage, r)) return set('save');
    if (t(RX.repay, r)) return set('repay', { money: money, all: /(全部|ぜんぶ|すべて|全額)/.test(r) });
    if (t(RX.loan, r) && !t(RX.negotiate, r)) return set('loan', { money: money });
    if (t(RX.materials, r)) return set('materials', { black: /(やみ|闇)/.test(r) });
    if (t(RX.wage, r)) return set('wage', { dir: /(下げ|さげ|減ら|へら|かっと|削|ない|やすく)/.test(r) ? -1 : 1, pct: pct });
    if (t(RX.fare, r)) {
      var dir = /(下げ|さげ|安く|やすく|値下|ねさげ|割引|わりびき|へら|減ら|無料|ただ|引き下げ)/.test(r) ? -1 : /(上げ|あげ|高く|たかく|値上|ねあげ|引き上げ|ふや|増や)/.test(r) ? 1 : 0;
      if (!dir) return set('fare', { err: '運賃を上げるの？下げるの？ 例：「運賃を少し下げる」「運賃を1割上げる」' });
      return set('fare', { dir: dir, pct: pct });
    }
    if (t(RX.develop, r) && /(作|造|つく|建|たて|開発|かいはつ|整備|せいび|増|ふや|入れ|分譲|ぶんじょう|開く|ひらく|誘致|ゆうち)/.test(r)) {
      var kind = /(ひゃっかてん|百貨店|でぱーと|びる|商業)/.test(r) ? 's' : /(ゆうえんち|遊園地)/.test(r) ? 'p' : 'h';
      return set('develop', { kind: kind });
    }
    if (t(RX.fire, r)) return set('fire', { n: Core.parseQty(r, '人|にん|名') });
    if (t(RX.hire, r)) return set('hire', { n: Core.parseQty(r, '人|にん|名'), eng: /(技術者|ぎじゅつしゃ|えんじにあ)/.test(r) });
    if (t(RX.ad, r)) return set('ad');
    if (t(RX.negotiate, r)) {
      var who = null, rid = null;
      D.rivals.forEach(function (rv) { rv.key.forEach(function (k) { if (r.indexOf(Core.toHira(Core.norm(k))) >= 0) rid = rv.id; }); });
      if (/(ghq|じーえいちきゅー|進駐軍|しんちゅうぐん|占領軍|せんりょうぐん|あめりか)/.test(r)) who = 'ghq';
      else if (/(運輸省|うんゆしょう|役所|やくしょ|役人|やくにん|政府|せいふ|大臣|だいじん|許可|きょか|免許|めんきょ|官庁|国|くに)/.test(r)) who = 'gov';
      else if (/(組合|くみあい|労働|ろうどう|すと|従業員|じゅうぎょういん|社員|しゃいん|職員|しょくいん)/.test(r)) who = 'union';
      else if (rid || /(らいばる|競合|きょうごう|他社|たしゃ|競争|きょうそう|相手の会社)/.test(r)) who = 'rival';
      else if (pl.length || /(地元|じもと|住民|じゅうみん|町内|ちょうない|商店街|しょうてんがい|地主|じぬし|村|むら|農家|のうか|町の人|まちのひと)/.test(r)) who = 'local';
      if (!who) return set('negotiate', { err: 'だれと交渉するの？ 例：「運輸省の役人と交渉する」「〇〇の住民と話し合う」「労働組合と話し合う」「ライバルと協力する」' });
      return set('negotiate', { who: who, rid: rid });
    }
    if (t(RX.survey, r)) {
      if (!pl.length) return set('survey', { err: 'どこを調べるの？ 例：「岡山を調査する」' });
      return set('survey');
    }
    if (t(RX.acquire, r)) {
      var rid2 = null;
      D.rivals.forEach(function (rv) { rv.key.forEach(function (k) { if (r.indexOf(Core.toHira(Core.norm(k))) >= 0) rid2 = rv.id; }); });
      return set('acquire', { rid: rid2 });
    }
    if (t(RX.scrap, r) && (pl.length || t(RX.line, r))) return set('scrap');
    if ((t(RX.buy, r) || /[0-9一二三四五六七八九十]+(両|りょう)/.test(r)) && t(RX.buyV, r)) return set('buy', { n: Core.parseQty(r, '両|台|本|編成|りょう|だい'), used: /(中古|ちゅうこ|おさがり|お下がり|古い|ふるい|ゆずって|譲って)/.test(r) });
    if (t(RX.electrify, r)) return set('tech', { sub: 'electrify' });
    if (t(RX.dbl, r)) return set('tech', { sub: 'dbl' });
    if (t(RX.express, r)) return set('tech', { sub: 'express' });
    if (t(RX.safety, r)) return set('tech', { sub: 'safety' });
    if (t(RX.research, r)) return set('tech', { sub: 'research' });
    if (t(RX.station, r) && t(RX.stationV, r)) {
      if (!pl.length) return set('station', { err: 'どの町に駅を作るの？ 例：「八王子に駅を作る」' });
      return set('station');
    }
    var isShin = t(RX.shin, r);
    if (((t(RX.line, r) && t(RX.lineV, r)) || (pl.length && t(RX.lineV2, r)) || (isShin && pl.length)) ) {
      if (!pl.length) return set('line', { err: 'どこへ線を引くの？ 例：「横浜まで線を延ばす」「神戸と岡山を結ぶ」', shin: isShin });
      return set('line', { shin: isShin });
    }
    return null;
  }
  var D2 = { id: 'rail46', places: D.places }; // 地名さがし用

  function describe(act) {
    var pn = act.places.map(function (c) { return P[c].name; }).join('〜');
    var m = {
      line: '線をつくる', station: '駅をつくる', fare: act.dir > 0 ? '運賃を上げる' : '運賃を下げる', wage: act.dir > 0 ? '給料を上げる' : '給料を下げる',
      loan: '資金を借りる', repay: '借金を返す', buy: '車両を買う', hire: act.eng ? '技術者をやとう' : '人をやとう', fire: '人を減らす', ad: '宣伝する',
      develop: act.kind === 's' ? '百貨店をたてる' : act.kind === 'p' ? '遊園地をつくる' : '住宅地を開発', negotiate: '交渉する', survey: '調査する', acquire: 'ライバルを買収',
      scrap: '線をやめる', save: '節約する', wait: '様子を見る', materials: act.black ? 'ヤミで資材を集める' : '資材を集める',
      tech: { electrify: '電化する', dbl: '複線にする', express: '急行を走らせる', safety: '安全・整備', research: '技術をみがく' }[act.sub] || '技術'
    }[act.type] || act.type;
    if (act.shin && act.type === 'line') m = '新幹線をつくる';
    return m + (pn ? '：' + pn : '');
  }

  // ---------- 成功判定 ----------
  function judge(base, fx, rng, partialShare) {
    var sc = base; fx.forEach(function (f) { sc += f.v; });
    var pS = clamp(sc, 0.04, 0.95), pP = (1 - pS) * (partialShare == null ? 0.4 : partialShare), r = rng(), o;
    var neg = fx.filter(function (f) { return f.v < -0.02; }).sort(function (a, b) { return a.v - b.v; });
    var pos = fx.filter(function (f) { return f.v > 0.02; }).sort(function (a, b) { return b.v - a.v; });
    if (r < pS) o = 'success'; else if (r < pS + pP) o = 'partial'; else o = (neg[0] && neg[0].k === 'refuse') ? 'refuse' : 'fail';
    var why = o === 'success' ? pos.slice(0, 2).map(function (f) { return f.t; }) : neg.slice(0, 2).map(function (f) { return f.t; });
    var hint = '';
    if (o !== 'success') for (var i = 0; i < neg.length; i++) if (neg[i].h) { hint = neg[i].h; break; }
    return { o: o, p: pS, why: why, hint: hint };
  }
  function res(outcome, text, why, hint, extra) {
    var r = { outcome: outcome, text: text, why: why || [], hint: hint || '' };
    if (extra) for (var k in extra) r[k] = extra[k];
    return r;
  }
  function noCash(need, S) { return res('fail', 'お金が足りなくて、できなかった（必要：' + fm(need) + '、いまの資金：' + fm(S.cash) + '）', ['資金が足りない'], '「銀行から資金を借りる」「運賃を上げる」などで資金を作ろう', { nodice: true }); }

  // ---------- 指示を実行 ----------
  function execute(S, a, rng) {
    var E = era(S), idx = E.price, ft = EX[a.type];
    if (!ft) return res('fail', '読み取れなかった', [], '', { nodice: true });
    var r = ft(S, a, rng, E, idx);
    r.type = a.type;
    return r;
  }
  var EX = {};

  EX.wait = function () { return res('success', 'あわてず、ようすを見ることにした。', ['何もせず時間をすごした'], '', { nodice: true }); };
  EX.save = function (S) { S.saveMode = 1; S.morale = clamp(S.morale - 3, 0, 100); return res('success', '会社じゅうでむだをけずる。次の半年は、経費が約1割へる。（ちょっと士気が下がる）', ['みんなで節約した'], '', { nodice: true }); };

  EX.line = function (S, a, rng, E, idx) {
    var pl = a.places, A, B, own = function (c) { return !!S.stations[c]; }, i;
    if (a.err) return res('fail', a.err, [], '', { nodice: true });
    if (pl.length >= 2) {
      A = pl[0]; B = pl[1];
      if (!own(A) && own(B)) { A = pl[1]; B = pl[0]; }
      else if (!own(A) && !own(B)) {
        var np = nearestOwned(S, A), nn = np ? P[np].name : '';
        return res('fail', P[pl[0]].name + 'にも' + P[pl[1]].name + 'にも、まだ駅がない。線は、いま駅のある町からつなぐ。', ['つなぐ起点がない'], 'たとえば「' + P[A].name + 'まで線を延ばす」（' + nn + 'から延びる）', { nodice: true });
      }
    } else {
      B = pl[0];
      if (own(B)) return res('fail', P[B].name + 'にはもう駅がある。どこからつなぐのか、もう1つ地名を言ってね。', [], '例：「' + P[B].name + 'と大阪を結ぶ」', { nodice: true });
      A = nearestOwned(S, B);
    }
    var km = distKm(A, B), ai = P[A].isl, bi = P[B].isl, shin = !!a.shin, sea = ai !== bi, seaCost = 1;
    if (A === B) return res('fail', '同じ町どうしは結べない。', [], '', { nodice: true });
    var ex = S.lines.filter(function (l) { return (l.a === A && l.b === B) || (l.a === B && l.b === A); })[0];
    if (ex) return res('fail', P[A].name + 'と' + P[B].name + 'の間には、もう自社の線がある' + (ex.st === 'build' ? '（いま工事中）' : '') + '。', [], '', { nodice: true });
    if (S.lines.some(function (l) { return l.st === 'build' && (l.b === B || l.a === B); })) return res('fail', P[B].name + 'へは、もう別の線を工事中。', [], '開通してから、つぎの線を考えよう', { nodice: true });
    if (shin && (S.tech < 70 || yrs(S) < 12)) return res('fail', '新幹線は、技術が70以上になって、1958年をすぎてからでないと作れない（いまの技術：' + Math.round(S.tech) + '）。', ['技術がまだ足りない'], '「技術者をやとう」「技術を研究する」で技術をのばそう', { nodice: true });
    if (sea) {
      var pairKey = [ai, bi].sort().join('');
      var need = pairKey === 'hq' ? [40, 4] : [80, 16]; // [技術, 年数]
      if (S.tech < need[0] || yrs(S) < need[1]) return res('fail', '海をこえる線は、技術' + need[0] + '以上、' + (1946 + need[1]) + '年以降でないと工事できない。', ['海をわたる技術がない'], '', { nodice: true });
      seaCost = 3.5;
    }
    var maxKm = (60 + S.tech) * (shin ? 3 : 1);
    if (km > maxKm) {
      var mid = null, bd = 1e9;
      D.places.forEach(function (c) { if (c.id !== A && c.id !== B && P[c.id].isl === ai) { var d1 = distKm(A, c.id), d2 = distKm(c.id, B); if (d1 <= maxKm && d2 < km - 10 && d2 < bd) { bd = d2; mid = c.id; } } });
      return res('fail', P[A].name + 'から' + P[B].name + 'は' + km + 'kmもあって、いまの会社の力では一気に作れない（目安 約' + Math.round(maxKm) + 'kmまで）。', ['きょりが長すぎる'], mid ? '「' + P[mid].name + 'まで線を延ばす」と、近い町から少しずつ延ばそう' : '技術を上げると、長い線も作れる', { nodice: true });
    }
    var cost = km * 60 * idx * (1 + 0.012 * yrs(S)) * (1 + 0.15 * (P[A].mt + P[B].mt)) * seaCost * (shin ? 3.5 : 1);
    var matNeed = km * 0.6 * (shin ? 2 : 1);
    if (S.cash < cost) return noCash(cost, S);
    var fx = [], o = (S.opp[A] + S.opp[B]) / 2, rv = rivalOnEdge(S, A, B);
    fx.push({ t: '会社の信用が高い', v: 0 });
    var cv = (S.credit - 50) / 160; fx[0] = { t: cv > 0 ? '会社の信用が高い' : '会社の信用がまだ低い', v: cv, k: 'refuse', h: '黒字にして、宣伝して、信用をつけよう' };
    fx.push({ t: S.flags.ghq ? 'GHQと国は、新しい線より復興を先にしたがっている' : '国の方針で、新しい免許はきびしい', v: (E.permit - 0.55) * 0.7, k: 'refuse', h: '「運輸省の役人と交渉する」と少しよくなる' });
    fx.push({ t: S.rel.gov > 0.3 ? '運輸省との関係がよい' : '運輸省との関係がうすい', v: (S.rel.gov - 0.3) * 0.5, k: 'refuse', h: '「運輸省の役人と交渉する」' });
    var mr = S.mat / matNeed;
    fx.push({ t: mr >= 1 ? 'レールや枕木は足りている' : 'レールや枕木などの資材が足りない', v: mr >= 1 ? 0.06 : -(1 - mr) * 0.45, k: 'fail', h: '「資材を集める」' });
    fx.push({ t: o < 0.28 ? '地元はあまり反対していない' : P[A].name + '・' + P[B].name + 'のあたりで地元が反対している', v: -(o - 0.28) * 0.9, k: 'refuse', h: '「' + P[B].name + 'の住民と話し合う」' });
    if (rv) fx.push({ t: RIV[rv].name + 'が、すでにこの区間を持っている', v: -0.22, k: 'refuse', h: 'ほかの区間をねらうか、「ライバルと交渉」' });
    if (natParallel(A, B)) fx.push({ t: '国の鉄道と並ぶ区間は、免許がおりにくい', v: -0.1, k: 'refuse', h: '国の鉄道がない町をねらう' });
    fx.push({ t: S.tech >= 35 ? '工事の技術がある' : 'まだ工事の技術が足りない', v: (S.tech - 35) / 250, k: 'fail', h: '「技術者をやとう」「技術を研究する」' });
    if (S.staff < 12 + km * 0.25) fx.push({ t: '工事をする人手が足りない', v: -0.1, k: 'fail', h: '「人を10人やとう」' });
    if (S.surveyed[B] != null && S.turn - S.surveyed[B] <= 6) fx.push({ t: '事前に' + P[B].name + 'を調査してあった', v: 0.08 });
    if (shin) fx.push({ t: '新幹線は国をあげた大工事で、役所もしんちょう', v: -0.12, k: 'refuse' });
    var j = judge(0.5, fx, rng, 0.4), nm = P[A].name + '〜' + P[B].name + '線（' + km + 'km）';
    if (j.o === 'success' || j.o === 'partial') {
      var endC = B, left = Math.max(1, Math.ceil(km / (35 + S.tech * 0.3))) + (shin ? 1 : 0), c2 = cost, km2 = km, text, mid2 = null;
      if (j.o === 'partial') {
        var bd2 = 1e9; D.places.forEach(function (c) { if (c.id !== A && c.id !== B && !own(c.id) && P[c.id].isl === ai && !sea) { var d1 = distKm(A, c.id), d2 = distKm(c.id, B); if (d1 + d2 <= km * 1.25 && d1 >= 15 && d1 < km - 10 && d2 < bd2) { bd2 = d2; mid2 = c.id; } } });
        if (mid2 && rng() < 0.6) { endC = mid2; km2 = distKm(A, mid2); c2 = cost * (km2 / km); }
        else { c2 = cost * 1.35; left += 1; }
      }
      S.cash -= c2; S.mat = Math.max(0, S.mat - matNeed * (km2 / km));
      S.lines.push({ id: S.nextLine++, a: A, b: endC, km: km2, st: 'build', left: left, dbl: 0, elec: 0, exp: 0, shin: shin ? 1 : 0, q: 80, dmg: 0, stops: [], cost: c2 });
      if (j.o === 'success') text = nm + 'の免許がおりて、工事が始まった。費用 ' + fm(c2) + '、あと約' + left + '期（' + left * 6 + 'か月）で開通する見こみ。';
      else if (endC !== B) text = '免許は一部だけ。まず' + P[A].name + '〜' + P[endC].name + '（' + km2 + 'km）だけ作ることになった。費用 ' + fm(c2) + '、あと約' + left + '期。';
      else text = '免許はおりたが、工事がむずかしく、予算がふくらんだ。費用 ' + fm(c2) + '、あと約' + left + '期。';
      return res(j.o, text, j.why, j.o === 'partial' ? j.hint : '', { p: j.p });
    }
    S.cash -= cost * 0.02;
    return res(j.o, j.o === 'refuse' ? nm + 'は、免許をもらえなかった。' : nm + 'の計画は進められなかった。', j.why, j.hint, { p: j.p });
  };

  EX.station = function (S, a, rng, E, idx) {
    if (a.err) return res('fail', a.err, [], '', { nodice: true });
    var c = a.places[0], nm = P[c].name, lvl = stLvl(S, c), host = null, cost;
    if (lvl >= 3) return res('fail', nm + '駅はもう一番大きい駅になっている。', [], '', { nodice: true });
    if (lvl === 0) {
      var bd = 25;
      S.lines.forEach(function (l) { var d = ptSegKm(c, l.a, l.b); if (d < bd) { bd = d; host = l; } });
      if (!host) return res('fail', nm + 'のまわりには、自社の線路がない。駅は線路のそばにしか作れない。', ['線路がない'], '「' + nm + 'まで線を延ばす」', { nodice: true });
    }
    cost = (lvl === 0 ? 120 : 150 * (lvl + 1)) * idx;
    if (S.cash < cost) return noCash(cost, S);
    var fx = [], o = S.opp[c];
    fx.push({ t: '信用がある', v: (S.credit - 50) / 250 });
    fx.push({ t: o < 0.28 ? '地元は駅を歓迎している' : nm + 'の地元が、駅に反対している', v: -(o - 0.28) * 0.7, k: 'refuse', h: '「' + nm + 'の住民と話し合う」' });
    fx.push({ t: S.mat >= 6 ? '資材は足りる' : '駅を作る資材が足りない', v: S.mat >= 6 ? 0.05 : -0.2, k: 'fail', h: '「資材を集める」' });
    fx.push({ t: E.permit > 0.5 ? '許可は取りやすい' : '駅の許可がきびしい', v: (E.permit - 0.5) * 0.5, k: 'refuse' });
    var j = judge(0.75, fx, rng, 0.35);
    if (j.o === 'success' || j.o === 'partial') {
      var c2 = j.o === 'partial' ? cost * 1.4 : cost;
      S.cash -= c2; S.mat = Math.max(0, S.mat - 5);
      if (lvl === 0) { S.stations[c] = { lvl: 1 }; if (host.stops.indexOf(c) < 0 && c !== host.a && c !== host.b) host.stops.push(c); }
      else S.stations[c].lvl++;
      return res(j.o, nm + '駅を' + (lvl === 0 ? '新しく作った' : 'りっぱに建てかえた（レベル' + (lvl + 1) + '）') + '。費用 ' + fm(c2) + (j.o === 'partial' ? '（工事がむずかしく、お金が余分にかかった）' : '。'), j.o === 'partial' ? j.why : j.why, '', { p: j.p });
    }
    S.cash -= cost * 0.02;
    return res(j.o, nm + '駅の工事は、始められなかった。', j.why, j.hint, { p: j.p });
  };

  EX.fare = function (S, a, rng, E) {
    var step = (a.pct != null ? clamp(a.pct, 1, 40) : 10) / 100;
    if (a.dir < 0) {
      if (S.fare <= 0.55) return res('fail', 'これ以上、運賃は下げられない（会社がもたない）。', [], '', { nodice: true });
      var nf = Math.max(0.5, S.fare * (1 - step)); S.fare = nf; S.credit = clamp(S.credit + 1.5, 0, 100);
      return res('success', '運賃を下げた（いまの運賃：ふつうの' + Math.round(S.fare * 100) + '%）。お客さんはふえるが、1人あたりの収入は減る。評判は上がった。', ['お客さんによろこばれる'], '', { nodice: true });
    }
    var fx = [];
    fx.push({ t: S.priceHot ? '物価が上がっているので、値上げに理解がある' : '物価が落ち着いていて、値上げの理由が弱い', v: S.priceHot ? 0.15 : -0.08, k: 'refuse' });
    fx.push({ t: '運輸省との関係', v: (S.rel.gov - 0.3) * 0.5, k: 'refuse', h: '「運輸省と交渉する」' });
    fx.push({ t: S.credit > 50 ? 'サービスの評判がよい' : '評判がいまひとつで、反対されやすい', v: (S.credit - 50) / 200, k: 'refuse', h: '宣伝やサービスで信用を上げよう' });
    fx.push({ t: S.fare > 1.2 ? 'すでに高めの運賃で、これ以上は反対が強い' : '', v: S.fare > 1.2 ? -(S.fare - 1.2) * 1.2 : 0, k: 'refuse' });
    if (S.fareWar) fx.push({ t: 'ライバルが運賃を下げて対抗しているので、お客さんがにげやすい', v: -0.1, k: 'fail' });
    fx = fx.filter(function (f) { return f.t; });
    var j = judge(0.5, fx, rng, 0.4);
    if (j.o === 'success' || j.o === 'partial') {
      var k = j.o === 'partial' ? 0.5 : 1; S.fare = Math.min(1.8, S.fare * (1 + step * k)); S.credit = clamp(S.credit - 1, 0, 100);
      return res(j.o, '運賃を上げた（いまの運賃：ふつうの' + Math.round(S.fare * 100) + '%）' + (j.o === 'partial' ? '。役所の許可は半分だけだった。' : '。'), j.why, '', { p: j.p });
    }
    return res(j.o, j.o === 'refuse' ? '運賃の値上げは、許可されなかった。' : '運賃の値上げは、見送ることになった。', j.why, j.hint, { p: j.p });
  };

  EX.wage = function (S, a, rng) {
    var step = (a.pct != null ? clamp(a.pct, 1, 30) : 10) / 100;
    if (a.dir > 0) {
      if (S.wage >= 1.8) return res('fail', 'これ以上は、会社がもたない。', [], '', { nodice: true });
      S.wage = Math.min(1.8, S.wage + step); S.morale = clamp(S.morale + 8, 0, 100); S.rel.union = clamp(S.rel.union + 0.06, 0, 1);
      return res('success', '給料を上げた（いま：ふつうの' + Math.round(S.wage * 100) + '%）。みんなやる気が出た。そのぶん毎期の人件費はふえる。', ['みんなによろこばれた'], '', { nodice: true });
    }
    var fx = [{ t: '組合との関係がよい', v: (S.rel.union - 0.3) * 0.6, k: 'refuse', h: '「労働組合と話し合う」' }, { t: S.morale > 55 ? '士気が高くて、受け入れられやすい' : '士気がひくく、反発が強い', v: (S.morale - 55) / 150, k: 'refuse' }];
    if (S.wage < 0.9) fx.push({ t: '給料はもうだいぶ低い', v: -0.3, k: 'refuse' });
    var j = judge(0.45, fx, rng, 0.2);
    if (j.o === 'success') { S.wage = Math.max(0.6, S.wage - step); S.morale = clamp(S.morale - 12, 0, 100); return res('success', '給料を下げた。経費はへるが、士気が下がった。', j.why, '', { p: j.p }); }
    S.morale = clamp(S.morale - 4, 0, 100);
    return res(j.o === 'partial' ? 'fail' : j.o, '給料を下げる話は、組合に受け入れられなかった。', j.why, j.hint, { p: j.p });
  };

  EX.loan = function (S, a, rng, E, idx) {
    var lim = loanLimit(S), want = a.money != null ? a.money : Math.max(300, Math.min(1200 * idx, (lim - S.debt) * 0.8)), lev = (S.debt + want) / Math.max(1, lim);
    if (want <= 0) return res('fail', '金額がわからなかった。', [], '例：「銀行から3000万円借りる」', { nodice: true });
    var fx = [];
    fx.push({ t: lev > 1 ? 'すでに借金が多く、貸すのはあぶないと言われた' : '返せる見こみがあると見られた', v: lev > 1 ? -0.45 : 0.15 * (1 - lev), k: 'refuse', h: '「借金を返す」、黒字を重ねる' });
    fx.push({ t: S.credit > 50 ? '会社の信用がある' : '会社の信用がまだ低い', v: (S.credit - 45) / 150, k: 'refuse', h: '宣伝や黒字で信用を上げる' });
    fx.push({ t: E.bank > 0.55 ? '銀行がお金を貸しやすい時期' : '銀行がお金をあまり貸せない時期（戦後のお金不足・引きしめ）', v: (E.bank - 0.5) * 0.6, k: 'refuse' });
    fx.push({ t: S.rel.bank > 0.3 ? '銀行とつきあいが長い' : '', v: (S.rel.bank - 0.3) * 0.4, k: 'refuse' });
    fx.push({ t: S.last.profit > 0 ? '最近の決算が黒字' : (S.turn > 0 ? '最近の決算が赤字' : ''), v: S.turn === 0 ? 0 : S.last.profit > 0 ? 0.1 : -0.1, k: 'refuse', h: '運賃やお客さんをふやして黒字にしよう' });
    fx = fx.filter(function (f) { return f.t; });
    var j = judge(0.6, fx, rng, 0.45);
    if (j.o === 'success' || j.o === 'partial') {
      var got = Math.min(want, Math.max(0, lim - S.debt)) * (j.o === 'partial' ? 0.55 : 1);
      if (got < 50) return res('refuse', '貸せる上限をこえていて、借りられなかった。', ['借金が多い'], '「借金を返す」', { p: j.p });
      S.cash += got; S.debt += got; S.rel.bank = clamp(S.rel.bank + 0.03, 0, 1);
      return res(j.o, '銀行から ' + fm(got) + ' を借りた' + (j.o === 'partial' ? '（希望の ' + fm(want) + ' には足りなかった）' : '') + '。毎期、利子として借金の4%を払う。', j.why, '', { p: j.p });
    }
    return res(j.o, '融資は、ことわられた。', j.why, j.hint, { p: j.p });
  };

  EX.repay = function (S, a) {
    if (S.debt <= 0) return res('fail', '返す借金はもうない。', [], '', { nodice: true });
    var amt = a.all ? S.debt : a.money != null ? a.money : S.debt;
    amt = Math.min(amt, S.debt, Math.max(0, S.cash - 100));
    if (amt < 1) return noCash(Math.min(S.debt, a.money || S.debt), S);
    S.cash -= amt; S.debt -= amt; S.credit = clamp(S.credit + 1.5, 0, 100); S.rel.bank = clamp(S.rel.bank + 0.05, 0, 1);
    return res('success', '借金を ' + fm(amt) + ' 返した。のこり ' + fm(S.debt) + '。信用が上がった。', ['約束どおり返した'], '', { nodice: true });
  };

  EX.buy = function (S, a, rng, E, idx) {
    var n = clamp(a.n || 2, 1, 30), used = !!a.used, unit = (used ? 55 : 120) * idx, fx = [];
    if (S.cash < unit) return noCash(unit, S);
    if (n * unit > S.cash) { n = Math.max(1, Math.floor(S.cash / unit)); }
    if (!used) {
      fx.push({ t: E.mat >= 0.5 ? '車両を作る材料が出まわっている' : '資材不足で、新しい車両がなかなか作れない', v: E.mat >= 0.5 ? 0.05 : -(0.5 - E.mat) * 1.3, k: 'fail', h: '「中古の電車を買う」と言ってみよう' });
      if (S.flags.ghq) fx.push({ t: 'GHQの割りあてがないと新車は買いにくい', v: -0.08, k: 'refuse', h: '「中古の電車を買う」' });
    }
    fx.push({ t: S.credit > 50 ? '信用があるので、メーカーが先に回してくれる' : '信用がまだ低く、順番があとまわし', v: (S.credit - 50) / 250, k: 'fail' });
    var j = judge(used ? 0.88 : 0.72, fx, rng, 0.4);
    if (j.o === 'success' || j.o === 'partial') {
      var m = j.o === 'partial' ? Math.max(1, Math.ceil(n / 2)) : n, q = used ? 45 : 80 + S.tech * 0.15;
      S.cash -= m * unit; S.veh.q = (S.veh.n * S.veh.q + m * q) / (S.veh.n + m); S.veh.n += m;
      return res(j.o, (used ? '中古の車両を' : '新しい車両を') + m + '両買った（' + fm(m * unit) + '）。車両は全部で' + S.veh.n + '両になった。' + (j.o === 'partial' ? '（納品が遅れ、まず半分だけ届いた）' : ''), j.why, '', { p: j.p });
    }
    return res(j.o, '車両は手に入らなかった。', j.why, j.hint, { p: j.p });
  };

  EX.hire = function (S, a, rng, E, idx) {
    var n = clamp(a.n || (a.eng ? 2 : 6), 1, 60), fx = [], fee = n * 2 * idx;
    if (S.cash < fee) return noCash(fee, S);
    fx.push({ t: E.labor > 0.6 ? '復員した人や、仕事のない人が多く、人が集めやすい' : '景気がよくてどこも人手不足。人が集まりにくい', v: (E.labor - 0.55) * 0.6, k: 'fail', h: '「給料を上げる」と人が来やすい' });
    fx.push({ t: S.wage >= 1 ? '給料がよい' : '給料が安い', v: (S.wage - 1) * 0.6, k: 'fail', h: '「給料を上げる」' });
    fx.push({ t: S.credit > 50 ? '会社の評判がよい' : '会社の評判がいまひとつ', v: (S.credit - 50) / 300, k: 'fail' });
    if (a.eng) fx.push({ t: '技術者はもともと数が少ない', v: -0.15, k: 'fail', h: '給料を上げて、少しずつ集める' });
    var j = judge(0.78, fx, rng, 0.45);
    if (j.o === 'success' || j.o === 'partial') {
      var m = j.o === 'partial' ? Math.max(1, Math.ceil(n / 2)) : n;
      S.cash -= fee; S.staff += m;
      if (a.eng) { S.eng += m; S.tech = clamp(S.tech + m * 2.2, 0, 100); }
      return res(j.o, (a.eng ? '技術者を' : '社員を') + m + '人やとった（いま' + S.staff + '人）。' + (a.eng ? '技術が上がった。' : '') + (j.o === 'partial' ? '（希望の人数は集まらなかった）' : ''), j.why, '', { p: j.p });
    }
    return res(j.o, '人が集まらなかった。', j.why, j.hint, { p: j.p });
  };

  EX.fire = function (S, a, rng) {
    var n = clamp(a.n || 5, 1, S.staff - 5);
    if (n < 1) return res('fail', 'これ以上は減らせない。', [], '', { nodice: true });
    var j = judge(0.7, [{ t: S.rel.union > 0.3 ? '組合が納得してくれた' : '', v: (S.rel.union - 0.3) * 0.5 }, { t: '組合が人べらしに反対している', v: -0.3 * (1 - S.rel.union), k: 'refuse', h: '「労働組合と話し合う」' }].filter(function (f) { return f.t; }), rng, 0.2);
    if (j.o === 'success') { S.staff -= n; S.morale = clamp(S.morale - n * 0.8 - 3, 0, 100); return res('success', n + '人にやめてもらった。人件費はへるが、士気が下がった。', j.why, '', { p: j.p }); }
    S.morale = clamp(S.morale - 4, 0, 100);
    return res(j.o === 'partial' ? 'fail' : j.o, '人べらしは、組合に反対されて進まなかった。', j.why, j.hint, { p: j.p });
  };

  EX.ad = function (S, a, rng, E, idx) {
    var cost = 120 * idx;
    if (S.cash < cost) return noCash(cost, S);
    var how = yrs(S) >= 13 ? 'テレビCM' : yrs(S) >= 4 ? 'ラジオと新聞' : 'ポスターと新聞';
    var j = judge(0.82, [{ t: S.credit > 45 ? '会社の名前が知られている' : '', v: 0.04 }, { t: E.econ > 0.9 ? '景気がよく、人が出かけたがっている' : '景気が悪く、広告のききめがうすい', v: (E.econ - 0.8) * 0.2, k: 'fail' }].filter(function (f) { return f.t; }), rng, 0.4);
    S.cash -= cost * (j.o === 'success' ? 1 : j.o === 'partial' ? 0.8 : 0.6);
    if (j.o === 'success' || j.o === 'partial') {
      S.adBoost = Math.min(0.35, S.adBoost + (yrs(S) >= 13 ? 0.17 : 0.12) * (j.o === 'partial' ? 0.5 : 1)); S.credit = clamp(S.credit + 2, 0, 100);
      return res(j.o, how + 'で宣伝した（' + fm(cost) + '）。お客さんが少しふえそう。信用も上がった。', j.why, '', { p: j.p });
    }
    return res(j.o, how + 'で宣伝したが、あまり話題にならなかった。', j.why, '', { p: j.p });
  };

  EX.develop = function (S, a, rng, E, idx) {
    var c = a.places[0];
    if (!c) { var ls = S.lines.filter(function (l) { return l.st === 'open'; }); c = ls.length ? ls[ls.length - 1].b : null; }
    if (!c || !S.stations[c]) return res('fail', 'まだ駅のない町には、沿線開発はできない。', [], '駅のある町を言おう（例：「' + P[Object.keys(S.stations)[0]].name + 'に住宅地を開発」）', { nodice: true });
    var kind = a.kind, nm = P[c].name, cost = { h: 500, s: 900, p: 1400 }[kind] * idx, kn = { h: '住宅地', s: '駅ビル百貨店', p: '遊園地' }[kind];
    if (kind === 's' && pop(S, c) < 15) return res('fail', nm + 'は人が少なくて、百貨店はまだ早い（人口15万人以上の町で）。', ['町が小さい'], '住宅地を開発して、人を増やそう', { nodice: true });
    if (kind === 'p' && (pop(S, c) < 8 || yrs(S) < 4)) return res('fail', '遊園地は、1950年をすぎてから、人口8万人以上の町で。', ['まだ早い'], '', { nodice: true });
    if (S.cash < cost) return noCash(cost, S);
    var fx = [{ t: E.mat >= 0.45 ? '建てる材料がある' : 'まだ焼け跡で、建てる材料が少ない', v: (E.mat - 0.45) * 0.6, k: 'fail', h: '「資材を集める」' },
      { t: S.opp[c] < 0.28 ? '地元は開発を歓迎している' : '用地の買収で、地元が反対している', v: -(S.opp[c] - 0.28) * 0.8, k: 'refuse', h: '「' + nm + 'の住民と話し合う」' },
      { t: E.econ > 0.9 ? '景気がよく、買い手がつく' : '景気が悪く、買い手がつかない', v: (E.econ - 0.8) * 0.25, k: 'fail' },
      { t: S.credit > 50 ? '信用がある' : '信用がまだ低い', v: (S.credit - 50) / 250, k: 'refuse' }];
    var dv = S.dev[c] || (S.dev[c] = { h: 0, s: 0, p: 0 });
    if (dv[kind] >= 3) return res('fail', nm + 'には、もう' + kn + 'をじゅうぶん作った。', [], '', { nodice: true });
    var j = judge(0.65, fx, rng, 0.35);
    if (j.o === 'success' || j.o === 'partial') {
      var c2 = j.o === 'partial' ? cost * 1.3 : cost; S.cash -= c2; dv[kind]++;
      if (kind === 'h') S.popAdj[c] = (S.popAdj[c] || 1) * (j.o === 'partial' ? 1.04 : 1.07);
      S.mat = Math.max(0, S.mat - 8);
      return res(j.o, nm + 'に' + kn + 'を作った（' + fm(c2) + '）。' + (kind === 'h' ? '町に人がふえて、電車のお客さんが増える。' : kind === 's' ? '電車の外からの収入ができた。' : '休日にお客さんがふえる。') + (j.o === 'partial' ? '（予定より小さくなった）' : ''), j.why, '', { p: j.p });
    }
    S.cash -= cost * 0.02;
    return res(j.o, nm + 'の' + kn + 'は、うまく進まなかった。', j.why, j.hint, { p: j.p });
  };

  EX.negotiate = function (S, a, rng, E, idx) {
    if (a.err) return res('fail', a.err, [], '', { nodice: true });
    var cost = 30 * idx;
    if (S.cash < cost) return noCash(cost, S);
    var who = a.who, fx = [], j;
    if (who === 'gov' || who === 'ghq') {
      var ghq = who === 'ghq' && S.flags.ghq;
      fx = [{ t: S.credit > 50 ? '会社の信用が高い' : '会社の信用がまだ低い', v: (S.credit - 45) / 200, k: 'refuse', h: '黒字にして信用を上げよう' }, { t: ghq ? 'GHQの担当者はいそがしく、なかなか会ってくれない' : '役所は新しい話に慎重', v: ghq ? -0.12 : -0.03, k: 'refuse' }];
      if (who === 'ghq' && !S.flags.ghq) return res('fail', 'GHQはもういない（日本は独立した）。「運輸省」と交渉しよう。', [], '', { nodice: true });
      j = judge(0.7, fx, rng, 0.35);
      if (j.o !== 'fail' && j.o !== 'refuse') { var g = (j.o === 'partial' ? 0.07 : 0.14) * (ghq ? 1.4 : 1); S.rel.gov = clamp(S.rel.gov + g, 0, 1); S.cash -= cost; return res(j.o, (ghq ? 'GHQの担当者' : '運輸省の役人') + 'に会って、会社の計画を説明した。' + (j.o === 'success' ? '「前向きに考えよう」と言ってもらえた。免許がおりやすくなる。' : '好意的ではあったが、はっきりした返事はもらえなかった。'), j.why, '', { p: j.p }); }
      S.cash -= cost * 0.5; return res(j.o, (ghq ? 'GHQの担当者' : '運輸省の役人') + 'には、会ってもらえなかった。', j.why, j.hint, { p: j.p });
    }
    if (who === 'union') {
      fx = [{ t: S.wage >= 1 ? '給料の面で、組合は納得しやすい' : '給料が安く、組合は強く反発している', v: (S.wage - 1) * 0.8, k: 'fail', h: '先に「給料を上げる」' }, { t: S.morale > 50 ? '現場の士気はそれほど悪くない' : '現場の士気が低く、話が荒れやすい', v: (S.morale - 50) / 150, k: 'fail' }];
      j = judge(0.65, fx, rng, 0.35);
      if (j.o === 'success' || j.o === 'partial') {
        S.cash -= cost; S.rel.union = clamp(S.rel.union + (j.o === 'partial' ? 0.06 : 0.12), 0, 1); S.morale = clamp(S.morale + (j.o === 'partial' ? 5 : 10), 0, 100);
        var wasD = S.dispute > 0; if (wasD && j.o === 'success') S.dispute = 0;
        return res(j.o, '労働組合と話し合った。' + (wasD && j.o === 'success' ? 'ストライキは、話し合いでおさまった。' : '働く人との信頼が少し深まった。'), j.why, '', { p: j.p });
      }
      S.cash -= cost * 0.5; return res(j.o, '組合との話し合いは、物わかれに終わった。', j.why, j.hint, { p: j.p });
    }
    if (who === 'rival') {
      var rid = a.rid, best = -1;
      if (!rid) Object.keys(S.rivals).forEach(function (k) { var sc = 0; S.rivals[k].lines.forEach(function (e) { if (S.stations[e[0]] || S.stations[e[1]]) sc += 2; }); sc += S.rivals[k].lines.length * 0.1; if (sc > best) { best = sc; rid = k; } });
      if (!rid || !S.rivals[rid]) return res('fail', '話し合えるライバル会社がいない。', [], '', { nodice: true });
      fx = [{ t: S.relRival[rid] > 0.3 ? '以前から話がしやすい相手' : '競争相手として、警戒されている', v: (S.relRival[rid] - 0.25) * 0.5, k: 'refuse' }, { t: S.credit > 50 ? '会社の格が上で、話を聞いてもらえる' : '小さな会社と見られている', v: (S.credit - 50) / 250, k: 'refuse' }];
      j = judge(0.5, fx, rng, 0.3);
      if (j.o === 'success' || j.o === 'partial') { S.cash -= cost; S.relRival[rid] = clamp(S.relRival[rid] + (j.o === 'partial' ? 0.1 : 0.2), 0, 1); return res(j.o, RIV[rid].name + 'と話し合い、' + (j.o === 'success' ? 'おたがい争わないよう協力することになった。運賃競争や、いやがらせが起きにくくなる。' : '少しだけ歩みよれた。'), j.why, '', { p: j.p }); }
      S.cash -= cost * 0.5; return res(j.o, RIV[rid].name + 'は、話し合いに応じなかった。', j.why, j.hint, { p: j.p });
    }
    // 地元
    var c = a.places[0];
    if (!c) { var bo = -1; S.lines.forEach(function (l) { [l.a, l.b].forEach(function (k) { if (S.opp[k] > bo) { bo = S.opp[k]; c = k; } }); }); }
    var nm = P[c].name, comp = 80 * idx, total = cost + comp;
    if (S.cash < total) return noCash(total, S);
    fx = [{ t: S.opp[c] < 0.5 ? '話し合いの余地がある' : nm + 'の反対がとても強い', v: -(S.opp[c] - 0.3) * 0.7, k: 'refuse' }, { t: S.credit > 50 ? '会社が信用されている' : '会社がまだ信用されていない', v: (S.credit - 50) / 200, k: 'refuse' }, { t: S.dev[c] && S.dev[c].h ? '住宅開発で町が会社に感謝している' : '', v: 0.08 }].filter(function (f) { return f.t; });
    j = judge(0.65, fx, rng, 0.4);
    if (j.o === 'success' || j.o === 'partial') { S.cash -= total; S.opp[c] = clamp(S.opp[c] - (j.o === 'partial' ? 0.07 : 0.15), 0, 1); return res(j.o, nm + 'の住民に説明して、補償金（' + fm(comp) + '）も支払った。' + (j.o === 'success' ? '反対の声は、ずいぶん小さくなった。' : '反対は、少しおさまった。'), j.why, '', { p: j.p }); }
    S.cash -= cost; return res(j.o, nm + 'の住民は、聞く耳を持ってくれなかった。', j.why, '時間をおいて、もう一度話してみよう', { p: j.p });
  };

  EX.tech = function (S, a, rng, E, idx) {
    var sub = a.sub, L = null;
    if (sub !== 'research') { L = findLine(S, a.places); }
    var openL = openLines(S);
    if (sub === 'research') {
      var cost = 200 * idx; if (S.cash < cost) return noCash(cost, S);
      var j = judge(0.8, [{ t: S.eng > 0 ? '会社に技術者がいる' : '技術者がいなくて、勉強に時間がかかる', v: Math.min(0.15, S.eng * 0.03) - 0.04, k: 'fail', h: '「技術者を3人やとう」' }, { t: E.econ > 0.8 ? '研究にお金をかける余裕がある' : '', v: 0.04 }].filter(function (f) { return f.t; }), rng, 0.4);
      S.cash -= cost * (j.o === 'success' ? 1 : 0.6);
      if (j.o === 'success' || j.o === 'partial') { var gain = Math.max(1.5, 7 * (1 - S.tech / 115)) * (j.o === 'partial' ? 0.5 : 1); S.tech = clamp(S.tech + gain, 0, 100); return res(j.o, '技術の研究会・研修を行った（' + fm(cost) + '）。技術が上がった（いま' + Math.round(S.tech) + '）。', j.why, '', { p: j.p }); }
      return res(j.o, '研究はあまり進まなかった。', j.why, j.hint, { p: j.p });
    }
    if (!openL.length) return res('fail', '開通している線がない。', [], '', { nodice: true });
    if (!L || L.st !== 'open') L = a.places.length ? null : openL.slice().sort(function (x, y) { return y.km - x.km; })[0];
    if (!L || L.st !== 'open') return res('fail', 'その町をとおる自社の線（開通ずみ）が見つからない。', [], '', { nodice: true });
    var nmL = lineName(L), c2, matN, minTech, doing;
    if (sub === 'electrify') { if (L.elec) return res('fail', nmL + 'はもう電化している。', [], '', { nodice: true }); minTech = 35; c2 = L.km * 70 * idx; matN = L.km * 0.3; doing = '電化'; }
    else if (sub === 'dbl') { if (L.dbl) return res('fail', nmL + 'はもう複線になっている。', [], '', { nodice: true }); minTech = 30; c2 = L.km * 110 * idx; matN = L.km * 0.5; doing = '複線化'; }
    else if (sub === 'express') { if (L.exp) return res('fail', nmL + 'にはもう急行が走っている。', [], '', { nodice: true }); minTech = 50; c2 = 150 * idx; matN = 0; doing = '急行の運転'; if (L.km < 30) return res('fail', nmL + 'は短くて、急行を走らせる意味がうすい（30km以上の線で）。', [], '', { nodice: true }); }
    else { minTech = 0; c2 = (60 + L.km * 1.5) * idx; matN = 2; doing = '安全・整備'; }
    if (S.tech < minTech) return res('fail', doing + 'は、技術' + minTech + '以上が必要（いま' + Math.round(S.tech) + '）。', ['技術が足りない'], '「技術者をやとう」「技術を研究する」', { nodice: true });
    if (S.cash < c2) return noCash(c2, S);
    var fx = [{ t: S.mat >= matN ? '資材は足りる' : '工事の資材が足りない', v: S.mat >= matN ? 0.05 : -0.25, k: 'fail', h: '「資材を集める」' }, { t: S.tech > minTech + 10 ? '技術にゆとりがある' : '技術がぎりぎり', v: (S.tech - minTech - 8) / 150, k: 'fail' }, { t: E.permit > 0.5 ? '' : '許可がきびしい', v: E.permit > 0.5 ? 0 : -0.08, k: 'refuse' }].filter(function (f) { return f.t; });
    var jj = judge(0.78, fx, rng, 0.35);
    if (jj.o === 'success' || jj.o === 'partial') {
      var cc = jj.o === 'partial' ? c2 * 1.3 : c2; S.cash -= cc; S.mat = Math.max(0, S.mat - matN);
      if (sub === 'electrify') { L.elec = 1; L.q = Math.min(100, L.q + 10); }
      else if (sub === 'dbl') { L.dbl = 1; L.q = Math.min(100, L.q + 8); }
      else if (sub === 'express') L.exp = 1;
      else { var q = jj.o === 'partial' ? 8 : 18; (a.places.length ? [L] : openL).forEach(function (l) { l.q = Math.min(100, l.q + q); }); S.veh.q = Math.min(100, S.veh.q + q / 2); }
      var eff = { electrify: 'お客さんがふえ、運転費も安くなる', dbl: '電車を増やせて、たくさんのお客さんを運べる', express: '長いきょりのお客さんがふえる', safety: '事故が起きにくくなる' }[sub];
      return res(jj.o, (sub === 'safety' ? (a.places.length ? nmL : '全部の線') : nmL) + 'の' + doing + 'を行った（' + fm(cc) + '）。' + eff + '。', jj.why, '', { p: jj.p });
    }
    S.cash -= c2 * 0.02;
    return res(jj.o, nmL + 'の' + doing + 'は、進められなかった。', jj.why, jj.hint, { p: jj.p });
  };

  EX.survey = function (S, a, rng, E, idx) {
    if (a.err) return res('fail', a.err, [], '', { nodice: true });
    var cost = 20 * idx; if (S.cash < cost) return noCash(cost, S);
    var c = a.places[0], p = P[c], o = S.opp[c], nr = nearestOwned(S, c), lines = [];
    S.cash -= cost; S.surveyed[c] = S.turn;
    var pr = presence(S, c), rivs = rivalEdges(S).filter(function (e) { return e.a === c || e.b === c; }).map(function (e) { return RIV[e.rid].name; }).filter(function (x, i, ar) { return ar.indexOf(x) === i; });
    lines.push(p.name + '：人口 約' + Math.round(pop(S, c)) + '万人（' + REGNAME[p.reg] + '）。');
    lines.push('地元の反対：' + (o < 0.22 ? '少ない' : o < 0.35 ? 'ふつう' : o < 0.5 ? 'やや強い' : 'とても強い') + '。');
    lines.push(rivs.length ? 'ライバル：' + rivs.join('、') + (presence(S, c) > 1.5 ? 'が強い。' : 'がいる。') : 'ライバルの私鉄はいない。' + (pr >= 0.5 ? '国の鉄道は通っている。' : ''));
    if (S.stations[c]) lines.push('自社の駅：レベル' + S.stations[c].lvl + '。');
    else if (nr) lines.push('自社の一番近い駅は' + P[nr].name + '（' + distKm(nr, c) + 'km）。');
    return res('success', lines.join(' ') + ' 今後6期のあいだ、この町の免許・交渉が少しやりやすくなる。', ['調査して情報をあつめた'], '', { nodice: true });
  };

  EX.acquire = function (S, a, rng, E, idx) {
    var rid = a.rid, best = -1;
    if (!rid) Object.keys(S.rivals).forEach(function (k) { var sc = 0; S.rivals[k].lines.forEach(function (e) { if (S.stations[e[0]] || S.stations[e[1]]) sc += 3; }); sc -= S.rivals[k].lines.length * 0.2; if (sc > best) { best = sc; rid = k; } });
    var R = S.rivals[rid];
    if (!R || !R.lines.length) return res('fail', '買収できるライバル会社がいない。', [], '', { nodice: true });
    var val = 0; R.lines.forEach(function (e) { val += distKm(e[0], e[1]) * 60 * 1.1 * idx; });
    if (S.cash < val) return res('fail', RIV[rid].name + 'を買うには約' + fm(val) + 'が必要（いま' + fm(S.cash) + '）。まずは、お金をためよう。', ['資金が足りない'], '「銀行から借りる」など', { nodice: true });
    var fx = [{ t: S.credit > 60 ? '信用が高く、取引先にも安心される' : '信用がまだ低く、話がまとまらない', v: (S.credit - 60) / 120, k: 'refuse' }, { t: S.rel.gov > 0.4 ? '運輸省との関係がよい' : '合併は役所の認可がいるが、関係がうすい', v: (S.rel.gov - 0.4) * 0.5, k: 'refuse', h: '「運輸省と交渉する」' }, { t: S.relRival[rid] > 0.4 ? '日ごろの協力で、話し合いに応じてくれる' : 'ライバルは身売りを受け入れない', v: (S.relRival[rid] - 0.3) * 0.6, k: 'refuse', h: '「' + RIV[rid].name + 'と協力する」' }, { t: '独占をきらう国の方針', v: -0.1, k: 'refuse' }];
    var j = judge(0.35, fx, rng, 0.3);
    if (j.o === 'success' || j.o === 'partial') {
      var take = j.o === 'partial' ? [R.lines[0]] : R.lines.slice(), pay = 0;
      take.forEach(function (e) {
        var km = distKm(e[0], e[1]); pay += km * 60 * 1.1 * idx;
        if (!S.lines.some(function (l) { return (l.a === e[0] && l.b === e[1]) || (l.a === e[1] && l.b === e[0]); })) S.lines.push({ id: S.nextLine++, a: e[0], b: e[1], km: km, st: 'open', left: 0, dbl: 0, elec: 0, exp: 0, shin: 0, q: 55, dmg: 0, stops: [], cost: km * 60 * idx });
        [e[0], e[1]].forEach(function (c) { if (!S.stations[c]) S.stations[c] = { lvl: 1 }; });
      });
      S.cash -= pay; R.lines = R.lines.filter(function (e) { return take.indexOf(e) < 0; }); S.veh.n += take.length * 2; S.staff += take.length * 8;
      return res(j.o, RIV[rid].name + 'の' + take.length + '路線を ' + fm(pay) + ' で買い取った！' + (j.o === 'partial' ? '（のこりは売ってもらえなかった）' : '') + ' 車両と社員もついてきた。', j.why, '', { p: j.p });
    }
    return res(j.o, RIV[rid].name + 'の買収は、うまくいかなかった。', j.why, j.hint, { p: j.p });
  };

  EX.scrap = function (S, a) {
    var L = findLine(S, a.places);
    if (!L) return res('fail', 'やめる線が見つからなかった。', [], '例：「八王子線をやめる」', { nodice: true });
    if (S.lines.length <= 1) return res('fail', '最後の1本はやめられない。', [], '', { nodice: true });
    S.lines = S.lines.filter(function (l) { return l !== L; }); var back = L.cost * 0.2; S.cash += back; S.credit = clamp(S.credit - 3, 0, 100);
    return res('success', lineName(L) + 'をやめた。レールなどを売って ' + fm(back) + ' 入った。地元からは不満の声。', ['自分の判断で整理した'], '', { nodice: true });
  };

  EX.materials = function (S, a, rng, E, idx) {
    var cost = 100 * idx; if (S.cash < cost) return noCash(cost, S);
    var fx = [{ t: E.mat > 0.5 ? '資材が出まわっている' : '世の中にまだ資材が少ない', v: (E.mat - 0.5) * 0.5, k: 'fail' }, { t: S.credit > 50 ? '信用がある' : '', v: 0.04 }].filter(function (f) { return f.t; });
    var j = judge(a.black ? 0.8 : 0.72, fx, rng, 0.4);
    if (j.o === 'success' || j.o === 'partial') {
      var add = (a.black ? 40 : 22) * (j.o === 'partial' ? 0.55 : 1); S.cash -= cost * (a.black ? 1.3 : 1); S.mat = Math.min(100, S.mat + add);
      if (a.black && rng() < 0.22) { S.credit = clamp(S.credit - 8, 0, 100); S.rel.gov = clamp(S.rel.gov - 0.15, 0, 1); return res(j.o, 'ヤミで資材を手に入れた（資材+' + Math.round(add) + '）が、取りしまりで警察に調べられ、評判が下がった。', ['ヤミ取引は危ない'], 'ヤミは使いすぎない。ふつうに集める手もある', { p: j.p }); }
      return res(j.o, (a.black ? 'ヤミ市のつてで' : '取引先をまわって') + '、資材（鉄・枕木・セメント）を集めた。資材+' + Math.round(add) + '（いま' + Math.round(S.mat) + '）。', j.why, '', { p: j.p });
    }
    S.cash -= cost * 0.3; return res(j.o, '資材はほとんど手に入らなかった。', j.why, j.hint, { p: j.p });
  };

  // ---------- 時間を進める ----------
  function news(rep, head, body, tone) { rep.news.push({ head: head, body: body, tone: tone || 'info' }); }
  function pickRegionLines(S, regs, only) {
    return S.lines.filter(function (l) { if (l.st === 'build') return false; var r = (regs.indexOf(P[l.a].reg) >= 0) || (regs.indexOf(P[l.b].reg) >= 0); if (only) r = r && (only.indexOf(l.a) >= 0 || only.indexOf(l.b) >= 0); return r; });
  }
  function disaster(S, rep, regs, only, heavy, kind) { // kind: typhoon / quake / snow
    var ls = pickRegionLines(S, regs, only), E = era(S), cost = 0;
    ls.forEach(function (l) { l.dmg = Math.max(l.dmg, heavy ? 2 : 1); var c = l.cost * (heavy ? 0.1 : 0.04) * (E.price / Math.max(1, E.price)); cost += c; });
    S.cash -= cost; S.hit = S.hit || []; ls.forEach(function (l) { S.hit.push({ id: l.id, until: S.turn + 1 }); });
    return { n: ls.length, cost: cost, lines: ls };
  }

  function advance(S, rng, results) {
    var E = era(S), idx = E.price, rep = { title: dateLabel(S) + 'の報告', date: dateLabel(S), turn: S.turn, results: results, news: [], fin: {}, year: S.year };
    var cashStart = S.cash, i;
    S.priceHot = false;
    // 1 工事
    S.lines.forEach(function (L) {
      if (L.st !== 'build') return;
      L.left--;
      if (L.left <= 0) {
        L.st = 'open'; S.stations[L.a] = S.stations[L.a] || { lvl: 1 }; S.stations[L.b] = S.stations[L.b] || { lvl: 1 };
        S.credit = clamp(S.credit + 3, 0, 100); S.opp[L.b] = clamp(S.opp[L.b] - 0.04, 0, 1);
        news(rep, lineName(L) + '、開通！', (L.shin ? '夢の高速鉄道が走り出した！' : P[L.b].name + 'の駅で開通式。町の人たちが旗をふって、初めての電車をむかえた。') + '（' + L.km + 'km）', 'good');
      }
    });
    // 2 歴史のできごと
    D.events.forEach(function (ev) {
      if (ev.y !== S.year || ev.h !== S.half) return;
      news(rep, ev.head, ev.body, ev.tone);
      if (ev.shock) S.shocks.push({ econ: ev.shock.econ || 0, mat: ev.shock.mat || 0, bank: ev.shock.bank || 0, left: ev.shock.left });
      if (ev.ghqEnd) S.flags.ghq = false;
      if (ev.laborHot) S.flags.laborHot = ev.laborHot;
      if (ev.carStart) S.flags.car = true;
      if (ev.tvAge) S.flags.tv = true;
      if (ev.expo) S.flags.expo = true;
      if (ev.priceJump) { S.priceMul = (S.priceMul || 1) * ev.priceJump; S.priceHot = true; }
      if (ev.boom) Object.keys(ev.boom).forEach(function (c) { S.popAdj[c] = (S.popAdj[c] || 1) * ev.boom[c]; });
      if (ev.quake || ev.typhoon) {
        var d = disaster(S, rep, ev.quake || ev.typhoon, ev.only ? ev.only : null, true);
        if (d.n) news(rep, 'わが社も被害', d.lines.map(lineName).join('・') + 'がいたんだ。復旧費用 ' + fm(d.cost) + '。', 'bad'); else news(rep, 'わが社は無事', '被害を受けた地域には、まだ自社の線がなかった。', 'info');
      }
    });
    if (S.year === 1949 && S.half === 0) S.priceHot = false;
    S.priceHot = S.priceHot || (S.year <= 1949) || (S.year >= 1973);
    // 3 ランダムなできごと
    var regs = ['kanto', 'chubu', 'kansai', 'shikoku', 'kyushu', 'chugoku', 'tohoku', 'hokkaido'], wts = [2, 2, 2, 2, 3, 1, 1, 0.5];
    function pickReg() { var t = 0; wts.forEach(function (w) { t += w; }); var r = rng() * t; for (i = 0; i < regs.length; i++) { r -= wts[i]; if (r <= 0) return regs[i]; } return regs[0]; }
    if (S.half === 0 && rng() < 0.45) {
      var rg = pickReg(), d1 = disaster(S, rep, [rg], null, false);
      news(rep, '台風が' + REGNAME[rg] + 'をおそう', d1.n ? 'わが社の' + d1.lines.map(lineName).join('・') + 'で運休。復旧費用 ' + fm(d1.cost) + '。' : 'わが社の線は、このあたりを走っていないので無事だった。', d1.n ? 'bad' : 'info');
    }
    if (S.half === 1 && rng() < 0.5) {
      var snowL = S.lines.filter(function (l) { return l.st === 'open' && (P[l.a].snow || P[l.b].snow); });
      if (snowL.length) { S.hit = S.hit || []; snowL.forEach(function (l) { l.dmg = Math.max(l.dmg, 1); S.hit.push({ id: l.id, until: S.turn + 1 }); }); S.cash -= 20 * idx * snowL.length; news(rep, '大雪で電車がおくれる', snowL.map(lineName).join('・') + 'で雪おろし・遅れが出て、お客さんが減った。', 'bad'); }
    }
    if (rng() < 0.03) {
      var rq = pickReg(), d2 = disaster(S, rep, [rq], null, true);
      news(rep, REGNAME[rq] + 'で大きな地震', d2.n ? 'わが社の' + d2.lines.map(lineName).join('・') + 'に被害。復旧費用 ' + fm(d2.cost) + '。' : 'わが社の線は無事だった。', d2.n ? 'bad' : 'info');
    }
    if (rng() < 0.14) {
      var ks = Object.keys(S.stations); if (ks.length) {
        var kc = ks[Math.floor(rng() * ks.length)];
        if (rng() < 0.5) { S.popAdj[kc] = (S.popAdj[kc] || 1) * 1.05; news(rep, P[kc].name + 'の近くに大きな工場ができた', 'はたらく人がふえ、駅の利用者が増えそう。', 'good'); }
        else { S.adBoost = Math.min(0.35, S.adBoost + 0.08); news(rep, P[kc].name + 'のお祭りに、大勢のお客さん', '祭りの日は、電車がいつもよりにぎわった。', 'good'); }
      }
    }
    // 4 ライバル
    Object.keys(S.rivals).forEach(function (rid) {
      var R = S.rivals[rid], rv = RIV[rid], p = (0.16 + Math.min(0.14, yrs(S) * 0.006)) * (1 - S.relRival[rid] * 0.4);
      if (rng() < p && R.lines.length) {
        var have = {}; R.lines.forEach(function (e) { have[e[0]] = 1; have[e[1]] = 1; });
        var cands = [];
        Object.keys(have).forEach(function (a) { D.places.forEach(function (c) { if (c.id !== a && rv.regions.indexOf(c.reg) >= 0 && P[a].isl === c.isl && !R.lines.some(function (e) { return (e[0] === a && e[1] === c.id) || (e[1] === a && e[0] === c.id); })) { var d = distKm(a, c.id); if (d <= 100 && !have[c.id]) cands.push({ a: a, b: c.id, d: d }); } }); });
        cands.sort(function (x, y) { return x.d - y.d; });
        if (cands.length) { var ch = cands[Math.floor(rng() * Math.min(3, cands.length))]; R.lines.push([ch.a, ch.b]); news(rep, rv.name + 'が' + P[ch.a].name + '〜' + P[ch.b].name + 'に新線', 'ライバル会社が線路をのばした。わが社の競争相手になるかもしれない。', 'info'); }
      }
      var near = Object.keys(S.stations).some(function (c) { return R.lines.some(function (e) { return e[0] === c || e[1] === c; }); });
      if (near && rng() < 0.12 * rv.aggr * (1 - S.relRival[rid])) {
        var ty = Math.floor(rng() * 3);
        if (ty === 0) { S.fareWar = { rid: rid, left: 1 }; news(rep, rv.name + 'が運賃を値下げ', 'お客さんの取りあいになりそうだ。', 'bad'); }
        else if (ty === 1) { var lose = Math.min(3, Math.floor(S.staff * 0.1)); S.staff -= lose; news(rep, rv.name + 'が、わが社の社員を引きぬいた', lose + '人がやめて、ライバルに移った。', 'bad'); }
        else { var cs = Object.keys(S.stations); var cc = cs[Math.floor(rng() * cs.length)]; S.opp[cc] = clamp(S.opp[cc] + 0.06, 0, 1); news(rep, rv.name + 'が、' + P[cc].name + 'で悪いうわさを流した', '町の人たちの不安が広がり、反対の声が少し強まった。', 'bad'); }
      }
    });
    storyMap(S, rng, rep);
    // 5 運行と決算
    var open = openLines(S), km = open.reduce(function (s, l) { return s + l.km; }, 0), stN = stationCount(S);
    var yearsN = yrs(S), cars = 1;
    var demandSum = 0, rows = [];
    var comps = {}; // つながっている線の数（ネットワーク効果）
    open.forEach(function (L) { comps[L.a] = comps[L.a] || []; comps[L.b] = comps[L.b] || []; });
    // つながりの大きさ（かんたんな数え方）
    var netBonus = 1 + Math.min(0.3, 0.025 * (open.length - 1));
    var fareEff = Math.pow(S.fare, -0.9), qAvg = open.length ? open.reduce(function (s, l) { return s + l.q; }, 0) / open.length : 60;
    var qf = 0.85 + 0.3 * (qAvg / 100), adf = 1 + S.adBoost;
    var needStaff = S.veh.n * 2.2 + stN * 2 + km * 0.35, sratio = S.staff / Math.max(1, needStaff), sf = clamp(0.6 + 0.4 * sratio, 0.6, 1.05);
    var preDem = 0;
    open.forEach(function (L) {
      var pa = pop(S, L.a), pb = pop(S, L.b), g = Math.sqrt(pa * pb) + 0.3 * L.km; // 小さな町でも、沿線の人が乗る分
      L.stops.forEach(function (c) { g += 0.18 * Math.sqrt(pop(S, c) * Math.max(pa, pb)) * (1 + 0.1 * (stLvl(S, c) - 1)); });
      var lv = (stLvl(S, L.a) + stLvl(S, L.b)) / 2, d = 2.0 * g / (1 + L.km / 220) * (1 + 0.1 * (lv - 1));
      var comp = 1 / (1 + 0.1 * (presence(S, L.a) + presence(S, L.b))); comp = Math.max(0.5, comp);
      if (S.fareWar) comp *= 0.88;
      var dv = (S.dev[L.a] ? S.dev[L.a].p * 0.04 : 0) + (S.dev[L.b] ? S.dev[L.b].p * 0.04 : 0);
      var carF = 1; if (S.flags.car) { carF = 1 - clamp((yearsN - 20) * 0.03, 0, 0.28) * (Math.min(pa, pb) < 40 ? 1 : 0.4); }
      var expo = S.flags.expo && S.year === 1970 && S.half === 0 && (P[L.a].reg === 'kansai' || P[L.b].reg === 'kansai') ? 1.25 : 1;
      var dm = L.dmg === 2 ? 0.3 : L.dmg === 1 ? 0.6 : 1;
      var dis = S.dispute > 0 ? 0.7 : 1;
      d = d * E.econ * fareEff * adf * qf * sf * comp * (1 + dv) * carF * expo * dm * dis * netBonus * (L.elec ? 1.12 : 1) * (L.exp ? 1.1 : 1) * (L.shin ? 2.2 : 1) * (L.boost || 1);
      L._d = d; preDem += d;
    });
    var needVeh = 0; open.forEach(function (L) { needVeh += Math.ceil(L.km / 12) + 1 + (L.dbl ? 0.5 : 1) * L._d / 70; });
    var vratio = S.veh.n / Math.max(1, needVeh), vcap = clamp(Math.pow(Math.min(1.2, vratio * (open.some(function (l) { return l.dbl; }) ? 1.15 : 1)), 0.8), 0, 1);
    var rev = 0, pax = 0;
    open.forEach(function (L) {
      var carried = L._d * vcap, trip = L.km * (L.shin ? 0.8 : 0.6);
      pax += carried; rev += carried * trip * idx * S.fare; rows.push({ name: lineName(L), pax: carried, rev: carried * trip * idx * S.fare }); delete L._d;
    });
    var side = 0; Object.keys(S.dev).forEach(function (c) { var dv = S.dev[c]; side += (dv.s * 30 + dv.p * 25 + dv.h * 8) * idx * E.econ; });
    var wageReal = 1 + 0.05 * yearsN, sm = S.saveMode ? 0.9 : 1;
    var cUp = 0; open.forEach(function (L) { cUp += L.km * 3 * (L.elec ? 0.85 : 1) * (L.q < 40 ? 1.1 : 1); }); cUp *= idx;
    var cVeh = S.veh.n * 6 * idx, cSt = 0; Object.keys(S.stations).forEach(function (c) { cSt += S.stations[c].lvl * 3 * idx; });
    var cWage = S.staff * 4.2 * S.wage * idx * wageReal;
    var vm = Math.min(0.6, 0.15 + 0.035 * yearsN), cost = ((cUp + cVeh + cSt + cWage) * (1.4 + 0.008 * yearsN) + rev * vm) * sm, interest = S.debt * 0.04;
    var profit = rev + side - cost - interest; S.cash += rev + side - cost - interest;
    S.last = { rev: rev, side: side, cost: cost, interest: interest, profit: profit, pax: pax };
    S.paxTotal += pax;
    if (vratio < 0.8 && open.length) news(rep, '満員電車でお客さんが不満', '車両が足りず、ホームも車内もぎゅうぎゅう。評判が下がっている。', 'bad');
    if (sratio < 0.8 && open.length) news(rep, '人手不足で運行がぎりぎり', '駅員・運転士が足りず、現場がつかれている。', 'bad');
    S.mat = clamp(S.mat + E.mat * 9, 0, 100);
    // 事故・ストライキ
    var accP = 0.04 + 0.12 * (1 - qAvg / 100) + (sratio < 0.8 ? 0.05 : 0) + (S.veh.q < 40 ? 0.04 : 0);
    if (open.length && rng() < accP) { var ac = 30 * idx; S.cash -= ac; S.credit = clamp(S.credit - 6, 0, 100); news(rep, 'わが社の電車で事故', 'けが人が出た。おわびと補償に ' + fm(ac) + '。「安全・整備」に力を入れよう。', 'bad'); }
    if (S.dispute > 0) { S.dispute--; S.credit = clamp(S.credit - 2, 0, 100); if (S.dispute === 0) { news(rep, 'ストライキがおさまる', '話し合いで、電車がふつうに走るようになった。', 'good'); S.morale = clamp(S.morale + 5, 0, 100); } else news(rep, 'ストライキ続く', '組合が仕事をやめていて、電車が止まりがち。', 'bad'); }
    else {
      var dp = (S.morale < 40 ? 0.22 : 0.02) + (S.flags.laborHot > 0 ? 0.07 : 0) + (S.wage < 0.9 ? 0.1 : 0) - S.rel.union * 0.15;
      if (open.length && rng() < Math.max(0, dp)) { S.dispute = 2; news(rep, '労働組合がストライキ', (S.wage < 1 ? '給料への不満が' : '働き方への不満が') + '爆発。「労働組合と話し合う」が効果的。', 'bad'); }
    }
    if (S.flags.laborHot > 0) S.flags.laborHot--;
    // 6 期末の更新
    var assets = assetValue(S), cr = 0;
    cr += profit > 0 ? 0.6 + Math.min(2, profit / (assets * 0.1 + 200 * idx)) : -2.5;
    if (vratio < 0.8) cr -= 1.5; if (sratio < 0.8) cr -= 1; if (S.debt > assets * 0.6) cr -= 1;
    S.credit = clamp(S.credit + cr + (50 - S.credit) * 0.05, 0, 100);
    var moraleT = 50 + (S.wage - 1) * 40 + (sratio < 0.9 ? -10 : 8) + (profit > 0 ? 5 : -5) + S.rel.union * 8;
    S.morale = clamp(S.morale + (moraleT - S.morale) * 0.25, 0, 100);
    S.adBoost *= 0.5; if (S.adBoost < 0.01) S.adBoost = 0; S.saveMode = 0;
    open.forEach(function (L) { L.q = Math.max(5, L.q - 3); L.dmg = 0; });
    S.veh.q = Math.max(10, S.veh.q - 1.5);
    S.shocks.forEach(function (s) { s.left--; }); S.shocks = S.shocks.filter(function (s) { return s.left > 0; });
    if (S.fareWar) { S.fareWar.left--; if (S.fareWar.left <= 0) S.fareWar = null; }
    S.rel.gov = clamp(S.rel.gov - 0.01, 0, 1); S.rel.union = clamp(S.rel.union - 0.01, 0, 1);
    Object.keys(S.opp).forEach(function (c) { S.opp[c] = clamp(S.opp[c] + (P[c].opp - S.opp[c]) * 0.06, 0, 1); });
    // 到達メダル
    var ach = [[100, '100km達成！'], [250, '250km達成！地方の大きな鉄道会社に'], [500, '500km達成！全国に名の知られる鉄道会社に'], [1000, '1000km達成！日本をつなぐ鉄道王']];
    ach.forEach(function (a) { if (km >= a[0] && !S.ach['km' + a[0]]) { S.ach['km' + a[0]] = 1; news(rep, a[1], '路線の長さが合計' + km + 'kmになった。', 'good'); } });
    if (stN >= 10 && !S.ach.st10) { S.ach.st10 = 1; news(rep, '駅が10か所に', '沿線の町がふえた。', 'good'); }
    // 倒産判定
    if (S.cash < -500 * idx) S.cashNeg++; else S.cashNeg = 0;
    if (S.cash < 0) { S.credit = clamp(S.credit - 4, 0, 100); news(rep, '資金がマイナスに', '銀行が心配している。早く黒字にしないと、会社がたおれる。', 'bad'); }
    if (S.cashNeg >= 2) { S.over = { kind: 'bankrupt', text: '資金が続かず、会社は倒産してしまった…。' }; news(rep, '会社が倒産', S.name + 'は、お金が続かず、営業をやめた。', 'bad'); }
    // 時間を進める
    var dateWas = S.year + '-' + S.half;
    S.hist.push({ t: S.turn, y: S.year, h: S.half, rev: rev + side, cost: cost + interest, profit: profit, pax: pax, km: km, cash: S.cash });
    if (S.hist.length > 80) S.hist.shift();
    S.turn++; if (S.half === 0) S.half = 1; else { S.half = 0; S.year++; }
    rep.fin = { rev: rev, side: side, cost: cost, interest: interest, profit: profit, pax: pax, cashStart: cashStart, cash: S.cash, rows: rows, km: km, stations: stN };
    if (!S.ended && S.year >= 1975 && !S.over) { S.ended = true; rep.ending = ending(S); }
    if (!rep.news.length) news(rep, '静かな半年', 'とくに大きなできごとはなかった。', 'info');
    S.lastRep = { news: rep.news.slice(0, 12) };
    return rep;
  }

  function score(S) {
    var open = openLines(S), km = totalKm(S), lv = 0; Object.keys(S.stations).forEach(function (c) { lv += S.stations[c].lvl; });
    var idx = era(S).price, net = (S.cash - S.debt + assetValue(S)) / idx;
    return Math.round(km * 2 + lv * 4 + S.credit * 1.5 + Math.max(0, net) / 60 + S.paxTotal / 400 + open.length * 5);
  }
  function ending(S) {
    var km = totalKm(S), sc = score(S), rank = km >= 700 ? '日本をつなぐ鉄道王' : km >= 400 ? '全国に知られる大手' : km >= 200 ? '地方の大きな鉄道会社' : km >= 90 ? '町をむすぶ中堅の会社' : '町の小さな鉄道';
    return { title: '1975年・これまでのあゆみ', rank: rank, score: sc, text: '1975年。' + S.name + 'は、30年かけて ' + km + 'km、駅' + stationCount(S) + 'か所の鉄道会社になった。（このあとも、つづけて遊べます）' };
  }

  function slots(S) { var km = totalKm(S); return 3 + (km >= 150 ? 1 : 0) + (km >= 400 ? 1 : 0); }
  function suggest(S) {
    var out = [], idx = era(S).price, own = Object.keys(S.stations), best = null, bs = -1;
    var building = {}; S.lines.forEach(function (l) { if (l.st === 'build') { building[l.a] = 1; building[l.b] = 1; } });
    D.places.forEach(function (c) { if (S.stations[c.id] || building[c.id]) return; var nr = nearestOwned(S, c.id); if (!nr || P[nr].isl !== c.isl) return; var d = distKm(nr, c.id); if (d > 60 + S.tech) return; var sc = pop(S, c.id) / (d + 20) * (rivalOnEdge(S, nr, c.id) ? 0.2 : 1) * (1 - S.opp[c.id] * 0.5); if (sc > bs) { bs = sc; best = c; } });
    if (best) out.push(best.name + 'まで線を延ばす');
    var needStaff = S.veh.n * 2.2 + own.length * 2 + totalKm(S) * 0.35;
    if (S.staff < needStaff) out.push('人を10人やとう');
    if (S.veh.n < Math.ceil(totalKm(S) / 12) * 1.3) out.push(era(S).mat < 0.5 ? '中古の電車を3両買う' : '電車を3両買う');
    if (S.cash < 800 * idx) out.push('銀行から資金を借りる');
    if (best && S.opp[best.id] > 0.3) out.push(best.name + 'の住民と話し合う');
    if (S.credit < 45) out.push('新聞に広告を出して宣伝する');
    if (S.dispute || S.morale < 40) out.push('労働組合と話し合う');
    if (S.tech < 40) out.push('技術者を3人やとう');
    if (S.rel.gov < 0.35) out.push('運輸省の役人と交渉する');
    if (S.cash > 2500 * idx && S.debt > 0) out.push('借金を返す');
    if (S.cash > 1500 * idx) out.push(P[own[own.length - 1]].name + 'に住宅地を開発する');
    out.push('安全のために線路を整備する', '運賃を少し下げる', '資材を集める');
    return out.filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 6);
  }
  var EXAMPLES = [
    ['線をつくる', '横浜まで線を延ばす／神戸と岡山を結ぶ／新幹線を東京と大阪に引く'],
    ['駅', '八王子に駅を作る／小田原の駅を立派にする'],
    ['お金', '銀行から3000万円借りる／借金を返す／運賃を下げる／運賃を1割上げる'],
    ['車両・人', '電車を3両買う／中古の電車を買う／人を10人やとう／技術者を3人やとう／給料を上げる'],
    ['交渉', '運輸省の役人と交渉する／岡山の住民と話し合う／労働組合と話し合う／ライバルと協力する'],
    ['まわりのこと', '新聞に広告を出す／資材を集める／岡山を調査する／八王子に住宅地を開発する'],
    ['技術', '技術を研究する／安全のために整備する／電化する／複線にする／急行を走らせる'],
    ['その他', '東都急行を買収する／〇〇線をやめる／節約する／様子を見る']
  ];


  // ---------- 地図が物語でかわる ----------
  // 年がすすむと、新しい町・工場地帯・ニュータウン・空港ができる。ライバルの線もふえたり、へったりする。
  var EXTRA = [
    { y: 1951, h: 0, id: 'x_keihin', name: '京浜工業地帯', near: 'kawasaki', dx: 0.05, dy: -0.07, kind: 'factory', boost: 1.06, body: '東京湾ぞいに工場がずらりと並びはじめた。はたらく人が集まり、通勤の電車がにぎわう。' },
    { y: 1955, h: 0, id: 'x_hanshin', name: '阪神工業地帯', near: 'osaka', dx: -0.14, dy: -0.04, kind: 'factory', boost: 1.06, body: '大阪湾ぞいの工場地帯が大きくなった。' },
    { y: 1957, h: 1, id: 'x_chukyo', name: '中京工業地帯', near: 'nagoya', dx: -0.1, dy: -0.12, kind: 'factory', boost: 1.05, body: '名古屋のまわりに、新しい工場が次々とできた。' },
    { y: 1959, h: 0, id: 'x_itami', name: '大阪空港', near: 'osaka', dx: -0.1, dy: 0.12, kind: 'airport', boost: 1.03, body: '大阪に大きな空港ができた。飛行機で来る人が、駅にもあふれる。' },
    { y: 1961, h: 0, id: 'x_haneda', name: '羽田空港', near: 'tokyo', dx: 0.07, dy: -0.15, kind: 'airport', boost: 1.03, body: '東京の空港が広がり、国内の空の旅がふえた。' },
    { y: 1962, h: 1, id: 'x_senri', name: '千里ニュータウン', near: 'osaka', dx: 0.1, dy: 0.17, kind: 'newtown', boost: 1.05, body: '大阪の北に、大きな新しい町ができた。毎日、たくさんの人が電車で通勤する。' },
    { y: 1965, h: 1, id: 'x_tama', name: '多摩ニュータウン', near: 'hachioji', dx: 0.1, dy: 0.04, kind: 'newtown', boost: 1.06, body: '東京の西に、新しい住宅街ができはじめた。駅がほしいという声が高まっている。' },
    { y: 1967, h: 0, id: 'x_kita', name: '北九州の臨海工業地帯', near: 'kitakyushu', dx: 0.05, dy: 0.05, kind: 'factory', boost: 1.04, body: '九州の北で、海ぞいの工場がふえた。' },
    { y: 1970, h: 0, id: 'x_expo', name: '万国博覧会の会場', near: 'osaka', dx: 0.16, dy: 0.1, kind: 'expo', boost: 1.04, body: '大阪で、世界の国々が集まる博覧会がひらかれる。会場へ向かう人でどの電車もいっぱい。' },
    { y: 1972, h: 1, id: 'x_kohoku', name: '横浜の新しい港', near: 'yokohama', dx: 0.05, dy: -0.06, kind: 'port', boost: 1.03, body: '横浜に、大きな荷物をあつかう新しい港ができた。' }
  ];
  var EXTRA_ICON = { factory: '🏭', airport: '✈', newtown: '🏘', expo: '🎡', port: '⚓' };
  function storyMap(S, rng, rep) {
    S.extra = S.extra || [];
    EXTRA.forEach(function (ev) {
      if (ev.y !== S.year || ev.h !== S.half || !P[ev.near]) return;
      if (S.extra.some(function (e) { return e.id === ev.id; })) return;
      S.extra.push({ id: ev.id, name: ev.name, lon: P[ev.near].lon + ev.dx, lat: P[ev.near].lat + ev.dy, kind: ev.kind, near: ev.near, body: ev.body, since: S.year });
      S.popAdj[ev.near] = (S.popAdj[ev.near] || 1) * ev.boost;
      news(rep, ev.name + 'ができた', ev.body, 'good');
    });
    // ライバルが、赤字の新しい線をやめる（1965年から）
    if (S.year >= 1965) {
      Object.keys(S.rivals).forEach(function (rid) {
        var R = S.rivals[rid], orig = RIV[rid].lines.length;
        if (R.lines.length > orig + 1 && rng() < 0.05) {
          var e = R.lines.pop();
          news(rep, RIV[rid].name + 'が' + P[e[0]].name + '〜' + P[e[1]].name + 'の線をやめた', 'お客さんが少なくて赤字だった線を、ライバル会社が廃止した。地図から線が消える。', 'info');
        }
      });
    }
  }
  function mapData(S) {
    var D2m = { geo: true, land: D.land, blobs: [], edges: [], nodes: [], marks: [] };
    var kinds = {};
    natEdges.forEach(function (e) { D2m.edges.push({ a: [P[e[0]].lon, P[e[0]].lat], b: [P[e[1]].lon, P[e[1]].lat], color: '#9a9a9a', w: 1.5, dash: 0 }); });
    D.ferries.forEach(function (e) { D2m.edges.push({ a: [P[e[0]].lon, P[e[0]].lat], b: [P[e[1]].lon, P[e[1]].lat], color: '#9a9a9a', w: 1.5, dash: 2 }); });
    rivalEdges(S).forEach(function (e) { D2m.edges.push({ a: [P[e.a].lon, P[e.a].lat], b: [P[e.b].lon, P[e.b].lat], color: RIV[e.rid].color, w: 2.2, dash: 0 }); });
    var hit = {}; (S.hit || []).forEach(function (h) { if (h.until >= S.turn) hit[h.id] = 1; });
    S.lines.forEach(function (l) {
      var a = [P[l.a].lon, P[l.a].lat], b = [P[l.b].lon, P[l.b].lat];
      if (l.st === 'build') D2m.edges.push({ a: a, b: b, color: '#d98324', w: 4, dash: 1, anim: 1 });
      else D2m.edges.push({ a: a, b: b, color: l.shin ? '#1a3a8a' : '#c0392b', w: l.dbl ? 6.5 : 4.5, dash: 0, rail: 1 });
      if (hit[l.id]) D2m.marks.push({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, ch: '💥', dx: 0, dy: 0, big: 1 });
    });
    P && D.places.forEach(function (p) {
      var own = S.stations[p.id], bl = S.lines.some(function (l) { return l.st === 'build' && (l.a === p.id || l.b === p.id); }), pp = pop(S, p.id);
      D2m.nodes.push({ id: p.id, x: p.lon, y: p.lat, r: own ? 3.5 + own.lvl * 1.3 : 1.8 + Math.sqrt(pp) * 0.38, fill: own ? '#fff' : bl ? '#f5b14a' : '#7b6c52', stroke: own ? '#c0392b' : null, label: p.name, bold: !!own, important: !!own || bl || pp >= 25 });
    });
    (S.extra || []).forEach(function (x) {
      D2m.nodes.push({ id: x.id, x: x.lon, y: x.lat, r: 2.2, fill: '#5a7a9a', stroke: '#fff', label: x.name, bold: false, important: false, extra: 1 });
      D2m.marks.push({ x: x.lon, y: x.lat, ch: EXTRA_ICON[x.kind] || '★', dx: 0, dy: -10 });
    });
    return D2m;
  }
  function viewListRail(S) { var v = {}; Object.keys(D.views).forEach(function (k) { v[k] = { name: D.views[k].name, box: D.views[k].box }; }); return v; }
  function hudRail(S) {
    return [
      { k: '資金', v: fm(S.cash), neg: S.cash < 0 }, { k: '借金', v: S.debt > 0 ? fm(S.debt) : 'なし' }, { k: '乗客/期', v: Math.round(S.last.pax) + '万人' },
      { k: '信用', v: Math.round(S.credit), bar: S.credit }, { k: '路線', v: totalKm(S) + 'km・駅' + stationCount(S) }, { k: '社員/車両', v: S.staff + '人/' + S.veh.n + '両' },
      { k: '技術', v: Math.round(S.tech), bar: S.tech }, { k: '士気', v: Math.round(S.morale) + (S.dispute ? ' スト中' : ''), bar: S.morale, neg: S.dispute > 0 }
    ];
  }
  function nodeInfoRail(S, id) {
    var x = (S.extra || []).filter(function (e) { return e.id === id; })[0];
    if (x) return { title: x.name, text: x.since + '年にできた。' + x.body, insert: P[x.near].name };
    var p = P[id]; if (!p) return null;
    var st = S.stations[id], o = S.opp[id], riv = rivalEdges(S).filter(function (e) { return e.a === id || e.b === id; }).length;
    return { title: p.name, text: '人口約' + Math.round(pop(S, id)) + '万人 ／ 地元の反対：' + (o < 0.22 ? '少' : o < 0.35 ? '中' : o < 0.5 ? 'やや強' : '強') + ' ／ ' + (st ? '自社の駅Lv' + st.lvl : '駅なし') + (riv ? ' ／ ライバル線' + riv + '本' : ''), insert: p.name };
  }
  function menuListRail(S) {
    return { title: '路線のリスト', lines: S.lines.map(function (l) { return lineName(l) + '：' + l.km + 'km ' + (l.st === 'build' ? '（工事中 あと' + l.left + '期）' : '') + (l.elec ? ' 電化' : '') + (l.dbl ? ' 複線' : '') + (l.exp ? ' 急行' : '') + (l.shin ? ' 新幹線' : '') + ' 整備' + Math.round(l.q); }) };
  }
  function reportRowsRail(rep) {
    var f = rep.fin;
    return [['運賃などの収入', fm(f.rev)], ['駅ビル・遊園地などの収入', fm(f.side)], ['経費（人件費・整備など）', '−' + fm(f.cost)], ['利子', '−' + fm(f.interest)], ['もうけ', (f.profit >= 0 ? '+' : '') + fm(f.profit)], ['乗った人', Math.round(f.pax) + '万人'], ['いまの資金', fm(f.cash)]];
  }

  var world = {
    id: 'rail46', title: '戦後の日本で、鉄道会社を作って広げる', short: '戦後の鉄道',
    intro: '1946年4月。戦争が終わって1年たたない日本は、焼け野原から立ち直ろうとしている。あなたは、小さな鉄道会社の社長。1本の線から、日本じゅうに線路を広げよう。指示を書いて「完了」を押すと、半年がすぎる。',
    setup: setupSpecRail(), places: D.places, starts: D.starts, land: D.land, views: D.views, rivals: D.rivals, natEdges: natEdges, ferries: D.ferries,
    newState: newState, parse: parse, execute: execute, advance: advance, slots: slots, describe: describe, suggest: suggest, examples: EXAMPLES,
    helpers: { fm: fm, era: era, pop: pop, distKm: distKm, dateLabel: dateLabel, lineName: lineName, totalKm: totalKm, stationCount: stationCount, score: score, ending: ending, rivalEdges: rivalEdges, openLines: openLines, assetValue: assetValue, loanLimit: loanLimit, nearestOwned: nearestOwned, REGNAME: REGNAME, P: P, RIV: RIV, yrs: yrs },
    outcomeLabel: { success: '成功', partial: '一部成功', fail: '失敗', refuse: 'ことわられた' },
    geo: true, nameLabel: '会社の名前', defName: 'あけぼの電鉄', sea: '#bcd5de', landColor: '#efe5c8',
    dateLabel: dateLabel, hud: hudRail, mapData: mapData, viewList: viewListRail, nodeInfo: nodeInfoRail, menuList: menuListRail, reportRows: reportRowsRail,
    defaultView: function (S) { return S.start === 'kansai' ? 'kansai' : S.start === 'chukyo' ? 'tokai' : S.start === 'kyushu' ? 'kyushu' : 'kanto'; }
  };
  return world;
});
