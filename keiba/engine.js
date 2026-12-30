// ===============================================================
//  レースの計算（シミュレーター）＋ オッズ ＋ 払い戻し
//  画面（3D）とは分けてある。ブラウザでも node でも同じ物が動く。
//  ・同じ seed（乱数のたね）なら、かならず同じ結果になる
//  ・計算は 0.1 秒きざみ。3D の画面は、そのあいだをなめらかにつないで見せる
// ===============================================================
(function (root) {
  'use strict';
  const DT = 0.1;                 // 計算の1コマ（秒）
  const BODY = 2.4;               // 1馬身（m）

  // ---- 乱数（seed から毎回同じ数が出る） ----
  function rng(seed) {
    let a = seed >>> 0;
    const f = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    f.n = () => { let u = 0, v = 0; while (!u) u = f(); v = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185 * v); };  // ふつう分布
    return f;
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  // 2026-12-24 7代目：文字（馬の id など）から、毎回同じ「ふつう分布っぽい数」（だいたい −1.7〜+1.7）を作る。馬のくせに使う
  function hashN(str, salt) { let x = 2166136261 ^ salt; str = String(str); for (let k = 0; k < str.length; k++) { x ^= str.charCodeAt(k); x = Math.imul(x, 16777619); }
    let s = 0; for (let k = 0; k < 3; k++) { x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995); x ^= x >>> 15; s += (x >>> 0) / 4294967296; } return (s - 1.5) * 2; }
  // 馬の強さ（2026-12-21 4代目）：データの rt（重賞の勝ちの数と格から）。ない馬は前と同じ（スピード・末脚・スタミナの平均）
  const rating = h => h.rt != null ? h.rt : (h.ab.spd + h.ab.kick + h.ab.sta) / 3;

  // ---- コース（だいたいの大きさ。楕円＝直線2本＋半円2つで近似） ----
  // C=1周の長さ, home=最後の直線, turn=右回り/左回り, hill=ゴール前の坂の強さ
  const COURSES = {
    '中山': { C: 1840, home: 310, turn: 'R', hill: 1.0 },
    '東京': { C: 2083, home: 525, turn: 'L', hill: 0.6 },
    '京都': { C: 1894, home: 404, turn: 'R', hill: 0.0 },
    '阪神': { C: 2089, home: 474, turn: 'R', hill: 1.0 },
    '中京': { C: 1705, home: 412, turn: 'L', hill: 0.8 },
    // 2026-12-19 足した（G2/G3 のため。1周と直線の長さはだいたいの数字）
    '新潟': { C: 2223, home: 659, turn: 'L', hill: 0.1 },
    '札幌': { C: 1641, home: 266, turn: 'R', hill: 0.0 },
    '函館': { C: 1627, home: 262, turn: 'R', hill: 0.3 },
    '福島': { C: 1600, home: 292, turn: 'R', hill: 0.3 },
    '小倉': { C: 1615, home: 293, turn: 'R', hill: 0.2 },
  };
  function track(course) {
    const c = COURSES[course] || COURSES['東京'];
    const L = c.home, R = (c.C - 2 * L) / (2 * Math.PI);
    // u＝ゴールから進行方向に測った内ラチ上の位置（0〜C）。
    // 0 → 1・2コーナー（半円）→ 向こう正面 → 3・4コーナー（半円）→ ホームの直線 → ゴール(C)
    return { ...c, name: course, L, R, segs: [['curve', Math.PI * R], ['straight', L], ['curve', Math.PI * R], ['straight', L]] };
  }
  // u がカーブの中か（カーブなら外を回るほど損）
  function onCurve(T, u) { u = ((u % T.C) + T.C) % T.C; const a = Math.PI * T.R; return u < a || (u >= a + T.L && u < 2 * a + T.L); }

  const STYLE_FRAC = { '逃げ': 0, '先行': 0.22, '差し': 0.58, '追込': 0.9 };
  const STYLE_SPURT = { '逃げ': 560, '先行': 600, '差し': 650, '追込': 700 };
  const STYLE_KICK = { '逃げ': 0, '先行': 0.006, '差し': 0.016, '追込': 0.022 };   // 後ろの馬は最後の伸びが少し上
  const TUNE = { cond: 0.021, top: 0.05, kick: 1.3, draft: 0.88, wind: 1.04, apt: 1, spreadMax: 30, catchUp: 0.045, bate: 0.93, squeeze: 0.55, cls: 0.07, minBirth: 1980, fracK: 1, kick2: 1.5, windNige: 0.96, nigeRush: 1.012, jock: 0.03, jsp: 1, jnoise: 1.6, jduel: 0.012, jmis: 0.5, jblock: 250, jpos: 1, scat: 1, scatF: 1, scatS: 0.5, scatD: 0.8, scatL: 0.6, laneCurve: 0.35, chaos: 0.7, chStr: 0.035, chK: 0.005, chK2: 0.075, chFade: 0.1, chSurge: 0.12, chYore: 0.07, chBox: 0.12, chRes: 0.02, fall: 0.0011, lateT: 0.05, misD: 2.5, misK: 1.0, pushLim: 0.18, dfFit: 0.97, dfLong: 0.15, dfShort: 0.02 };   // 14代目：pushLim＝手綱で前へ行ける所まで（いつもの位置から）・dfFit/dfLong/dfShort＝騎手モードの自分の馬のスタミナの減り（ctlDF）   // 12代目：fall＝落馬の起きやすさ（荒い馬ほど・1レースに0頭がふつう）・lateT＝荒い馬の出遅れをふやす・misD／misK＝騎手モードで脚質に合わない位置をとったときのスタミナの減り・いやがる強さ（0 で前と同じ）   // 11代目：chaos＝レースを予想しにくくする強さ（0 で前と同じ）。chK＝最後の伸びのばらつき・chFade＝急にばてる・chSurge＝急に伸びる・chYore＝直線でよれる・chBox＝前がふさがって出られない・chRes＝見えないスタミナの残り   // scatF＝位置のゆらぎ・scatS＝仕掛けのタイミング・scatD＝道中の上げ下げ・scatL＝内外   // scat＝同じ脚質でも馬ごとにバラバラに走る強さ（2026-12-24 7代目。0 にすると前と同じ）   // 2026-12-24 7代目：cls 0.04→0.055（バラバラに走るぶん運がふえたので、名馬の強さをもどす）   // jock＝騎手のうでが速さにきく強さ（2026-12-22 5代目）   // 2026-12-22 5代目：脚質の不公平を直す（tools/style-test.js）。fracK＝道中の位置の倍率（0.8 も試したが隊列が 7.7馬身に縮みすぎたので 1 のまま）・kick2＝差し/追込の最後の伸びを squeeze のあとにも足す（1.5）・windNige＝逃げ馬が先頭で受ける風（1.04→0.96：自分のペースで行ける）・nigeRush＝逃げ馬がハナをとりに行く速さ（1.022→1.012）   // 2026-12-21 4代目：cls＝強さ（重賞の実績）がレースの速さにきく強さ・minBirth＝レースに出られる生まれ年   // 2026-12-19 隊列：道中の長さの上限30m・おくれた馬がもどる力・バテたときの速さ 0.86→0.93・速さの差を0.55倍（その分 調子のぶれ cond 0.017→0.021）   // apt＝コース・馬場の適性の強さ（0 にすると前と同じ）
  // 9代目：騎手のうでの「上手さ」0〜1（64→0・98→1）
  const jq = sk => clamp((sk - 0.64) / 0.34, 0, 1);
  // 12代目：気性の荒さ 0（おとなしい・temper 70 以上）〜1（とても荒い・temper 30）。データの temper は大きいほどおとなしい
  const arai = h => clamp((70 - ((h.ab && h.ab.temper) || 60)) / 40, 0, 1);
  const TEMPER = [{ min: 70, name: 'おとなしい', c: '#2f9e4a' }, { min: 60, name: 'ややおとなしい', c: '#7cbf3a' }, { min: 50, name: 'ふつう', c: '#c9a400' }, { min: 40, name: 'やや荒い', c: '#f08a24' }, { min: -99, name: '荒い', c: '#e0322e' }];
  const temperLv = h => { const t = (h.ab && h.ab.temper) || 60; for (let k = 0; k < TEMPER.length; k++) if (t >= TEMPER[k].min) return { lv: k, ...TEMPER[k] }; return { lv: 4, ...TEMPER[4] }; };
  // 9代目：その馬にいちばん合う仕掛けの場所（残り m）。脚質・スタミナ・距離の合いかたから（spurt-sweep で見た山に合わせた目安）
  // 14代目：騎手モードで自分が乗る馬のスタミナの減り方の倍率（dz＝得意な距離から何こぶんずれているか。長いほうだけ重く）
  function ctlDF(h, D) { const dz = (D - h.dist.c) / h.dist.w; return TUNE.dfFit + TUNE.dfLong * clamp(dz - 0.3, 0, 2) - TUNE.dfShort * clamp(-dz - 0.3, 0, 1); }
  function spIdeal(h, D) { const a = h.ab, base = { '逃げ': 900, '先行': 760, '差し': 800, '追込': 860 }[h.style] || 780;
    return Math.min(D * 0.5, base + (a.sta - 75) * 3 - Math.max(0, (D - h.dist.c) / h.dist.w) * 60); }   // 10代目：短い距離では早すぎないように（1200m なら残り 600m まで）
  const GOING = { '良': 1, '稍重': 0.992, '重': 0.981, '不良': 0.968 };

  // 距離ごとの「ふつうの速さ」（m/秒）。2000m で 17.1
  function baseSpeed(dist, going, course) { const c = COURSES[course]; return (17.3 - (dist - 2000) * 0.00065) * (GOING[going] || 1) * (c && c.hill >= 1 ? 0.992 : 1); }

  // ---- 適性（推定）：-2〜+2。コースの形とかけあわせて、速さを少しだけ変える ----
  // 右回り/左回り・ゴール前の坂・最後の直線の長さ・重い馬場。全部合わせて ±2% くらい
  const APT_W = { turn: 0.0026, hill: 0.0021, st: 0.0021, heavy: 0.0025 };
  function courseFit(h, race, goingIdx) {
    const p = h.apt; if (!p || !TUNE.apt) return 1;
    const c = COURSES[race.course] || COURSES['東京'];
    const e = APT_W.turn * p.turnR * (c.turn === 'R' ? 1 : -1)
      + APT_W.hill * p.hill * (c.hill - 0.6) / 0.4
      + APT_W.st * p.longSt * (c.home - 420) / 105
      + APT_W.heavy * p.heavy * Math.max(0, goingIdx);
    return 1 + e * TUNE.apt;
  }
  // 画面と表で使う「このレースに合うか」の点（距離・芝ダ・コース・馬場をまとめて。1 がふつう）
  function aptScore(h, race) {
    const gi = Math.max(0, ['良', '稍重', '重', '不良'].indexOf(race.going));
    const dz = (race.dist - h.dist.c) / h.dist.w;
    const fs = race.surface === 'ダート' ? (h.dirt || 0.93) : (h.turf || 1);
    const sv = TUNE.apt; TUNE.apt = 1; const fc = courseFit(h, race, gi); TUNE.apt = sv;
    return (0.955 + 0.045 * Math.exp(-0.5 * dz * dz)) * fs * fc;
  }

  // ---------------------------------------------------------------
  // 1レースを走らせる
  // race: {course, dist, going}, field: [{ab, dist:{c,w}, style, turf, jockey:{skill}}]
  // opts: { seed, cond: [その日の調子 -1〜1]（なければ乱数）, record: true なら 3D 用に毎コマ記録 }
  // ---------------------------------------------------------------
  function runRace(race, field, opts) {
    opts = opts || {};
    const R = rng(opts.seed || 1);
    const T = track(race.course);
    const D = race.dist, n = field.length;
    const B = baseSpeed(D, race.going, race.course);
    const goingIdx = ['良', '稍重', '重', '不良'].indexOf(race.going);
    // ペース：逃げ馬が多いほど速い
    const nFront = field.filter(h => h.style === '逃げ').length + 0.35 * field.filter(h => h.style === '先行').length;
    const pace = B * (0.968 + 0.0055 * Math.min(nFront, 6) + R.n() * 0.004);
    const spread = Math.min(14 + D * 0.0075, TUNE.spreadMax);                // 先頭から最後方までの長さの目安（m）
    const kd = 1.0 * B / D;                        // スタミナの減り方（ふつうの速さで最後まで走ると、ちょうど使いきる）
    const H = field.map((h, i) => {
      const a = h.ab;
      const cond = opts.cond ? opts.cond[i] : clamp(R.n() * 0.45, -1, 1);     // その日の調子
      const dz = (D - h.dist.c) / h.dist.w;
      const fitD = 0.955 + 0.045 * Math.exp(-0.5 * dz * dz);                // 距離が合うか
      const fitS = race.surface === 'ダート' ? (h.dirt || 0.93) : (h.turf || 1);
      const fitG = 1 - goingIdx * 0.006 * (1 - a.power / 100);               // 重い馬場はパワー
      const fitC = courseFit(h, race, goingIdx);                             // 競馬場（回り・坂・直線）と馬場の適性
      const fat = 1 - Math.min(100, h.fat || 0) / 100 * 0.005;               // 疲れ（馬主モード）：100 で 0.5% おそい
      // 2026-12-21 4代目：強さ（rt＝重賞の実績から）。80 をふつうとして、20 ちがうと速さが TUNE.cls（2%）ちがう
      const fitR = 1 + TUNE.cls * (rating(h) - 80) / 20;
      const sk = (h.jockey && h.jockey.skill || 75) / 100;
      // 2026-12-22 5代目：騎手のうで（乗り方・追い方）。うで 80 をふつうとして、98 で +0.5%・64 で −0.5%（馬の強さ ±4% よりずっと小さい）
      const fitJ = 1 + TUNE.jock * (sk - 0.8);
      const fit = fitD * fitS * fitG * fitC * fat * fitR * fitJ * (1 + cond * TUNE.cond);
      const stamFit = D > h.dist.c ? 1 - Math.min(0.06, (D - h.dist.c) / h.dist.w * 0.02) : 1;
      // 出遅れ（気性とスタートのうまさで確率が変わる）
      const late = R() < 0.025 + (70 - a.temper) * 0.0007 + (0.85 - sk) * 0.04 ? 0.3 + R() * 0.9 : 0;
      // かかる（行きたがる）
      const kakaru = R() < 0.04 + (65 - a.temper) * 0.0022 ? { at: D * (0.2 + R() * 0.35), len: 200 + R() * 300 * (1.2 - sk) } : null;
      return {
        i, h, cond, fit, sk, late, kakaru,
        vTop: B * (1.027 + TUNE.top * ((0.45 * a.spd + 0.55 * a.kick) / 100 - 0.8) + STYLE_KICK[h.style] * TUNE.kick) * fit,
        vE: B * (1.0 + 0.04 * (a.sta / 100 - 0.75)) * Math.sqrt(fit) * stamFit,
        acc: 2.2 + a.early / 100 * 1.6,
        // 2026-12-24 7代目：道中の位置は脚質だけで決めない（同じ脚質でもバラバラ）。
        //   馬のくせ（id から・毎回同じ）＋ 先行力 ＋ 枠（内の枠は前に行きやすい）＋ その日のゆらぎ
        frac: clamp(STYLE_FRAC[h.style] * TUNE.fracK + TUNE.scatF * (hashN(h.id, 1) * 0.07 + R.n() * 0.075 + (72 - a.early) * 0.0025 + (i / Math.max(1, n - 1) - 0.5) * 0.06), 0, 1),
        // 2026-12-28 9代目：仕掛けのタイミングは「早すぎても遅すぎても損」な山がある（tools/spurt-sweep.js：差しなら残り 800m 前後がいちばん）。
        //   うまい騎手ほど、その馬に合った山のてっぺん（ideal）の近くで仕掛ける。下手な騎手は前のまま（少しおそい）＋ばらつきが大きい
        spurtAt: STYLE_SPURT[h.style] + (spIdeal(h, D) - STYLE_SPURT[h.style]) * TUNE.jsp * jq(sk) + (a.kick - 75) * 2 + R.n() * (1.05 - sk) * 140 * TUNE.jnoise + TUNE.scatS * (hashN(h.jockey && h.jockey.id || '', 2) * 30 + R.n() * 45),
        ...(h._spurt != null ? { spurtAt: h._spurt } : {}),
        // 道中で前に出たり下がったりする波（馬ごと・レースごとにちがう）
        drA: TUNE.scatD * (0.03 + R() * 0.06), drL: 700 + R() * 900, drP: R() * 6.283,
        // 道中に走る内外（外の枠の馬・外を回すくせのある馬は外め。カーブの外は損なので、ほとんどは 1〜3m）
        laneIn: 0.9 + TUNE.scatL * clamp((Math.max(0, hashN(h.id, 3)) * 0.7 + (i / Math.max(1, n - 1)) * 1.1 + R.n() * 0.5) * (1.45 - sk), 0, 2.6),   // うまい騎手ほどむだに外を回らない
        misjudge: 1 + R.n() * (1.0 - sk) * TUNE.jmis,        // 残りのスタミナの読みちがい（うまい騎手ほど小さい）
        guts: a.guts / 100,
        x: 0, u0: 0, lane: 1.0 + i * 1.05, wantLane: 1, v: 0, E: 1, t: 0, fin: 0, finT: 0, fin3f: 0, t600: 0,
        pass: [], passRank: [], pq: 0, blocked: 0, done: false,
      };
    });
    // 2026-12-19 隊列を本物に近づける：馬どうしの速さの差を、平均のまわりに少しちぢめる（順番の決まり方は同じで、差だけ小さく）
    if (TUNE.squeeze !== 1) { const mT = H.reduce((a, o) => a + o.vTop, 0) / n, mE = H.reduce((a, o) => a + o.vE, 0) / n;
      H.forEach(o => { o.vTop = mT + (o.vTop - mT) * TUNE.squeeze; o.vE = mE + (o.vE - mE) * TUNE.squeeze; }); }
    if (TUNE.kick2) H.forEach(o => { o.vTop *= 1 + STYLE_KICK[o.h.style] * TUNE.kick2; });
    // 2026-12-28 11代目：レースを見ていて「どの馬が来るか」がわかりやすすぎた → あとになってから出る運を足す。
    //   乱数は べつの流れ R2（前からの R の数の出方は変わらない）。ここで全部決めて、下のループの中では乱数を使わない（騎手モードの opts.ctl のため）
    //   ・kL＝最後の400m の伸びのばらつき（道中では見えない）・res＝見えないスタミナの残り（道中の手ごたえが見た目どおりとはかぎらない）
    //   ・fade＝急にばてる（残り 120〜450m のどこか）・surge＝急に伸びる（残り 150〜380m）・yore＝直線でよれる・box＝前がふさがって、しばらく外へ出られない
    if (TUNE.chaos > 0) {
      const R2 = rng(((opts.seed || 1) ^ 0x5bd1e995) >>> 0), cz = TUNE.chaos;
      H.forEach(o => { const a = o.h.ab;
        o.kS = TUNE.chStr * (rating(o.h) - 80) / 20;   // 強い馬は、最後にやっぱり強い（ゴール前の逆転は強い馬にも起きる）
        o.kL = R2.n() * TUNE.chK * cz; o.kL2 = R2.n() * TUNE.chK2 * cz;   // kL2＝最後の200m だけのばらつき（ゴール前の逆転）
        o.res = clamp(R2.n(), -2, 2) * TUNE.chRes * cz;   // 残り350m で足す（それまでは見えない）
        const pf = TUNE.chFade * cz * (1 + (75 - a.sta) * 0.02 + (o.kakaru ? 0.8 : 0)) * clamp(1 - (rating(o.h) - 80) / 40, 0.4, 1.6), u1 = R2(), u2 = R2(), u3 = R2();
        o.fadeAt = u1 < pf ? 80 + u2 * 300 : -1; o.fadeK = 0.93 + u3 * 0.04;   // ばてると 速さ × 0.93〜0.97
        const ps = TUNE.chSurge * cz * (1 + (a.guts - 70) * 0.015), v1 = R2(), v2 = R2(), v3 = R2();
        o.surgeAt = v1 < ps ? 90 + v2 * 210 : -1; o.surgeK = 1.012 + v3 * 0.02;
        const py = TUNE.chYore * cz * (1 + (65 - a.temper) * 0.02 + (0.85 - o.sk) * 2), w1 = R2(), w2 = R2(), w3 = R2();
        o.yoreAt = w1 < py ? 60 + w2 * 260 : -1; o.yoreD = (w3 < 0.5 ? -1 : 1) * (1.2 + w3 * 1.6);
        const b1 = R2(), b2 = R2(); o.boxP = b1 < TUNE.chBox * cz * (1.4 - o.sk) ? 0.8 + b2 * 2.2 : 0; o.boxW = 0;   // 秒
      });
    }
    // 2026-12-24 7代目：前は「脚質ごとの決まった場所」（0・0.22・0.58・0.9）に集まって、3つくらいの集団になっていた。
    //   → 上で決めた frac の「順番」だけ使い、馬と馬の間のあきを毎回ランダムに作りなおす（すき間の場所が脚質と関係なくなる）。
    //   逃げ馬は前のまま（ハナをとりに行く）。scat=0 なら前と同じ
    if (TUNE.scat > 0) {
      const srt = H.slice().sort((a, b) => a.frac - b.frac);
      const g = srt.map((o, k) => k === 0 ? 0 : 0.25 + Math.pow(R(), 1.6) * 2.2);   // となりとのあき（小さいことが多く、ときどき大きい）
      let c = 0; const cum = g.map(x => (c += x));
      const lo = srt[0].frac, hi = Math.max(srt[n - 1].frac, lo + 0.5);
      srt.forEach((o, k) => { const f2 = lo + (hi - lo) * cum[k] / Math.max(1e-6, c); o.frac = o.frac + (f2 - o.frac) * Math.min(1, TUNE.scat); });
    }
    // 2026-12-29 12代目：気性。荒い馬は出遅れがふえる・ごくまれに落馬（競走中止）。べつの乱数 R3 でループの前に決める（R・R2 の数の出方は変わらない）
    //   落馬は 1レースに多くても 1頭（いちばん早く起きる馬だけ）。fall=0 かつ lateT=0 なら前と同じ
    if (TUNE.fall > 0 || TUNE.lateT > 0) {
      const R3 = rng(((opts.seed || 1) ^ 0x2545f491) >>> 0); let first = null;
      H.forEach(o => { const a = arai(o.h), u1 = R3(), u2 = R3(), u3 = R3(), u4 = R3();
        if (!o.late && u1 < TUNE.lateT * a * a) o.late = 0.3 + u2 * 0.9;
        o.fallAt = -1;
        if (u3 < TUNE.fall * (0.15 + 2.2 * a * a)) { o.fallAt = D * (0.06 + u4 * 0.88); if (!first || o.fallAt < first.fallAt) first = o; } });
      H.forEach(o => { if (o !== first) o.fallAt = -1; });
      if (opts.fall != null && H[opts.fall]) H[opts.fall].fallAt = D * 0.45;   // テスト用：この馬を落馬させる
    }
    H.forEach(o => { o.frac0 = o.frac; });   // 12代目：その馬の「いつもの位置」（騎手モードで、これとずれるほど馬がいやがる）
    const startU = ((-D % T.C) + T.C) % T.C;
    const rec = opts.record ? [] : null, stam = [];
    const ev = [];
    if (rec) H.forEach(o => { if (o.late) ev.push({ t: 0.5, k: 'late', i: o.i }); if (o.kakaru) ev.push({ t: -1, k: 'kakaru', i: o.i, at: o.kakaru.at }); });
    const passPts = [0.25, 0.5, 0.75, Math.max(0.5, (D - T.L - 40) / D)].map(p => p * D);
    let t = 0, finished = 0, leaderSplits = [], nextSplit = 200; const passCnt = passPts.map(() => 0);
    // 2026-12-28 9代目：騎手モード（自分で乗る）。opts.ctl = { i: 自分の馬, inputs: [{ s: コマ番号, k: 'go'|'pos'|'lane'|'whip', v }] }
    //   同じ seed と同じ inputs なら、かならず同じレース（ボタンを押すたびに最初から計算しなおして、押す前のところは同じまま）
    //   何も押さないと、残り 300m くらいで馬が自分で動きだす（おそい）。ちょうどいい所で「仕掛け」を押すと、いちばん伸びる
    const CT = opts.ctl ? H[opts.ctl.i] : null, CIN = CT ? (opts.ctl.inputs || []).slice().sort((a, b) => a.s - b.s) : [];
    const GR = CT ? { whip: 6, start: 1, spurt: 0 } : null;   // 12代目：ガチャの装備はなくなった（opts.ctl.gear は見ない。いつも ムチ6回）
    if (CT) { CT.spurtAt = 300; CT.ctl = { whipT: 0, whipN: 0, go: false, pushT: 0, pushN: 0, irr: 0, dull: 0, kakT: -1, dF: ctlDF(CT.h, D) }; }
    const CEV = [], mood = [];   // 12代目：騎手モードの自分の馬のようす（いやがった・かかった）
    let step = 0, ci = 0;
    const order = H.slice();
    while (finished < n && t < 600) {
      t += DT; step++;
      while (CT && ci < CIN.length && CIN[ci].s <= step) { const q = CIN[ci++], C = CT.ctl, left = D - CT.x;
        if (CT.done || CT.fell) continue;
        if (q.k === 'go' && !C.go && left > 60) { C.go = true; CT.spurtAt = left; C.goS = step; }
        else if (q.k === 'push') {   // 12代目：手綱をしごく。少しだけ加速（かさならない・スタミナを使う）。追い出してよい所（その馬に合う仕掛けの所＋150m より後）なら、そこで仕掛ける
          C.pushT = 12; C.pushN++;
          if (!C.go && left > 60 && left <= spIdeal(CT.h, D) + 150) { C.go = true; CT.spurtAt = left; C.goS = step; }
          else if (!C.go) CT.frac = clamp(Math.max(Math.min(CT.frac, CT.frac0 - TUNE.pushLim), CT.frac - 0.03), 0, 1); }   // 道中は少しだけ前へ（3回くらいなら いやがらない）。14代目：手綱だけでは「いつもの位置−pushLim」より前へ行かない（前は押すたびに前へずれがたまって、スタミナがすぐなくなった）。控える/前への pos でそれより前にいるときは引きもどさない
        else if (q.k === 'pos') CT.frac = clamp(CT.frac + (q.v || 0) * 0.14, 0, 1);
        else if (q.k === 'lane') { CT.laneIn = clamp(CT.laneIn + (q.v || 0) * 1.3, 0.6, 9); CT.wantLane = clamp(CT.lane + (q.v || 0) * 1.6, 0.6, 12); CT.laneT = 12; }
        else if (q.k === 'whip' && C.whipN < GR.whip) { C.whipN++; C.whipT = 18; }
      }
      for (const o of H) if (o.fell) { o.v = Math.max(0, o.v - 2.4 * DT); o.x += o.v * DT; o.lane += (o.wantLane - o.lane) * 0.03; }   // 12代目：落馬した馬は止まる（外へよける）
      order.sort((a, b) => b.x - a.x);
      const lead = order[0];
      // 先頭の 200m ごとのタイム（ハロンタイム）
      while (lead.x >= nextSplit && nextSplit <= D) { leaderSplits.push(+t.toFixed(1)); nextSplit += 200; }
      for (let k = 0; k < order.length; k++) {
        const o = order[k];
        if (o.done) { o.v = Math.max(9, o.v - 1.2 * DT); o.x += o.v * DT; o.lane += (o.wantLane - o.lane) * 0.02; continue; }
        if (t < o.late) continue;                    // 出遅れ中
        if (o.fallAt > 0 && o.x >= o.fallAt) {       // 12代目：落馬（競走中止）。このあとは順位に入らない・ほかの馬のじゃまもしない
          o.fell = true; o.fellT = t; o.fallAt = -1; finished++; o.wantLane = Math.min(14, o.lane + 5); if (rec) ev.push({ t, k: 'fall', i: o.i });
          order.splice(k, 1); k--; continue; }
        const left = D - o.x;
        let target;
        const kak = o.kakaru && o.x > o.kakaru.at && o.x < o.kakaru.at + o.kakaru.len;
        if (left > o.spurtAt) {
          // ---- 道中：脚質に合った位置をとる ----
          const gap = lead.x - o.x, want = clamp(o.frac + o.drA * Math.sin(o.x / o.drL * 6.283 + o.drP), 0, 1) * spread;
          if (o.h.style === '逃げ' && o.x < D * 0.35) target = lead === o ? pace * 1.004 : pace * TUNE.nigeRush;   // 逃げはハナをとりに行く
          else target = pace + clamp((gap - want) * 0.06, -0.035 * B, TUNE.catchUp * B);
          if (o === lead && o.h.style !== '逃げ') target = Math.min(target, pace * 0.995);
          if (kak) target *= 1.02;
          target = Math.min(target, o.vTop * 0.985);
        } else {
          // ---- 追い出し：残りのスタミナで、ゴールまでもつ速さ ----
          const Eg = o.E * o.misjudge;
          const vs = Math.cbrt(Math.max(0, Eg) * Math.pow(o.vE, 4) / (kd * Math.max(left, 30)));
          if (opts.diag) {   // tools/style-test.js の診断用（ふだんは使わない）
            const d = opts.diag[o.i] || (opts.diag[o.i] = { gap: lead.x - o.x, E: o.E, capV: 0, capE: 0 }); if (o.vTop <= Math.max(vs, o.vE * TUNE.bate)) d.capV += DT; else d.capE += DT; }
          target = Math.min(o.vTop, Math.max(vs, o.vE * TUNE.bate));   // スタミナが切れても、バテた速さでは走る
          if (left < 200) target *= 1 + (COURSES[race.course] ? COURSES[race.course].hill : 0) * (o.h.ab.power - 70) * 0.00025;
          if (o.res && left < 350) { o.E += o.res; o.res = 0; }   // 11代目：見えないスタミナの残り（手ごたえが見た目どおりとはかぎらない）
          if (o.kL != null && left < 400) target *= 1 + (o.kL + o.kS) * Math.min(1, (400 - left) / 200);   // 11代目：最後の伸びのばらつき（残り400m からだんだん）
          if (o.kL2 && left < 200) target *= 1 + o.kL2 * Math.min(1, (200 - left) / 80);
          if (o.surgeAt > 0 && left < o.surgeAt) target *= o.surgeK;                      // 11代目：急に伸びる
        }
        if (o.fadeAt > 0 && left < o.fadeAt) target = Math.min(target, o.v * (left > o.fadeAt - 30 ? 0.995 : 1), o.vE * o.fadeK);   // 11代目：急にばてる（速さの上限が下がる）
        if (o.E <= 0) target = Math.min(target, o.vE * (TUNE.bate + 0.02));    // バテた
        // ---- 前がふさがっているか（前の馬の真後ろ） ----
        let block = null, draft = false;
        for (let j = k - 1; j >= 0 && j >= k - 6; j--) {
          const p = order[j]; const dx = p.x - o.x;
          if (dx > 4) break;
          if (dx > 0.05 && Math.abs(p.lane - o.lane) < 0.95) { if (dx < 2.8 && p.v < target) block = p; if (dx < 5) draft = true; }
        }
        // 勝負根性：最後の 300m で、ならんだ馬がいると少しがんばる
        if (left < 300) for (let j = Math.max(0, k - 2); j < Math.min(order.length, k + 3); j++) { const p = order[j]; if (p !== o && !p.done && Math.abs(p.x - o.x) < 1.6 && Math.abs(p.lane - o.lane) < 3) { target *= 1 + (o.guts - 0.6) * 0.008 + (o.sk - 0.8) * TUNE.jduel; break; } }
        let whip = false, misM = 1;
        if (o.ctl) { const C = o.ctl;
          // 12代目：脚質に合わない走り。その馬の「いつもの位置」frac0 から大きくずれると、スタミナが多く減る・いやがる（かかる・反応がにぶる）。乱数は使わない
          if (left > o.spurtAt && t > 3) { const dev = o.frac - o.frac0, over = Math.max(0, Math.abs(dev) - 0.18);
            misM = 1 + TUNE.misD * over;
            C.irr = Math.max(0, C.irr + (over > 0 ? over * DT * TUNE.misK : -0.02 * DT));
            if (C.irr > 0.6 && C.kakT < 0) { C.kakT = 1; o.kakaru = { at: o.x, len: 260 }; C.dull = Math.min(1, C.dull + 0.5); CEV.push({ s: step, k: dev < 0 ? 'push' : 'hold' }); }
            if (C.kakT > 0 && o.x > o.kakaru.at + o.kakaru.len) { C.kakT = -1; C.irr = 0.2; } }
          if (C.pushT > 0) { C.pushT--; target *= 1 + 0.006 * (1 - 0.5 * C.dull); misM *= left > o.spurtAt ? 1.2 : 1.06; } }
        if (o.ctl && o.ctl.whipT > 0) { o.ctl.whipT--; if (left < o.spurtAt) { whip = true; target *= 1 + 0.016 * Math.max(0, 1 - 0.32 * (o.ctl.whipN - 1)) * (0.6 + 0.4 * o.sk) * (left < 450 ? 1 : 0.4) * (1 - 0.4 * o.ctl.dull); } }   // 12代目：いやがった馬は ムチの反応がにぶい   // ムチ：追い出してから使うと少し伸びる（使うほど効かない・スタミナを使う）
        if (block) { target = Math.min(target, block.v); o.blocked += DT; }
        // ---- 内・外の動き ----
        if (o.laneT > 0) o.laneT--;   // 自分で内外を動かした直後は、そのまま
        else if (block && left < o.spurtAt + 150 + TUNE.jblock * (o.ctl ? 0 : jq(o.sk)) && !(o.boxP && left < 600 && (o.boxW += DT) < o.boxP)) o.wantLane = block.lane + 1.5;   // 11代目：box＝前がふさがって、しばらく外へ出られない（騎手モードの自分の馬は自分で動かせる）   // 9代目：うまい騎手は早めに前のあいた所へ動く   // 追い出しで前があかない → 外へ
        else if (!block && left > o.spurtAt + 150) o.wantLane = onCurve(T, startU + o.x + 25) ? 0.9 + (o.laneIn - 0.9) * TUNE.laneCurve : o.laneIn;   // 道中は馬ごとの内外（2026-12-24 7代目：前はみんな 0.9＝内ラチぞい）。カーブでは内へよせて、外を回る損を小さくする
        if (o.yoreAt > 0 && left < o.yoreAt && left > o.yoreAt - 40 && !o.laneT && !o.yored) { o.yored = 1; o.wantLane = clamp(o.lane + o.yoreD, 0.6, 12); }   // 11代目：直線でよれる（1回だけ・自分で操作した直後はしない）
        const dir = Math.sign(o.wantLane - o.lane);
        if (dir && Math.abs(o.wantLane - o.lane) > 0.05) {
          const nl = o.lane + dir * Math.min(Math.abs(o.wantLane - o.lane), 0.9 * DT * (dir > 0 ? 1.6 : 1));
          let free = nl >= 0.6;
          for (let j = Math.max(0, k - 4); j < Math.min(order.length, k + 5) && free; j++) { const p = order[j]; if (p !== o && Math.abs(p.x - o.x) < BODY * 1.1 && Math.abs(p.lane - nl) < 0.95 && Math.sign(p.lane - o.lane) === dir) free = false; }
          if (free) o.lane = nl;
        }
        // ---- 速さを変える（急には変わらない） ----
        const a = t - o.late < 6 ? o.acc : 0.9;
        if (o.v < target) o.v = Math.min(target, o.v + a * DT); else o.v = Math.max(target, o.v - 1.4 * DT);
        // ---- スタミナ ----
        let drain = kd * Math.pow(o.v / o.vE, 4) * DT;
        if (draft && left > 400) drain *= TUNE.draft;  // 風よけ（前に馬がいると楽）
        else if (o === lead) drain *= o.h.style === '逃げ' ? TUNE.windNige : TUNE.wind;      // 先頭は風を受ける
        if (kak) drain *= 1.35;
        drain *= misM;   // 12代目：脚質に合わない位置・手綱をしごく
        if (o.ctl) drain *= o.ctl.dF;   // 14代目：騎手モードの自分の馬だけ。得意な距離なら長くもつ・苦手な長い距離は早く減る（馬券モードの馬は前と同じ）
        if (whip) drain *= 0.93;   // ムチ：馬ががんばる（そのぶんのスタミナは少なめ）
        if (t - o.late < 4) drain *= 0.5;              // スタート直後はまだ楽
        o.E -= drain;
        // ---- 進む（カーブで外を回ると、そのぶん進まない） ----
        const u = startU + o.x;
        const gain = onCurve(T, u) ? T.R / (T.R + o.lane) : 1;
        const px = o.x;
        o.x += o.v * DT * gain;
        if (px < D - 600 && o.x >= D - 600) o.t600 = t - DT + (D - 600 - px) / (o.x - px) * DT;
        if (o.x >= D) {
          o.done = true; finished++;
          o.finT = t - DT + (D - px) / (o.x - px) * DT;
          o.fin3f = o.finT - o.t600;
          o.wantLane = o.lane + 2;
        }
      }
      if (rec && CT) { stam.push(Math.max(0, CT.E)); mood.push(CT.ctl.kakT > 0 ? 2 : Math.min(1, CT.ctl.irr / 0.6)); }   // 10代目：騎手モードの「手ごたえ」ゲージ（自分の馬のスタミナ）
      if (rec) {
        const f = new Float32Array(n * 3);
        for (const o of H) { f[o.i * 3] = o.x; f[o.i * 3 + 1] = o.lane; f[o.i * 3 + 2] = o.v; }
        rec.push(f);
      }
      // 通過順を記録（その地点を通った順番）
      for (let k = 0; k < order.length; k++) { const o = order[k];
        while (o.pq < passPts.length && o.x >= passPts[o.pq]) { o.passRank.push(++passCnt[o.pq]); o.pq++; }
      }
    }
    // おわったあとも少し走らせる（3D で止まるまで見せる）
    if (rec) for (let s = 0; s < 40; s++) {
      for (const o of H) { if (o.fell) { o.v = Math.max(0, o.v - 2.4 * DT); o.x += o.v * DT; continue; } o.v = Math.max(8, o.v - 1.5 * DT); o.x += o.v * DT; o.lane += 0.08 * DT; }
      const f = new Float32Array(n * 3); for (const o of H) { f[o.i * 3] = o.x; f[o.i * 3 + 1] = o.lane; f[o.i * 3 + 2] = o.v; } rec.push(f);
    }
    H.forEach(o => { if (!o.done && !o.fell) { o.finT = t + (D - o.x) / Math.max(5, o.v); o.fin3f = o.finT - (o.t600 || t); } });   // 念のため（ゴールしなかった馬）
    { let mx = 0; H.forEach(o => { if (!o.fell) mx = Math.max(mx, o.finT); }); H.forEach(o => { if (o.fell) { o.finT = mx + 1 + o.i * 1e-3; o.fin3f = 0; } }); }   // 12代目：落馬した馬はいちばん最後（着順なし＝画面では「中止」）
    const res = H.slice().sort((a, b) => a.finT - b.finT);
    const top = res[0].finT;
    const rows = res.map((o, k) => ({
      i: o.i, pos: k + 1, time: o.finT, last3f: o.fin3f,
      margin: o.fell ? '中止' : k === 0 ? '' : marginText((o.finT - res[k - 1].finT) * o.v / BODY),
      behind: o.finT - top, pass: o.passRank.slice(), late: o.late > 0, kakaru: !!o.kakaru, blocked: o.blocked, dnf: !!o.fell, fellT: o.fell ? o.fellT : null,
    }));
    return { order: rows.map(r => r.i), rows, splits: leaderSplits, pace: pace / B, frames: rec, stam, mood, ctlEv: CEV, goS: CT && CT.ctl.goS != null ? CT.ctl.goS : null, events: ev, track: T, startU, D, B, dt: DT, cond: H.map(o => o.cond) };
  }

  // 着差を言葉に（馬身）
  function marginText(len) {
    if (len < 0.05) return 'ハナ'; if (len < 0.15) return 'アタマ'; if (len < 0.3) return 'クビ';
    if (len < 0.62) return '1/2'; if (len < 0.875) return '3/4';   // 2026-12-21 0.87→0.875（下の「切り上げ」とそろえる。前は 0.870〜0.875 で「0 3/4」と出た）
    if (len > 10) return '大差';
    const w = Math.floor(len), f = len - w;
    const fr = f < 0.125 ? '' : f < 0.375 ? '1/4' : f < 0.625 ? '1/2' : f < 0.875 ? '3/4' : '';
    const ww = f >= 0.875 ? w + 1 : w;
    return w >= 3 ? String(Math.round(len)) : fr ? `${ww}${fr === '' ? '' : ' ' + fr}` : String(ww);
  }

  // ---------------------------------------------------------------
  // オッズ：同じ計算を裏で何百回もまわして「勝つ確率」を出す
  // （その日の調子はみんなに分からないので、毎回ランダム）
  // ---------------------------------------------------------------
  const RET = { win: 0.80, place: 0.80, quinella: 0.775, wide: 0.775, exacta: 0.75, trio: 0.75, trifecta: 0.725 };
  function computeOdds(race, field, seed, N) {
    N = N || 300;
    const n = field.length, win = new Array(n).fill(0), top3 = new Array(n).fill(0);
    for (let s = 0; s < N; s++) {
      const r = runRace(race, field, { seed: oddsSeed(seed, s) });
      win[r.order[0]]++; for (let k = 0; k < 3; k++) top3[r.order[k]]++;
    }
    return oddsFrom(field, win, top3, N);
  }
  // 試行の数（何回1着・何回3着以内）からオッズを作る（ブラウザでは少しずつ数える）
  // 重賞の勝ちを「G1＝1・G2＝0.5・G3＝0.3」で数える（2026-12-19 から g1 の中に G2/G3 も入った。形は「年 格 名前」）
  const GW = { G1: 1, G2: 0.5, G3: 0.3, OP: 0.15 };
  function gradeWins(h) { let t = 0; for (const g of h.g1 || []) { const m = / (G1|G2|G3|OP) /.exec(g); t += m ? GW[m[1]] : 1; } return t; }
  function oddsSeed(seed, s) { return (seed * 7919 + s * 104729 + 13) >>> 0; }
  function oddsFrom(field, win, top3, N) {
    const n = field.length;
    // 1回も勝たなかった馬も同じオッズにならないように、3着以内の数も少し使う
    const raw = win.map((w, i) => w + 0.03 * top3[i] + 0.1); const sr = raw.reduce((a, b) => a + b, 0);
    const p = raw.map(x => x / sr);
    // みんなの予想（人気）：大穴が少し買われすぎ・有名な馬と騎手は少し買われすぎ
    let q = p.map((x, i) => Math.pow(x, 0.96) * (1 + 0.06 * Math.min(4, gradeWins(field[i])) / 4) * (1 + ((field[i].jockey && field[i].jockey.skill) || 75) / 100 * 0.05));
    const sq = q.reduce((a, b) => a + b, 0); q = q.map(x => x / sq);
    const pl = top3.map(w => (w + 0.6) / (N + 1.8 * n) * 3); const spl = pl.reduce((a, b) => a + b, 0); const qpl = pl.map(x => x / spl * 3);
    const winOdds = q.map(x => fl(RET.win / x));
    const pop = winOdds.map((o, i) => i).sort((a, b) => winOdds[a] - winOdds[b] || a - b);
    const popRank = new Array(n); pop.forEach((i, k) => popRank[i] = k + 1);
    const placeRaw = qpl.map(x => fl(RET.place / Math.min(0.999, x)));
    return { p, q, qpl, winRaw: winOdds, placeRaw, win: winOdds.map(x => shade(x, 'win')), place: placeRaw.map(x => shade(x, 'place')), popRank, N };
  }
  const fl = x => Math.max(1.0, Math.min(9999.9, Math.floor(x * 10) / 10));   // 上限 9999.9 倍

  // 組み合わせの確率（Harville の式：勝つ確率から 2着・3着の確率を出す）
  // そのまま使うと、人気薄が2着・3着に来る確率を低く見すぎる（＝払い戻しが多すぎて、コインがふえる穴になる）。
  // だから 2着・3着は確率を少しならした物（q の 0.9乗・0.8乗）で計算する（Henery/Lo の方法）
  function powNorm(q, g) { const a = q.map(x => Math.pow(x, g)); const s = a.reduce((x, y) => x + y, 0); return a.map(x => x / s); }
  function prep(odds) { if (!odds._q2) { Object.defineProperty(odds, '_q2', { value: powNorm(odds.q, 0.9) }); Object.defineProperty(odds, '_q3', { value: powNorm(odds.q, 0.8) }); } return odds; }
  function pEx(o, a, b) { return o.q[a] * o._q2[b] / (1 - o._q2[a]); }
  function pTri(o, a, b, c) { return o.q[a] * o._q2[b] / (1 - o._q2[a]) * o._q3[c] / (1 - o._q3[a] - o._q3[b]); }
  function pTop3Pair(o, a, b) {           // a と b がどちらも3着以内
    let s = 0; const n = o.q.length;
    for (let c = 0; c < n; c++) if (c !== a && c !== b) { s += pTri(o, a, b, c) + pTri(o, b, a, c) + pTri(o, a, c, b) + pTri(o, b, c, a) + pTri(o, c, a, b) + pTri(o, c, b, a); }
    return s;
  }
  // 馬券1点のオッズ：計算した倍率に「大穴ほど少しへらす」と「種類ごとの上限」をかける
  // （大穴の確率は何百回走らせても正しく分からない。多く払いすぎると、コインがふえる穴になるため）
  const CAP = { win: 300, place: 60, quinella: 1500, wide: 400, exacta: 3000, trio: 5000, trifecta: 9999.9 };
  function shade(x, type) {
    if (x > 10) x = x / (1 + 0.12 * Math.log(x / 10));
    if (x < 20 && (type === 'trifecta' || type === 'trio' || type === 'exacta')) x *= 0.85;
    if (x < 8 && type === 'trifecta') x *= 0.75;   // 2026-12-19 2代目：G2/G3 を入れたら 〜5倍 が 114% になったので 0.9→0.75   // 2026-12-19：適性を入れたら、三連単のとても低い倍率だけ 102% になったので   // 本命どうしの組み合わせも、少しだけ払いすぎていたので
    return fl(Math.min(CAP[type], x));
  }
  function betOdds(odds, type, sel) { return shade(rawOdds(odds, type, sel), type); }
  function rawOdds(odds, type, sel) {
    const q = prep(odds);
    switch (type) {
      case 'win': return (odds.winRaw || odds.win)[sel[0]];
      case 'place': return (odds.placeRaw || odds.place)[sel[0]];
      case 'quinella': return fl(RET.quinella / (pEx(q, sel[0], sel[1]) + pEx(q, sel[1], sel[0])));
      case 'wide': return fl(RET.wide / pTop3Pair(q, sel[0], sel[1]) * 0.995);
      case 'exacta': return fl(RET.exacta / pEx(q, sel[0], sel[1]));
      case 'trio': { const [a, b, c] = sel; return fl(RET.trio / (pTri(q, a, b, c) + pTri(q, a, c, b) + pTri(q, b, a, c) + pTri(q, b, c, a) + pTri(q, c, a, b) + pTri(q, c, b, a))); }
      case 'trifecta': return fl(RET.trifecta / pTri(q, sel[0], sel[1], sel[2]));
    }
    return 0;
  }
  // 当たりか（order＝着順の馬の番号の列）
  function isHit(type, sel, order) {
    const [f1, f2, f3] = order;
    const top3 = [f1, f2, f3];
    switch (type) {
      case 'win': return sel[0] === f1;
      case 'place': return top3.includes(sel[0]);
      case 'quinella': return (sel[0] === f1 && sel[1] === f2) || (sel[0] === f2 && sel[1] === f1);
      case 'wide': return top3.includes(sel[0]) && top3.includes(sel[1]);
      case 'exacta': return sel[0] === f1 && sel[1] === f2;
      case 'trio': return sel.every(x => top3.includes(x));
      case 'trifecta': return sel[0] === f1 && sel[1] === f2 && sel[2] === f3;
    }
    return false;
  }
  const BET_TYPES = [
    { id: 'win', name: '単勝', k: 1, ordered: true, help: '1着を当てる' },
    { id: 'place', name: '複勝', k: 1, ordered: true, help: '3着までに入る馬' },
    { id: 'quinella', name: '馬連', k: 2, ordered: false, help: '1着と2着の2頭（順番は自由）' },
    { id: 'wide', name: 'ワイド', k: 2, ordered: false, help: '3着までに入る2頭' },
    { id: 'exacta', name: '馬単', k: 2, ordered: true, help: '1着→2着を順番どおり' },
    { id: 'trio', name: '三連複', k: 3, ordered: false, help: '1〜3着の3頭（順番は自由）' },
    { id: 'trifecta', name: '三連単', k: 3, ordered: true, help: '1着→2着→3着を順番どおり' },
  ];
  // ボックス：選んだ馬の組み合わせを全部
  function combos(type, picks) {
    const bt = BET_TYPES.find(b => b.id === type), k = bt.k, out = [];
    if (k === 1) return picks.map(p => [p]);
    const rec = (cur, rest) => {
      if (cur.length === k) { out.push(cur); return; }
      rest.forEach((p, idx) => rec(cur.concat(p), bt.ordered ? rest.filter(x => x !== p) : rest.slice(idx + 1)));
    };
    rec([], picks.slice().sort((a, b) => a - b));
    return out;
  }

  // ---------------------------------------------------------------
  // 出馬表を作る：データ（実名・推定の能力）から 16 頭と騎手をえらぶ
  // ---------------------------------------------------------------
  const WAKU_COLORS = ['#f4f4f4', '#222222', '#e0322e', '#2f6fd6', '#f2d23a', '#2f9e4a', '#f08a24', '#f07fb0'];
  const STY = ['逃げ', '先行', '差し', '追込'];
  // data/real.json の馬は配列でしまってある（小さくするため）→ ゲームで使う形にもどす。強さの順も作る
  function canRace(h) { return h.birth ? h.birth >= TUNE.minBirth : (h.g1 || []).length > 0; }
  function unpack(data) {
    if (data._ready) return data;
    if (data.keys) {
      const K = data.keys, ix = k => K.indexOf(k);
      data.horses = data.horses.map(r => ({
        id: r[ix('id')], name: r[ix('name')], sex: r[ix('sex')] || null, birth: r[ix('birth')] || null,
        sireName: r[ix('sireName')] || null, damName: r[ix('damName')] || null, damsireName: r[ix('damsireName')] || null,
        ab: { spd: r[ix('spd')], sta: r[ix('sta')], kick: r[ix('kick')], early: r[ix('early')], power: r[ix('power')], temper: r[ix('temper')], guts: r[ix('guts')] },
        dist: { c: r[ix('distC')], w: r[ix('distW')] }, distSrc: r[ix('distSrc')], style: STY[r[ix('style')]] || '先行',
        turf: r[ix('dirt')] ? 0.95 : 1, dirt: r[ix('dirt')] ? 1 : 0.94, styleSrc: ix('styleSrc') >= 0 ? r[ix('styleSrc')] : 0,
        apt: ix('turnR') >= 0 ? { turnR: r[ix('turnR')], hill: r[ix('hill')], longSt: r[ix('longSt')], heavy: r[ix('heavy')], turfG: r[ix('turfG')], dirtG: r[ix('dirtG')], src: r[ix('aptSrc')] } : null, g1: r[ix('g1')] ? r[ix('g1')].split('|') : [], sl: r[ix('sl')] || 0, color: r[ix('color')] || null, est: true,
        rt: ix('rt') >= 0 ? r[ix('rt')] : null,   // 2026-12-21 強さ（重賞の実績から）
      }));
    }
    data.horses.forEach(h => {
      h.power0 = rating(h);   // 2026-12-21 強さの順は rt（重賞の実績）で
      // 芝・ダートの適性を5だんに（A=1.0 … E=0.94）。前の「芝か、ダートか」の2つだけより細かい
      if (h.apt) { h.turf = 0.976 + 0.012 * h.apt.turfG; h.dirt = 0.976 + 0.012 * h.apt.dirtG; }
    });
    // 2026-12-21 4代目：レースに出るのは TUNE.minBirth（1980）年より後に生まれた馬だけ（古すぎる馬は強さが比べられない）。
    // 生まれ年が分からない馬は、重賞の勝ちがある馬だけ。データ（data.horses）からは消さない（持っている馬・血統の名前で使う）
    data.ranked = data.horses.filter(canRace).sort((a, b) => b.power0 - a.power0);
    data._ready = true; return data;
  }
  // レースのクラス（2026-12-19 から本物の名前）：G1 は本物のレース（情報アプリの races）、その下は条件の名前
  // 前の形（★3 ドリーム級・★2 オープン・★1 一般、オリジナルの名前）は、データに races がないときだけ使う
  // 2026-12-19 G2・G3 も本物のレース名に（raceSeries の 2026 年の条件）
  const CLASSES = [{ star: 3, name: 'G1', from: 0, to: 260, w: 0.28, real: 'G1' }, { star: 3, name: 'G2', from: 60, to: 700, w: 0.17, real: 'G2' },
    { star: 2, name: 'G3', from: 200, to: 1400, w: 0.2, real: 'G3' }, { star: 2, name: 'オープン', from: 600, to: 2200, w: 0.08 },
    { star: 2, name: '3勝クラス', from: 1200, to: 3200, w: 0.1 }, { star: 1, name: '2勝クラス', from: 2500, to: 5500, w: 0.09 }, { star: 1, name: '1勝クラス', from: 4200, to: 99999, w: 0.08 }];
  const CLASSES_OLD = [{ star: 3, name: 'ドリーム級', from: 0, to: 220, w: 0.4 }, { star: 2, name: 'オープン', from: 150, to: 1000, w: 0.35 }, { star: 1, name: '一般', from: 700, to: 99999, w: 0.25 }];
  // レース名はオリジナル（実在のレースの名前は使わない）
  function raceName(R, rt, cls) {
    const pick = a => a[Math.floor(R() * a.length)];
    if (cls.star === 1) return `${rt.course}${rt.dist}m ${pick(['一般戦', 'チャレンジ戦', 'ルーキー戦'])}`;
    const cat = rt.surface === 'ダート' ? 'dirt' : rt.dist <= 1400 ? 'sp' : rt.dist <= 1800 ? 'mile' : rt.dist <= 2200 ? 'mid' : rt.dist <= 2600 ? 'long' : 'stay';
    const N3 = { dirt: ['サンドストーム・カップ', 'デザートキング賞'], sp: ['ペガサス・スプリント', 'ライトニング賞'], mile: ['ブルーリボン・マイル', 'スターダスト・マイル'], mid: ['ゴールデンターフ賞', 'クラウンカップ'], long: ['グランドスター・トロフィー', 'ドリーム・クラシック'], stay: ['ムーンライト・ステイヤーズ', 'ギャラクシー長距離賞'] };
    const N2 = ['サファイア', 'エメラルド', 'トパーズ', 'オパール', 'ガーネット', 'アクアマリン', 'ラピスラズリ', 'コスモス', 'ひまわり', 'すずらん'];
    return cls.star === 3 ? pick(N3[cat]) : `${pick(N2)}${pick(['カップ', '特別', 'トロフィー'])}`;
  }
  function makeCard(data, seed, nField, opts) {
    opts = opts || {};
    unpack(data);
    const R = rng(seed * 31 + 7 + (opts.variant || 0) * 7919);   // variant＝馬主モードで選べる「同じ日のほかのレース」
    nField = Math.min(nField || 16, data.horses.length);
    const realOK = data.races && data.races.length;
    const CL = realOK ? CLASSES : CLASSES_OLD;
    let rt = data.raceTypes[Math.floor(R() * data.raceTypes.length)];
    let cr = R(), cls = CL[0]; for (const c of CL) { if (cr < c.w) { cls = c; break; } cr -= c.w; }
    if (opts.cls) cls = CL.find(c => c.name === opts.cls) || cls;     // 馬主モード：自分の馬のクラスのレースにする
    let rname, real = null;
    if (realOK && cls.real) {
      let pool = data.races.filter(r => cls.real === true ? true : (r.grade || 'G1') === cls.real);   // その格のレースから
      if (opts.own && opts.own.sex !== '牝') pool = pool.filter(r => !r.filly);   // 馬主モード：牡馬・せん馬は牝馬限定のレースに出られない
      if (!pool.length) pool = data.races;
      real = pool[Math.floor(R() * pool.length)]; rt = { course: real.course, surface: real.surface, dist: real.dist }; rname = real.name; }
    else if (realOK) rname = `${rt.course}${rt.surface === 'ダート' ? 'ダ' : '芝'}${rt.dist}m ${cls.name}`;
    else rname = raceName(R, rt, cls);
    const gr = R();
    const race = { ...rt, name: rname, grade: real ? real.grade : null, filly: real ? !!real.filly : false, age: real ? real.age || '' : '', hist: real ? real.hist || '' : '', star: cls.star, cls: cls.name, going: gr < 0.68 ? '良' : gr < 0.85 ? '稍重' : gr < 0.95 ? '重' : '不良', weather: gr < 0.6 ? '晴' : gr < 0.85 ? 'くもり' : '雨', seed };
    // そのクラスの強さの馬から、距離と芝ダートが合う馬ほど選ばれやすく（毎回ちがう顔ぶれ）
    // 強さが近い馬どうしで走る（クラスの中から、はば 260 頭ぶんの「同じくらいの強さ」の帯をえらぶ）
    const hi = Math.min(cls.to, data.ranked.length), lo = Math.max(0, Math.min(hi - 260, cls.from + Math.floor(R() * Math.max(1, hi - 260 - cls.from))));
    let band = data.ranked.slice(lo, Math.max(lo + 40, Math.min(hi, lo + 260)));
    if (race.filly) {                                  // 牝馬のレース：牝馬だけ（足りなければ下の方まで広げる）
      band = band.filter(h => h.sex === '牝');
      if (band.length < nField * 2) band = data.ranked.slice(lo).filter(h => h.sex === '牝').slice(0, Math.max(nField * 3, 60));
    }
    const sample = []; for (let k = 0; k < Math.min(band.length, 90); k++) sample.push(band[Math.floor(R() * band.length)]);
    const uniq = [...new Set(sample)];
    const cand = uniq.filter(h => !opts.own || h.id !== opts.own.id).map(h => { const z = (rt.dist - h.dist.c) / h.dist.w; const sf = rt.surface === 'ダート' ? h.dirt : h.turf; return { h, s: Math.exp(-0.5 * z * z) * 0.8 + (sf >= 0.99 ? 0.5 : 0) + R() * 0.9 + (real && h.g1.some(g => g.endsWith(' ' + real.name)) ? 0.7 : 0) }; }).sort((a, b) => b.s - a.s).slice(0, nField).map(c => c.h);
    for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
    const js = data.jockeys.slice().sort((a, b) => b.skill - a.skill).slice(0, cls.star === 3 ? 24 : 51);
    for (let i = js.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [js[i], js[j]] = [js[j], js[i]]; }
    // 馬主モード：自分の馬を1頭入れる（入れる場所は別の乱数で決める＝ほかの馬の顔ぶれは変わらない）
    if (opts.own) { const R2 = rng(seed * 53 + 1); cand[Math.floor(R2() * cand.length)] = opts.own; }
    const per = nField / 8;
    const field = cand.map((h, i) => ({
      ...h, no: i + 1, waku: Math.min(8, Math.floor(i / per) + 1),
      jockey: js[i % js.length] || { name: '（騎手）', skill: 75 },
      silk: h.own ? (opts.silk || silkOf('own')) : silkOf(h.id),
    }));
    // 2026-12-28 10代目：馬主モードで自分がえらんだ騎手（乱数は使わない＝ほかの馬の顔ぶれは同じ）。その騎手がほかの馬に乗っていたら、騎手を入れかえる
    if (opts.jockey) { const oi = field.findIndex(h => h.own); if (oi >= 0) { const jx = field.findIndex((h, k) => k !== oi && h.jockey && h.jockey.id === opts.jockey.id); if (jx >= 0) field[jx].jockey = field[oi].jockey; field[oi].jockey = { ...opts.jockey, skill: Math.min(99, opts.jockey.skill) }; } }
    return { race, field };
  }
  // 勝負服：本物の勝負服の絵は使わない。ID から「色と模様の数字」を作る
  function silkOf(id) {
    let x = 0; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0;
    const pal = ['#d22', '#1a3fa0', '#f5d000', '#0a7a3a', '#111', '#fff', '#e86a00', '#7a2fb0', '#e94b8a', '#36b6e0', '#8b5a2b', '#9bd13a'];
    const a = x % pal.length, b = (a + 1 + (x >>> 5) % (pal.length - 1)) % pal.length;
    return { base: pal[a], sub: pal[b], pat: (x >>> 9) % 7, sleeve: (x >>> 13) % 3 };   // pat: 0無地 1たすき 2縦じま 3横じま 4山形 5玉あられ 6うろこ
  }

  // ===============================================================
  //  馬主モードの計算（画面と関係なし。tools/owner-sim.js でもテストする）
  // ===============================================================
  const LADDER = ['1勝クラス', '2勝クラス', '3勝クラス', 'オープン', 'G3', 'G2', 'G1'];
  const LADDER_MULT = [1, 1.4, 2, 3, 4, 5.5, 6.5];   // 2026-12-19 隊列の直しで強い馬が勝ちやすくなったので G2 6→5.5・G1 10→6.5（owner-sim 40回）   // 2026-12-19 owner-sim 40回で、上のクラスでかせげすぎる馬がいたので G3 4.5→4・G2 7→6・G1 12→10
  const PRIZE = [2500, 1000, 650, 380, 250];
  const ABK = ['spd', 'sta', 'kick', 'early', 'power', 'temper', 'guts'];
  const OWN = {
    LADDER, LADDER_MULT, PRIZE, MAX_HORSES: 7, RETIRE: 30, AGE_OLD: 6, AGE_MAX: 8, GELD_T: 15, /* 13代目：現役は7頭まで（持てる馬＝引退馬・子馬は何頭でも）。6歳からおとろえる・8歳で引退。せん馬は気性 +15 */ GAIN_ONE: 8, GAIN_ALL: 20,
    // 値段：強さの順位から（いちばん強い馬で約10万・500位で約2万・1000位で約5千）。owner-sim.js で「30戦でだいたいトントン〜少しマイナス」に合わせた
    // 2026-12-21 4代目：強い馬が本当に強くなったので、上位（G1 をたくさん勝った馬）は高くする（いちばん強い馬で約32万・いちばん安くて 5,000）
    price(rank) { return Math.round((5000 + 100000 * Math.exp(-rank / 450) + 220000 * Math.exp(-rank / 30) + 90000 * Math.exp(-rank / 6)) / 100) * 100; },   // 11代目：いちばん上の馬（順位 1〜20）を少し高く（強い馬が最後に強くなったぶん）   // 前：1500 + 100000×e^(−順位/300)
    // 買ったときのクラス：その馬が「帯の上の方」になる、いちばん下のクラス（ただしオープンまで）
    startCls(rank) { for (let k = 0; k <= 3; k++) { const c = CLASSES.find(x => x.name === LADDER[k]); if (c && rank >= c.from) return k; } return 3; },
    fee(L) { return Math.round(200 * LADDER_MULT[L] / 10) * 10; },   // 2026-12-22 5代目：100→200（tools/owner-scan.js で、安い馬が30戦 +1万ほどもうかったので）
    prize(L, pos) { return pos <= 5 ? Math.round(PRIZE[pos - 1] * LADDER_MULT[L] / 10) * 10 : 0; },
    // 今週のセリ（5レースごとに変わる）：強い1・ふつう2・安い3
    market(data, week) {
      unpack(data); const R = rng(week * 7717 + 3), rk = data.ranked, out = [], seen = new Set();
      const pick = (a, b) => { for (let t = 0; t < 30; t++) { const r = a + Math.floor(R() * Math.min(rk.length - a, b - a)); if (!seen.has(r)) { seen.add(r); return r; } } return a; };
      [[0, 300], [300, 1500], [300, 1500], [1500, 99999], [1500, 99999], [1500, 99999]].forEach(([a, b]) => { const r = pick(a, b); out.push({ hid: rk[r].id, rank: r, price: OWN.price(r) }); });
      return out;
    },
    // 2026-12-19 名前：買ったばかりの馬は「母の名前＋の＋生まれた年」（幼名）。母はデータの牝馬からえらぶ（hid で決まる）
    // ゲームの中の年：第1レースが 2027年、48レースで1年すすむ。買う馬は2歳なので、生まれた年は その年−2
    year(raceNo) { return 2027 + Math.floor(Math.max(0, raceNo - 1) / 48); },
    // 2026-12-22 5代目：馬主モードのレースは、馬券モードの「今週のレース」とは別（馬主の週 no から作る。馬券のレース番号とかさならない数）
    seed(no) { return 2000000 + no; },
    dam(data, hid) {
      unpack(data);
      // 2026-12-21 母は前の版と同じ 800 頭（data.mareIds）→ 持っている馬の幼名が変わらない
      if (!data.mares) { const byId = new Map(data.horses.map(h => [h.id, h])); data.mares = data.mareIds ? data.mareIds.map(id => byId.get(id)).filter(Boolean) : []; if (!data.mares.length) data.mares = data.ranked.filter(h => h.sex === '牝').slice(0, 800); }
      let x = 7; for (const ch of String(hid)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
      for (let t = 0; t < 5; t++) { const m = data.mares[(x + t * 97) % data.mares.length]; if (m.id !== hid) return m.name; }
      return data.mares[0].name;
    },
    youmei(data, hid, year) { return `${OWN.dam(data, hid)}の${year}`; },
    // 13代目：もとになる馬。生産した子馬（o.foal）はデータの馬にいないので、セーブにしまった形をそのまま使う
    base(data, o) { unpack(data); return o.foal || data.horses.find(h => h.id === o.hid) || null; },
    // 13代目：年齢（ゲームの中の年 − 生まれた年）。前の版の馬（legacy）は本物の生まれ年ではなく「買った年の2歳」から数える
    born(o) { return o.bornX != null ? o.bornX : o.year != null ? o.year : o.buyNo != null ? OWN.year(o.buyNo) - 2 : null; },
    age(o, no) { const b = OWN.born(o); return b == null ? 2 : OWN.year(no) - b; },   // 生まれ年も買った週もわからない馬は、年をとらない（2歳あつかい）
    canRun(o, no) { return no == null || OWN.age(o, no) < OWN.AGE_MAX; },
    rankOf(data, rt) { unpack(data); const rk = data.ranked; let a = 0, b = rk.length; while (a < b) { const m = (a + b) >> 1; if (rk[m].power0 > rt) a = m + 1; else b = m; } return a; },
    // 見せる名前：自分でつけた名前 → なければ幼名（前のセーブの馬は、前と同じ名前のまま）
    name(data, o) {
      if (o.name) return o.name;
      if (o.legacy) { const b = data.horses.find(h => h.id === o.hid); if (b) return b.name; }
      if (o.foal) return `${o.foal.damName}の${OWN.born(o)}`;   // 13代目：生産した子馬の幼名は、本当の母の名前から
      return OWN.youmei(data, o.hid, o.year || OWN.year(o.buyNo || 1) - 2);
    },
    // つける名前を直して調べる：ひらがな→カタカナ、カタカナ2〜9文字、データの馬・自分の馬・殿堂の馬と同じはだめ
    fixName(t) { return String(t || '').replace(/[\s　]/g, '').replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/[-－ｰ〜~]/g, 'ー'); },
    checkName(data, t, own) {
      unpack(data); const n = OWN.fixName(t);
      if (!/^[ァ-ヶー]+$/.test(n)) return { n, err: 'カタカナ（ひらがなでもOK）だけで書いてね' };
      if (n.length < 2 || n.length > 9) return { n, err: '2〜9文字にしてね' };
      if (/^ー/.test(n)) return { n, err: '「ー」から始まる名前はつけられません' };
      if (!data._names) data._names = new Set(data.horses.map(h => h.name));
      if (data._names.has(n)) return { n, err: 'その名前の馬はもういます（ほかの名前にしてね）' };
      if (own && (own.horses || []).some(o => o.name === n) || own && (own.hall || []).some(x => x.name === n)) return { n, err: '自分の馬（殿堂もふくむ）に同じ名前がいます' };
      return { n, err: '' };
    },
    // 自分の馬を、レースに出せる形にする（データの馬＋調教の上がり−年のおとろえ）
    //  no＝そのレースの週（13代目：年齢のおとろえ。no がないときは年齢を見ない＝前と同じ）
    horse(data, o, no) {
      unpack(data); const base = OWN.base(data, o); if (!base) return null;
      const ag = no == null ? 0 : Math.max(0, OWN.age(o, no) - (OWN.AGE_OLD - 1));   // 6歳で1・7歳で2
      const old = Math.max(0, o.runs - 16) * 0.6 + ag * 2.5;          // 16戦をこえると少しずつおとろえる・13代目：6歳から年でもおとろえる
      const ab = {}; ABK.forEach(k => ab[k] = Math.max(20, Math.min(110, base.ab[k] + (o.gain[k] || 0) - ((k === 'spd' || k === 'kick') ? old : 0) + (k === 'temper' && o.geld ? OWN.GELD_T : 0))));   // せん馬：気性がおだやか
      const rtO = rating(base) + ((ab.spd - base.ab.spd) + (ab.sta - base.ab.sta) + (ab.kick - base.ab.kick)) / 3;   // 調教とおとろえも強さに入れる
      return { ...base, rt: rtO, name: OWN.name(data, o), realName: o.foal ? OWN.name(data, o) : base.name, birth: o.legacy ? base.birth : (o.year || base.birth), g1: o.legacy ? base.g1 : [], ab, own: true, fat: o.fat || 0, sex: o.geld ? 'せん' : base.sex, geld: !!o.geld, foal: !!o.foal };
    },
    // 調教：kind＝hanro/wood/awase/rest。seed で上がる量が決まる。上限つき
    TRAIN: { hanro: { name: '坂路', ab: ['spd', 'power'], fat: 25, cost: 200 }, wood: { name: 'ウッド', ab: ['sta', 'guts'], fat: 25, cost: 200 }, awase: { name: '併せ馬', ab: ['kick', 'temper'], fat: 30, cost: 300 }, rest: { name: '放牧', ab: [], fat: -60, cost: 100 } },
    // 出走する（馬主の週 no・variant v のレース）。出馬表と結果は seed で決まる＝何回開いても同じ
    race(data, no, o, v, silk, jockey) { const h = OWN.horse(data, o, no); const c = makeCard(data, OWN.seed(no), 16, { cls: LADDER[o.cls], own: h, variant: v, silk, jockey }); return { ...c, seed: OWN.seed(no) * 1000 + 1 }; },   // jockey＝10代目：自分でえらんだ騎手 {id,name,skill}
    SKIP_FEE: 100,   // レースに出ないで1週すすめる（厩舎の代金）
    // 登録できるレースの候補（同じ週の variant 0〜2）。fit＝この馬に合うか（大きいほど合う）
    options(data, no, o) {   // no＝馬主の週
      const h = OWN.horse(data, o, no); const out = [];
      for (let v = 0; v < 3; v++) { const c = makeCard(data, OWN.seed(no), 16, { cls: LADDER[o.cls], own: h, variant: v }); out.push({ v, race: c.race, fit: aptScore(h, c.race) }); }
      return out;
    },
    train(o, kind, seed) {
      const T = OWN.TRAIN[kind], R = rng(seed); const up = {};
      const tot = () => ABK.reduce((a, k) => a + (o.gain[k] || 0), 0);
      T.ab.forEach((k, j) => { const v = j === 0 ? 1 + (R() < 0.45 ? 1 : 0) : (R() < 0.6 ? 1 : 0); const room = Math.min(OWN.GAIN_ONE - (o.gain[k] || 0), OWN.GAIN_ALL - tot()); const d = Math.max(0, Math.min(v, room)); if (d) { o.gain[k] = (o.gain[k] || 0) + d; up[k] = d; } });
      o.fat = Math.max(0, Math.min(100, (o.fat || 0) + T.fat)); return up;
    },
  };

  const KB = { VER: 11,   // 14代目：騎手モードのスタミナ（pushLim・ctlDF）で、自分で乗るレースの結果が変わる（前の版の騎手のレースはもどす）。13代目：自分の馬の年齢・せん馬で結果が変わる（前の版の登録はもどす）
     arai, temperLv, TEMPER, OWN, spIdeal, ctlDF, jq, rating, canRace, courseFit, aptScore, unpack, CLASSES, oddsSeed, oddsFrom, TUNE, WAKU_COLORS, makeCard, silkOf, DT, BODY, rng, COURSES, track, onCurve, runRace, computeOdds, betOdds, isHit, BET_TYPES, combos, marginText, baseSpeed, RET };
  if (typeof module !== 'undefined') module.exports = KB; else root.KB = KB;
})(this);
