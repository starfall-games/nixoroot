// =====================================================
//  ZAPPY SEATS ── ゲームのルールと CPU の頭脳（画面とは関係ない部分）
//  ブラウザでも node（tools/test.js）でも同じものが動く
// =====================================================
(function (root) {
  'use strict';

  // ---- 同じ数字の列を出す乱数（?seed=N で同じ結果になる）----
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- ゲームの状態 ----
  // chairs[番号] = true なら まだ そのいすがある
  // bank = 前のラウンドまでに「確定」した点 / rp = いまのラウンドで「ためている」点（ビリビリで 0 になる）
  function newGame(o) {
    o = o || {};
    const st = {
      n: o.chairs || 12, target: o.target || 40, maxShocks: o.maxShocks || 3,
      chairs: [], sitBy: [], score: [0, 0], shocks: [0, 0],
      setter: o.first ? 1 : 0,           // いま「しかける人」（0 か 1）
      turn: 0, round: 1, over: false, winner: -1, reason: '', hist: []
    };
    refill(st);
    return st;
  }
  function refill(st) {
    st.chairs = [false]; st.sitBy = [-1];
    for (let i = 1; i <= st.n; i++) { st.chairs.push(true); st.sitBy.push(-1); }
  }
  function left(st) { const a = []; for (let i = 1; i <= st.n; i++) if (st.chairs[i]) a.push(i); return a; }
  function total(st, p) { return st.score[p]; }

  // しかける人が trap 番、すわる人が sit 番を選んだ結果を進める
  // ルール：セーフなら番号ぶんの点・そのいすは消える／ビリビリならそれまでの点が ぜんぶ 0・ビリビリのいすは消えない
  //         いすがのこり1つ（ビリビリ確定）になったら、いすが12こにもどる（点はそのまま）
  function resolve(st, trap, sit) {
    if (st.over) throw new Error('もうゲームはおわってる');
    if (!(st.chairs[trap] && st.chairs[sit])) throw new Error('そのいすはもうない: ' + trap + '/' + sit);
    const setter = st.setter, sitter = 1 - setter;
    const ev = { turn: st.turn, round: st.round, setter, sitter, trap, sit, shock: trap === sit, gain: 0, lost: 0, roundEnd: null, lastChair: 0 };
    if (ev.shock) {
      ev.lost = st.score[sitter]; st.score[sitter] = 0; st.shocks[sitter]++;
      if (st.shocks[sitter] >= st.maxShocks) { st.over = true; st.winner = setter; st.reason = 'shocks'; }
    } else {
      st.chairs[sit] = false; st.sitBy[sit] = sitter;
      ev.gain = sit; st.score[sitter] += sit;
      if (st.score[sitter] >= st.target) { st.over = true; st.winner = sitter; st.reason = 'score'; }
      else if (left(st).length === 1) { ev.roundEnd = 'clear'; ev.lastChair = left(st)[0]; st.round++; refill(st); }
    }
    ev.over = st.over;
    st.hist.push(ev);
    st.setter = 1 - st.setter; st.turn++;
    return ev;
  }

  // ---- CPU の頭脳 ----
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const shockCost = k => [4, 12, 70][Math.min(k, 2)];   // ビリビリ1回ぶんの痛さ（3回目は負けなので大きい）

  // 「すわる人」から見たもうけの表。行=しかけた番号、列=すわった番号
  function buildMatrix(st, sitter) {
    const ch = left(st), op = 1 - sitter;
    const lead = total(st, sitter) - total(st, op);
    const fear = clamp(1 + lead / 50, 0.7, 1.4);        // リードしてるほどビリビリがこわい／おくれてると思いきる
    const hurt = (st.score[sitter] + shockCost(st.shocks[sitter])) * fear;   // ビリビリで ためた点が ぜんぶ 0
    const M = ch.map(t => ch.map(s => {
      if (s === t) return -hurt;
      let v = s;
      if (total(st, sitter) + s >= st.target) v += 60;  // この点で勝てる
      return v;
    }));
    return { ch, M };
  }

  // 行（しかける側・小さくしたい）と列（すわる側・大きくしたい）の混ぜ方を、まねっこ対戦をくり返して近づける
  function solve(M, iters) {
    const R = M.length, C = M[0].length;
    const rowPay = new Array(R).fill(0), colPay = new Array(C).fill(0), rc = new Array(R).fill(0), cc = new Array(C).fill(0);
    let r = 0, c = 0;
    for (let k = 0; k < iters; k++) {
      for (let i = 0; i < R; i++) rowPay[i] += M[i][c];
      for (let j = 0; j < C; j++) colPay[j] += M[r][j];
      rc[r]++; cc[c]++;
      r = 0; for (let i = 1; i < R; i++) if (rowPay[i] < rowPay[r]) r = i;
      c = 0; for (let j = 1; j < C; j++) if (colPay[j] > colPay[c]) c = j;
    }
    const nr = rc.map(x => x / iters), nc = cc.map(x => x / iters);
    return { row: nr, col: nc };
  }
  function pickW(w, rng) {   // 重みつきでえらぶ
    let s = 0; for (const x of w) s += x;
    let r = rng() * s;
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
    return w.length - 1;
  }
  function softmax(v, temp) {
    const m = Math.max(...v); const e = v.map(x => Math.exp((x - m) / temp));
    const s = e.reduce((a, b) => a + b, 0); return e.map(x => x / s);
  }
  // 相手のクセ：新しいほど重く数える（相手が すわった番号 / しかけた番号）
  function habit(st, opp, kind, ch) {
    const cnt = ch.map(() => 0.2); let n = 0, w = 1;
    for (let i = st.hist.length - 1; i >= 0; i--) {
      const e = st.hist[i];
      if (kind === 'sit' && e.sitter === opp) { const j = ch.indexOf(e.sit); if (j >= 0) cnt[j] += w; n++; w *= 0.92; }
      if (kind === 'trap' && e.setter === opp) { const j = ch.indexOf(e.trap); if (j >= 0) cnt[j] += w; n++; w *= 0.92; }
    }
    const s = cnt.reduce((a, b) => a + b, 0);
    return { p: cnt.map(x => x / s), n };
  }

  // level: 1=よわい 2=ふつう 3=つよい
  function cpuTrap(st, level, rng) {
    const me = st.setter, { ch, M } = buildMatrix(st, 1 - me);
    if (level <= 1) {                       // ほぼ でたらめ（ときどき大きい番号をねらう）
      if (rng() < 0.4) { const hi = ch.filter(x => x >= 7); if (hi.length) return hi[Math.floor(rng() * hi.length)]; }
      return ch[Math.floor(rng() * ch.length)];
    }
    const evU = M.map(row => row.reduce((a, b) => a + b, 0) / row.length);   // 相手がてきとうにすわると思ったときのもうけ
    if (level === 2) return ch[pickW(softmax(evU.map(x => -x), 5), rng)];
    const nash = solve(M, 500).row;
    const h = habit(st, 1 - me, 'sit', ch);
    const w = Math.min(0.5, h.n / 20);
    const colN = solve(M, 500).col;
    const pred = ch.map((_, j) => w * h.p[j] + (1 - w) * colN[j]);
    const ev = M.map(row => row.reduce((a, x, j) => a + x * pred[j], 0));
    const ex = softmax(ev.map(x => -x), 2.5);
    return ch[pickW(nash.map((x, i) => 0.5 * x + 0.5 * ex[i] + 1e-6), rng)];
  }
  function cpuSit(st, level, rng) {
    const me = 1 - st.setter, { ch, M } = buildMatrix(st, me);
    if (level <= 1) return ch[Math.floor(rng() * ch.length)];
    const evU = ch.map((_, j) => M.reduce((a, row) => a + row[j], 0) / M.length);
    if (level === 2) return ch[pickW(softmax(evU, 5), rng)];
    const sol = solve(M, 500);
    const h = habit(st, 1 - me, 'trap', ch);
    const w = Math.min(0.5, h.n / 20);
    const pred = ch.map((_, i) => w * h.p[i] + (1 - w) * sol.row[i]);
    const ev = ch.map((_, j) => M.reduce((a, row, i) => a + row[j] * pred[i], 0));
    const ex = softmax(ev, 2.5);
    return ch[pickW(sol.col.map((x, j) => 0.5 * x + 0.5 * ex[j] + 1e-6), rng)];
  }

  root.ChairCore = { mulberry32, newGame, left, total, resolve, cpuTrap, cpuSit, buildMatrix, solve };
  if (typeof module !== 'undefined') module.exports = root.ChairCore;
})(typeof window !== 'undefined' ? window : globalThis);
