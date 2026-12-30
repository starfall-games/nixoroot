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
  //  🎰 ガチャ（2026-12-29 12代目：道具 → 馬に変えた）
  //   ・出るのは「馬主モードの自分の馬」になる馬（データの馬から。名前・血統はセリ・牧場と同じ作り方＝母の名前の幼名）
  //   ・レア度は強さの順位で：SSR（1〜30位）・SR（31〜300位）・R（301〜1500位）・N（それより下）
  //   ・1日の上限なし・天井なし。かぶりなし：持っている馬・前にガチャで出た馬（jk.gHids）は出ない。
  //     そのレア度の馬がいなくなったら、その分は残りのレア度に分ける（画面の % も変わる）
  //   ・チケットは騎手モードで自分の馬に乗って1着のときだけ（2枚・G1 は3枚）。コイン・本物のお金では買えない
  //   ・当たった馬は「とっておきリスト」に残る。入厩料（当たったときの値段の9割）をはらえば、いつでも自分の馬に（ユーザーの決め：2026-12-29）
  //     → tools/stable-sim.js の「ガチャの馬」：自分で上手に乗っても、平均はマイナス（強い馬ほど チケットもたくさんもらえるので、ただにするとコインがふえ続ける）
  //   ・結果はセーブごとのたね jk.gSalt と、回した回数 jk.pulls で決まる（やり直しても同じ）
  // ===============================================================
  const GACHA = {
    RAR: [{ r: 'SSR', from: 0, to: 30, p: 1.5 }, { r: 'SR', from: 30, to: 300, p: 8.5 }, { r: 'R', from: 300, to: 1500, p: 30 }, { r: 'N', from: 1500, to: 1e9, p: 60 }],
    FEE: 0.9,
    ticketsFor: (pos, grade) => pos === 1 ? (grade === 'G1' ? 3 : 2) : 0,
    rarOf(rank) { for (const x of GACHA.RAR) if (rank < x.to) return x.r; return 'N'; },
    fee: rank => r100(O.price(rank) * GACHA.FEE),
    // セーブの形を今の版に（11代目の道具・天井・1日の回数は使わない。チケットはそのまま）
    init(jk) { Object.assign(jk, Object.assign({ tickets: 0, pulls: 0, gLog: [], gHids: [], gSalt: 0, gKeep: [] }, jk));
      if (!jk.gSalt) jk.gSalt = (hs(jk.name || '', jk.rides || 0, jk.pulls || 0, Date.now()) % 999983) + 1;
      jk.gLog = (jk.gLog || []).filter(g => g && g.hid);   // 前の版の道具の記録は消す（中身の表が変わったため）
      if (!Array.isArray(jk.gHids)) jk.gHids = [];
      if (!Array.isArray(jk.gKeep)) jk.gKeep = [];
      if (jk.gPend) { jk.gKeep.push(jk.gPend); jk.gPend = null; }   // 12代目のとちゅうの版の「保留」→ とっておきリストへ
      return jk; },
    // 出ない馬（持っている馬＋前に出た馬＝とっておきリストの馬もふくむ）
    exclude(jk, own) { const ex = new Set(jk.gHids || []); for (const o of ((own && own.horses) || []).concat((own && own.stock) || [])) ex.add(o.hid); /* 13代目：引退馬・子馬（stock）も「持っている馬」 */ for (const k of jk.gKeep || []) ex.add(k.hid); return ex; },
    // いまの %（レア度ごと・のこりの頭数）
    rates(data, ex) {
      KB.unpack(data); const N = data.ranked.length;
      const L = GACHA.RAR.map(x => { const ids = []; for (let k = x.from; k < Math.min(x.to, N); k++) if (!ex.has(data.ranked[k].id)) ids.push(k); return { ...x, ids, left: ids.length }; });
      const tot = L.reduce((a, x) => a + (x.left ? x.p : 0), 0);
      L.forEach(x => { x.pct = x.left && tot ? 100 * x.p / tot : 0; });
      return L;
    },
    roll(data, jk, ex) {
      const L = GACHA.rates(data, ex).filter(x => x.left), R = rng(hs('gacha2', jk.gSalt, jk.pulls));
      if (!L.length) return null;
      let u = R() * 100, x = L[L.length - 1]; for (const y of L) { if (u < y.pct) { x = y; break; } u -= y.pct; }
      const rank = x.ids[Math.floor(R() * x.ids.length)];
      return { rank, hid: data.ranked[rank].id, r: x.r };
    },
    // 1回まわす：チケット1枚 → 当たった馬は「とっておきリスト」jk.gKeep に入る（セーブに残る）。入厩料は当たったときに決めたまま（あとで高くならない）
    pull(data, jk, own) {
      GACHA.init(jk);
      if (jk.tickets <= 0) return null;
      const x = GACHA.roll(data, jk, GACHA.exclude(jk, own)); if (!x) return null;
      jk.pulls++; jk.tickets--; jk.gHids.push(x.hid);
      const K = { hid: x.hid, rank: x.rank, r: x.r, fee: GACHA.fee(x.rank), n: jk.pulls };
      jk.gKeep.unshift(K); jk.gLog.unshift({ n: K.n, hid: K.hid, r: K.r }); jk.gLog = jk.gLog.slice(0, 20);
      return K;
    },
    // 入厩（とっておきリストの馬に、入厩料をはらって自分の馬に）。index.html がお金と頭数を調べてから呼ぶ。いつでもOK
    accept(data, jk, own, no, hid) {
      GACHA.init(jk); const k = jk.gKeep.findIndex(x => x.hid === hid); if (k < 0) return null;
      const P = jk.gKeep[k], o = ST.newHorse(data, P.hid, P.rank, P.fee, no, { gacha: P.r });
      own.horses.push(o); jk.gKeep.splice(k, 1);
      return o;
    },
    gearOf: () => ({}),   // 前の版の呼び出しのため（装備はもうない）
  };
  ST.GACHA = GACHA;

  // ===============================================================
  //  🌾 13代目：引退・生産（配合して子馬）・せん馬
  //   ・現役は7頭まで（KB.OWN.MAX_HORSES）。引退した馬・生まれた子馬は own.stock（何頭でも）
  //   ・引退の道：牡馬＝種牡馬（成績がよい馬だけ）・牝馬＝繁殖牝馬・みんな＝乗馬／功労馬（成績がよい馬）
  //   ・生産：繁殖牝馬 × 種牡馬（自分の種牡馬 か 外の種牡馬）→ 子馬。強さは両親の強さ＋血統（両親の父）＋ゆらぎ。平均へ少しもどる
  //   ・お金：配合の費用（育成費）は「生まれる子の値段の期待値」くらい（買うのと同じくらい）。外の種牡馬は種付け料も
  //     → 種牡馬・繁殖牝馬は毎週お金をくれない（週をとばすだけでもうかる穴をふさぐ）。tools/stable-sim.js で平均マイナスを確かめる
  //   ・同じセーブ（own.salt）・同じ両親・同じ週なら、同じ子馬（やり直しても同じ）
  // ===============================================================
  const BR = {
    DEBUT_W: 24,                 // 配合してから デビューできるまでの週（生まれて、育って、2歳になるまでを ちぢめた）
    COST_K: 0.95,                // 育成費＝子の値段の期待値 × 0.95
    OUT_K: 0.06,                 // 外の種牡馬の種付け料＝その馬の値段 × 0.06
    OWN_STUD: 300,               // 自分の種牡馬の種付けの手間
    GELD_COST: 500,              // せん馬にする費用
    REG: 0.6, SIG: 5.5,          // 子の強さ：平均 + 0.6×(両親の平均 − 平均) ＋ 血統 ＋ ゆらぎ（標準偏差 5.5）
    ROLE: { stud: '種牡馬', mare: '繁殖牝馬', pony: '乗馬', kourou: '功労馬', young: '子馬' },
    stats(data) { KB.unpack(data); if (data._brs) return data._brs; const rk = data.ranked, m = {}; const ks = ['spd', 'sta', 'kick', 'early', 'power', 'temper', 'guts'];
      ks.forEach(k => m[k] = rk.reduce((a, h) => a + h.ab[k], 0) / rk.length);
      return (data._brs = { rt: rk.reduce((a, h) => a + h.power0, 0) / rk.length, ab: m, max: rk[0].power0, ks }); },
    // 引退したあとの道（年齢と成績で決まる）。o＝自分の馬（現役か、引退の道をえらぶ前）
    roles(data, o, no) {
      const h = O.base(data, o), sex = h && h.sex, age = O.age(o, no), out = [];
      const good = (o.wins || 0) >= 3 || (o.top || o.cls || 0) >= 3, star = (o.wins || 0) >= 5 || (o.top || 0) >= 4;
      if (sex === '牡' && !o.geld) out.push({ r: 'stud', ok: good && age <= 12, why: good ? (age > 12 ? '年をとりすぎ' : '') : '3勝以上か、オープンまで上がった馬だけ' });
      if (sex === '牝') out.push({ r: 'mare', ok: age <= 12, why: age > 12 ? '年をとりすぎ' : '' });
      out.push({ r: 'kourou', ok: star, why: star ? '' : '5勝以上か、G3 まで上がった馬だけ' });
      out.push({ r: 'pony', ok: true, why: '' });
      return out;
    },
    // せん馬にできるか：気性が荒い（やや荒い・荒い）牡馬だけ。登録・出走中はだめ（index.html で見る）
    canGeld(data, o) { const h = O.base(data, o); return !!h && h.sex === '牡' && !o.geld && !o.foal_unborn && KB.temperLv(h).lv >= 3; },
    // 自分の馬のもとの強さ（調教の上がりは子にうつらない）
    rtOf(data, o) { const h = O.base(data, o); return h ? KB.rating(h) : 60; },
    // 外の種牡馬（5週ごとに入れかわる）：データの牡馬から強い順に 6頭（上位 1500 の中から）
    outStuds(data, P) {
      KB.unpack(data); const rk = data.ranked, R = rng(hs(P, 'stud')), out = [], seen = new Set();
      const band = [[0, 60], [60, 300], [60, 300], [300, 1500], [300, 1500], [300, 1500]];
      for (const [a, b] of band) for (let t = 0; t < 40; t++) { const k = a + Math.floor(R() * (b - a)), h = rk[k]; if (h.sex === '牡' && !seen.has(h.id)) { seen.add(h.id); out.push({ id: h.id, rank: k, name: h.name, sireName: h.sireName, fee: r100(O.price(k) * BR.OUT_K) }); break; } }
      return out;
    },
    // 両親（ふつうの馬の形 h）から子馬を作る。R＝乱数
    _foal(data, S, D, R, ser) {
      const st = BR.stats(data), by = n => n && (data._byName || (data._byName = new Map(data.horses.map(h => [h.name, h])))).get(n);
      const gs = by(S.sireName), gd = by(D.sireName || D.damsireName);   // 血統：父の父・母の父
      const blood = 0.08 * ((gs ? KB.rating(gs) : st.rt) - st.rt) + 0.06 * ((gd ? KB.rating(gd) : st.rt) - st.rt);
      const mid = (KB.rating(S) + KB.rating(D)) / 2, z = R.n();
      const rt = clamp(st.rt + BR.REG * (mid - st.rt) + blood + z * BR.SIG, 50, st.max);
      const ab = {}; for (const k of st.ks) { const pm = (S.ab[k] + D.ab[k]) / 2; ab[k] = Math.round(clamp(st.ab[k] + BR.REG * (pm - st.ab[k]) + (k === 'temper' ? 0 : z * 3.5) + R.n() * 5, 25, 105)); }
      const sex = R() < 0.5 ? '牡' : '牝';
      const sty = ['逃げ', '先行', '差し', '追込'], pS = R() < 0.5 ? S.style : D.style, si = sty.indexOf(pS), sr = R();
      const style = sty[clamp(si + (sr < 0.15 ? -1 : sr > 0.85 ? 1 : 0), 0, 3)] || '先行';
      const dc = Math.round(((S.dist.c + D.dist.c) / 2 + R.n() * 200) / 100) * 100, dw = Math.round((S.dist.w + D.dist.w) / 2);
      const dirtP = ((S.dirt > S.turf ? 1 : 0) + (D.dirt > D.turf ? 1 : 0)) / 2, dirt = R() < 0.1 + dirtP * 0.8;
      return { id: 'f_' + ser, name: null, sex, birth: null, sireName: S.name, damName: D.name, damsireName: D.sireName || null,
        ab, dist: { c: clamp(dc, 1000, 3600), w: clamp(dw, 300, 900) }, distSrc: '血統', style, turf: dirt ? 0.95 : 1, dirt: dirt ? 1 : 0.94, styleSrc: 0, apt: null,
        g1: [], sl: 0, color: R() < 0.5 ? (S.color || null) : (D.color || null), est: true, rt: +rt.toFixed(1), power0: +rt.toFixed(1) };
    },
    // 生まれる子の値段の期待値（ゆらぎを 200回ためして値段を平均。値段は上の方で急に上がるので、平均の強さの値段では安すぎる）
    expPrice(data, S, D) {
      const R = rng(hs('exp', S.name, D.name)); let sum = 0; const n = 200;
      for (let k = 0; k < n; k++) { const f = BR._foal(data, S, D, R, 'x'); sum += O.price(O.rankOf(data, f.rt)); }
      return sum / n;
    },
    // 配合の費用：育成費（子の値段の期待値×0.95）＋種付け料（外の種牡馬だけ・自分の種牡馬は手間代だけ）
    cost(data, S, D, outFee) { const raise = r100(BR.expPrice(data, S, D) * BR.COST_K); return { raise, stud: outFee != null ? outFee : BR.OWN_STUD, total: raise + (outFee != null ? outFee : BR.OWN_STUD) }; },
    // 配合する：mare＝自分の繁殖牝馬（stock の o）・sire＝自分の種牡馬の o か、外の種牡馬 {id} 。子馬 o を返す（stock に入れるのは index.html）
    breed(data, own, mare, sire, no, paid) {
      if (!own.salt) own.salt = (hs(no, Date.now(), (own.stock || []).length) % 999983) + 1;
      const D = O.horse(data, mare), S = sire.hid ? O.horse(data, sire) : data.horses.find(h => h.id === sire.id);
      // 調教の上がり・おとろえは子にうつさない：もとの強さで
      const Db = { ...O.base(data, mare), name: O.name(data, mare) }, Sb = sire.hid ? { ...O.base(data, sire), name: O.name(data, sire) } : S;
      const ser = hs(own.salt, mare.hid, Sb.id, no).toString(36), R = rng(hs(own.salt, mare.hid, Sb.id, no, 'foal'));
      const f = BR._foal(data, Sb, Db, R, ser), rank = O.rankOf(data, f.rt);
      const due = no + BR.DEBUT_W;
      const o = ST.newHorse(data, f.id, rank, paid, no, { foal: f, year: O.year(due) - 2, due, role: 'young', bred: 1 });
      mare.lastBreedY = O.year(no); mare.kids = (mare.kids || 0) + 1; if (sire.hid) sire.kids = (sire.kids || 0) + 1;
      return o;
    },
    canBreed(o, no) { return o.role === 'mare' && o.lastBreedY !== O.year(no); },   // 繁殖牝馬は1年に1回
  };
  ST.BR = BR;

  if (typeof module !== 'undefined') module.exports = ST; else root.ST = ST;
})(this);
