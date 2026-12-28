// ===============================================================
//  2026-12-28 10代目：馬主モードの作り直し ＋ 騎手モード の計算（画面と関係なし。node でもテストできる）
//   ・騎手をえらぶ（依頼料・ことわられる・主戦と相性）
//   ・セリ（入札。CPU の買い手と競る）
//   ・牧場（庭先取引。牧場の大きさ・環境・財力・仲のよさで出る馬が変わる）。牧場の名前はぜんぶ架空
//   ・騎手モード（依頼を受けて乗る・うでと評判）
//  お金はぜんぶゲームの中のコイン。同じ seed なら毎回同じ答え（何回やり直しても同じ）
// ===============================================================
(function (root) {
  'use strict';
  const KB = typeof module !== 'undefined' ? require('./engine.js') : root.KB;
  const O = KB.OWN, rng = KB.rng;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const r100 = v => Math.round(v / 100) * 100;
  // 文字や数から毎回同じ数（たね）を作る
  const hs = (...a) => { let x = 2166136261; for (const v of a) { for (const c of String(v)) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0; x = Math.imul(x ^ 124, 16777619) >>> 0; } x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995) >>> 0; return (x ^ (x >>> 15)) >>> 0; };
  const ST = { hs };

  // ---------------------------------------------------------------
  //  騎手をえらぶ
  // ---------------------------------------------------------------
  ST.JOCK_CUT = 0.1;                      // 騎手の取り分：賞金の 10%
  ST.BOND_RIDE = 8; ST.BOND_WIN = 15;     // 主戦の相性：いっしょに乗ると +8・勝つと +15（100 まで）
  ST.jlist = data => data._jsorted || (data._jsorted = data.jockeys.slice().sort((a, b) => b.skill - a.skill));
  ST.jById = (data, id) => data.jockeys.find(j => j.id === id) || null;
  // 相性の分だけ うでが上がる（相性 100 で +4）。99 まで
  ST.effSkill = (j, bond) => Math.min(99, j.skill + (bond || 0) * 0.04);
  // 依頼料：うまい騎手ほど高い・上のクラスほど高い。主戦は 2割引き
  ST.jockFee = (j, L, isMain) => Math.round((40 + 360 * Math.pow(KB.jq(j.skill / 100), 2)) * Math.sqrt(O.LADDER_MULT[L]) * (isMain ? 0.8 : 1) / 10) * 10;
  // ことわられるか：うまい騎手ほど・下のクラスほど ことわりやすい。主戦で相性がよいと ことわらない。毎回同じ答え（週と馬と騎手で決まる）
  ST.refuseP = (j, L, isMain, bond) => clamp(Math.pow(KB.jq(j.skill / 100), 1.5) * (0.65 - 0.07 * L) - (isMain ? 0.3 + (bond || 0) * 0.004 : 0), 0, 0.85);
  ST.accepts = (j, L, o, no) => rng(hs(no, o.hid, j.id, 'ok'))() >= ST.refuseP(j, L, o.main === j.id, o.bond);
  // 今週たのめる騎手（主戦＋トップ2・実力派2・おてごろ2）
  ST.jockOffers = (data, no, o) => {
    const js = ST.jlist(data), R = rng(hs(no, o.hid, 'jo')), used = new Set(), out = [];
    const add = (j, grp) => { if (!j || used.has(j.id)) return; used.add(j.id); const main = o.main === j.id, L = o.cls;
      out.push({ id: j.id, name: j.name, skill: j.skill, eff: ST.effSkill(j, main ? o.bond : 0), grp, main, fee: ST.jockFee(j, L, main), ok: ST.accepts(j, L, o, no), refuse: ST.refuseP(j, L, main, o.bond) }); };
    if (o.main) add(ST.jById(data, o.main), '主戦');
    const pick = (a, b, k, grp) => { for (let n = 0, t = 0; n < k && t < 40; t++) { const j = js[Math.min(js.length - 1, a + Math.floor(R() * (b - a)))]; if (!used.has(j.id)) { add(j, grp); n++; } } };
    pick(0, 10, 2, 'トップ'); pick(15, 50, 2, '実力派'); pick(Math.max(0, js.length - 35), js.length, 2, 'おてごろ');
    return out;
  };
  // レースのあと：主戦の相性
  ST.afterRide = (o, jid, pos) => { o.lastJ = jid; o.rides = (o.rides || 0) + 1; if (o.main && o.main === jid) o.bond = Math.min(100, (o.bond || 0) + ST.BOND_RIDE + (pos === 1 ? ST.BOND_WIN : 0)); };
  ST.setMain = (o, jid) => { if (o.main !== jid) { o.main = jid; o.bond = 0; } };

  // ---------------------------------------------------------------
  //  馬の見た目の評価（A〜E）：父・母・母の父・馬体・歩様・気性。本当の強さ＋ゆらぎ（sig が大きいほど当てにならない）
  //  強さの順位と「はじめのクラス」は買う前に見せない
  // ---------------------------------------------------------------
  ST.GR = ['E', 'D', 'C', 'B', 'A'];
  ST.grade = v => ST.GR[clamp(Math.floor(v * 5), 0, 4)];
  ST.qual = rank => Math.pow(clamp(1 - rank / 1800, 0, 1), 0.7);
  ST.damOf = (data, hid) => { const nm = O.dam(data, hid); return (data.mares || []).find(m => m.name === nm) || { name: nm }; };
  ST.look = (data, hid, rank, sig, key) => {
    KB.unpack(data); const h = data.horses.find(x => x.id === hid), q = ST.qual(rank), R = rng(hs(key, 'lk')), ab = h.ab;
    const n = k => R.n() * sig * k, a2 = (x, y) => clamp((x + y) / 2 - 60, 0, 40) / 40;
    const v = {
      sire: q * 0.8 + 0.1 + n(1), dam: q * 0.7 + 0.12 + n(1.3), damsire: q * 0.6 + 0.16 + n(1.3),
      body: q * 0.62 + a2(ab.spd, ab.power) * 0.35 + n(1), gait: q * 0.62 + a2(ab.kick, ab.sta) * 0.35 + n(1),
      mind: clamp((ab.temper - 40) / 50, 0, 1) * 0.8 + 0.1 + n(1),
    };
    const g = {}; for (const k in v) g[k] = ST.grade(v[k]);
    const dm = ST.damOf(data, hid);
    return { g, sire: h.sireName || '?', dam: dm.name, damsire: dm.sireName || '?', sex: h.sex, style: h.style, distC: h.dist.c, dirt: h.dirt > h.turf };
  };
  ST.lookScore = lk => ['sire', 'dam', 'damsire', 'body', 'gait'].reduce((a, k) => a + 4 - ST.GR.length + 1 + ST.GR.indexOf(lk.g[k]), 0) / 5;   // 0（ぜんぶE）〜4（ぜんぶA）

  // ---------------------------------------------------------------
  //  牧場（ぜんぶ架空の名前。地名は地方の名前だけ）
  //  size＝大きさ・env＝環境・money＝財力（1〜5）。trip＝行くのにかかるコイン
  // ---------------------------------------------------------------
  ST.FARMS = [
    { id: 'hoshimaki', name: 'ほしまき牧場', area: '日高', size: 2, env: 3, money: 2, trip: 400, txt: '家族でやっている小さな牧場。ていねいに育てる' },
    { id: 'komorebi', name: 'こもれびファーム', area: '浦河', size: 3, env: 4, money: 3, trip: 500, txt: '林にかこまれた、静かな放牧地' },
    { id: 'kazenooka', name: 'かぜのおか牧場', area: '新冠', size: 4, env: 4, money: 4, trip: 600, txt: '丘の上の広い牧場。坂で足腰をきたえる' },
    { id: 'yukiusagi', name: 'ゆきうさぎファーム', area: '十勝', size: 1, env: 2, money: 1, trip: 800, txt: 'とても小さな牧場。たまに大物が出るかも' },
    { id: 'mizunara', name: 'みずならステーブル', area: '安平', size: 5, env: 5, money: 5, trip: 700, txt: '大きくて設備がそろった牧場。いい馬が多いが高い' },
    { id: 'akanegumo', name: 'あかねぐもファーム', area: '青森', size: 2, env: 2, money: 2, trip: 1000, txt: '本州の北の牧場。のんびり育つ' },
    { id: 'shirotsume', name: 'しろつめ牧場', area: '宮崎', size: 3, env: 3, money: 2, trip: 1200, txt: '南の牧場。あたたかくて冬もよく運動できる' },
    { id: 'hanamori', name: 'はなもりファーム', area: 'えりも', size: 2, env: 4, money: 3, trip: 900, txt: '海の近く。風が強く、気の強い馬が育つ' },
  ];
  ST.farmQ = f => (f.size + f.env + f.money) / 15;                     // 0.2〜1
  ST.disc = fr => 0.15 * Math.min(1, (fr || 0) / 100);                 // 仲よし 100 で 15% 引き
  ST.farmSig = fr => 0.16 - 0.1 * Math.min(1, (fr || 0) / 100);        // 仲がいいほど、本当のことを教えてくれる（ゆらぎが小さい）
  ST.FR_BUY = 20; ST.FR_VISIT = 5; ST.FR_WIN = 10;
  ST.period = no => Math.floor(no / 5);                                // セリと牧場の馬は 5週ごとに入れかわる

  // その回（5週）のセリと牧場の馬。セリ・牧場どうしで同じ馬は出ない
  const BOARD = new Map();
  ST.board = (data, P) => {
    KB.unpack(data); const key = P + ':' + data.ranked.length; if (BOARD.has(key)) return BOARD.get(key);
    const rk = data.ranked, N = rk.length, seen = new Set(), R = rng(P * 7717 + 3);
    const take = (rank, R2) => { for (let t = 0; t < 40; t++) { const r = clamp(rank + (t ? Math.floor((R2() - 0.5) * 60 * t) : 0), 0, N - 1); if (!seen.has(rk[r].id)) { seen.add(rk[r].id); return r; } } return null; };
    const auc = [];
    [[0, 300], [300, 1500], [300, 1500], [1500, N], [1500, N], [1500, N]].forEach(([a, b], k) => {
      const rank = take(a + Math.floor(R() * (Math.min(b, N) - a)), R); if (rank == null) return;
      const base = O.price(rank), reserve = r100(base * (0.55 + R() * 0.2)), nb = 2 + Math.floor(R() * 4);
      const caps = []; for (let c = 0; c < nb; c++) caps.push(r100(base * clamp(Math.exp(R.n() * 0.2), 0.78, 1.6)));
      auc.push({ key: `a${P}-${k}`, hid: rk[rank].id, rank, reserve, inc: Math.max(200, r100(reserve * 0.08)), caps });
    });
    const farms = {};
    for (const f of ST.FARMS) {
      const fR = rng(hs(P, f.id)), Q = ST.farmQ(f), a = 0.8 + 3.5 * Q, cnt = 2 + (f.size >= 4 ? 1 : 0), lots = [];
      const one = (ex, sp) => { const rank = take(Math.floor(N * Math.pow(fR(), a + ex)), fR); if (rank == null) return;
        lots.push({ key: `f${P}-${f.id}-${lots.length}`, hid: rk[rank].id, rank, base: r100(O.price(rank) * clamp(Math.exp(fR.n() * 0.15), 0.75, 1.35)), sp: !!sp, need: sp ? 60 : 0 }); };
      for (let c = 0; c < cnt; c++) one(0);
      one(1.5, true);                                                  // とっておきの馬（仲よし 60 から見せてくれる）
      const reg = lots.filter(l => !l.sp).sort((x, y) => x.rank - y.rank); if (reg.length > 1) reg[0].need = 30;   // いちばんいい馬は 仲よし 30 から売ってくれる
      farms[f.id] = lots;
    }
    const B = { auc, farms }; BOARD.set(key, B); if (BOARD.size > 8) BOARD.delete(BOARD.keys().next().value); return B;
  };
  ST.farmPrice = (lot, fr) => r100(lot.base * (1 - ST.disc(fr)));

  // ---------------------------------------------------------------
  //  セリ（入札）：はじめは最低価格。「＋」で上げると、上限が足りない CPU はおりる。だれも上げなかったら落札
  //  CPU の上限は seed で決まる（やり直しても同じ）。状態はセーブする（画面を閉じても同じ所から）
  // ---------------------------------------------------------------
  ST.BUYERS = ['買い手A', '買い手B', '買い手C', '買い手D', '買い手E'];
  ST.aucStart = lot => { const A = { key: lot.key, cur: lot.reserve, lead: null, n: 0, log: [`最低価格 ${lot.reserve.toLocaleString()} からスタート`], won: false, lost: false };
    const el = lot.caps.map((c, i) => c >= lot.reserve ? i : -1).filter(i => i >= 0);
    if (el.length) { A.lead = el[Math.floor(rng(hs(lot.key, 'st'))() * el.length)]; A.log.push(`${ST.BUYERS[A.lead]}：${A.cur.toLocaleString()}`); }
    return A; };
  // プレイヤーが入札（mult＝何段上げるか）。CPU が上げかえすか、だれもいなければ落札
  ST.aucBid = (lot, A, mult) => {
    if (A.won || A.lost || A.lead === 'me') return A;
    const bid = A.lead == null && A.n === 0 && A.cur === lot.reserve ? lot.reserve : A.cur + lot.inc * (mult || 1);
    A.cur = bid; A.lead = 'me'; A.n++; A.log.push(`あなた：${bid.toLocaleString()}`);
    const el = lot.caps.map((c, i) => c >= bid + lot.inc ? i : -1).filter(i => i >= 0);
    if (el.length) { const i = el[Math.floor(rng(hs(lot.key, A.n))() * el.length)]; A.cur = bid + lot.inc; A.lead = i; A.log.push(`${ST.BUYERS[i]}：${A.cur.toLocaleString()}`); }
    else A.won = true;
    const out = lot.caps.filter(c => c < A.cur + lot.inc).length; A.left = lot.caps.length - out;   // まだ上げられる CPU の数（画面には「のこり何人」だけ）
    return A;
  };
  ST.aucFold = A => { A.lost = true; A.log.push('あなた：おりた'); return A; };
  // テスト用：上限 limit まで上げつづける（勝ったら値段・負けたら null）
  ST.aucAuto = (lot, limit) => { const A = ST.aucStart(lot); for (let t = 0; t < 200; t++) { if (A.won) return A.cur; if (A.cur + lot.inc > limit) return null; ST.aucBid(lot, A, 1); } return null; };

  // 買った馬（セリ・牧場どちらでも）
  ST.newHorse = (data, hid, rank, price, no, extra) => Object.assign({ hid, price, buyNo: no, year: O.year(no) - 2, name: null, cls: O.startCls(rank), top: O.startCls(rank), gain: {}, fat: 0, runs: 0, wins: 0, earn: 0, hist: [], lastTrain: -1, main: null, bond: 0 }, extra || {});

  // ---------------------------------------------------------------
  //  ⑤ 騎手モード：自分が騎手。毎週3つの依頼。評判が上がると、いい馬・上のクラスの依頼が来る
  // ---------------------------------------------------------------
  const JK = {
    seed: w => 3000000 + w,                                          // 馬券（1〜）・馬主（2000000〜）とかさならない
    maxCls: rep => clamp(Math.floor(rep / 12), 0, 6),
    fee: L => Math.round(50 * Math.sqrt(O.LADDER_MULT[L]) / 10) * 10,   // 騎乗料
    CUT: 0.05,                                                          // 賞金の 5%
    me: jk => ({ id: 'me', name: jk.name || 'あなた', skill: jk.skill }),
    // 依頼 v（0〜2）：レースと乗る馬。何回ひらいても同じ
    offer(data, jk, w, v) {
      const top = JK.maxCls(jk.rep), L = clamp(top - (v === 0 ? 0 : v === 1 ? 1 : 2 + Math.floor(rng(hs(w, 'c'))() * 2)), 0, 6);
      const c = KB.makeCard(data, JK.seed(w), 16, { cls: O.LADDER[L], variant: v });
      const R = rng(hs(w, v, 'h')), byR = c.field.map((h, i) => i).sort((a, b) => KB.rating(c.field[b]) - KB.rating(c.field[a]));
      const slot = clamp(Math.round((1 - jk.rep / 100) * 10 + R() * 5 - (v === 0 ? 1 : 0)), 0, c.field.length - 1), i = byR[slot];
      const field = c.field.map((h, k) => k === i ? { ...h, own: true, jockey: JK.me(jk) } : h);
      return { v, L, race: c.race, field, i, exp: slot + 1, seed: JK.seed(w) * 1000 + 1 + v, fee: JK.fee(L) };
    },
    offers(data, jk, w) { return [0, 1, 2].map(v => JK.offer(data, jk, w, v)); },
    // 乗ったあと：うでと評判。うでは上がるほど上がりにくい（98 まで）。評判は「人気（強さの順）より上に来たか」で
    after(jk, pos, exp, L) {
      const room = clamp((98 - jk.skill) / 34, 0, 1);
      const dS = (0.12 + (pos <= 3 ? 0.22 : 0) + (pos === 1 ? 0.35 : 0)) * room * (1 + L * 0.08);
      const dR = (exp - pos) * 0.7 + (pos === 1 ? 5 : 0) + (pos <= 3 ? 2 : 0) - 0.6;   // 11代目：レースの運がふえたので、少し上がりやすく（−1.2→−0.6・勝ち 4→5・3着内 1.5→2）   // ふつうに乗ると少しずつ下がる・人気より上・勝つと上がる
      jk.skill = Math.min(98, +(jk.skill + dS).toFixed(2)); jk.rep = clamp(+(jk.rep + dR).toFixed(1), 0, 100);
      jk.rides++; if (pos === 1) jk.wins++; if (pos <= 3) jk.top3++;
      return { dS, dR };
    },
    pay: (L, pos) => JK.fee(L) + Math.round(O.prize(L, pos) * JK.CUT / 10) * 10,
  };
  ST.JK = JK;

  // ===============================================================
  //  🎰 騎手のガチャ（2026-12-28 11代目）
  //   ・チケットは、騎手モードで「自分の馬主モードの馬」に乗って1着になったときだけ もらえる（2枚・G1 は 3枚）。コインでは買えない。本物のお金・広告はなし
  //   ・1日 5回まで（日付で数える）・天井：SR が出ないまま 10回 → 次は SR が確定
  //   ・何が出るかは、これまで回した回数（jk.pulls）で決まる（時計を変えても、やり直しても同じ）
  //   ・中身はゲームの中で役に立つものだけ。強さは小さく（うで +1 くらいまで）。表の % は、下の GACHA.items の p をそのまま出す
  // ===============================================================
  const GACHA = {
    DAY_MAX: 5, PITY: 10,
    items: [
      { id: 'feed',  r: 'N',  p: 35, icon: '🌾', name: '飼い葉',            say: '馬主モードの馬の疲れ −30（いちばん疲れている馬に）' },
      { id: 'farm',  r: 'N',  p: 25, icon: '💌', name: '牧場の仲よし券',      say: '仲よしがいちばん高い牧場と、もっと仲よく（+10）' },
      { id: 'note',  r: 'R',  p: 15, icon: '📒', name: '騎乗の研究ノート',    say: '騎手のうで +0.3（98まで）' },
      { id: 'boot',  r: 'R',  p: 15, icon: '🥾', name: 'あぶみ「しずか」',    say: '装備：スタートのおくれ（出遅れ）が半分に' },
      { id: 'whip',  r: 'SR', p: 6,  icon: '🧤', name: 'ムチ「はやて」',      say: '装備：ムチが 7回 使える・使っても効きが落ちにくい' },
      { id: 'spurt', r: 'SR', p: 4,  icon: '⚡', name: '技「ロングスパート」', say: '装備：仕掛けたあとの伸び 少しアップ' },
    ],
    GEAR: ['boot', 'whip', 'spurt'],
    // 1着のときのチケット（自分の馬に乗ったときだけ）
    ticketsFor: (pos, grade) => pos === 1 ? (grade === 'G1' ? 3 : 2) : 0,
    // n 回目（0 から）の結果。pity＝SR なしで続いた回数
    roll(n, pity) {
      const R = rng(hs('gacha', n)), u = R() * 100;
      let list = GACHA.items; if (pity >= GACHA.PITY - 1) list = list.filter(x => x.r === 'SR');   // 天井
      const tot = list.reduce((a, x) => a + x.p, 0); let c = 0, w = u / 100 * tot;
      for (const x of list) { c += x.p; if (w < c) return x; } return list[list.length - 1];
    },
    init: jk => Object.assign(jk, Object.assign({ tickets: 0, pulls: 0, pity: 0, gDay: '', gToday: 0, gear: {}, gLog: [] }, jk)),
    left(jk, today) { GACHA.init(jk); return jk.gDay === today ? Math.max(0, GACHA.DAY_MAX - jk.gToday) : GACHA.DAY_MAX; },
    // 1回まわす。ゲームのセーブ（S）を直接書きかえる。apply＝馬主の馬や牧場に効くもの（index.html がわたす）
    pull(jk, today, apply) {
      GACHA.init(jk);
      if (jk.tickets <= 0 || GACHA.left(jk, today) <= 0) return null;
      if (jk.gDay !== today) { jk.gDay = today; jk.gToday = 0; }
      const it = GACHA.roll(jk.pulls, jk.pity);
      jk.pulls++; jk.gToday++; jk.tickets--; jk.pity = it.r === 'SR' ? 0 : jk.pity + 1;
      let note = '';
      if (GACHA.GEAR.includes(it.id)) { if (jk.gear[it.id]) { note = 'もう持っているので、かわりに 🌾 飼い葉 2こ'; if (apply) { apply('feed'); apply('feed'); } } else jk.gear[it.id] = 1; }
      else if (it.id === 'note') jk.skill = Math.min(98, +(jk.skill + 0.3).toFixed(2));
      else if (apply) note = apply(it.id) || '';
      jk.gLog.unshift({ n: jk.pulls, id: it.id, note }); jk.gLog = jk.gLog.slice(0, 20);
      return { it, note };
    },
    // レースにわたす装備の効き（engine.js の opts.ctl.gear）。出走したときに pending にしまう（とちゅうで変わらない）
    gearOf: jk => { const g = (jk && jk.gear) || {}; return { whip: g.whip ? 7 : 6, start: g.boot ? 0.5 : 1, spurt: g.spurt ? 0.004 : 0 }; },
  };
  ST.GACHA = GACHA;

  if (typeof module !== 'undefined') module.exports = ST; else root.ST = ST;
})(this);
