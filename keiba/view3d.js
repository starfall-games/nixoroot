// ===============================================================
//  3D のレース画面（three.js r128）
//  ・engine.js の計算結果（0.1秒ごとの位置）を、なめらかにつないで見せるだけ
//  ・馬と騎手は、球と円柱を組み合わせて自分で作った（どこからもコピーしていない）。馬は骨入りの1つの形
//  ・スマホで重くならないように：影は丸い板・画面の細かさに上限・同じ形は使い回し
// ===============================================================
(function () {
  'use strict';
  const V = {};
  let renderer, scene, camera, W = 1, H = 1, T = null, startU = 0, res = null, field = null;
  let horses = [], trackGroup = null, gateGroup = null, clockT = 0, playing = false, speed = 1, camMode = 0;
  let onEnd = null, onTick = null, finishedShown = false;
  const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
  const camPos = new THREE.Vector3(0, 30, 80), camLook = new THREE.Vector3();

  // ---- コースの上の位置（u＝ゴールから進んだ内ラチの長さ, lane＝内ラチから外へ何 m） ----
  function pos(u, lane, out) {
    const C = T.C, R = T.R, L = T.L, a = Math.PI * R;
    u = ((u % C) + C) % C;
    let x, z, tx, tz;
    if (u < a) { const f = Math.PI / 2 - u / R; x = L / 2 + (R + lane) * Math.cos(f); z = (R + lane) * Math.sin(f); tx = Math.sin(f); tz = -Math.cos(f); }
    else if (u < a + L) { const d = u - a; x = L / 2 - d; z = -(R + lane); tx = -1; tz = 0; }
    else if (u < 2 * a + L) { const d = u - a - L; const f = -Math.PI / 2 - d / R; x = -L / 2 + (R + lane) * Math.cos(f); z = (R + lane) * Math.sin(f); tx = Math.sin(f); tz = -Math.cos(f); }
    else { const d = u - 2 * a - L; x = -L / 2 + d; z = R + lane; tx = 1; tz = 0; }
    if (T.turn === 'R') { x = -x; tx = -tx; }        // 右回りは左右反転
    out = out || {}; out.x = x; out.z = z; out.tx = tx; out.tz = tz; return out;
  }
  V.pos = (u, lane) => pos(u, lane);

  // ---- 共有する材料（色）と形 ----
  const MAT = {}, GEO = {};
  function lam(c) { return MAT[c] || (MAT[c] = new THREE.MeshLambertMaterial({ color: c })); }

  function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 2; return t; }

  // 勝負服のテクスチャ（色と模様の数字から作る）
  function silkTex(s) {
    return canvasTex(64, 64, (g, w, h) => {
      g.fillStyle = s.base; g.fillRect(0, 0, w, h); g.fillStyle = s.sub;
      switch (s.pat) {
        case 1: g.save(); g.translate(w / 2, h / 2); g.rotate(-0.8); g.fillRect(-w, -7, 2 * w, 14); g.restore(); break;                 // たすき
        case 2: for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 8, h); break;                                                          // 縦じま
        case 3: for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 8); break;                                                          // 横じま
        case 4: g.beginPath(); for (let x = 0; x <= w; x += 16) { g.lineTo(x, 26); g.lineTo(x + 8, 40); } g.lineTo(w, 48); g.lineTo(0, 48); g.fill(); break; // 山形
        case 5: for (let y = 6; y < h; y += 16) for (let x = 6 + (y / 16 % 2) * 8; x < w; x += 16) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); } break; // 玉あられ
        case 6: for (let y = 0; y < h; y += 16) for (let x = (y / 16 % 2) * 8; x < w; x += 16) { g.beginPath(); g.moveTo(x, y + 14); g.lineTo(x + 8, y); g.lineTo(x + 16, y + 14); g.fill(); } break; // うろこ
      }
    });
  }
  function numTex(no) {
    return canvasTex(64, 40, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#111'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(no, w / 2, h / 2 + 2); });
  }
  const COATS = [['#6b3e1f', '鹿毛'], ['#4a2a16', '黒鹿毛'], ['#8c4a22', '栗毛'], ['#2b1d15', '青鹿毛'], ['#a65a2a', '栃栗毛'], ['#b9b4ad', '芦毛'], ['#5a3420', '鹿毛']];

  // ===============================================================
  //  馬（2026-12-19 2代目で作り直し）：球・円柱を組み合わせた「1つの形」に、骨（ボーン）を入れて曲げる
  //  ・前は 15 個の部品（=1頭で15回描く）。いまは 馬1＋騎手2＋ゼッケン1＋影1 ＝ 5回
  //  ・脚は 肩/腰 → ひざ/飛節 → 球節 の3つの関節。首・頭・たてがみ・しっぽ3つ
  //  ・形はどの馬も同じものを使い回し、色（毛色・白い足・流星）だけ馬ごとに変える
  // ===============================================================
  const BONES = [   // [名前, 親, 位置(x前, y上, z横)] ※位置は「体の中の、休んでいる形」での場所
    ['root', -1, 0, 1.35, 0],
    ['neck', 0, 0.62, 1.52, 0], ['head', 1, 1.3, 2.0, 0], ['mane', 1, 0.83, 1.9, 0],
    ['tail0', 0, -0.86, 1.6, 0], ['tail1', 4, -1.05, 1.42, 0], ['tail2', 5, -1.16, 1.15, 0],
  ];
  const LEGS = [   // 前左・前右・後左・後右。x, z, 長さ（上・中・下）
    { n: 'FL', x: 0.54, z: 0.17, fore: true }, { n: 'FR', x: 0.54, z: -0.17, fore: true },
    { n: 'HL', x: -0.6, z: 0.17, fore: false }, { n: 'HR', x: -0.6, z: -0.17, fore: false },
  ];
  LEGS.forEach(L => {
    const top = L.fore ? 1.22 : 1.3, knee = L.fore ? 0.76 : 0.74, fet = 0.34;
    L.b0 = BONES.length; BONES.push([L.n + '0', 0, L.x, top, L.z]);
    L.b1 = BONES.length; BONES.push([L.n + '1', L.b0, L.x + (L.fore ? 0 : -0.06), knee, L.z]);
    L.b2 = BONES.length; BONES.push([L.n + '2', L.b1, L.x + (L.fore ? 0 : -0.06), fet, L.z]);
    L.top = top; L.knee = knee; L.fet = fet;
  });
  const BI = {}; BONES.forEach((b, i) => BI[b[0]] = i);
  // 色の種類：0 毛色・1 黒（たてがみ・しっぽ・ひづめ）・2 目・3 流星（顔の白）・4〜7 白い足（脚ごと・球節より下）・8〜11 脚の下（鹿毛などは黒い）・12 鼻先
  // 2026-12-19（3回目）：球の重ね合わせ → 「輪切りをつないだ形（ロフト）」に作り直し。胴・首・頭・脚が1本につながって、なめらか
  let HORSE_GEO = null;
  function buildHorseGeo() {
    const P = [], N = [], I = [], SI = [], SW = [], K = [], SH = [];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
    function push(g, wfn, kfn) {                          // g（インデックスつき）を足す。wfn(x,y,z,i)→[[骨,重み],…]、kfn→色の種類
      const base = P.length / 3, pa = g.attributes.position.array, na = g.attributes.normal.array;
      for (let i = 0; i < pa.length / 3; i++) {
        const x = pa[i * 3], y = pa[i * 3 + 1], z = pa[i * 3 + 2];
        P.push(x, y, z); N.push(na[i * 3], na[i * 3 + 1], na[i * 3 + 2]);
        const w = wfn(x, y, z, i); SI.push(w[0][0], w[1] ? w[1][0] : 0, 0, 0); SW.push(w[0][1], w[1] ? w[1][1] : 0, 0, 0);
        const k = kfn(x, y, z, i); K.push(k);
        // 毛のつや：上は少し明るく、おなか・脚の内がわは少し暗い（毛色にかける数）
        const ny = na[i * 3 + 1]; SH.push(k === 0 ? 0.9 + 0.16 * ny + Math.max(0, ny) * 0.06 : 1);
      }
      const ix = g.index.array; for (let i = 0; i < ix.length; i++) I.push(ix[i] + base);
    }
    // 輪切り（ロフト）：S＝[{c:[x,y,z], a: 縦の半分, b: 横の半分, p: 角ばり(2=だ円)}]、dir＝ 'x'（体）/'y'（脚）/'auto'（首・頭・しっぽ）
    function loft(S, seg, dir, sub) {
      if (sub) {                                         // 輪切りの間を、なめらかな曲線（カトマル・ロム）で sub 倍にふやす
        const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
        const out = [];
        for (let s = 0; s < S.length - 1; s++) for (let j = 0; j < sub; j++) {
          const t = j / sub, A = S[Math.max(0, s - 1)], B = S[s], C = S[s + 1], D = S[Math.min(S.length - 1, s + 2)];
          const f = k => cr(A[k] == null ? 1 : A[k], B[k] == null ? 1 : B[k], C[k] == null ? 1 : C[k], D[k] == null ? 1 : D[k], t);
          out.push({ c: [0, 1, 2].map(i => cr(A.c[i], B.c[i], C.c[i], D.c[i], t)), a: Math.max(0.01, f('a')), b: Math.max(0.01, f('b')), lo: f('lo'), p: B.p });
        }
        out.push(S[S.length - 1]); S = out;
      }
      const pos = [], idx = [], info = [];
      const side = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(), tg = new THREE.Vector3();
      for (let s = 0; s < S.length; s++) {
        const A = S[Math.max(0, s - 1)].c, B = S[Math.min(S.length - 1, s + 1)].c;
        tg.set(B[0] - A[0], B[1] - A[1], B[2] - A[2]).normalize();
        if (dir === 'y') { up.set(1, 0, 0); } else up.set(-tg.y, tg.x, 0).normalize();   // 進む向きに直角で「上（顔なら前）」
        const sc = S[s], pw = sc.p || 2;
        for (let k = 0; k < seg; k++) {
          const th = k / seg * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
          const ec = Math.sign(cs) * Math.pow(Math.abs(cs), 2 / pw), es = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / pw);
          const lo = sn < 0 && sc.lo ? sc.lo : 1;            // 下半分だけ大きさを変える（おなか・あご）
          pos.push(sc.c[0] + up.x * sc.a * es * lo + side.x * sc.b * ec, sc.c[1] + up.y * sc.a * es * lo + side.y * sc.b * ec, sc.c[2] + side.z * sc.b * ec);
          info.push([s / (S.length - 1), sn, cs]);
        }
      }
      for (let s = 0; s < S.length - 1; s++) for (let k = 0; k < seg; k++) {
        const a = s * seg + k, b = s * seg + (k + 1) % seg, c = a + seg, d = b + seg;
        idx.push(a, c, b, b, c, d);
      }
      // 両はしをふさぐ
      [[0, -1], [S.length - 1, 1]].forEach(([s, f]) => {
        const c = S[s].c; const ci = pos.length / 3; pos.push(c[0], c[1], c[2]); info.push([s ? 1 : 0, 0, 0]);
        for (let k = 0; k < seg; k++) { const a = s * seg + k, b = s * seg + (k + 1) % seg; if (f < 0) idx.push(ci, a, b); else idx.push(ci, b, a); }
      });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      g.info = info; return g;
    }
    const lerp = (a, b, t) => a + (b - a) * t, sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const R = BI.root;
    // ---- 胴：おしり（丸く高い）→ 背中（少し下がる）→ き甲（肩の上が高い）→ 胸（深い）。おなかは後ろへ向かって上がる ----
    const TORSO = [   // [x, 上, 下, 横の半分]
      [-1.0, 1.56, 1.40, 0.07], [-0.93, 1.64, 1.2, 0.2], [-0.78, 1.68, 1.1, 0.27], [-0.55, 1.66, 1.08, 0.29], [-0.3, 1.61, 1.1, 0.28],
      [-0.05, 1.6, 1.06, 0.29], [0.2, 1.62, 1.0, 0.29], [0.42, 1.68, 0.98, 0.27], [0.6, 1.66, 1.02, 0.23], [0.76, 1.56, 1.06, 0.18], [0.86, 1.44, 1.14, 0.11], [0.9, 1.36, 1.24, 0.04]];
    const torso = loft(TORSO.map(r => ({ c: [r[0], (r[1] + r[2]) / 2, 0], a: (r[1] - r[2]) / 2, b: r[3], p: 2.3 })), 18, 'x', 3);
    push(torso, () => [[R, 1]], () => 0);
    HORSE_TORSO = TORSO;
    // ---- 首：つけ根は太くて縦に長い。上はゆるい弓なり（たてがみの線） ----
    const nk = BI.neck, hd = BI.head;
    const NECK = [[0.42, 1.42, 0.34, 0.21], [0.62, 1.6, 0.3, 0.17], [0.84, 1.76, 0.24, 0.135], [1.04, 1.89, 0.19, 0.11], [1.2, 1.98, 0.15, 0.095], [1.29, 2.02, 0.12, 0.085]];
    const neck = loft(NECK.map(r => ({ c: [r[0], r[1], 0], a: r[2], b: r[3], p: 2.2 })), 14, 'auto', 2);
    push(neck, (x, y, z, i) => { const t = neck.info[i][0], w = sm(0.05, 0.4, t); return [[nk, w], [R, 1 - w]]; }, () => 0);
    // ---- 頭：ほお（あご）が大きく、鼻先へ細くなる。前の上がわ（顔）に流星 ----
    const HEAD = [[1.2, 2.06, 0.1, 0.08], [1.29, 2.0, 0.17, 0.11, 1.25], [1.4, 1.88, 0.15, 0.105, 1.1], [1.52, 1.75, 0.11, 0.085], [1.62, 1.64, 0.09, 0.075], [1.7, 1.56, 0.08, 0.07], [1.74, 1.51, 0.05, 0.05]];
    const head = loft(HEAD.map(r => ({ c: [r[0], r[1], 0], a: r[2], b: r[3], lo: r[4], p: 2.4 })), 14, 'auto', 2);
    push(head, () => [[hd, 1]], (x, y, z, i) => { const [t, sn, cs] = head.info[i]; return t > 0.78 ? 12 : (sn > 0.55 && Math.abs(cs) < 0.5 && t > 0.15 ? 3 : 0); });
    const part = (geo, at, rot, sc, wfn, kfn) => { const g = geo.index ? geo.clone() : geo.clone(); e3.set(rot[0], rot[1], rot[2]); q.setFromEuler(e3); m4.compose(v3.set(at[0], at[1], at[2]), q, s3.set(sc[0], sc[1], sc[2])); g.applyMatrix4(m4); push(g, wfn, kfn); };
    [0.065, -0.065].forEach(z => {
      part(new THREE.ConeGeometry(0.045, 0.17, 6), [1.24, 2.17, z], [z * 2, 0, 0.35], [1, 1, 0.7], () => [[hd, 1]], () => 0);   // 耳
      part(new THREE.SphereGeometry(1, 7, 5), [1.4, 1.97, z * 1.62], [0, 0, 0], [0.032, 0.03, 0.022], () => [[hd, 1]], () => 2);   // 目
      part(new THREE.SphereGeometry(1, 6, 4), [1.73, 1.55, z * 0.55], [0, 0, 0], [0.025, 0.02, 0.018], () => [[hd, 1]], () => 2);  // 鼻の穴
    });
    // ---- たてがみ：首の上の線にそった、うすいかべ（右に少したおれる）＋前髪 ----
    const MANE = NECK.map((r, s) => { const t = s / (NECK.length - 1); return { c: [r[0] - 0.05 * r[2], r[1] + r[2] * 0.92, -0.03], a: 0.06 + 0.03 * Math.sin(t * Math.PI), b: 0.03, p: 2 }; });
    const mane = loft(MANE, 6, 'auto');
    push(mane, (x, y, z, i) => { const t = mane.info[i][0], w = sm(0.0, 0.3, t); return [[BI.mane, w * 0.7], [nk, 1 - w * 0.7]]; }, () => 1);
    part(new THREE.ConeGeometry(0.05, 0.16, 6), [1.32, 2.06, 0], [0, 0, -2.3], [1, 1, 0.7], () => [[hd, 1]], () => 1);   // 前髪
    // ---- しっぽ：つけ根は細く、毛はふさっと広がって長い ----
    const TAIL = [[-0.97, 1.56, 0.05, 0.05], [-1.06, 1.5, 0.08, 0.07], [-1.15, 1.36, 0.11, 0.075], [-1.2, 1.16, 0.13, 0.07], [-1.22, 0.96, 0.12, 0.055], [-1.21, 0.8, 0.07, 0.03]];
    const tail = loft(TAIL.map(r => ({ c: [r[0], r[1], 0], a: r[2], b: r[3], p: 1.6 })), 8, 'auto', 2);
    push(tail, (x, y, z, i) => { const t = tail.info[i][0]; return t < 0.35 ? [[BI.tail0, 1 - sm(0.2, 0.35, t) * 0.5], [BI.tail1, sm(0.2, 0.35, t) * 0.5]] : t < 0.7 ? [[BI.tail1, 1 - sm(0.55, 0.7, t) * 0.5], [BI.tail2, sm(0.55, 0.7, t) * 0.5]] : [[BI.tail2, 1]]; }, () => 1);
    // ---- 脚：上は筋肉で太く、ひざから下は細い骨。球節がふくらみ、つなぎ→ひづめ ----
    LEGS.forEach((L, k) => {
      const z = L.z, F = L.fore, sock = 4 + k, low = 8 + k;
      const S = F ? [   // [x, y, 前後の半分, 横の半分]
        [0.5, 1.3, 0.17, 0.12], [0.55, 1.1, 0.13, 0.1], [0.55, 0.95, 0.1, 0.075], [0.54, 0.82, 0.07, 0.055], [0.54, 0.76, 0.068, 0.058], [0.54, 0.68, 0.05, 0.043],
        [0.54, 0.45, 0.046, 0.038], [0.54, 0.37, 0.058, 0.048], [0.55, 0.3, 0.05, 0.042], [0.58, 0.2, 0.043, 0.04], [0.6, 0.15, 0.05, 0.05]]
        : [[-0.5, 1.36, 0.24, 0.16], [-0.6, 1.12, 0.2, 0.13], [-0.66, 0.98, 0.12, 0.085], [-0.69, 0.84, 0.08, 0.06], [-0.69, 0.75, 0.075, 0.055], [-0.67, 0.66, 0.055, 0.043],
          [-0.66, 0.45, 0.05, 0.04], [-0.66, 0.37, 0.06, 0.05], [-0.65, 0.3, 0.05, 0.043], [-0.62, 0.2, 0.044, 0.04], [-0.6, 0.15, 0.05, 0.05]];
      const g = loft(S.map(r => ({ c: [r[0], r[1], z * (r[1] > 1 ? 0.85 : 1)], a: r[2], b: r[3], p: 2 })), 9, 'y');
      push(g, (x, y) => {
        if (y > L.knee + 0.08) { const w = sm(L.knee + 0.08, L.top + 0.05, y); return [[L.b0, 1 - w * 0.6], [R, w * 0.6]]; }   // 上のはしは胴となめらかに
        if (y > L.knee - 0.04) { const w = sm(L.knee - 0.04, L.knee + 0.08, y); return [[L.b1, 1 - w], [L.b0, w]]; }
        if (y > L.fet + 0.03) { const w = sm(L.fet + 0.03, L.fet + 0.1, y); return [[L.b2, 1 - w], [L.b1, w]]; }
        return [[L.b2, 1]];
      }, (x, y) => y < L.fet + 0.04 ? sock : y < L.knee - 0.02 ? low : 0);
      // ひづめ（黒）
      part(new THREE.CylinderGeometry(0.052, 0.07, 0.13, 9), [F ? 0.62 : -0.58, 0.07, z], [0, 0, 0.2], [1.1, 1, 1], () => [[L.b2, 1]], () => 1);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    g.setIndex(I); g.computeBoundingSphere(); g.boundingSphere.radius += 1.5;   // 脚を動かしても消えないように少し大きく
    HORSE_GEO = { g, kind: K, shade: SH };
    return HORSE_GEO;
  }
  let HORSE_TORSO = null;
  // ---- ゼッケン（2026-12-19）：鞍の下にかけた布。背中の形にそって曲がり、両わきは下に垂れて、走るとゆれる ----
  // 形は全員同じ（位置だけ馬ごとにコピーしてゆらす）。テクスチャ：白い布・わく色のふち・両わきに馬番・まん中に鞍
  const CL = { x0: -0.34, x1: 0.2, nu: 9, nv: 18 };
  function buildClothGeo() {
    const T = HORSE_TORSO, prof = x => { let k = 0; while (k < T.length - 2 && T[k + 1][0] < x) k++; const a = T[k], b = T[k + 1], t = (x - a[0]) / (b[0] - a[0]); return [0, 1, 2, 3].map(i => a[i] + (b[i] - a[i]) * t); };
    const pw = 2.3, pe = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e);
    const P = [], U = [], H = [], idx = [], ARC = 0.55, PHI = 1.25, HANG = 0.34;
    for (let j = 0; j <= CL.nv; j++) {
      const s = -1 + 2 * j / CL.nv;
      for (let i = 0; i <= CL.nu; i++) {
        const u = i / CL.nu, x = CL.x0 + (CL.x1 - CL.x0) * u, [, top, bot, w] = prof(x);
        const cy = (top + bot) / 2, a = (top - bot) / 2;
        const ph = Math.max(-1, Math.min(1, s / ARC)) * PHI, th = Math.PI / 2 - ph;
        let y = cy + a * pe(Math.sin(th), pw) * 1.02 + 0.015, z = w * pe(Math.cos(th), pw) * 1.04 + Math.sign(Math.cos(th)) * 0.012;
        let hang = 0;
        if (Math.abs(s) > ARC) { hang = (Math.abs(s) - ARC) / (1 - ARC); y -= hang * HANG; z += Math.sign(s) * hang * 0.03; }
        P.push(x, y - 1.35, z); U.push(u, 1 - j / CL.nv); H.push(hang);
      }
    }
    for (let j = 0; j < CL.nv; j++) for (let i = 0; i < CL.nu; i++) { const a = j * (CL.nu + 1) + i, b = a + 1, c = a + CL.nu + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(idx); g.computeVertexNormals();
    g.hang = H; return g;
  }
  function clothTex(no, trim) {
    return canvasTex(256, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
            const rr = (x, y, ww, hh, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + ww, y, x + ww, y + hh, r); g.arcTo(x + ww, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + ww, y, r); g.closePath(); };
      rr(2, 2, w - 4, h - 4, 30); g.fillStyle = '#f3f1ea'; g.fill();
      g.lineWidth = 7; g.strokeStyle = trim; rr(8, 8, w - 16, h - 16, 26); g.stroke();
      g.lineWidth = 2; g.strokeStyle = '#2a2a2a'; rr(15, 15, w - 30, h - 30, 20); g.stroke();
      // 鞍（まん中の茶色）と腹帯
      g.fillStyle = '#3a2416'; rr(w * 0.34, h * 0.36, w * 0.46, h * 0.28, 12); g.fill();
      g.fillStyle = '#5a3a24'; g.fillRect(w * 0.6, 0, w * 0.05, h);
      // 馬番：両わき。それぞれ「背中の方が上」になる向き
      g.fillStyle = '#111'; g.font = `bold ${String(no).length > 1 ? 70 : 84}px sans-serif`;   // 布は横に1.4倍のびて見えるので、字は横を0.72にする g.textAlign = 'center'; g.textBaseline = 'middle';
      g.save(); g.translate(w * 0.37, h * 0.85); g.scale(0.72, 1); g.fillText(no, 0, 4); g.restore();
      g.save(); g.translate(w * 0.37, h * 0.15); g.scale(-0.72, 1); g.fillText(no, 0, 4); g.restore();
    });
  }
  // 馬ごとの色：毛色（つやの濃淡つき）・脚の下（鹿毛は黒）・白い足（0〜4本）・流星
  function horseColors(hx) {
    const H = HORSE_GEO, n = H.kind.length, arr = new Float32Array(n * 3), ci = hx % COATS.length;
    const coat = new THREE.Color(COATS[ci][0]), gray = ci === 5, chest = ci === 2 || ci === 4;   // 芦毛・栗毛は脚の下も毛色
    const dark = gray ? new THREE.Color('#77716b') : chest ? new THREE.Color('#5a2e14') : new THREE.Color('#15100c'), white = new THREE.Color('#f1ede6'), eye = new THREE.Color('#0b0806');
    const pts = gray ? new THREE.Color('#8f8a84') : chest ? coat : new THREE.Color('#1e1610');
    const muzzle = gray ? new THREE.Color('#6f6a66') : coat.clone().multiplyScalar(0.55);
    const socks = [(hx >> 4) % 5 === 0, (hx >> 6) % 6 === 0, (hx >> 8) % 3 === 0, (hx >> 10) % 4 === 0], blaze = (hx >> 12) % 3 === 0;
    const tmp = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const k = H.kind[i];
      let c = k === 1 ? dark : k === 2 ? eye : k === 12 ? (blaze ? white : muzzle) : k === 3 ? (blaze ? white : coat) : k >= 8 ? pts : k >= 4 ? (socks[k - 4] ? white : pts) : coat;
      if (k === 0) { tmp.copy(coat).multiplyScalar(H.shade[i]); c = tmp; }
      arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
    }
    return new THREE.BufferAttribute(arr, 3);
  }
  // 騎手：勝負服（服とうで）＋ ほか（帽子＝わくの色・白いズボン・黒い長ぐつ）
  let JOCKEY_GEO = null;
  function buildJockeyGeo() {
    const mk = () => ({ P: [], N: [], U: [], I: [], K: [] });
    const silk = mk(), rest = mk();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
    function add(T, geo, at, rot, sc, kind) {
      const g = geo.clone(); e3.set(rot[0], rot[1], rot[2]); q.setFromEuler(e3); m4.compose(v3.set(at[0], at[1], at[2]), q, s3.set(sc[0], sc[1], sc[2])); g.applyMatrix4(m4);
      const base = T.P.length / 3, pa = g.attributes.position.array, na = g.attributes.normal.array, ua = g.attributes.uv.array;
      for (let i = 0; i < pa.length / 3; i++) { T.P.push(pa[i * 3], pa[i * 3 + 1], pa[i * 3 + 2]); T.N.push(na[i * 3], na[i * 3 + 1], na[i * 3 + 2]); T.U.push(ua[i * 2], ua[i * 2 + 1]); T.K.push(kind); }
      const ix = g.index.array; for (let i = 0; i < ix.length; i++) T.I.push(ix[i] + base);
    }
    const sph = (w, h) => new THREE.SphereGeometry(1, w || 12, h || 8);
    const limb = (a, b, r0, r1) => {                     // a から b への円柱（うで・あし）
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
      const g = new THREE.CylinderGeometry(r1, r0, len, 7); g.translate(0, len / 2, 0);
      const dir = new THREE.Vector3(dx, dy, dz).normalize(); const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const e = new THREE.Euler().setFromQuaternion(qq); return [g, a, [e.x, e.y, e.z]];
    };
    // 前かがみの体（モンキー乗り）
    add(silk, sph(14, 10), [0.12, 2.2, 0], [0, 0, -0.32], [0.27, 0.16, 0.17], 0);
    [1, -1].forEach(s => {
      const [g1, a1, r1] = limb([0.3, 2.27, 0.15 * s], [0.56, 2.04, 0.13 * s], 0.055, 0.05); add(silk, g1, a1, r1, [1, 1, 1], 0);
      const [g2, a2, r2] = limb([0.56, 2.04, 0.13 * s], [0.8, 1.98, 0.09 * s], 0.045, 0.04); add(silk, g2, a2, r2, [1, 1, 1], 0);
      add(rest, sph(6, 4), [0.82, 1.98, 0.09 * s], [0, 0, 0], [0.045, 0.045, 0.045], 2);                     // 手ぶくろ
      const [g3, a3, r3] = limb([-0.06, 2.12, 0.14 * s], [0.24, 1.9, 0.27 * s], 0.085, 0.07); add(rest, g3, a3, r3, [1, 1, 1], 1);   // ふともも
      const [g4, a4, r4] = limb([0.24, 1.9, 0.27 * s], [0.08, 1.62, 0.25 * s], 0.065, 0.05); add(rest, g4, a4, r4, [1, 1, 1], 2);   // 長ぐつ
    });
    add(rest, sph(12, 8), [0.43, 2.37, 0], [0, 0, 0], [0.12, 0.12, 0.11], 3);    // 帽子（わくの色）
    add(rest, sph(8, 6), [0.47, 2.31, 0], [0, 0, 0], [0.1, 0.09, 0.095], 4);     // 顔
    const out = T => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(T.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(T.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T.U, 2)); g.setIndex(T.I); return g; };
    JOCKEY_GEO = { silk: out(silk), rest: out(rest), restKind: rest.K };
    return JOCKEY_GEO;
  }
  function jockeyColors(capColor) {
    const K = JOCKEY_GEO.restKind, arr = new Float32Array(K.length * 3);
    const C = [new THREE.Color('#fff'), new THREE.Color('#f4f4f0'), new THREE.Color('#1a1a1a'), new THREE.Color(capColor), new THREE.Color('#d9a982')];
    for (let i = 0; i < K.length; i++) { const c = C[K[i]]; arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    return new THREE.BufferAttribute(arr, 3);
  }

  // ---- 馬を1頭作る ----
  function makeHorse(h, idx) {
    const g = new THREE.Group();
    let hx = 0; for (const c of h.id) hx = (hx * 17 + c.charCodeAt(0)) >>> 0;
    if (!HORSE_GEO) { buildHorseGeo(); buildJockeyGeo();
      GEO.cloth = buildClothGeo();
      GEO.shadow = new THREE.PlaneGeometry(2.8, 1.1); GEO.shadow.rotateX(-Math.PI / 2);
      MAT.shadow = new THREE.MeshBasicMaterial({ map: canvasTex(64, 32, (c, w, hh) => { const gr = c.createRadialGradient(w / 2, hh / 2, 2, w / 2, hh / 2, w / 2); gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, hh); }), transparent: true, depthWrite: false });
      MAT.horse = new THREE.MeshLambertMaterial({ vertexColors: true, skinning: true });
      MAT.jrest = new THREE.MeshLambertMaterial({ vertexColors: true });
    }
    // 形（位置・骨）は全員で共有、色だけ馬ごと
    const geo = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) geo.setAttribute(k, HORSE_GEO.g.attributes[k]);
    geo.setIndex(HORSE_GEO.g.index); geo.boundingSphere = HORSE_GEO.g.boundingSphere;
    geo.setAttribute('color', horseColors(hx));
    const mesh = new THREE.SkinnedMesh(geo, MAT.horse);
    const bones = BONES.map(b => { const o = new THREE.Bone(); o.name = b[0]; return o; });
    BONES.forEach((b, i) => { const p = b[1]; if (p < 0) { bones[i].position.set(b[2], b[3], b[4]); mesh.add(bones[i]); } else { bones[i].position.set(b[2] - BONES[p][2], b[3] - BONES[p][3], b[4] - BONES[p][4]); bones[p].add(bones[i]); } });
    mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
    mesh.frustumCulled = true;
    g.add(mesh);
    // 騎手（馬の背中で、上下のゆれを少しだけ受ける）
    const jk = new THREE.Group(); g.add(jk);
    const silkM = new THREE.MeshLambertMaterial({ map: silkTex(h.silk) });
    jk.add(new THREE.Mesh(JOCKEY_GEO.silk, silkM));
    const jg = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) jg.setAttribute(k, JOCKEY_GEO.rest.attributes[k]); jg.setIndex(JOCKEY_GEO.rest.index);
    jg.setAttribute('color', jockeyColors(KB.WAKU_COLORS[h.waku - 1])); jk.add(new THREE.Mesh(jg, MAT.jrest));
    // ゼッケン（馬番）
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', GEO.cloth.attributes.position.clone()); for (const k of ['normal', 'uv']) cg.setAttribute(k, GEO.cloth.attributes[k]); cg.setIndex(GEO.cloth.index); cg.computeBoundingSphere();
    const cloth = new THREE.Mesh(cg, new THREE.MeshLambertMaterial({ map: clothTex(h.no, KB.WAKU_COLORS[h.waku - 1] === '#f4f4f4' ? '#9a9a9a' : KB.WAKU_COLORS[h.waku - 1]), alphaTest: 0.5, side: THREE.DoubleSide })); bones[0].add(cloth);   // 背中の骨につける
    const sh = new THREE.Mesh(GEO.shadow, MAT.shadow); sh.position.y = 0.03; g.add(sh);
    if (h.own) {                                         // 馬主モード：自分の馬の上に、オレンジの三角の目じるし
      const mk = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.7, 4), new THREE.MeshBasicMaterial({ color: '#ff7a00' })); mk.rotation.x = Math.PI; mk.position.y = 3.3; g.add(mk); g.userData_mk = mk;
    }
    const B = {}; bones.forEach(b => B[b.name] = b);
    g.userData = { B, jk, cloth, phase: (hx % 100) / 100, tail: [0, 0, 0], tailV: [0, 0, 0], mane: 0, pitch: 0, pitchV: 0, t: 0 };
    return g;
  }

  // ---- 走るうごき（ギャロップ＝4拍子で、4本とも地面からはなれる時間がある） ----
  // 着地の順：左後 → 右後 → 左前 → 右前（右手前）→ 空中
  const FOOT = { HL: 0.0, HR: 0.09, FL: 0.29, FR: 0.38 }, STANCE = 0.26;
  const smooth = s => s * s * (3 - 2 * s);
  function animHorse(g, v, dt) {
    const d = g.userData, B = d.B;
    d.t += dt;
    const amp = Math.min(1, v / 14);
    if (amp > 0.02) d.phase = (d.phase + v * dt / 6.9) % 1;        // 1完歩 ≒ 6.9m
    const p = d.phase, TAU = Math.PI * 2;
    for (const L of LEGS) {
      const q = (p - FOOT[L.n] + 1) % 1;
      const A1 = L.fore ? 0.6 : 0.5, A2 = L.fore ? 0.55 : 0.62;    // 前へのばす角度・うしろへける角度
      let a, mid, low;
      if (q < STANCE) {                                   // 地面をけっている（脚はまっすぐ、前→うしろ）
        const s = q / STANCE; a = A1 - (A1 + A2) * s; mid = 0; low = -0.35 * Math.sin(Math.PI * s);
      } else {                                            // 空中で前へもどす（ひざをたたむ）
        const s = (q - STANCE) / (1 - STANCE), f = Math.sin(Math.PI * Math.min(1, s * 1.15));
        a = -A2 + (A1 + A2) * smooth(s); mid = L.fore ? -1.7 * f : 0.95 * f; low = (L.fore ? -0.9 : -0.7) * f;
      }
      B[L.n + '0'].rotation.z = a * amp; B[L.n + '1'].rotation.z = mid * amp; B[L.n + '2'].rotation.z = low * amp;
    }
    // 体：空中のときいちばん高い・前脚がつくと前がしずむ・首は前脚の着地で下がる
    const lift = Math.cos(TAU * (p - 0.8)) * 0.09 * amp;
    const pitch = -0.065 * Math.sin(TAU * (p - 0.2)) * amp;
    B.root.position.y = 1.35 + lift - 0.04 * amp;
    B.root.rotation.z = pitch;
    B.neck.rotation.z = -0.17 * Math.sin(TAU * (p - 0.32)) * amp - 0.06 * amp;   // 首を大きくふって走る（前脚の着地で下がる）
    B.head.rotation.z = 0.09 * Math.sin(TAU * (p - 0.32)) * amp + 0.05 * amp;
    // たてがみ・しっぽ：体のうごきに少しおくれてついてくる（ばねのように）
    const pv = (pitch - d.pitch) / Math.max(dt, 1e-3); d.pitch = pitch;
    const k = 1 - Math.exp(-dt * 9);
    const tt = [-0.45 * amp + 0.05 + pv * 0.05, -0.3 * amp + pv * 0.04, -0.2 * amp + Math.sin(d.t * 9) * 0.06 * amp];   // マイナス＝しっぽが上がる
    for (let i = 0; i < 3; i++) { d.tail[i] += (tt[i] - d.tail[i]) * k; B['tail' + i].rotation.z = d.tail[i]; B['tail' + i].rotation.x = Math.sin(d.t * 6.5 + i) * 0.08 * amp; }
    d.mane += ((Math.sin(d.t * 17) * 0.25 + pv * 0.03) * amp - d.mane) * k;
    B.mane.rotation.x = d.mane;
    // 騎手：馬よりゆれない（ひざでうける）。直線では体を前後にふって追う
    d.jk.position.y = lift * 0.35;
    // ゼッケンのゆれ：垂れている所ほど、うしろへなびいて、体の上下でぱたぱたする（画質「軽い」では動かさない）
    if (V.quality !== 'low' && d.cloth) {
      const A = d.cloth.geometry.attributes.position, R0 = GEO.cloth.attributes.position.array, Hh = GEO.cloth.hang, arr = A.array;
      const back = -0.05 * amp, flap = Math.sin(TAU * (p - 0.9)) * 0.035 * amp, out = Math.cos(TAU * p) * 0.012 * amp;
      for (let i = 0; i < Hh.length; i++) { const hh = Hh[i]; if (!hh) continue; const h2 = hh * hh;
        arr[i * 3] = R0[i * 3] + back * h2; arr[i * 3 + 1] = R0[i * 3 + 1] + flap * h2; arr[i * 3 + 2] = R0[i * 3 + 2] + Math.sign(R0[i * 3 + 2]) * out * h2; }
      A.needsUpdate = true;
    }
    d.jk.position.x = Math.sin(TAU * (p - 0.35)) * 0.03 * amp * (d.push ? 2.5 : 1);
    d.jk.rotation.z = d.push ? Math.sin(TAU * (p - 0.35)) * 0.06 : 0;
  }

  // ---- コース・スタンド・木などを作る ----
  function ribbon(lane0, lane1, y, mat, step) {      // コースにそった帯（芝・ダート）
    const pts = [], idx = [], uv = []; step = step || 4;
    const n = Math.ceil(T.C / step);
    for (let k = 0; k <= n; k++) {
      const u = k * T.C / n; const a = pos(u, lane0), b = pos(u, lane1);
      pts.push(a.x, y, a.z, b.x, y, b.z); uv.push(u / 12, 0, u / 12, 1);
      if (k < n) { const i = k * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.material.side = THREE.DoubleSide; return m;
  }
  function fence(lane, hgt, mat) {                    // ラチ（白い柵）：たての帯
    const pts = [], idx = [], n = Math.ceil(T.C / 4);
    for (let k = 0; k <= n; k++) { const a = pos(k * T.C / n, lane); pts.push(a.x, hgt - 0.12, a.z, a.x, hgt, a.z); if (k < n) { const i = k * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: mat, side: THREE.DoubleSide }));
  }
  // 使いおわった 3D の物を GPU から消す（スマホで何レースも見るとメモリがたまるので）。
  // 共有している色（MAT）は消さない。共有の形は消しても、次に使うとき自動でまた送られる
  function disposeTree(root) {
    const shared = new Set(Object.values(MAT));
    root.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.skeleton) o.skeleton.dispose();
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) if (!shared.has(m)) { if (m.map) m.map.dispose(); m.dispose(); }
    });
  }
  function buildTrack(race) {
    if (trackGroup) { scene.remove(trackGroup); disposeTree(trackGroup); }
    const G = trackGroup = new THREE.Group();
    const wet = race.going !== '良';
    // 地面
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), lam(wet ? '#3f6b35' : '#4c8a3c')); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; G.add(ground);
    // 芝（刈り目のしま）
    const turfTex = canvasTex(64, 64, (g, w, h) => { g.fillStyle = wet ? '#3b7d34' : '#47a03c'; g.fillRect(0, 0, w, h); g.fillStyle = wet ? '#357330' : '#3f9436'; g.fillRect(0, 0, w / 2, h); });
    turfTex.wrapS = turfTex.wrapT = THREE.RepeatWrapping;
    G.add(ribbon(-1, 28, 0.01, new THREE.MeshLambertMaterial({ map: turfTex })));
    // 内側のダートコース
    G.add(ribbon(-24, -4, 0.0, lam(wet ? '#6b4a30' : '#9a7350')));
    // ラチ
    G.add(fence(-0.6, 1.0, '#ffffff')); G.add(fence(28.5, 1.1, '#ffffff'));
    // ゴール板と、ハロン棒（残り200mごと）
    const goal = pos(0, -1.2);
    const gp = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 6, 6), lam('#ffffff')); gp.position.set(goal.x, 3, goal.z); G.add(gp);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.12, 16), lam('#e23')); disc.rotation.x = Math.PI / 2; disc.position.set(goal.x, 6, goal.z); disc.lookAt(goal.x + goal.tz, 6, goal.z - goal.tx); disc.rotateX(Math.PI / 2); G.add(disc);
    const pole = new THREE.CylinderGeometry(0.1, 0.1, 2.2, 5);
    for (let m = 200; m < Math.min(T.C, 2400); m += 200) { const p = pos(-m, -1.2); const pm = new THREE.Mesh(pole, lam(m % 400 ? '#e33' : '#fff')); pm.position.set(p.x, 1.1, p.z); G.add(pm); }
    // スタンド（ホームの直線の外）
    const stLen = Math.min(T.L * 1.1, 420);
    const crowd = canvasTex(256, 64, (g, w, h) => { g.fillStyle = '#556'; g.fillRect(0, 0, w, h); const cs = ['#e44', '#fff', '#36c', '#fc3', '#333', '#7c4', '#f8a', '#999']; for (let i = 0; i < 2600; i++) { g.fillStyle = cs[(i * 7) % cs.length]; g.fillRect((i * 37) % w, (i * 13 + (i >> 8)) % h, 2, 2); } });
    crowd.wrapS = THREE.RepeatWrapping; crowd.repeat.set(stLen / 40, 1);
    const stand = new THREE.Group();
    const steps = new THREE.Mesh(new THREE.BoxGeometry(stLen, 0.1, 26), new THREE.MeshLambertMaterial({ map: crowd }));
    steps.rotation.x = -0.45; steps.position.set(0, 8, 13); stand.add(steps);
    const back = new THREE.Mesh(new THREE.BoxGeometry(stLen, 24, 4), lam('#c9ccd3')); back.position.set(0, 12, 26); stand.add(back);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(stLen, 1, 30), lam('#e8eaee')); roof.position.set(0, 24, 14); roof.rotation.x = 0.12; stand.add(roof);
    const vision = new THREE.Mesh(new THREE.BoxGeometry(60, 14, 1), lam('#14181f')); vision.position.set(0, 9, -T.R * 2 + 60); // 内側の大きい画面（ターフビジョン風）
    const mid = pos(-T.L * 0.45, 40); stand.position.set(mid.x, 0, mid.z);
    if (mid.z < 0) stand.rotation.y = Math.PI;
    G.add(stand);
    // 木（1回で描ける InstancedMesh）
    const treeG = new THREE.ConeGeometry(4, 11, 6); treeG.translate(0, 5.5, 0);
    const trees = new THREE.InstancedMesh(treeG, lam('#2f5e2a'), 140); const m4 = new THREE.Matrix4();
    for (let i = 0; i < 140; i++) {
      let x, z; if (i < 60) { const p = pos(i / 60 * T.C + 40, 95 + (i % 3) * 14); x = p.x; z = p.z; } else { const p = pos(i / 80 * T.C + T.C / 2, 75 + (i % 4) * 12); x = p.x; z = p.z; if (Math.abs(z) > T.R + 30 && Math.abs(x) < T.L * 0.6 && Math.sign(z) === Math.sign(mid.z)) { x = 0; z = 0; } }
      const s = 0.7 + ((i * 53) % 10) / 15; m4.makeScale(s, s, s); m4.setPosition(x, 0, z); trees.setMatrixAt(i, m4);
    }
    G.add(trees);
    // 池（内馬場）
    const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 24), lam('#3d7fb0')); pond.rotation.x = -Math.PI / 2; pond.scale.set(T.L * 0.25, T.R * 0.35, 1); pond.position.set(0, 0.02, 0); G.add(pond);
    scene.add(G);
    // ゲート（スタートの位置）
    if (gateGroup) { scene.remove(gateGroup); disposeTree(gateGroup); }
    gateGroup = new THREE.Group();
    const n = field.length, gBox = new THREE.BoxGeometry(3.4, 2.6, 0.15), gm = lam('#e9e9e9');
    const top = pos(startU, 1), dir = Math.atan2(-top.tz, top.tx);
    for (let k = 0; k <= n; k++) { const p = pos(startU - 0.5, 0.5 + k * 1.05); const b = new THREE.Mesh(gBox, gm); b.position.set(p.x, 1.3, p.z); b.rotation.y = dir; gateGroup.add(b); }
    const p0 = pos(startU - 0.5, 0.5), p1 = pos(startU - 0.5, 0.5 + n * 1.05);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, n * 1.05 + 1), lam('#2a6bd1')); beam.position.set((p0.x + p1.x) / 2, 2.8, (p0.z + p1.z) / 2); beam.rotation.y = dir; gateGroup.add(beam);
    scene.add(gateGroup);
  }

  // ---- 初期化 ----
  V.init = function (canvas) {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, V.quality === 'low' ? 1 : 1.5));
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#9fd0f2'); scene.fog = new THREE.Fog('#b9dcf2', 250, 1400);
    camera = new THREE.PerspectiveCamera(45, 1, 0.5, 2500);
    V.camera = camera; V.scene = scene; V.render = () => renderer.render(scene, camera);   // テスト用（近くで馬を見る）
    scene.add(new THREE.HemisphereLight('#dff1ff', '#4d6b3a', 0.85));
    const sun = new THREE.DirectionalLight('#fff6e0', 0.75); sun.position.set(200, 400, 150); scene.add(sun);
    V.resize();
  };
  V.resize = function () { if (!renderer) return; const c = renderer.domElement; W = c.clientWidth || innerWidth; H = c.clientHeight || innerHeight; renderer.setSize(W, H, false); camera.aspect = W / H;
    // 縦向きのスマホ：横がせまくて馬が画面の外に出るので、たての画角を広げて横の見える広さをたもつ
    baseFov = camera.aspect < 0.9 ? Math.min(66, 2 * Math.atan(Math.tan(22.5 * Math.PI / 180) * 0.9 / camera.aspect) * 180 / Math.PI) : 45; camera.fov = baseFov;
    camera.updateProjectionMatrix(); };

  // ---- レースをセット ----
  V.load = function (race, fld, result, cb) {
    T = result.track; startU = result.startU; res = result; field = fld;
    horses.forEach(h => { scene.remove(h); disposeTree(h); }); horses = [];
    buildTrack(race);
    fld.forEach((h, i) => { const g = makeHorse(h, i); scene.add(g); horses.push(g); });
    clockT = -1.6; playing = true; speed = 1; finishedShown = false; onEnd = cb.end; onTick = cb.tick;
    V.place(0); snapCam = true;
  };
  let snapCam = true;
  // t 秒の位置に馬を置く（0.1秒ごとの記録のあいだをなめらかにつなぐ）
  const P = {};
  V.state = function (t) {
    const fr = res.frames, k = Math.max(0, Math.min(fr.length - 2, Math.floor(t / res.dt))), w = Math.max(0, Math.min(1, t / res.dt - k));
    const a = fr[k], b = fr[k + 1], n = field.length, out = [];
    for (let i = 0; i < n; i++) out.push({ x: a[i * 3] + (b[i * 3] - a[i * 3]) * w, lane: a[i * 3 + 1] + (b[i * 3 + 1] - a[i * 3 + 1]) * w, v: a[i * 3 + 2] + (b[i * 3 + 2] - a[i * 3 + 2]) * w });
    return out;
  };
  V.place = function (dt) {
    const st = V.state(Math.max(0, clockT));
    st.forEach((s, i) => {
      const g = horses[i]; pos(startU + s.x, s.lane, P);
      g.position.set(P.x, 0, P.z); g.rotation.y = Math.atan2(-P.tz, P.tx);
      g.userData.push = res.D - s.x < 420 && clockT > 0;   // 直線は騎手が追う
      animHorse(g, clockT > 0 ? s.v : 0, dt);
    });
    return st;
  };

  // ---- カメラ（2026-12-19 作り直し）：テレビ中継のように「カット」を切りかえる ----
  //  ・どのカットにするかは「時間」と「先頭の残り距離」だけで決める（同じ時間なら同じ絵。G.seek でたしかめられる）
  //  ・カットが変わるときはパッと切りかえ、カットの中では馬についていく
  //  道中：先頭集団 → 中団 → 後方 → 正面 → 上空 を 6.5 秒ずつ。3〜4コーナーは高い所から。直線は横から並走 → 残り 260m から正面寄り
  const SHOTS = { gate: 'スタート', lead: '先頭集団', pack: '中団', rear: '後方', head: '正面から', heli: '上空から', corner: '3〜4コーナー', stretch: '最後の直線', front: 'ゴール前', win: '1着', side: '横から', top: '上から' };
  const ROUND = ['lead', 'pack', 'rear', 'head', 'heli'];
  let lastShot = '', baseFov = 45;
  function pickShot(left) {
    if (camMode === 1) return 'side';
    if (camMode === 2) return 'top';
    if (clockT < 3) return 'gate';
    if (left <= -8) return 'win';
    if (left <= 260) return 'front';
    if (left <= T.L + 20) return 'stretch';
    if (left <= T.L + 330) return 'corner';
    return ROUND[Math.floor((clockT - 3) / 6.5) % ROUND.length];
  }
  function director(st, dt) {
    const D = res.D, n = st.length;
    const sorted = st.map((s, i) => i).sort((a, b) => st[b].x - st[a].x), lead = sorted[0];
    const avgX = (from, to) => { let s = 0, c = 0; for (let k = Math.max(0, from); k <= Math.min(n - 1, to); k++) { s += st[sorted[k]].x; c++; } return s / c; };
    const front = st[lead].x, left = D - front;
    const shot = pickShot(left);
    let cp, lk, py, ly = 1.5, fov = 1;                  // fov：1＝ふつう、小さいほど望遠（大きく写る）
    const at = (x, lane) => pos(startU + x, lane);
    switch (shot) {
      case 'gate': { cp = at(25, -14); lk = at(0, 8); py = 7; break; }
      case 'lead': { const x = avgX(0, 2); cp = at(x + 3, 36); lk = at(x - 1, 5); py = 5.5; fov = 0.62; break; }
      case 'pack': { const m = n >> 1, x = avgX(m - 2, m + 1); cp = at(x + 2, 34); lk = at(x, 5); py = 5; fov = 0.62; break; }
      case 'rear': { const x = avgX(n - 3, n - 1); cp = at(x - 13, 17); lk = at(x + 5, 5); py = 3.8; fov = 0.62; break; }
      case 'head': { const x = avgX(0, 3); cp = at(x + 34, 9); lk = at(x - 4, 6); py = 2.8; fov = 0.42; break; }
      case 'heli': { const x = avgX(0, n - 1); cp = at(x + 22, 40); lk = at(x, 7); py = 26; fov = 0.8; break; }
      case 'corner': { const x = avgX(0, 5); cp = at(x + 16, 42); lk = at(x - 2, 6); py = 20; fov = 0.7; break; }
      case 'stretch': { cp = at(front - 2, 26); lk = at(front - 6, 4); py = 5.5; fov = 0.72; break; }
      case 'front': { cp = at(front + 20, 17); lk = at(front - 3, 5); py = 3.4; fov = 0.62; break; }
      case 'win': { const w = res.order[0], x = st[w].x; cp = at(x + 4, st[w].lane + 14); lk = at(x, st[w].lane); py = 3.5; fov = 0.8; break; }
      case 'side': { const x = avgX(0, 5); cp = at(x + 4, 34); lk = at(x + 2, 5); py = 8.5; break; }
      default: { const x = avgX(0, 5); cp = at(x, 8); cp.z += 0.1; lk = at(x, 8); py = 140; }   // top
    }
    if (shot !== lastShot) { lastShot = shot; snapCam = true; }
    // カットの中では馬についていく（位置はなめらかなので、そのまま使う）。上下だけ少しなめらかに
    const k = snapCam ? 1 : 1 - Math.pow(0.02, dt);
    camPos.set(cp.x, snapCam ? py : camPos.y + (py - camPos.y) * k, cp.z); camLook.set(lk.x, ly, lk.z);
    snapCam = false;
    const f = baseFov * fov; if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); }
    camera.position.copy(camPos); camera.lookAt(camLook);
    return { lead, sorted, left, shot: SHOTS[shot] };
  }
  V.setSpeed = s => speed = s;
  V.cam = () => { camMode = (camMode + 1) % 3; snapCam = true; return ['おまかせ', '横から', '上から'][camMode]; };
  V.skip = () => { clockT = res.rows[0].time + 0.3; };
  V.replay = () => { clockT = -0.5; finishedShown = false; playing = true; snapCam = true; };
  V.stop = () => { playing = false; };

  // ---- 毎コマ ----
  let last = 0, msAvg = 16;
  V.frame = function (now) {
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!playing || !res) return null;
    const t0 = performance.now();
    // ゴール前がせっているときは、ゆっくり（スロー）
    const winT = res.rows[0].time;
    let sp = speed;
    if (res.rows[1] && res.rows[1].time - winT < 0.25 && clockT > winT - 1.6 && clockT < winT + 0.4 && speed === 1) sp = 0.4;
    clockT += dt * sp;
    if (gateGroup) gateGroup.visible = clockT < 8;
    const st = V.place(dt * sp);
    const info = director(st, dt);
    renderer.render(scene, camera);
    msAvg = msAvg * 0.92 + (performance.now() - t0 + 0) * 0.08;
    const endT = res.rows[res.rows.length - 1].time + 1.5;
    if (onTick) onTick({ t: clockT, st, ...info, calls: renderer.info.render.calls, ms: msAvg });
    if (clockT > endT && !finishedShown) { finishedShown = true; if (onEnd) onEnd(); }
    return info;
  };
  // テスト用：t 秒の場面に飛んで1枚描く（見えていないタブでも確かめられる）・描く時間を測る
  V.seek = function (t) { clockT = t; snapCam = true; const st = V.place(0.016); const info = director(st, 0.016); renderer.render(scene, camera); if (onTick) onTick({ t: clockT, st, ...info, calls: renderer.info.render.calls, ms: msAvg }); return info; };
  V.bench = function (n) { const t0 = performance.now(); for (let k = 0; k < n; k++) { clockT += 1 / 60; const st = V.place(1 / 60); director(st, 1 / 60); renderer.render(scene, camera); } renderer.getContext().finish(); return (performance.now() - t0) / n; };
  // テスト用：i 番の馬を横から近くで描く（side＝横からの向き）
  V.closeup = function (i, t, side, dist) { V.seek(t); const g = horses[i]; const d = dist || 6, a = g.rotation.y + (side || 0);
    camera.position.set(g.position.x + Math.sin(a) * d, 1.6, g.position.z + Math.cos(a) * d); camera.lookAt(g.position.x, 1.2, g.position.z); renderer.render(scene, camera); };
  V.renderInfo = () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geo: renderer.info.memory.geometries, tex: renderer.info.memory.textures });
  window.V3D = V;
})();
