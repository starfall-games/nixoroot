// ===== engine.js : 「領地エンジン」=====
// 「統一する」「会社を広げる」「生きのびる」「町を育てる」の世界を、1つのしくみで動かす。
// 世界ごとの「データ（def）」を Engine.build(def) に渡すと、world オブジェクトができる。
//   ・場所（nodes）は、じぶんの/ライバルの/だれのでもない、のどれか
//   ・指示：産業を育てる・兵(なかま)を集める・守る・城(拠点)・同盟・貿易・説得・攻める(進出)・人材・人望
//   ・ライバルも動く（同盟してないと攻めてくる。ライバルどうしも争う）→ 地図が変わる
// 乱数はぜんぶ rng()（seed つき）なので、同じ seed なら同じ結果。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.Engine = factory(root.Core);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';
  var clamp = Core.clamp, norm = Core.norm, toHira = Core.toHira;

  // ---- 指示のことば（かならず2とおり：かんじ・ひらがな どちらでも当たる）----
  var WORDS = {
    wait: ['様子', 'ようす', '待つ', 'まっている', '休む', '休み', 'やすむ', '何もしない', 'のんびり'],
    save: ['節約', 'せつやく', '倹約', 'けんやく', '貯め', 'ためる', 'けちる'],
    persuade: ['説得', 'せっとく', '調略', 'ちょうりゃく', '説き', 'ときふせ', '口説', '味方にす', '味方につけ', '寝返', 'ねがえ', '引き込', 'ひきこ', '勧誘', 'かんゆう', '誘う', 'さそう', '引きぬ'],
    ally: ['同盟', 'どうめい', '手を組', 'てをくむ', '協力', 'きょうりょく', '和睦', 'わぼく', '友好', 'ゆうこう', '仲よく', 'なかよく', '休戦', 'きゅうせん', '条約', 'じょうやく', '結ぶ', 'むすぶ'],
    attack: ['攻め', 'せめ', '攻撃', 'こうげき', '合戦', 'かっせん', '戦う', '戦い', 'たたか', '出陣', 'しゅつじん', '進軍', '侵攻', '奪', 'うばう', '制圧', 'せいあつ', '征服', 'せいふく', 'ぶつか', '勝負', 'しょうぶ', '挑', 'いどむ', '進出', 'しんしゅつ', '出店', 'しゅってん', '開店', '開拓', 'かいたく', '参入', 'さんにゅう', '追いはら', 'おいはら', '討', '出兵', 'しゅっぺい'],
    recruit: ['兵', 'へいを', 'へいたい', '訓練', 'くんれん', '徴兵', '募兵', '軍', '鍛', 'きたえ', '戦力', 'せんりょく', '護衛', 'ごえい', '自警', 'じけい', '部隊', 'ぶたい', '人手', 'ひとで', '仲間を集', 'なかまをあつ', '戦士', 'せんし', '店員', 'てんいん', '社員', 'しゃいん', '隊員', 'たいいん', '住民を集', '人を集', 'ひとをあつ', '力を集', 'ちからをあつ', 'ちからを'],
    fort: ['城', 'しろ', '砦', 'とりで', '要塞', 'ようさい', '拠点', 'きょてん', '基地', '塔', '築', 'きずく', '砲台', 'シェルター', 'しぇるたー', '本店', 'ほんてん', '倉庫', 'そうこ'],
    defend: ['守', 'まもり', 'まもる', '防', 'ぼうえい', 'ふせ', '固め', 'かため', '備え', 'そなえ', '堀', '柵', '見張', 'みはり', '警戒', 'けいかい', '防犯', 'ぼうはん', '防災', 'ぼうさい'],
    hire: ['家臣', 'かしん', '人材', 'じんざい', '雇', 'やと', 'スカウト', 'すかうと', '採用', 'さいよう', '登用', 'とうよう', '参謀', 'さんぼう', '軍師', 'ぐんし', '部下', 'ぶか', '職人', 'しょくにん', '専門家', 'せんもんか', '博士', 'はかせ', '仲間を増', '仲間をふ', '仲間に迎', '名人', 'めいじん'],
    trade: ['貿易', 'ぼうえき', '交易', 'こうえき', '商売', 'しょうばい', '取引', 'とりひき', '売る', '輸出', 'ゆしゅつ', '輸入', 'ゆにゅう', '物産', 'ぶっさん', '名産', 'めいさん', '商人', 'しょうにん', '稼', 'かせ', '儲', 'もうけ'],
    rally: ['人望', 'じんぼう', '支持', 'しじを', '宣伝', 'せんでん', '祭', 'まつり', '評判', 'ひょうばん', 'イベント', 'いべんと', '集会', 'しゅうかい', '演説', 'えんぜつ', '広報', 'こうほう', '選挙', 'せんきょ', '応援', 'おうえん', 'パレード', 'ぱれーど', '人気', 'にんき', 'キャンペーン', 'きゃんぺーん', '歌', '好かれ', 'すかれ', '信頼', 'しんらい'],
    develop: ['産業', 'さんぎょう', '開発', 'かいはつ', '内政', 'ないせい', '育て', 'そだて', '耕', 'たがや', '農', '工場', 'こうじょう', '商業', 'しょうぎょう', '市場', 'いちば', '町づくり', 'まちづくり', '整備', 'せいび', '発展', 'はってん', '建設', 'けんせつ', '田畑', 'たはた', '新田', 'しんでん', '工業', 'こうぎょう', '畑', 'はたけ', '店を', 'みせを', '発電', 'はつでん', '栽培', 'さいばい', '建てる', 'たてる', '作る', 'つくる', 'つくり', '広げる', 'ひろげる', '強くする', 'つよくする']
  };
  var ORDER = ['wait', 'save', 'persuade', 'ally', 'attack', 'recruit', 'fort', 'defend', 'hire', 'trade', 'rally', 'develop'];
  var OUT = { success: '成功', partial: '一部成功', fail: '失敗', refuse: 'ことわられた' };

  function hit(h, hh, list) {
    for (var i = 0; i < list.length; i++) { var k = norm(list[i]); if (k && (h.indexOf(k) >= 0 || hh.indexOf(toHira(k)) >= 0)) return true; }
    return false;
  }
  function fmt(n) { n = Math.round(n); return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  function build(def) {
    var V = def.V, WD = {};
    ORDER.forEach(function (k) { WD[k] = WORDS[k].concat((def.words && def.words[k]) || []); });
    var AUTO = { recruit: 'power', fort: 'fort', hire: 'talent', trade: 'trade', rally: 'support', develop: 'industry', ally: 'ally', attack: 'att', persuade: 'pers' };
    Object.keys(AUTO).forEach(function (k) { if (V[AUTO[k]]) WD[k].push(V[AUTO[k]]); });
    var byId = {}; def.factions.forEach(function (f) { byId[f.id] = f; });
    var maxNodes = def.maxNodes || (def.nodes.length + 14);

    // ---------- 道具 ----------
    function nodeOf(S, id) { for (var i = 0; i < S.nodes.length; i++) if (S.nodes[i].id === id) return S.nodes[i]; return null; }
    function facName(S, id) { return id === 'me' ? S.name : id ? (byId[id] ? byId[id].name : id) : 'だれのものでもない'; }
    function facColor(id) { return id === 'me' ? def.myColor || '#c0392b' : id ? (byId[id] || {}).color || '#777' : '#9a9a8a'; }
    function mine(S) { return S.nodes.filter(function (n) { return n.owner === 'me'; }); }
    function neighbors(S, id) {
      var out = []; S.edges.forEach(function (e) { if (e[0] === id) out.push(e[1]); else if (e[1] === id) out.push(e[0]); }); return out;
    }
    function adjMine(S, id) { return neighbors(S, id).some(function (k) { var n = nodeOf(S, k); return n && n.owner === 'me'; }); }
    function facNodes(S, fid) { return S.nodes.filter(function (n) { return n.owner === fid; }); }
    function aliveFacs(S) { return def.factions.filter(function (f) { return S.fac[f.id] && S.fac[f.id].alive; }); }
    function defOf(n) { return n.pop * 1.4 + n.def * 4 + n.fort * 8; }
    function lvOf(n) { return 1 + Math.floor((n.pop + n.dev) / 3); }
    function totalIncome(S) {
      var s = 0; mine(S).forEach(function (n) { s += n.pop * (1 + 0.5 * n.dev) * 5; });
      return s * (0.7 + S.support / 150) * (1 + 0.03 * S.talent);
    }
    function upkeep(S) { return S.power * 0.45 + mine(S).length * 3; }
    function powerCap(S) { var c = 20; mine(S).forEach(function (n) { c += n.pop * 10; }); return c; }
    function atkDef(S, n) { return (n.owner ? defOf(n) + S.fac[n.owner].power * 0.25 : defOf(n) * 0.7) * (def.hard || 1); }
    function dateLabel(S) {
      var c = def.cal;
      if (c.style === 'year') { var y = (S.y0 != null ? S.y0 : c.y0) + Math.floor(S.turn * c.step); return (c.prefix || '') + y + '年' + (c.step === 0.5 ? (S.turn % 2 ? '・後半' : '・前半') : ''); }
      return '第' + (S.turn + 1) + (c.termName || '期');
    }
    function news(rep, head, body, tone) { rep.news.push({ head: head, body: body, tone: tone || 'info' }); }
    function res(outcome, text, why, hint, extra) { var r = { outcome: outcome, text: text, why: why || [], hint: hint || '' }; if (extra) for (var k in extra) r[k] = extra[k]; return r; }
    function judge(base, fx, rng, allowPartial) {
      var p = base, why = [], good = [];
      fx.forEach(function (f) { p += f.v; if (f.v <= -0.04) why.push(f.t); else if (f.v >= 0.04) good.push(f.t); });
      p = clamp(p, 0.05, 0.92);
      var r = rng(), out = r < p ? 'success' : (allowPartial !== false && r < p + (1 - p) * 0.35) ? 'partial' : 'fail';
      return { out: out, p: p, why: out === 'success' ? good : why };
    }
    function talentFx(S) { return { v: Math.min(0.2, S.talent * 0.04), t: V.talent + 'がいる' }; }
    function supportFx(S) { return { v: (S.support - 50) / 250, t: V.support + (S.support < 50 ? 'が低い' : 'が高い') }; }

    // ---------- 新しいゲーム ----------
    function maxT(S) { return S.maxT != null ? S.maxT : def.maxTurns; }
    function newState(startId, opts) {
      var st = def.starts.filter(function (s) { return s.id === startId; })[0] || def.starts[0];
      var su = opts && opts.setup, f = (su && su.f) || {}, ini = def.init;
      function fv(k, d, lo, hi) { var v = f[k]; return (v == null || isNaN(+v)) ? d : clamp(Math.round(+v), lo, hi); }
      var S = {
        v: 1, name: (opts && opts.name) || def.defName, start: st.id, turn: 0,
        money: fv('money', ini.money, -100000, 1e6), power: fv('power', ini.power, 0, 1e5), support: fv('support', ini.support, 1, 100), talent: fv('talent', ini.talent || 0, 0, 9),
        nodes: def.nodes.map(function (n) { return { id: n.id, name: n.name, x: n.x, y: n.y, owner: n.owner || null, pop: n.pop, dev: n.dev, def: n.def == null ? 1 : n.def, fort: 0, loy: n.loy == null ? 55 : n.loy, coast: n.coast ? 1 : 0, alias: n.alias || [] }; }),
        edges: def.edges.map(function (e) { return [e[0], e[1]]; }), fac: {}, marks: [], flags: {}, ach: {}, cashNeg: 0, last: { income: 0, upkeep: 0, net: 0 }, hist: [], over: null, ended: false, newTowns: 0, lastRep: null
      };
      // プレイヤーがえらんだ「はじめる場所」（ない・まちがいのときは、世界の決まった始まり）
      var ids = {}; def.nodes.forEach(function (n) { ids[n.id] = 1; });
      var mineIds = st.mine, custom = false;
      if (su && su.pick && su.pick.length) { var pk = su.pick.filter(function (id, i, a) { return ids[id] && a.indexOf(id) === i; }).slice(0, 3); if (pk.length) { mineIds = pk; custom = true; } }
      // はじめる年（暦が「年」の世界だけ）。終わりの年は同じなので、あとの年にすると期がへる
      if (def.cal && def.cal.style === 'year' && f.year != null && !isNaN(+f.year)) {
        var y0 = def.cal.y0, last = y0 + def.maxTurns * def.cal.step, yy = clamp(Math.round(+f.year), y0, last - 10 * def.cal.step * 2);
        S.y0 = yy; S.maxT = Math.max(10, def.maxTurns - Math.round((yy - y0) / def.cal.step));
      }
      if (custom) S.nodes.forEach(function (n) { if (n.owner === 'me') n.owner = null; }); // 世界データがはじめから決めていた自分の場所は、はずす
      mineIds.forEach(function (id, i) { var n = nodeOf(S, id); if (n) { n.owner = 'me'; n.loy = 60; n.def = Math.max(n.def, 2); if (i === 0) n.fort = 1; } });
      if (st.boost || custom) { var n0 = nodeOf(S, mineIds[0]); n0.pop = Math.max(n0.pop, 2); }
      def.factions.forEach(function (f) {
        var has = facNodes(S, f.id).length > 0;
        S.fac[f.id] = { power: has ? (f.power || 30) : 0, rel: 30, ally: 0, alive: has };
      });
      return S;
    }
    // ---------- 「世界のじゅんび」画面のための説明 ----------
    function setupSpec() {
      var ini = def.init, V0 = def.V || {}, fields = [], cal = def.cal;
      function rg(id, label, d, lo, hi, step, unit) { fields.push({ id: id, label: label, type: 'range', def: d, min: lo, max: hi, step: step, unit: unit || '' }); }
      if (cal && cal.style === 'year') {
        var opts = [], y0 = cal.y0, last = y0 + def.maxTurns * cal.step;
        for (var y = y0; y <= last - 20 * cal.step * 2 + 0.01; y += 10) opts.push({ v: y, t: (cal.prefix || '') + y + '年' + (y === y0 ? '（はじまり）' : '') });
        if (opts.length > 1) fields.push({ id: 'year', label: 'はじめる年（おわりは ' + (cal.prefix || '') + last + '年）', type: 'select', def: y0, options: opts });
      }
      var u = V0.moneyU || '', step = ini.money >= 100 ? 10 : 5;
      rg('money', '最初の' + (V0.money || 'お金'), ini.money, Math.round(ini.money * 0.3 / step) * step, ini.money * 4, step, u);
      rg('power', '最初の' + (V0.power || '力'), ini.power, 5, ini.power * 3, 5, V0.powerU || '');
      rg('support', '最初の' + (V0.support || '人気'), ini.support, 20, 90, 5, '');
      rg('talent', '最初の' + (V0.talent || '仲間'), ini.talent || 0, 0, 4, 1, '人');
      var fcol = {}; def.factions.forEach(function (f) { fcol[f.id] = f.color; });
      return {
        mode: 'nodes', min: 1, max: 3, label: 'はじめる' + (V0.node || '場所'), geo: !!def.geo, land: def.land || null, landColor: def.landColor || '#efe5c8', sea: def.sea || '#bcd5de',
        views: def.setupViews || null, fields: fields,
        points: function () { return def.nodes.map(function (n) { var fo = def.factions.filter(function (f) { return f.id === n.owner; })[0]; return { id: n.id, name: n.name, x: n.x, y: n.y, w: n.pop, color: fcol[n.owner] || '#8a8574', sub: fo ? fo.name : '' }; }); },
        fromStart: function (id) { var s0 = def.starts.filter(function (s) { return s.id === id; })[0] || def.starts[0], f = {}; fields.forEach(function (fl) { f[fl.id] = fl.def; }); return { pick: s0.mine.slice(), f: f }; },
        check: function (su) { return su.pick.length < 1 ? (V0.node || '場所') + 'を、地図から1つ以上えらんでね。' : ''; },
        info: function () { return ''; }
      };
    }

    // ---------- 読み取り ----------
    var lastKey = '';
    function findNode(S, h, hh) {
      var best = null, bl = 0, bestKey = '';
      S.nodes.forEach(function (n) {
        [n.name].concat(n.alias || []).forEach(function (k) {
          var key = norm(k); if (!key) return;
          if ((h.indexOf(key) >= 0 || hh.indexOf(toHira(key)) >= 0) && key.length > bl) { bl = key.length; best = n; bestKey = key; }
        });
      });
      lastKey = bestKey; return best;
    }
    function findFac(S, h, hh) {
      var best = null, bl = 0, bestKey = '';
      def.factions.forEach(function (f) {
        if (!S.fac[f.id] || !S.fac[f.id].alive) return;
        [f.name].concat(f.key || []).forEach(function (k) {
          var key = norm(k); if (!key) return;
          if ((h.indexOf(key) >= 0 || hh.indexOf(toHira(key)) >= 0) && key.length > bl) { bl = key.length; best = f; bestKey = key; }
        });
      });
      lastKey = bestKey; return best;
    }
    function parse(text, S) {
      var h = norm(text), hh = toHira(h);
      if (!h) return null;
      var type = null, node = findNode(S, h, hh), nk = lastKey, fac = findFac(S, h, hh), fk = lastKey;
      // 場所や家の名前の中にある「城」「兵」などを、指示のことばとまちがえないように、名前をのぞく
      [nk, fk].forEach(function (k) { if (k) { h = h.split(k).join(''); hh = hh.split(toHira(k)).join(''); } });
      for (var i = 0; i < ORDER.length; i++) { if (hit(h, hh, WD[ORDER[i]])) { type = ORDER[i]; break; } }
      if (!type) return null;
      // 「城を守る」は守り、「城をたてる」は城
      if (type === 'fort' && hit(h, hh, ['守', 'まも', '防'])) type = 'defend';
      if (type === 'recruit' && hit(h, hh, ['家臣', 'かしん', '軍師', 'ぐんし', '参謀', 'さんぼう', '人材', 'じんざい', '雇', 'やと', 'スカウト'])) type = 'hire';
      var n = Core.parseQty(h, '人|兵|名|匹|隊|体|機|台|個|軒');
      return { type: type, node: node ? node.id : null, fac: fac ? fac.id : null, n: n };
    }
    function describe(a) {
      var m = { wait: '様子を見る', save: '節約する', persuade: V.pers, ally: V.ally, attack: V.att, recruit: V.power + 'を集める', fort: V.fort + 'をつくる', defend: '守りを固める', hire: V.talent + 'を増やす', trade: V.trade, rally: V.support + 'を集める', develop: V.industry + 'を育てる' }[a.type] || a.type;
      return m + (a.fac ? '：' + (byId[a.fac] ? byId[a.fac].name : '') : '') + (a.node ? '：' + (a._name || a.node) : '');
    }

    // ---------- 実行 ----------
    function spend(S, c) { S.money -= c; }
    function noMoney(S, need) {
      return res('fail', V.money + 'が足りなくて、できなかった（必要：' + fmt(need) + V.moneyU + '、いま：' + fmt(S.money) + V.moneyU + '）', [V.money + 'が足りない'], '「' + V.trade + '」「節約する」で' + V.money + 'を作ろう', { nodice: true });
    }
    function pickMine(S, cmp) { var a = mine(S).slice(); a.sort(cmp); return a[0] || null; }
    function border(S, n) { return neighbors(S, n.id).some(function (k) { var o = nodeOf(S, k); return o && o.owner !== 'me'; }); }
    function execute(S, a, rng) {
      a.type = a.type || 'wait';
      var E = EX[a.type], r;
      if (!E) return res('fail', 'その指示は、まだできない。', [], '', { nodice: true, type: a.type });
      r = E(S, a, rng); r.type = a.type; return r;
    }
    var EX = {};
    EX.wait = function () { return res('success', 'じっくり様子を見た。', [], '', { nodice: true }); };
    EX.save = function (S) { S.money += 15; S.saveMode = 1; return res('success', '節約して、' + V.money + 'を少しためた（+15' + V.moneyU + '）。', [], '', { nodice: true }); };
    EX.develop = function (S, a, rng) {
      var n = a.node ? nodeOf(S, a.node) : pickMine(S, function (x, y) { return (x.dev - y.dev) || (y.pop - x.pop); });
      if (!n) return res('fail', '育てる場所がない。', [], '', { nodice: true });
      if (n.owner !== 'me') return res('fail', n.name + 'は、まだ自分のものではない。', [], 'まず' + V.att + 'か' + V.pers + 'で手に入れよう', { nodice: true });
      if (n.dev >= 5) return res('fail', n.name + 'の' + V.industry + 'は、もう最高まで育っている。', [], '別の場所を育てよう', { nodice: true });
      var cost = 40 + 12 * n.dev; if (S.money < cost) return noMoney(S, cost);
      var j = judge(0.55, [talentFx(S), supportFx(S), { v: (n.loy - 50) / 300, t: n.name + 'の人の気持ち' + (n.loy < 50 ? 'が冷めている' : 'が高い') }], rng);
      spend(S, cost);
      if (j.out === 'success') {
        n.dev++; n.loy = clamp(n.loy + 3, 0, 100); if (n.dev >= 2 && n.pop < 5 && rng() < 0.3) n.pop++;
        return res('success', n.name + 'の' + V.industry + 'が育った（' + V.industry + ' ' + n.dev + '）。' + fmt(cost) + V.moneyU + 'を使った。', [], '');
      }
      if (j.out === 'partial') { n.loy = clamp(n.loy + 4, 0, 100); return res('partial', n.name + 'で' + V.industry + 'を進めたが、成果はまだ見えない。人々は喜んでいる。', j.why, '' + V.support + 'や' + V.talent + 'を高めると進みやすい'); }
      return res('fail', n.name + 'の' + V.industry + 'づくりは、うまくいかなかった。' + fmt(cost) + V.moneyU + 'が消えた。', j.why, V.talent + 'を増やすか、' + V.support + 'を集めてから');
    };
    EX.recruit = function (S, a, rng) {
      var q = clamp(a.n || 10, 1, 40), cap = powerCap(S), room = cap - S.power;
      if (room < 1) return res('fail', V.power + 'は、いまの領地で養える上限（' + fmt(cap) + V.powerU + '）に来ている。', ['上限'], '場所を' + V.industry + 'で育てたり、増やしたりすると上限が上がる', { nodice: true });
      q = Math.min(q, Math.floor(room));
      var cost = q * 3; if (S.money < cost) return noMoney(S, cost);
      var j = judge(0.6, [talentFx(S), supportFx(S)], rng);
      spend(S, cost);
      if (j.out === 'success') { S.power += q; return res('success', V.power + 'が ' + q + V.powerU + ' 増えた（いま ' + fmt(S.power) + '）。', [], ''); }
      if (j.out === 'partial') { var h = Math.max(1, Math.floor(q / 2)); S.power += h; return res('partial', '集まりが悪く、' + h + V.powerU + 'だけ増えた。', j.why, ''); }
      return res('fail', '呼びかけたが、' + V.power + 'は集まらなかった。', j.why, V.support + 'を上げてからやってみよう');
    };
    EX.defend = function (S, a, rng) {
      var n = a.node ? nodeOf(S, a.node) : pickMine(S, function (x, y) { return ((border(S, y) ? 1 : 0) - (border(S, x) ? 1 : 0)) || (x.def - y.def); });
      if (!n || n.owner !== 'me') return res('fail', '守りを固めるのは、自分の場所だけ。', [], '', { nodice: true });
      if (n.def >= 5) return res('fail', n.name + 'の守りは、もう最高。', [], '', { nodice: true });
      var cost = 25 + 8 * n.def; if (S.money < cost) return noMoney(S, cost);
      var j = judge(0.7, [talentFx(S)], rng); spend(S, cost);
      if (j.out === 'fail') return res('fail', n.name + 'の守りづくりは、はかどらなかった。', j.why, '');
      n.def++; return res(j.out, n.name + 'の守りが固まった（守り ' + n.def + '）。', [], '');
    };
    EX.fort = function (S, a, rng) {
      var n = a.node ? nodeOf(S, a.node) : pickMine(S, function (x, y) { return ((border(S, y) ? 1 : 0) - (border(S, x) ? 1 : 0)) || (x.fort - y.fort) || (y.pop - x.pop); });
      if (!n || n.owner !== 'me') return res('fail', V.fort + 'をつくれるのは、自分の場所だけ。', [], '', { nodice: true });
      if (n.fort >= 3) return res('fail', n.name + 'の' + V.fort + 'は、もう最大。', [], '', { nodice: true });
      var cost = 70 + 35 * n.fort; if (S.money < cost) return noMoney(S, cost);
      var j = judge(0.6, [talentFx(S), { v: (n.loy - 50) / 300, t: n.name + 'の人の気持ち' + (n.loy < 50 ? 'が冷めている' : 'が高い') }], rng); spend(S, cost);
      if (j.out === 'fail') return res('fail', n.name + 'の' + V.fort + 'づくりは、うまくいかなかった。', j.why, '');
      n.fort++; n.def = Math.min(5, n.def + 1);
      return res(j.out, n.name + 'に' + V.fort + 'ができた（' + V.fort + ' ' + n.fort + '）。守りも上がった。', [], '');
    };
    EX.hire = function (S, a, rng) {
      if (S.talent >= 8) return res('fail', V.talent + 'は、もう十分そろっている（最大8）。', [], '', { nodice: true });
      var cost = 50 + 10 * S.talent; if (S.money < cost) return noMoney(S, cost);
      var j = judge(0.5, [supportFx(S), { v: S.money > 300 ? 0.05 : 0, t: V.money + 'に余裕' }], rng); spend(S, cost);
      if (j.out === 'fail') return res('fail', V.talent + 'を探したが、来てくれる人はいなかった。', j.why, '');
      S.talent++; return res(j.out, 'すぐれた' + V.talent + 'が仲間になった（いま ' + S.talent + '）。いろいろな指示が成功しやすくなる。', [], '');
    };
    EX.rally = function (S, a, rng) {
      var cost = 25; if (S.money < cost) return noMoney(S, cost);
      var j = judge(0.65, [talentFx(S)], rng); spend(S, cost);
      if (j.out === 'success') { var up = 8 + Math.floor(rng() * 5); S.support = clamp(S.support + up, 0, 100); return res('success', V.support + 'が上がった（+' + up + '）。', [], ''); }
      if (j.out === 'partial') { S.support = clamp(S.support + 3, 0, 100); return res('partial', '少しだけ' + V.support + 'が上がった（+3）。', j.why, ''); }
      return res('fail', 'もりあがらなかった。', j.why, '');
    };
    EX.trade = function (S, a, rng) {
      var j = judge(0.6, [talentFx(S), supportFx(S)], rng), pops = 0; mine(S).forEach(function (n) { pops += n.pop; });
      var f = a.fac && S.fac[a.fac] && S.fac[a.fac].alive ? byId[a.fac] : null;
      if (j.out === 'success') {
        var g = 35 + pops * 4; S.money += g;
        if (f) { S.fac[f.id].rel = clamp(S.fac[f.id].rel + 6, 0, 100); }
        return res('success', (f ? f.name + 'と' : '') + V.trade + 'で、' + fmt(g) + V.moneyU + 'の収入になった。', [], '');
      }
      if (j.out === 'partial') { S.money += 15; return res('partial', V.trade + 'は思ったほど伸びなかった（+15' + V.moneyU + '）。', j.why, ''); }
      return res('fail', V.trade + 'の話は、まとまらなかった。', j.why, '');
    };
    function targetFac(S, a) {
      if (a.fac) return a.fac;
      if (a.node) { var n = nodeOf(S, a.node); return n && n.owner && n.owner !== 'me' ? n.owner : null; }
      return null;
    }
    EX.ally = function (S, a, rng) {
      var fid = targetFac(S, a);
      if (!fid) return res('fail', 'どの相手と' + V.ally + 'するか、読み取れなかった。', [], '相手の名前か、相手の場所の名前を書こう（例：「' + suggestAllyName(S) + '」）', { nodice: true });
      var f = byId[fid], F = S.fac[fid];
      if (!F || !F.alive) return res('fail', f.name + 'は、もういない。', [], '', { nodice: true });
      var cost = 20; if (S.money < cost) return noMoney(S, cost);
      var j = judge(0.2 + F.rel / 150, [supportFx(S), talentFx(S), { v: -f.aggr * 0.2, t: f.name + 'は攻める気が強い' }, { v: S.power > F.power * 1.2 ? 0.08 : (S.power < F.power * 0.6 ? -0.1 : 0), t: S.power > F.power ? 'こちらの力が強い' : '相手の力のほうが強い' }], rng);
      spend(S, cost);
      if (j.out === 'success') { F.ally = 6; F.rel = clamp(F.rel + 15, 0, 100); return res('success', f.name + 'と' + V.ally + 'を結んだ。しばらく（6期）たがいに攻めない。', [], ''); }
      if (j.out === 'partial') { F.rel = clamp(F.rel + 8, 0, 100); return res('partial', f.name + 'との仲が少しよくなった。', j.why, 'もう一度話せば結べるかも'); }
      F.rel = clamp(F.rel - 4, 0, 100);
      return res('refuse', f.name + 'は、' + V.ally + 'をことわった。', j.why, V.trade + 'で仲よくなってから、もう一度');
    };
    function suggestAllyName(S) { var best = null; aliveFacs(S).forEach(function (f) { if (!best || S.fac[f.id].power > S.fac[best.id].power) best = f; }); return best ? best.name + 'と' + V.ally + 'を結ぶ' : ''; }
    function checkTarget(S, a, who) {
      if (!a.node) return res('fail', 'どの場所への' + who + 'か、場所の名前が読み取れなかった。', [], '場所の名前を書こう（例：「' + firstFoe(S) + '」）', { nodice: true });
      var n = nodeOf(S, a.node);
      if (n.owner === 'me') return res('fail', n.name + 'は、もう自分のもの。', [], '', { nodice: true });
      if (n.owner && S.fac[n.owner].ally > 0) return res('refuse', byId[n.owner].name + 'とは' + V.ally + '中なので、' + who + 'はできない。', ['' + V.ally + '中'], '約束をやぶると、みんなの信用をなくす', { nodice: true });
      return null;
    }
    function firstFoe(S) { var c = foes(S, 1)[0]; return c ? c.name : ''; }
    function foes(S, k) { // 自分の場所と、となりあっている、自分のじゃない場所（よわい順）
      var out = []; S.nodes.forEach(function (n) { if (n.owner !== 'me' && adjMine(S, n.id) && !(n.owner && S.fac[n.owner].ally > 0)) out.push(n); });
      out.sort(function (a, b) { return defOf(a) - defOf(b); }); return out.slice(0, k || 99);
    }
    EX.persuade = function (S, a, rng) {
      var bad = checkTarget(S, a, V.pers); if (bad) return bad;
      var n = nodeOf(S, a.node), cost = 35; if (S.money < cost) return noMoney(S, cost);
      var fx = [supportFx(S), talentFx(S), { v: (50 - n.loy) / 220, t: n.name + 'の人は' + (n.loy > 50 ? '今の持ち主に満足している' : '今の持ち主に不満がある') },
        { v: adjMine(S, n.id) ? 0.05 : -0.18, t: adjMine(S, n.id) ? '自分の場所と近い' : '自分の場所から遠い' }, { v: n.owner ? -n.fort * 0.05 : 0.18, t: n.owner ? V.fort + 'がしっかりしている' : 'だれのものでもない' }];
      var j = judge(0.3, fx, rng), oldOwner = n.owner; spend(S, cost);
      if (j.out === 'success') {
        transfer(S, n, 'me', 55); if (oldOwner) S.fac[oldOwner].rel = clamp(S.fac[oldOwner].rel - 10, 0, 100);
        return res('success', n.name + 'の人たちが、こちらの味方になった！' + V.node + 'を手に入れた。', [], '', { gained: n.id });
      }
      if (j.out === 'partial') { n.loy = clamp(n.loy - 6, 0, 100); return res('partial', n.name + 'の人たちの心が、少しゆれた。もうひと押しで味方になりそう。', j.why, ''); }
      if (oldOwner) S.fac[oldOwner].rel = clamp(S.fac[oldOwner].rel - 4, 0, 100);
      return res('fail', n.name + 'は、' + V.pers + 'に応じなかった。', j.why, V.support + 'を上げるか、' + V.talent + 'を増やそう');
    };
    EX.attack = function (S, a, rng) {
      var bad = checkTarget(S, a, V.att); if (bad) return bad;
      var n = nodeOf(S, a.node);
      if (!adjMine(S, n.id)) return res('fail', n.name + 'には、まだとどかない。となりあう場所からでないと' + V.att + 'はできない。', ['遠い'], '先にとなりの場所を手に入れよう', { nodice: true });
      if (S.power < 8) return res('fail', V.power + 'が少なすぎる（いま ' + Math.round(S.power) + '）。', [V.power + 'が足りない'], '「' + V.power + 'を集める」で増やそう', { nodice: true });
      var cost = 20 + 2 * mine(S).length; if (S.money < cost) return noMoney(S, cost);
      var send = Math.max(5, S.power * 0.5), atk = send * (0.85 + rng() * 0.3) * (1 + S.talent * 0.04), dd = atkDef(S, n);
      var ratio = atk / Math.max(1, dd), why = [];
      if (ratio < 1.3) { if (n.fort) why.push(n.name + 'の' + V.fort + 'がかたい'); if (n.def >= 3) why.push('守りが厚い'); if (n.owner && S.fac[n.owner].power > S.power) why.push('相手の' + V.power + 'のほうが多い'); if (send < 15) why.push('送れた' + V.power + 'が少ない'); }
      spend(S, cost);
      if (ratio >= 1.3) {
        var lose = Math.round(send * (0.15 + rng() * 0.15)); S.power = Math.max(0, S.power - lose); var old = n.owner;
        transfer(S, n, 'me', 35); n.dev = Math.max(0, n.dev - 1); n.def = Math.max(0, n.def - 1);
        if (old) { S.fac[old].rel = clamp(S.fac[old].rel - 15, 0, 100); S.fac[old].power *= 0.85; }
        aliveFacs(S).forEach(function (f) { if (f.id !== old) S.fac[f.id].rel = clamp(S.fac[f.id].rel - 2, 0, 100); });
        return res('success', V.war + 'に勝って、' + n.name + 'を手に入れた！（' + V.power + ' -' + lose + '）。人々の気持ちはまだ不安定。', [], '', { gained: n.id });
      }
      if (ratio >= 0.8) { var l2 = Math.round(send * 0.25); S.power = Math.max(0, S.power - l2); return res('partial', V.war + 'は、おたがいに決め手がなく、引き分けた（' + V.power + ' -' + l2 + '）。', why, V.power + 'を増やしたり、' + V.talent + 'を雇うと勝ちやすい'); }
      var l3 = Math.round(send * 0.4); S.power = Math.max(0, S.power - l3); S.support = clamp(S.support - 3, 0, 100);
      return res('fail', V.war + 'は、おし返された（' + V.power + ' -' + l3 + '、' + V.support + ' -3）。', why, '守りの固い場所は' + V.pers + 'が効くかも');
    };
    function transfer(S, n, to, loy) {
      var from = n.owner; n.owner = to; n.loy = loy;
      if (from && S.fac[from]) { var left = facNodes(S, from).length; if (!left) { S.fac[from].alive = false; S.fac[from].ally = 0; S.fac[from].power = 0; S.pendingNews = (S.pendingNews || []); S.pendingNews.push(byId[from].name + 'は、もう場所を失って、いなくなった。'); } }
    }

    // ---------- 半年(1期)ぶん進める ----------
    function randomEvents(S, rng, rep) {
      var pool = def.rand, r = rng(), acc = 0, chosen = null;
      for (var i = 0; i < pool.length; i++) { acc += pool[i].p; if (r < acc) { chosen = pool[i]; break; } }
      if (!chosen) return;
      var m = mine(S); if (!m.length) return;
      var n = m[Math.floor(rng() * m.length)], fx = chosen.fx || {};
      var head = chosen.head.replace('{n}', n.name), body = chosen.body.replace('{n}', n.name);
      if (fx.money) S.money += fx.money; if (fx.power) S.power = Math.max(0, S.power + fx.power); if (fx.support) S.support = clamp(S.support + fx.support, 0, 100);
      if (fx.dev && n.dev + fx.dev >= 0) n.dev = clamp(n.dev + fx.dev, 0, 5); if (fx.pop && n.pop + fx.pop >= 1) n.pop = clamp(n.pop + fx.pop, 1, 5);
      if (fx.loy) n.loy = clamp(n.loy + fx.loy, 0, 100);
      if (chosen.mark) S.marks.push({ id: n.id, ch: chosen.mark, until: S.turn + 2 });
      news(rep, head, body, chosen.tone);
    }
    function spawnTown(S, rng, rep) {
      if (S.nodes.length >= maxNodes) return;
      var cand = mine(S).filter(function (n) { return n.dev >= 2 && n.pop >= 3; });
      if (!cand.length || rng() > 0.18) return;
      var p = cand[Math.floor(rng() * cand.length)], used = {}; S.nodes.forEach(function (n) { used[n.name] = 1; });
      var nm = null; for (var i = 0; i < def.newNames.length; i++) if (!used[def.newNames[i]]) { nm = def.newNames[i]; break; }
      if (!nm) return;
      var ang = rng() * 6.283, dist = def.spawnDist || 0.6, x = p.x + Math.cos(ang) * dist, y = p.y + Math.sin(ang) * dist;
      for (var t = 0; t < 8; t++) { var ok = S.nodes.every(function (o) { return Math.hypot(o.x - x, o.y - y) > dist * 0.6; }); if (ok) break; ang += 0.8; x = p.x + Math.cos(ang) * dist; y = p.y + Math.sin(ang) * dist; }
      S.nodes.push({ id: 'new' + (++S.newTowns), name: nm, x: x, y: y, owner: 'me', pop: 1, dev: 1, def: 0, fort: 0, loy: 65, coast: 0, alias: [] });
      S.edges.push([p.id, 'new' + S.newTowns]);
      news(rep, '新しい' + V.node + '「' + nm + '」ができた', p.name + 'の人たちがあたらしい土地をひらいた。地図にひとつ、' + V.node + 'がふえた。', 'good');
    }
    function advance(S, rng, results) {
      var rep = { title: dateLabel(S) + 'の報告', date: dateLabel(S), turn: S.turn, results: results, news: [], table: [], year: S.turn };
      var moneyStart = S.money;
      // 1 収入・維持費
      var inc = totalIncome(S), up = upkeep(S);
      S.money += inc - up; S.last = { income: inc, upkeep: up, net: inc - up };
      // 2 場所の成長・人の気持ち
      mine(S).forEach(function (n) {
        n.loy = clamp(n.loy + (S.support - n.loy) * 0.12, 0, 100);
        if (n.pop < 5 && n.dev >= 1 && S.money > 0 && rng() < 0.05 + 0.02 * n.dev) { n.pop++; news(rep, n.name + 'が大きくなった', 'ひとが集まり、' + n.name + 'の規模が' + n.pop + 'になった。', 'good'); }
      });
      S.power = Math.min(S.power, powerCap(S) + 10);
      // 3 歴史・できごと
      (def.events || []).forEach(function (ev) {
        if (ev.t !== S.turn) return;
        news(rep, ev.head, ev.body, ev.tone);
        if (ev.facPower) Object.keys(ev.facPower).forEach(function (k) { if (S.fac[k]) S.fac[k].power *= ev.facPower[k]; });
        if (ev.allPower) Object.keys(S.fac).forEach(function (k) { S.fac[k].power *= ev.allPower; });
        if (ev.fx) { S.money += ev.fx.money || 0; S.support = clamp(S.support + (ev.fx.support || 0), 0, 100); S.power = Math.max(0, S.power + (ev.fx.power || 0)); }
      });
      randomEvents(S, rng, rep);
      spawnTown(S, rng, rep);
      // 4 ライバル
      var fl = aliveFacs(S), me = 'me';
      fl.forEach(function (f) {
        var F = S.fac[f.id], nn = facNodes(S, f.id).length;
        F.power = Math.min(F.power + 1.5 + nn * 1.5, nn * 12 + 30);
        if (F.ally > 0) { F.ally--; if (F.ally === 0) news(rep, f.name + 'との' + V.ally + 'が切れた', '約束の期間がおわった。また結びなおせる。', 'info'); }
        F.rel += (30 - F.rel) * 0.05;
        if (rng() < 0.18) { var dn = facNodes(S, f.id); var d1 = dn[Math.floor(rng() * dn.length)]; if (d1 && d1.def < 3 + (nn > 8 ? 1 : 0)) d1.def++; }
        if (F.ally > 0) return;
        var p = f.aggr * 0.55 * (def.aggrMul || 1) * (F.rel < 25 ? 1.3 : 1) * (S.turn < 6 ? 0.3 : 1);
        if (rng() >= p) return;
        // 攻める先：自分のライバルの場所のとなりの、自分の場所
        var tg = []; facNodes(S, f.id).forEach(function (fn) { neighbors(S, fn.id).forEach(function (k) { var t = nodeOf(S, k); if (t && t.owner === 'me') tg.push(t); }); });
        if (!tg.length) return;
        tg.sort(function (a, b) { return defOf(a) - defOf(b); });
        var t = tg[0], strength = F.power * 0.42 * (0.85 + rng() * 0.3), dd = defOf(t) + S.power * 0.3 + S.talent * 1.5 + (mine(S).length <= 3 ? 16 : 0);
        if (strength > dd * 1.1) {
          F.power *= 0.88; transfer(S, t, f.id, 40); t.dev = Math.max(0, t.dev - 1);
          news(rep, t.name + 'を' + f.name + 'に取られた', V.war + 'のすえ、' + t.name + 'が' + f.name + 'のものになった。取りもどすには' + V.att + 'か' + V.pers + 'を。', 'bad');
        } else {
          F.power *= 0.9; news(rep, f.name + 'が' + t.name + 'に来たが、守りぬいた', '守りが固く、' + f.name + 'は引きあげた。', 'good');
        }
      });
      S.nodes.forEach(function (nd) { if (!nd.owner && nd.def < 4 && rng() < 0.12) nd.def++; });
      // ライバルどうしの争い（地図が変わる）
      var fl2 = aliveFacs(S);
      if (fl2.length > 1 && rng() < 0.4) {
        var af = fl2[Math.floor(rng() * fl2.length)], AF = S.fac[af.id], cands = [];
        facNodes(S, af.id).forEach(function (fn) { neighbors(S, fn.id).forEach(function (k) { var t = nodeOf(S, k); if (t && t.owner !== 'me' && t.owner !== af.id) cands.push(t); }); });
        if (cands.length) {
          cands.sort(function (a, b) { return defOf(a) - defOf(b); }); var tt = cands[0];
          var other = tt.owner ? S.fac[tt.owner] : null, st2 = AF.power * 0.4 * (0.85 + rng() * 0.3), d2 = defOf(tt) + (other ? other.power * 0.15 : 0);
          if (st2 > d2 * 1.2 && !(other && other.ally > 0 && false)) {
            var oo = tt.owner; AF.power *= 0.9; transfer(S, tt, af.id, 45);
            if (rng() < 0.6 || adjMine(S, tt.id)) news(rep, af.name + 'が' + tt.name + 'を取った', (oo ? byId[oo].name + 'から' : '') + tt.name + 'が' + af.name + 'のものになった。地図の色がかわった。', 'info');
          } else AF.power *= 0.95;
        }
      }
      if (S.pendingNews) { S.pendingNews.forEach(function (t) { news(rep, 'ライバルが消えた', t, 'info'); }); S.pendingNews = null; }
      // 5 一時マーク・お金・人望
      S.marks = S.marks.filter(function (m) { return m.until > S.turn; });
      if (S.money < 0) { S.cashNeg++; S.support = clamp(S.support - 4, 0, 100); S.power *= 0.9; news(rep, V.money + 'がマイナスに', V.power + 'が減り、' + V.support + 'も下がった。早く立て直そう。', 'bad'); } else S.cashNeg = 0;
      S.support = clamp(S.support + (S.last.net > 0 ? 0.6 : -1.2) + (50 - S.support) * 0.02, 0, 100);
      // 6 おわり・勝ち
      var my = mine(S).length, tot = S.nodes.length;
      if (!S.over) {
        if (!my) S.over = { kind: 'lose', text: def.loseText.none };
        else if (S.cashNeg >= 3) S.over = { kind: 'lose', text: def.loseText.money };
        else if (S.support <= 0) S.over = { kind: 'lose', text: def.loseText.support };
        else if (def.kind === 'unify' && my === tot) S.over = { kind: 'win', win: true, text: def.winText + '（' + dateLabel(S) + '）' };
        else if (def.kind === 'unify' && my >= tot - (def.winLeft || 0) && S.turn >= 4 && !fl2.length) S.over = { kind: 'win', win: true, text: def.winText };
        else if (def.kind === 'survive' && S.turn + 1 >= def.maxTurns) S.over = { kind: 'win', win: true, text: def.winText + '（' + def.maxTurns + 'の期をのりこえた）' };
      }
      if (S.over) news(rep, S.over.win ? '🏆 ' + def.winHead : 'おしまい', S.over.text, S.over.win ? 'good' : 'bad');
      // 7 メダル
      [[0.25, '領地が全体の4分の1に！'], [0.5, '領地が全体の半分をこえた！'], [0.75, '領地が全体の4分の3に！']].forEach(function (a) {
        if (my / tot >= a[0] && !S.ach['p' + a[0]]) { S.ach['p' + a[0]] = 1; news(rep, a[1], my + '／' + tot + ' の' + V.node + 'が、自分のものになった。', 'good'); }
      });
      if (!rep.news.length) news(rep, '静かな期', 'とくに大きなできごとはなかった。', 'info');
      S.hist.push({ t: S.turn, nodes: my, money: S.money, power: S.power }); if (S.hist.length > 90) S.hist.shift();
      S.turn++;
      rep.table = [[V.money + 'の収入', '+' + fmt(inc) + V.moneyU], [V.power + 'の維持費', '−' + fmt(up) + V.moneyU], ['この期の増えかた', (S.last.net >= 0 ? '+' : '') + fmt(S.last.net) + V.moneyU], ['いまの' + V.money, fmt(S.money) + V.moneyU], ['いまの' + V.power, fmt(S.power) + V.powerU], ['自分の' + V.node, my + ' / ' + tot]];
      if (!S.ended && !S.over && S.turn >= maxT(S)) { S.ended = true; rep.ending = ending(S); }
      S.lastRep = { news: rep.news.slice(0, 12) };
      return rep;
    }
    function score(S) {
      var s = 0; mine(S).forEach(function (n) { s += 12 + n.pop * 3 + n.dev * 2 + n.fort * 3; });
      return Math.round(s + S.support / 2 + S.talent * 3 + Math.max(0, S.money) / 50 + S.power / 5);
    }
    function ending(S) {
      var my = mine(S).length, share = my / S.nodes.length, rk = def.ranks, rank = rk[0][1];
      rk.forEach(function (r) { if (share >= r[0]) rank = r[1]; });
      return { title: 'これまでのあゆみ', rank: rank, score: score(S), text: dateLabel(S) + '。' + S.name + 'は、' + S.nodes.length + 'か所のうち ' + my + 'か所を治めるまでになった。（このあとも、つづけて遊べます）' };
    }
    function slots(S) { var m = mine(S).length; return 3 + (m >= 8 ? 1 : 0) + (m >= 20 ? 1 : 0); }

    // ---------- おすすめ指示 ----------
    function suggest(S) {
      var out = [], fs = foes(S, 40), nm = function (n) { return n.name; };
      var wantPower = Math.min(powerCap(S) * 0.7, 20 + mine(S).length * 6);
      var tgt = fs.filter(function (n) { return S.power * 0.5 * 1.3 > atkDef(S, n); })[0];
      if (S.power < wantPower && S.money > 30) out.push(V.power + 'を' + Math.min(15, Math.ceil(wantPower - S.power)) + V.powerU + '集める');
      if (tgt && S.power >= 12) out.push(nm(tgt) + V.attV);
      var ps = fs.slice().sort(function (a, b) { return a.loy - b.loy; })[0];
      if (ps && S.money > 40) out.push(nm(ps) + V.persV);
      var dv = pickMine(S, function (x, y) { return (x.dev - y.dev) || (y.pop - x.pop); });
      if (dv && dv.dev < 5 && S.money > 70) out.push(nm(dv) + 'の' + V.industry + 'を育てる');
      var strong = null; aliveFacs(S).forEach(function (f) { var F = S.fac[f.id]; if (F.ally <= 0 && foes(S).some(function (n) { return n.owner === f.id; }) && (!strong || F.power > S.fac[strong.id].power)) strong = f; });
      if (strong) out.push(strong.name + 'と' + V.ally + 'を結ぶ');
      var bd = pickMine(S, function (x, y) { return ((border(S, y) ? 1 : 0) - (border(S, x) ? 1 : 0)) || (x.def - y.def); });
      if (bd && bd.def < 3 && S.money > 60) out.push(nm(bd) + 'の守りを固める');
      if (S.talent < 3 && S.money > 120) out.push(V.talent + 'を雇う');
      if (S.support < 55) out.push(V.support + 'を集める');
      out.push(V.trade + 'をする', '節約する');
      return out.filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 6);
    }

    // ---------- 地図・画面 ----------
    function bounds(S) {
      var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      S.nodes.forEach(function (n) { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
      var mx = Math.max(0.5, (x1 - x0) * 0.08), my = Math.max(0.5, (y1 - y0) * 0.08);
      return [x0 - mx, y1 + my, x1 + mx, y0 - my];
    }
    function viewList(S) {
      var v = { all: { name: '全体', box: def.box || bounds(S) } }, m = mine(S);
      if (def.zoomViews) def.zoomViews.forEach(function (z) { v[z.id] = { name: z.name, box: z.box }; });
      if (m.length) {
        var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        m.forEach(function (n) { neighbors(S, n.id).concat([n.id]).forEach(function (k) { var o = nodeOf(S, k); if (o) { x0 = Math.min(x0, o.x); x1 = Math.max(x1, o.x); y0 = Math.min(y0, o.y); y1 = Math.max(y1, o.y); } }); });
        var w = Math.max(1.6, x1 - x0), h = Math.max(1.2, y1 - y0), mx = w * 0.18, my = h * 0.18;
        v.mine = { name: '自分のまわり', box: [x0 - mx, y1 + my, x1 + mx, y0 - my] };
      }
      return v;
    }
    function mapData(S) {
      var D = { geo: !!def.geo, land: def.land || null, blobs: [], edges: [], nodes: [], marks: [] };
      if (!def.land) S.nodes.forEach(function (n) { D.blobs.push({ x: n.x, y: n.y, r: (def.blobR || 0.55) + n.pop * 0.03 }); });
      if (def.blobs) def.blobs.forEach(function (b) { D.blobs.push(b); });
      S.edges.forEach(function (e) {
        var a = nodeOf(S, e[0]), b = nodeOf(S, e[1]); if (!a || !b) return;
        var ed = { a: [a.x, a.y], b: [b.x, b.y], color: '#8c8574', w: 1.2, dash: 0 };
        if (a.owner === 'me' && b.owner === 'me') { ed.color = facColor('me'); ed.w = 3; }
        else if (a.owner && a.owner === b.owner) { ed.color = facColor(a.owner); ed.w = 2; }
        else if (a.owner && b.owner && a.owner !== b.owner) {
          var al = (a.owner === 'me' && S.fac[b.owner].ally > 0) || (b.owner === 'me' && S.fac[a.owner].ally > 0);
          ed.color = al ? '#c8962a' : '#b3261e'; ed.w = 2; ed.dash = al ? 0 : 1;
        }
        D.edges.push(ed);
      });
      S.nodes.forEach(function (n) {
        var lv = lvOf(n), own = n.owner;
        D.nodes.push({ id: n.id, x: n.x, y: n.y, r: 3 + n.pop * 1.5, fill: facColor(own), stroke: own === 'me' ? '#7a1f16' : '#fff', label: n.name, bold: own === 'me', important: own === 'me' || n.pop >= 4, sat: Math.max(0, lv - 1) });
        if (n.dev >= 3) D.marks.push({ x: n.x, y: n.y, ch: n.dev >= 5 ? def.icons.dev2 || def.icons.dev : def.icons.dev, dx: 12, dy: -12 });
        if (n.fort >= 1) D.marks.push({ x: n.x, y: n.y, ch: def.icons.fort, dx: -12, dy: -12 });
        if (n.coast && n.dev >= 4) D.marks.push({ x: n.x, y: n.y, ch: def.icons.port, dx: 12, dy: 12 });
        if (n.pop >= 5 && n.dev >= 3) D.marks.push({ x: n.x, y: n.y, ch: def.icons.town, dx: -12, dy: 12 });
      });
      S.marks.forEach(function (m) { var n = nodeOf(S, m.id); if (n) D.marks.push({ x: n.x, y: n.y, ch: m.ch, dx: 0, dy: -16, big: 1 }); });
      return D;
    }
    function nodeInfo(S, id) {
      var n = nodeOf(S, id); if (!n) return null;
      var own = facName(S, n.owner), t = '持ち主：' + own + (n.owner && n.owner !== 'me' && S.fac[n.owner].ally > 0 ? '（' + V.ally + '中）' : '') + ' ／ 規模' + n.pop + ' ／ ' + V.industry + n.dev + ' ／ 守り' + n.def + (n.fort ? ' ／ ' + V.fort + n.fort : '') + ' ／ 人の気持ち ' + (n.loy < 30 ? '不満' : n.loy < 60 ? 'ふつう' : '満足');
      var nb = neighbors(S, id).map(function (k) { var o = nodeOf(S, k); return o ? o.name : ''; }).join('・');
      return { title: n.name, text: t + ' ／ となり：' + nb, insert: n.name };
    }
    function hud(S) {
      var m = mine(S).length, devAvg = m ? mine(S).reduce(function (s, n) { return s + n.dev; }, 0) / m : 0, al = aliveFacs(S).filter(function (f) { return S.fac[f.id].ally > 0; }).map(function (f) { return f.name; });
      var left = def.kind === 'survive' ? 'のこり' + Math.max(0, maxT(S) - S.turn) + '期' : (S.turn >= maxT(S) ? '延長中' : 'あと' + (maxT(S) - S.turn) + '期');
      return [
        { k: V.money, v: fmt(S.money) + V.moneyU, neg: S.money < 0 },
        { k: V.power, v: Math.round(S.power) + V.powerU + '（上限' + powerCap(S) + '）' },
        { k: V.support, v: Math.round(S.support), bar: S.support, neg: S.support < 20 },
        { k: V.talent, v: S.talent + '人' },
        { k: '自分の' + V.node, v: m + ' / ' + S.nodes.length, bar: 100 * m / S.nodes.length },
        { k: V.industry + 'の平均', v: devAvg.toFixed(1) },
        { k: V.ally, v: al.length ? al.join('・') : 'なし' },
        { k: '時のながれ', v: left }
      ];
    }
    function menuList(S) {
      return { title: '自分の' + V.node + 'のリスト', lines: mine(S).map(function (n) { return n.name + '：規模' + n.pop + ' ' + V.industry + n.dev + ' 守り' + n.def + (n.fort ? ' ' + V.fort + n.fort : '') + ' 気持ち' + Math.round(n.loy); }) };
    }
    function reportRows(rep) { return rep.table; }

    var EXAMPLES = [
      [V.industry, '〇〇の' + V.industry + 'を育てる／農業を発展させる'],
      [V.power, V.power + 'を10' + V.powerU + '集める／訓練する'],
      ['守り', '〇〇の守りを固める／' + V.fort + 'をつくる'],
      [V.ally + '・' + V.trade, '〇〇と' + V.ally + 'を結ぶ／' + V.trade + 'をする'],
      ['手に入れる', '〇〇' + V.attV + '／〇〇' + V.persV],
      ['人', V.talent + 'を雇う／' + V.support + 'を集める'],
      ['そのほか', '節約する／様子を見る']
    ];
    return {
      id: def.id, title: def.title, short: def.short || def.title, intro: def.intro, kind: def.kind, def: def, custom: !!def.custom,
      starts: def.starts, nameLabel: def.nameLabel, defName: def.defName, geo: !!def.geo,
      newState: newState, parse: parse, execute: execute, advance: advance, slots: slots, describe: describe, suggest: suggest, examples: EXAMPLES,
      setup: setupSpec(), outcomeLabel: OUT, dateLabel: dateLabel, hud: hud, mapData: mapData, viewList: viewList, nodeInfo: nodeInfo, menuList: menuList, reportRows: reportRows,
      defaultView: function (S) { return 'mine'; },
      sea: def.sea || '#bcd5de', landColor: def.landColor || '#efe5c8', score: score, ending: ending,
      helpers: { mine: mine, nodeOf: nodeOf, foes: foes, aliveFacs: aliveFacs, facName: facName, powerCap: powerCap, totalIncome: totalIncome, defOf: defOf, neighbors: neighbors, score: score, V: V }
    };
  }

  // ---- 世界のデータの、いろいろなかたよりをチェックする（テスト用）----
  function check(def) {
    var errs = [], ids = {};
    def.nodes.forEach(function (n) { if (ids[n.id]) errs.push('id かぶり ' + n.id); ids[n.id] = 1; });
    def.edges.forEach(function (e) { if (!ids[e[0]] || !ids[e[1]]) errs.push('edge が変 ' + e.join('-')); });
    def.nodes.forEach(function (n) { if (n.owner && n.owner !== 'me' && !def.factions.some(function (f) { return f.id === n.owner; })) errs.push('owner が変 ' + n.id + ':' + n.owner); });
    def.starts.forEach(function (s) { s.mine.forEach(function (m) { if (!ids[m]) errs.push('start が変 ' + m); }); });
    // つながっているか
    var seen = {}, st = [def.nodes[0].id]; seen[st[0]] = 1;
    while (st.length) { var c = st.pop(); def.edges.forEach(function (e) { var o = e[0] === c ? e[1] : e[1] === c ? e[0] : null; if (o && !seen[o]) { seen[o] = 1; st.push(o); } }); }
    def.nodes.forEach(function (n) { if (!seen[n.id]) errs.push('つながっていない ' + n.id); });
    return errs;
  }
  return { build: build, check: check, WORDS: WORDS, ORDER: ORDER };
});
