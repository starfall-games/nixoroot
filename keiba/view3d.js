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
  const COATS = [['#6b3e1f', '鹿毛'], ['#4a2a16', '黒鹿毛'], ['#8c4a22', '栗毛'], ['#2b1d15', '青鹿毛'], ['#a65a2a', '栃栗毛'], ['#b9b4ad', '芦毛'], ['#5a3420', '鹿毛'],
    ['#17120f', '青毛'], ['#ece8e1', '白毛'], ['#d6ac62', '月毛']];   // 7〜9 は データに毛色があるときだけ（2026-12-22 6代目）
  // 毛色（6代目）：データ（情報アプリ＝Wikidata）に毛色があればそれ、なければ馬の id から決めた色（＝推定）。3D の馬と情報カードのアイコンで同じものを使う
  const COAT_BY_NAME = { '鹿毛': 0, '黒鹿毛': 1, '栗毛': 2, 'チェスナット': 2, '青鹿毛': 3, '栃栗毛': 4, '芦毛': 5, '青毛': 7, '黒': 7, '白毛': 8, '白': 8, '月毛': 9 };
  function idHash(id) { let hx = 0; for (const c of String(id)) hx = (hx * 17 + c.charCodeAt(0)) >>> 0; return hx; }
  function coatIndex(h, hx) { const k = h && h.color != null ? COAT_BY_NAME[h.color] : undefined; return k != null ? k : hx % 7; }
  V.coat = h => { const hx = idHash(h.id), ci = coatIndex(h, hx); return { hex: COATS[ci][0], name: COATS[ci][1], est: !(h.color != null && COAT_BY_NAME[h.color] != null) }; };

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
      // 2026-12-21（3代目）：おしりを丸く高く・おなかは後ろへ上がる（腹がしまる）・胸を深く。前の値は .bak/view3d-2026-12-21-gen3-gait.js
      [-1.0, 1.57, 1.40, 0.08], [-0.93, 1.66, 1.18, 0.22], [-0.78, 1.71, 1.08, 0.29], [-0.55, 1.68, 1.08, 0.3], [-0.3, 1.61, 1.13, 0.28],
      [-0.05, 1.6, 1.07, 0.29], [0.2, 1.62, 0.97, 0.29], [0.42, 1.68, 0.94, 0.27], [0.6, 1.66, 0.99, 0.23], [0.76, 1.56, 1.06, 0.18], [0.86, 1.44, 1.14, 0.11], [0.9, 1.36, 1.24, 0.04]];
    const torso = loft(TORSO.map(r => ({ c: [r[0], (r[1] + r[2]) / 2, 0], a: (r[1] - r[2]) / 2, b: r[3], p: 2.3 })), V.quality === 'low' ? 16 : 24, 'x', V.quality === 'low' ? 2 : 3);   // 画質「軽い」は形をあらく
    // ---- 筋肉（2026-12-21）：肩・前脚の上・おしり・太もものもり上がりと、その間のみぞ ----
    // 体の表面を外へ（みぞは内へ）おす。もり上がった所は明るく、みぞは暗くして「筋肉のかげ」を出す
    const g2 = (x, y, cx, cy, rx, ry, ang) => { const c = Math.cos(ang || 0), s2 = Math.sin(ang || 0), dx = x - cx, dy = y - cy, u = (dx * c + dy * s2) / rx, v = (-dx * s2 + dy * c) / ry; return Math.exp(-(u * u + v * v)); };
    const MUS = [   // [x, y, 横の半径, 縦の半径, かたむき, 高さ(m)]
      [0.56, 1.42, 0.24, 0.085, -0.98, 0.026],   // 肩（肩甲骨のまわり）：き甲から前下へななめ
      [0.5, 1.16, 0.1, 0.085, 0, 0.032],         // 前脚の上のうしろ（ひじの上の大きい筋肉）
      [0.75, 1.22, 0.07, 0.08, 0, 0.022],        // 肩の先
      [0.37, 1.13, 0.045, 0.12, 0.2, -0.02],     // ひじのうしろのくぼみ
      [0.62, 1.31, 0.03, 0.14, -0.98, -0.012],   // 肩の筋肉のさかい目
      [-0.66, 1.56, 0.2, 0.1, 0, 0.022],         // おしりの上（でん部）
      [-0.84, 1.28, 0.1, 0.21, 0.15, 0.036],     // 太もものうしろ（大きい筋肉）
      [-0.52, 1.2, 0.09, 0.1, 0, 0.03],          // ひざの前（太ももの前）
      [-0.69, 1.26, 0.025, 0.2, 0.1, -0.02],     // 太ももの筋肉のさかい目（みぞ）
      [-0.38, 1.32, 0.08, 0.07, 0, -0.014],      // わき腹のくぼみ
    ];
    const muscle = (x, y, z, nx, ny, nz) => {
      const lat = sm(0.15, 0.65, Math.abs(nz)); let d = 0;
      for (const m of MUS) d += m[5] * g2(x, y, m[0], m[1], m[2], m[3], m[4]);
      d *= lat * 1.5;
      if (nx > 0.3) d += (0.02 * (g2(Math.abs(z), y, 0.075, 1.16, 0.05, 0.12) - 0.6 * g2(z, y, 0, 1.16, 0.022, 0.14))) * sm(0.3, 0.8, nx);   // 胸の左右のふくらみ
      return d;
    };
    const tpA = torso.attributes.position, tnA = torso.attributes.normal, TD = [];
    for (let i = 0; i < tpA.count; i++) {
      const x = tpA.getX(i), y = tpA.getY(i), z = tpA.getZ(i), nx = tnA.getX(i), ny = tnA.getY(i), nz = tnA.getZ(i), d = muscle(x, y, z, nx, ny, nz);
      tpA.setXYZ(i, x + nx * d, y + ny * d, z + nz * d); TD.push(d);
    }
    torso.computeVertexNormals();
    const shoulderW = (x, y) => 0.35 * g2(x, y, 0.55, 1.32, 0.17, 0.2), thighW = (x, y) => 0.35 * g2(x, y, -0.72, 1.3, 0.2, 0.22);
    const tBase = P.length / 3;
    push(torso, (x, y, z) => {                           // 肩・太ももは、脚の骨にも少しついて動く（走ると筋肉のかげが動く）
      const ws = shoulderW(x, y) * sm(0.03, 0.15, Math.abs(z)), wt = thighW(x, y) * sm(0.03, 0.15, Math.abs(z));
      if (ws > 0.02) return [[LEGS[z > 0 ? 0 : 1].b0, ws], [R, 1 - ws]];
      if (wt > 0.02) return [[LEGS[z > 0 ? 2 : 3].b0, wt], [R, 1 - wt]];
      return [[R, 1]];
    }, () => 0);
    for (let i = 0; i < TD.length; i++) SH[tBase + i] *= Math.max(0.7, Math.min(1.25, 1 + TD[i] * 5));
    HORSE_TORSO = TORSO;
    // ---- 首：つけ根は太くて縦に長い。上はゆるい弓なり（たてがみの線） ----
    const nk = BI.neck, hd = BI.head;
    const NECK = [[0.42, 1.42, 0.36, 0.22], [0.63, 1.6, 0.31, 0.175], [0.84, 1.76, 0.24, 0.135], [1.04, 1.89, 0.19, 0.11], [1.2, 1.98, 0.15, 0.095], [1.29, 2.02, 0.12, 0.085]];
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
        [0.5, 1.3, 0.17, 0.12], [0.55, 1.1, 0.145, 0.11], [0.55, 0.95, 0.115, 0.085], [0.54, 0.82, 0.07, 0.055], [0.54, 0.76, 0.07, 0.06], [0.54, 0.68, 0.044, 0.037],
        [0.54, 0.45, 0.04, 0.032], [0.54, 0.37, 0.058, 0.048], [0.55, 0.3, 0.05, 0.042], [0.58, 0.2, 0.043, 0.04], [0.6, 0.15, 0.05, 0.05]]
        : [[-0.5, 1.36, 0.24, 0.16], [-0.6, 1.12, 0.21, 0.14], [-0.67, 0.98, 0.13, 0.09], [-0.69, 0.84, 0.08, 0.06], [-0.69, 0.75, 0.075, 0.055], [-0.67, 0.66, 0.05, 0.039],
          [-0.66, 0.45, 0.043, 0.034], [-0.66, 0.37, 0.06, 0.05], [-0.65, 0.3, 0.05, 0.043], [-0.62, 0.2, 0.044, 0.04], [-0.6, 0.15, 0.05, 0.05]];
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
  // ---- ゼッケン（2026-12-19 → 12-21 作り直し）：鞍の下にかけた、厚みのある布 ----
  // ・背中の形にそって曲がり、両わきは下に垂れる。下の角は丸い。ふちに厚み（帯）がある
  // ・上に鞍（3D でもり上がる）と、腹帯（おなかを1周するベルト）が重なる
  // ・馬番は両わきに大きく太く。わく色のふちどり。テクスチャの右はしの細い所は、鞍・腹帯の色
  const CL = { x0: -0.48, x1: 0.28, nu: 12, nv: 22, U: 0.86 };
  function buildClothGeo() {
    const T = HORSE_TORSO, prof = x => { let k = 0; while (k < T.length - 2 && T[k + 1][0] < x) k++; const a = T[k], b = T[k + 1], t = (x - a[0]) / (b[0] - a[0]); return [0, 1, 2, 3].map(i => a[i] + (b[i] - a[i]) * t); };
    const pw = 2.3, pe = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e);
    const P = [], U = [], H = [], idx = [], ARC = 0.45, PHI = 1.25, HANG = 0.44, RC = 0.12, L = CL.x1 - CL.x0, mid = (CL.x0 + CL.x1) / 2;
    // 背中の上の点（s＝-1〜1：左のすそ〜背中〜右のすそ）。lift＝外へうかせる量
    function surf(x, s, lift) {
      const [, top, bot, w] = prof(x), cy = (top + bot) / 2, a = (top - bot) / 2;
      const ph = Math.max(-1, Math.min(1, s / ARC)) * PHI, th = Math.PI / 2 - ph, sy = pe(Math.sin(th), pw), sz = pe(Math.cos(th), pw);
      let y = cy + a * sy * (1.02 + lift) + 0.015 + lift * 0.3 * Math.max(0, sy), z = w * sz * (1.04 + lift) + Math.sign(Math.cos(th)) * (0.012 + lift * 0.3);
      let hang = 0;
      if (Math.abs(s) > ARC) { hang = (Math.abs(s) - ARC) / (1 - ARC); y -= hang * HANG; z += Math.sign(s) * hang * 0.035; }
      return [x, y - 1.35, z, hang];
    }
    // 1) 布の表（下の角は丸くする：すその近くの行だけ、前後を少しちぢめる）
    const nu = CL.nu, nv = CL.nv;
    for (let j = 0; j <= nv; j++) {
      const s = -1 + 2 * j / nv, d = Math.max(0, (Math.abs(s) - ARC) / (1 - ARC)) * HANG, over = d - (HANG - RC);
      const shrink = over > 0 ? RC - Math.sqrt(Math.max(0, RC * RC - over * over)) : 0;
      for (let i = 0; i <= nu; i++) {
        const u = i / nu, x0 = CL.x0 + L * u, x = mid + (x0 - mid) * (L / 2 - shrink) / (L / 2);
        const q = surf(x, s, 0); P.push(q[0], q[1], q[2]); U.push(u * CL.U, 1 - j / nv); H.push(q[3]);
      }
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    // 2) ふちの厚み：まわり1周の点を、体の方へ 2cm ずらした点と帯でつなぐ
    const ring = [];
    for (let i = 0; i <= nu; i++) ring.push(i);                              // 左のすそ
    for (let j = 1; j <= nv; j++) ring.push(j * (nu + 1) + nu);              // 前のはし
    for (let i = nu - 1; i >= 0; i--) ring.push(nv * (nu + 1) + i);         // 右のすそ
    for (let j = nv - 1; j >= 1; j--) ring.push(j * (nu + 1));               // うしろのはし
    const b0 = P.length / 3;
    ring.forEach(k => { const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2], hh = H[k];
      const ny = hh > 0 ? 0.2 : 1, nz = hh > 0 ? Math.sign(z) : z * 3, nl = Math.hypot(ny, nz) || 1;   // 体の方へ
      P.push(x, y - 0.022 * ny / nl, z - 0.022 * nz / nl); U.push(U[k * 2], U[k * 2 + 1]); H.push(hh); });
    for (let r = 0; r < ring.length; r++) { const a = ring[r], b = ring[(r + 1) % ring.length], c = b0 + r, d = b0 + (r + 1) % ring.length; idx.push(a, c, b, b, c, d); }
    // 3) 鞍：布の上にもり上がる（まん中が高く、はしは布にくっつく）
    const sb = P.length / 3, SX = [-0.14, 0.2], SS = 0.3, sn = 8, sm2 = 6;
    for (let j = 0; j <= sm2; j++) for (let i = 0; i <= sn; i++) {
      const u = i / sn, v = j / sm2, x = SX[0] + (SX[1] - SX[0]) * u, s = -SS + 2 * SS * v;
      const bump = Math.pow(Math.sin(Math.PI * u), 0.6) * Math.pow(Math.sin(Math.PI * v), 0.7) * (1 - 0.35 * u);   // 前（右）が少し低い
      const q = surf(x, s, 0.025 + 0.1 * bump); P.push(q[0], q[1], q[2]); U.push(0.95, 0.75); H.push(0);
    }
    for (let j = 0; j < sm2; j++) for (let i = 0; i < sn; i++) { const a = sb + j * (sn + 1) + i, b = a + 1, c = a + sn + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    // 4) 腹帯：鞍の上からおなかの下まで1周するベルト
    const gb = P.length / 3, GX = [0.12, 0.2], gn = 24;
    for (let k = 0; k <= gn; k++) {
      const th = k / gn * Math.PI * 2;
      for (const x of GX) { const [, top, bot, w] = prof(x), cy = (top + bot) / 2, a = (top - bot) / 2, up = Math.sin(th) > 0;
        const r = up ? 1.13 : 1.04, y = cy + a * r * pe(Math.sin(th), pw) + (up ? 0.03 : -0.01), z = w * 1.1 * pe(Math.cos(th), pw);
        P.push(x, y - 1.35, z); U.push(0.95, 0.25); H.push(0); }
    }
    for (let k = 0; k < gn; k++) { const a = gb + k * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(idx); g.computeVertexNormals();
    g.hang = H; return g;
  }
  function clothTex(no, trim) {
    return canvasTex(256, 512, (g, w, h) => {
      const cw = Math.round(w * CL.U);                                   // 布の部分の横はば（右はしは鞍・腹帯の色）
      g.fillStyle = '#2b1a10'; g.fillRect(cw, 0, w - cw, h / 2);         // 腹帯（こげ茶）
      g.fillStyle = '#4a2c18'; g.fillRect(cw, h / 2, w - cw, h / 2);     // 鞍（茶）
      g.fillStyle = trim; g.fillRect(0, 0, cw, h);                        // ふち（わく色）＝はしまでぬる（厚みの帯もこの色）
      g.fillStyle = '#ffffff'; g.fillRect(16, 16, cw - 32, h - 32);       // 白い布
      g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.strokeRect(5.5, 5.5, cw - 11, h - 11);   // ふちの中の白い線（パイピング）
      g.lineWidth = 2; g.strokeStyle = '#00000055'; g.strokeRect(19, 19, cw - 38, h - 38);
      // 鞍の下の革（両わきに少し垂れる）
      const sx0 = Math.round(cw * 0.44), sx1 = Math.round(cw * 0.9);
      g.fillStyle = '#3b2414'; g.beginPath(); g.ellipse((sx0 + sx1) / 2, h / 2, (sx1 - sx0) / 2, h * 0.2, 0, 0, Math.PI * 2); g.fill();
      // 馬番：両わきのたれた所に、大きく太く（黒）。どちらも「背中の方が上」の向き
      const two = String(no).length > 1, fs = two ? 118 : 128;
      g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineWidth = 7; g.lineJoin = 'round';
      g.font = `900 ${fs}px "Arial Black", "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const sx = two ? 0.74 : 0.9, cx = cw * 0.4;
      g.save(); g.translate(cx, h * 0.862); g.scale(sx, 1); g.strokeText(no, 0, 6); g.fillText(no, 0, 6); g.restore();
      g.save(); g.translate(cx, h * 0.138); g.scale(-sx, -1); g.strokeText(no, 0, 6); g.fillText(no, 0, 6); g.restore();
    });
  }
  // 馬ごとの色：毛色（つやの濃淡つき）・脚の下（鹿毛は黒）・白い足（0〜4本）・流星
  function horseColors(hx, ci) {
    const H = HORSE_GEO, n = H.kind.length, arr = new Float32Array(n * 3);
    const coat = new THREE.Color(COATS[ci][0]), gray = ci === 5 || ci === 8, chest = ci === 2 || ci === 4 || ci === 9;   // 芦毛・栗毛は脚の下も毛色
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
    const hx = idHash(h.id);
    if (!HORSE_GEO) { buildHorseGeo(); buildJockeyGeo();
      GEO.cloth = buildClothGeo();
      GEO.shadow = new THREE.PlaneGeometry(2.8, 1.1); GEO.shadow.rotateX(-Math.PI / 2);
      MAT.shadow = new THREE.MeshBasicMaterial({ map: canvasTex(64, 32, (c, w, hh) => { const gr = c.createRadialGradient(w / 2, hh / 2, 2, w / 2, hh / 2, w / 2); gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, hh); }), transparent: true, depthWrite: false });
      MAT.horse = new THREE.MeshLambertMaterial({ vertexColors: true, skinning: true });
      MAT.horseP = new THREE.MeshPhongMaterial({ vertexColors: true, skinning: true, shininess: 26, specular: new THREE.Color('#3a332a') });   // 毛のつや（光る所が体の動きで動く）。画質「軽い」では使わない
      MAT.jrest = new THREE.MeshLambertMaterial({ vertexColors: true });
    }
    // 形（位置・骨）は全員で共有、色だけ馬ごと
    const geo = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) geo.setAttribute(k, HORSE_GEO.g.attributes[k]);
    geo.setIndex(HORSE_GEO.g.index); geo.boundingSphere = HORSE_GEO.g.boundingSphere;
    geo.setAttribute('color', horseColors(hx, coatIndex(h, hx)));
    const mesh = new THREE.SkinnedMesh(geo, V.quality === 'low' ? MAT.horse : MAT.horseP);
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
    const cloth = new THREE.Mesh(cg, new THREE.MeshLambertMaterial({ map: clothTex(h.no, KB.WAKU_COLORS[h.waku - 1] === '#f4f4f4' ? '#8c8c8c' : KB.WAKU_COLORS[h.waku - 1]), side: THREE.DoubleSide })); bones[0].add(cloth);   // 背中の骨につける
    const sh = new THREE.Mesh(GEO.shadow, MAT.shadow); sh.position.y = 0.03; g.add(sh);
    if (h.own) {                                         // 馬主モード：自分の馬の上に、オレンジの三角の目じるし
      const mk = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.7, 4), new THREE.MeshBasicMaterial({ color: '#ff7a00' })); mk.rotation.x = Math.PI; mk.position.y = 3.3; g.add(mk); g.userData_mk = mk;
    }
    const B = {}; bones.forEach(b => B[b.name] = b);
    // 馬ごとの体格と走り方（2026-12-21 3代目）：馬の id から決める＝同じ馬は毎回同じ
    const hr = k => ((Math.imul(hx ^ (k * 0x9e3779b9), 2654435761) >>> 0) % 10000) / 10000;   // 0〜1
    const P = { scale: 0.955 + hr(1) * 0.09,            // 大きさ（±4.5%）
      build: 0.93 + hr(2) * 0.15,                       // 横はば：すらり 0.93 〜 がっしり 1.08
      neckLen: 0.94 + hr(3) * 0.12,                     // 首の長さ
      stride: 6.3 + hr(4) * 0.9,                        // 1完歩（m）：大きいほどゆったりしたテンポ
      neckAmp: 0.1 + hr(5) * 0.1,                       // 首のふり
      neckSet: -0.09 + hr(6) * 0.12, headSet: -0.02 + hr(7) * 0.1,   // 首の高さ・頭の角度
      reach: 0.8 + hr(8) * 0.4, fold: 0.85 + hr(9) * 0.3 };          // 前脚ののばし方・脚のたたみ方
    P.stride *= P.scale;
    g.scale.setScalar(P.scale); mesh.scale.z = P.build;
    B.head.position.multiplyScalar(P.neckLen); B.mane.position.x *= P.neckLen;
    const nose = (NOSE + 0.68 * (P.neckLen - 1)) * P.scale;   // 鼻先が胴のまん中から何 m 前か（写真判定用）
    g.userData = { B, P, nose, jk, cloth, phase: (hx % 100) / 100, tail: [0, 0, 0], tailV: [0, 0, 0], mane: 0, pitch: 0, pitchV: 0, t: 0 };
    return g;
  }

  // ---- 走るうごき（2026-12-21 3代目：作り直し）----
  //  本物のギャロップ（襲歩・右手前）：左後 → 右後 → 左前 → 右前 の順に着地 → 4本とも浮く「空中」
  //  ・地面についている脚は「ひづめが地面に止まったまま」体が前へ進むように、角度を計算で出す（2つの骨の IK）
  //    → 足が地面をすべって見えない。ついている間は球節（くるぶし）が沈む
  //  ・歩幅は馬ごと＋速さで変わり、脚のテンポ＝速さ÷歩幅（速さと脚が合う）
  //  ・前脚がつくと前が沈み首が下がる、後脚でけると前が上がる。空中でいちばん高い
  const FOOT = { HL: 0.0, HR: 0.11, FL: 0.31, FR: 0.44 }, DUTY = 0.215;   // 着地の時間（1完歩を1とする）・地面についている長さ
  const smooth = s => s * s * (3 - 2 * s);
  LEGS.forEach(L => {                                   // IK 用：上（肩/腰→球節）と下（球節→ひづめ）の長さ・休みの形の角度
    const dx = L.fore ? 0 : -0.06; L.Lu = Math.hypot(dx, L.top - L.fet); L.Ll = L.fet; L.rest = Math.atan2(dx, L.top - L.fet);
    L.shift = L.fore ? 0.1 : 0.07;                      // 肩・腰が前後にうごく分（脚がとどく長さをふやす）
  });
  const IKO = { a: 0, low: 0 };
  // 脚 L の付け根から見た、ひづめの位置 (hx, 0)（馬の体の向き・高さ rootY・前後のかたむき pitch）で、上の骨と下の骨の角度を出す
  function legIK(L, hx, rootY, pitch, shiftX) {
    const px = hx, py = 0.01 - rootY, c = Math.cos(-pitch), s = Math.sin(-pitch);
    const rx = px * c - py * s, ry = px * s + py * c;   // root の中の向きに直す
    const vx = rx - (L.x + shiftX), vy = ry - (L.top - 1.35);
    let r = Math.hypot(vx, vy); r = Math.max(0.35, Math.min(L.Lu + L.Ll - 0.002, r));
    const phi = Math.atan2(vx, -vy);
    const al = Math.acos(Math.max(-1, Math.min(1, (L.Lu * L.Lu + r * r - L.Ll * L.Ll) / (2 * L.Lu * r))));
    const ga = Math.acos(Math.max(-1, Math.min(1, (L.Lu * L.Lu + L.Ll * L.Ll - r * r) / (2 * L.Lu * L.Ll))));
    const up = phi - al;                                // 球節はひづめより少しうしろ → 下の骨（つなぎ）は前向き＝くるぶしが沈む
    IKO.a = up - L.rest; IKO.low = (Math.PI - ga) + L.rest;   // 回す量（休みの形からの差）
    return IKO;
  }
  // なみ足（2026-12-22 6代目・パドックと本馬場入場だけ）：左後 → 左前 → 右後 → 右前 の4拍子。いつも2〜3本の脚が地面についている
  const FOOTW = { HL: 0.0, FL: 0.25, HR: 0.5, FR: 0.75 }, DUTYW = 0.62;
  function animWalk(g, v, dt) {
    const d = g.userData, B = d.B, P = d.P;
    d.t += dt;
    const strideW = 1.75 * P.scale;                                 // なみ足の1完歩 約1.75m
    if (v > 0.05) d.phase = (d.phase + v * dt / strideW) % 1;
    const p = d.phase, TAU = Math.PI * 2, S = DUTYW * strideW / P.scale, k = Math.min(1, v / 1.2);
    const lift = Math.cos(TAU * 2 * p) * 0.012 * k, pitch = Math.cos(TAU * 2 * (p - 0.1)) * 0.012 * k;
    const rootY = 1.35 - 0.015 * k + lift;
    B.root.position.y = rootY; B.root.rotation.z = pitch;
    for (const L of LEGS) {
      const q = (p - FOOTW[L.n] + 1) % 1, b0 = B[L.n + '0'], b1 = B[L.n + '1'], b2 = B[L.n + '2'];
      const d0 = L.x + S * 0.5, sw = L.shift * 0.3;
      let a, mid = 0, low, sh;
      if (q < DUTYW) { const s2 = q / DUTYW; sh = sw * (1 - 2 * s2); legIK(L, d0 - S * s2, rootY, pitch, sh); a = IKO.a; low = IKO.low; }
      else {
        const s2 = (q - DUTYW) / (1 - DUTYW), f = Math.sin(Math.PI * s2), e = smooth(s2);
        legIK(L, d0 - S, rootY, pitch, -sw); const aE = IKO.a, lE = IKO.low;
        legIK(L, d0, rootY, pitch, sw); const aS = IKO.a, lS = IKO.low;
        a = aE + (aS - aE) * e + (L.fore ? 0.12 : 0.08) * f; sh = -sw + 2 * sw * e;
        mid = (L.fore ? -0.75 : 0.45) * f; low = lE + (lS - lE) * e + (L.fore ? -0.45 : -0.35) * f;   // 脚は少しだけたたむ
      }
      const w = Math.min(1, v / 0.4);                               // 止まっているときは、まっすぐ立つ
      b0.rotation.z = a * w; b1.rotation.z = mid * w; b2.rotation.z = low * w; b0.position.x = L.x + sh * w;
    }
    // 首：1完歩に2回、前の脚が出るたびに上下にうなずく
    const nk = Math.sin(TAU * 2 * (p - 0.15));
    B.neck.rotation.z = -0.07 * nk * k + P.neckSet * 0.6 - 0.06; B.head.rotation.z = 0.04 * nk * k + P.headSet;
    const kk = 1 - Math.exp(-dt * 6);
    for (let i = 0; i < 3; i++) { d.tail[i] += (0.04 - i * 0.02 - d.tail[i]) * kk; B['tail' + i].rotation.z = d.tail[i]; B['tail' + i].rotation.x = Math.sin(d.t * 1.7 + i) * 0.06; }
    d.mane += (Math.sin(TAU * 2 * p) * 0.05 * k - d.mane) * kk; B.mane.rotation.x = d.mane;
    d.jk.position.set(0, lift * 0.5, 0); d.jk.rotation.z = 0;
  }
  function animHorse(g, v, dt) {
    const d = g.userData, B = d.B, P = d.P;
    if (d.walk && v < 3.2) return animWalk(g, v, dt);              // d.walk はレース前の中継のときだけ true（レースは前と同じ）
    d.t += dt;
    const amp = Math.min(1, v / 14), w = Math.min(1, v / 5);        // w：止まっているときは脚をまっすぐに
    const strideW = P.stride * (0.55 + 0.45 * amp);                 // 1完歩の長さ（m）
    if (v > 0.05) d.phase = (d.phase + v * dt / strideW) % 1;
    const p = d.phase, TAU = Math.PI * 2;
    const S = DUTY * strideW / P.scale;                             // 地面についている間に体が進む長さ（馬の形の中の長さ）
    // 体：空中でいちばん高い（0.8 あたり）・前脚がついている間は前が沈む・後脚でけると前が上がる
    const lift = Math.cos(TAU * (p - 0.8)) * 0.055 * amp;
    const pitch = (0.045 * Math.cos(TAU * (p - 0.08)) - 0.02 * Math.cos(TAU * (p - 0.45))) * amp;
    const rootY = 1.35 - 0.1 * amp + lift;
    B.root.position.y = rootY; B.root.rotation.z = pitch;
    for (const L of LEGS) {
      const q = (p - FOOT[L.n] + 1) % 1, b0 = B[L.n + '0'], b1 = B[L.n + '1'], b2 = B[L.n + '2'];
      const d0 = L.x + S * (L.fore ? 0.58 : 0.5);                   // 着地する場所（付け根より少し前）
      let a, mid = 0, low, sh;
      if (q < DUTY) {                                               // 地面についている：ひづめは止まったまま
        const s = q / DUTY; sh = L.shift * (1 - 2 * s);
        legIK(L, d0 - S * s, rootY, pitch, sh); a = IKO.a; low = IKO.low;
        if (!L.fore) mid = 0.12 * Math.sin(Math.PI * s);            // 後脚は飛節も少し曲がる
      } else {                                                      // 空中：ひざ（前）・飛節（後）をたたんで前へもどす
        const s = (q - DUTY) / (1 - DUTY), f = Math.sin(Math.PI * Math.min(1, s * 1.12));
        legIK(L, d0 - S, rootY, pitch, -L.shift); const aE = IKO.a, lE = IKO.low;
        legIK(L, d0, rootY, pitch, L.shift); const aS = IKO.a, lS = IKO.low;
        const e = smooth(s);
        const back = Math.sin(Math.PI * Math.min(1, s / 0.3)), fwd = Math.sin(Math.PI * Math.max(0, Math.min(1, (s - 0.3) / 0.7)));
        a = aE + (aS - aE) * e - (L.fore ? 0.22 : 0.3) * back * (s < 0.3 ? 1 : 0) + (L.fore ? 0.5 : 0.38) * fwd * fwd * P.reach;   // けったあと うしろへ流れ → 着地の前に大きく前へのばす
        sh = -L.shift + 2 * L.shift * e;
        mid = (L.fore ? -1.75 : 1.05) * f * P.fold;
        low = lE + (lS - lE) * e + (L.fore ? -1.0 : -0.85) * f;
      }
      b0.rotation.z = a * w; b1.rotation.z = mid * w; b2.rotation.z = low * w;
      b0.position.x = L.x + sh * w;                                 // 肩・腰の前後のうごき（骨の休みの位置は L.x）
    }
    // 首と頭：前脚がついている間（0.3〜0.6）に下がり、後脚でけるとき上がる。頭は首と逆に少しうごいて、目線は前のまま
    const nk = Math.sin(TAU * (p - 0.27));
    B.neck.rotation.z = (-P.neckAmp * nk + P.neckSet) * amp;
    B.head.rotation.z = (0.55 * P.neckAmp * nk + P.headSet) * amp;
    // たてがみ・しっぽ：体のうごきに少しおくれてついてくる（ばねのように）
    const pv = (pitch - d.pitch) / Math.max(dt, 1e-3); d.pitch = pitch;
    const k = 1 - Math.exp(-dt * 9);
    const tt = [-0.45 * amp + 0.05 + pv * 0.05, -0.3 * amp + pv * 0.04, -0.2 * amp + Math.sin(d.t * 9) * 0.06 * amp];   // マイナス＝しっぽが上がる
    for (let i = 0; i < 3; i++) { d.tail[i] += (tt[i] - d.tail[i]) * k; B['tail' + i].rotation.z = d.tail[i]; B['tail' + i].rotation.x = Math.sin(d.t * 6.5 + i) * 0.08 * amp; }
    d.mane += ((Math.sin(TAU * p * 2) * 0.2 + pv * 0.03) * amp - d.mane) * k;
    B.mane.rotation.x = d.mane;
    // 騎手：馬よりゆれない（ひざでうける）。直線では体を前後にふって追う
    d.jk.position.y = lift * 0.35 + (rootY - 1.35) * 0.9;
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
    preOff();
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
  // ---- 写真判定（2026-12-21 3代目）：ゴール板の真横から、鼻先とゴール線を見る ----
  //  計算の x は「鼻先」の位置。馬の形は胴のまん中が原点なので、写真判定のときだけ NOSE m うしろに置いて、鼻先＝x にぴったり合わせる
  const NOSE = 1.78;
  let photoIdx = null, lastSt = null;
  V.photo = idx => { photoIdx = idx && idx.length ? idx.slice() : null; snapCam = true; };
  V.setClock = t => { clockT = t; };
  // 馬 i の鼻先（またはゴール線の上）が画面のどこか（CSS の px）。写真判定の番号札とゴール線に使う
  const SP = new THREE.Vector3();
  V.screenAt = function (x, lane, y) { const p = pos(startU + x, lane); SP.set(p.x, y, p.z).project(camera); return { x: (SP.x + 1) / 2 * W, y: (1 - SP.y) / 2 * H, front: SP.z < 1 }; };
  V.nose = i => lastSt ? V.screenAt(lastSt[i].x, lastSt[i].lane, 1.75) : null;
  V.place = function (dt) {
    const st = V.state(Math.max(0, clockT)); lastSt = st;
    st.forEach((s, i) => {
      const g = horses[i]; pos(startU + s.x - (photoIdx ? g.userData.nose : 0), s.lane, P);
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
  const SHOTS = { gate: 'スタート', lead: '先頭集団', pack: '中団', rear: '後方', head: '正面から', heli: '上空から', corner: '3〜4コーナー', stretch: '最後の直線', front: 'ゴール前', win: '1着', photo: '写真判定', side: '横から', top: '上から' };
  const ROUND = ['lead', 'pack', 'rear', 'head', 'heli'];
  let lastShot = '', baseFov = 45;
  const SV0 = new THREE.Vector3(), SV1 = new THREE.Vector3(), SV2 = new THREE.Vector3();   // 画面の向きを測る入れもの（毎コマ作らない）
  function pickShot(left) {
    if (photoIdx) return 'photo';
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
      case 'photo': {                                   // ゴール線の真上・外がわから真横に見る（望遠）
        let l0 = 1e9, l1 = -1e9; for (const i of photoIdx) { l0 = Math.min(l0, st[i].lane); l1 = Math.max(l1, st[i].lane); }
        const dist = l1 - l0 + 15; cp = at(D, l1 + 15); lk = at(D, (l0 + l1) / 2); py = 6.5; ly = 1.2;   // 少し上から見下ろす＝内がわの馬が上にずれて見える
        fov = Math.min(1, 2 * Math.atan(2.4 / dist) * 180 / Math.PI / baseFov); break; }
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
    // 2026-12-21（3代目）隊列マップ用：馬群のまん中が画面でどっちへ進んで見えるか（sx）と、外がわが画面の上・下どっちに見えるか（oy）
    camera.updateMatrixWorld();
    const mid = st[sorted[n >> 1]], ml = mid.lane, mx = mid.x;
    const p0 = at(mx, ml), pf = at(mx + 4, ml), po = at(mx, ml + 4);
    SV0.set(p0.x, 1.2, p0.z).project(camera); SV1.set(pf.x, 1.2, pf.z).project(camera); SV2.set(po.x, 1.2, po.z).project(camera);
    const fx = (SV1.x - SV0.x) * camera.aspect, fy = SV1.y - SV0.y, ox = (SV2.x - SV0.x) * camera.aspect, oy = SV2.y - SV0.y;
    const fl = Math.hypot(fx, fy) || 1, ol = Math.hypot(ox, oy) || 1;
    return { lead, sorted, left, shot: SHOTS[shot], sx: fx / fl, oy: oy / ol };
  }

  // ===============================================================
  //  レース前の中継（2026-12-22 6代目）：① パドック（馬が輪になって歩く）② 本馬場入場〜返し馬（コースを軽く走る）
  //  ・馬はレースと同じ馬をそのまま使う（作り直さない）。パドックの間は、コース・ゲートをかくして、パドックの絵だけを見せる
  //  ・時間はレースとは別の時計（preT）。レースの実況・隊列マップ・写真判定は動かさない
  //  ・絵はぜんぶ自分で作った（本物の中継・競馬場の見た目・ロゴ・字はまねしていない）
  // ===============================================================
  const PAD = { a: 15, b: 7.5, N: 240, pts: null, len: 0, v: 1.6 };   // だ円の輪（周り 約71m・16頭が約4.4m ずつ）・歩く速さ 1.6m/秒
  function padTable() {
    if (PAD.pts) return; PAD.pts = []; let L = 0, px = PAD.a, pz = 0;
    for (let k = 0; k <= PAD.N; k++) { const th = k / PAD.N * Math.PI * 2, x = PAD.a * Math.cos(th), z = -PAD.b * Math.sin(th); L += Math.hypot(x - px, z - pz); px = x; pz = z; PAD.pts.push({ th, L }); }
    PAD.len = L;
  }
  // 輪の上の s m の所（off＝外へ何 m）。進む向き (tx,tz)
  function padAt(s, off, out) {
    padTable(); s = ((s % PAD.len) + PAD.len) % PAD.len;
    let lo = 0, hi = PAD.N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (PAD.pts[m].L < s) lo = m; else hi = m; }
    const A = PAD.pts[lo], B2 = PAD.pts[hi], th = A.th + (B2.th - A.th) * ((s - A.L) / ((B2.L - A.L) || 1));
    const c = Math.cos(th), sn = Math.sin(th);
    let tx = -PAD.a * sn, tz = -PAD.b * c; const tl = Math.hypot(tx, tz); tx /= tl; tz /= tl;
    let nx = PAD.b * c, nz = -PAD.a * sn; const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;   // 外向き
    out = out || {}; out.x = PAD.a * c + nx * (off || 0); out.z = -PAD.b * sn + nz * (off || 0); out.tx = tx; out.tz = tz; out.nx = nx; out.nz = nz; return out;
  }
  function padStrip(off0, off1, y0, y1, mat, flat) {   // 輪にそった帯（flat＝地面の帯・そうでなければ立った帯）
    const P = [], I = [], U = [], n = 120;
    for (let k = 0; k <= n; k++) { const s = k / n * PAD.len, a = padAt(s, off0), b = padAt(s, off1);
      P.push(a.x, y0, a.z, b.x, flat ? y0 : y1, b.z); U.push(k / 6, 0, k / 6, 1); if (k < n) { const i = k * 2; I.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); } }
    if (!flat) for (let k = 0; k <= n; k++) { P[k * 6 + 3] = P[k * 6]; P[k * 6 + 5] = P[k * 6 + 2]; }   // 立った帯：上の点は下の点の真上
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); if (!flat) m.material.side = THREE.DoubleSide; return m;
  }
  let padGroup = null, handlers = null;
  function buildPaddock() {
    if (padGroup) return padGroup;
    padTable();
    const G = padGroup = new THREE.Group();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), lam('#5aa64a')); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; G.add(ground);
    const lawn = new THREE.Mesh(new THREE.CircleGeometry(1, 40), lam('#7cc95e')); lawn.rotation.x = -Math.PI / 2; lawn.scale.set(PAD.a - 2.2, PAD.b - 2.2, 1); lawn.position.y = 0.01; G.add(lawn);
    // 花だん（まん中の芝の上の、色の点）
    const flower = canvasTex(128, 16, (g, w, h) => { g.fillStyle = '#4d8f3c'; g.fillRect(0, 0, w, h); const cs = ['#ff5a7a', '#ffd23f', '#ffffff', '#ff8a2a', '#b06cff']; for (let i = 0; i < 160; i++) { g.fillStyle = cs[i % 5]; g.beginPath(); g.arc((i * 29) % w, (i * 7) % h, 1.6, 0, 7); g.fill(); } });
    flower.wrapS = THREE.RepeatWrapping;
    G.add(padStrip(-4.2, -3.0, 0.03, 0, new THREE.MeshLambertMaterial({ map: flower }), true));
    G.add(padStrip(-1.7, 1.7, 0.02, 0, lam('#d8b27a'), true));            // 歩く道（砂）
    // 白いさく（外と内）：上と下の横木
    const rail = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    for (const off of [2.6]) { G.add(padStrip(off, off, 0.95, 1.08, rail, false)); G.add(padStrip(off, off, 0.5, 0.6, rail, false)); }   // 外のさくだけ（内がわの芝からアップでうつすため）
    const postG = new THREE.BoxGeometry(0.1, 1.1, 0.1); postG.translate(0, 0.55, 0);
    const nPost = Math.floor(PAD.len / 2.5), posts = new THREE.InstancedMesh(postG, rail, nPost), m4 = new THREE.Matrix4();
    for (let k = 0; k < nPost; k++) { const p = padAt(k * 2.5, 2.6); m4.makeTranslation(p.x, 0, p.z); posts.setMatrixAt(k, m4); }
    G.add(posts);
    // 見ている人（さくの外・3だん）と、うしろの建物（窓・屋根）
    const crowd = canvasTex(256, 64, (g, w, h) => { g.fillStyle = '#7d8aa0'; g.fillRect(0, 0, w, h); const cs = ['#ff5a5a', '#ffffff', '#3f7be0', '#ffcf3a', '#2d2d2d', '#73c94f', '#ff9ac0', '#a0a0a0']; for (let i = 0; i < 1800; i++) { g.fillStyle = cs[(i * 7) % cs.length]; g.fillRect((i * 37) % w, (i * 13 + (i >> 7)) % h, 3, 3); } });
    crowd.wrapS = THREE.RepeatWrapping; crowd.repeat.set(6, 1);
    const cm = new THREE.MeshLambertMaterial({ map: crowd, side: THREE.DoubleSide });
    for (let r = 0; r < 3; r++) G.add(padStrip(4 + r * 1.3, 4 + r * 1.3, 0.2 + r * 0.45, 1.5 + r * 0.45, cm, false));
    const wall = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#f3efe6'; g.fillRect(0, 0, w, h); g.fillStyle = '#8cc8ec'; for (let y = 14; y < h - 20; y += 34) for (let x = 10; x < w; x += 30) g.fillRect(x, y, 20, 20); g.fillStyle = '#2f9a4a'; g.fillRect(0, h - 14, w, 14); });
    const bld = new THREE.Mesh(new THREE.BoxGeometry(70, 16, 8), new THREE.MeshLambertMaterial({ map: wall })); bld.position.set(0, 8, -(PAD.b + 22)); G.add(bld);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(74, 1, 12), lam('#2f7fbf')); roof.position.set(0, 16.4, -(PAD.b + 21)); G.add(roof);
    // 大きい時計（建物のまん中）
    const clock = new THREE.Mesh(new THREE.CircleGeometry(2.2, 24), new THREE.MeshBasicMaterial({ map: canvasTex(64, 64, (g, w) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 31, 0, 7); g.fill(); g.strokeStyle = '#222'; g.lineWidth = 3; g.beginPath(); g.moveTo(32, 32); g.lineTo(32, 12); g.moveTo(32, 32); g.lineTo(46, 36); g.stroke(); }) }));
    clock.position.set(0, 12, -(PAD.b + 17.9)); G.add(clock);
    const treeG = new THREE.ConeGeometry(3, 8, 6); treeG.translate(0, 4, 0);
    const trees = new THREE.InstancedMesh(treeG, lam('#2f6e2a'), 40);
    for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, r = 1.9 + (i % 3) * 0.25, s2 = 0.8 + (i * 53 % 10) / 20; m4.makeScale(s2, s2, s2); m4.setPosition(Math.cos(a) * PAD.a * r, 0, -Math.sin(a) * PAD.b * r * 1.7 - (Math.sin(a) > 0 ? 6 : 0)); trees.setMatrixAt(i, m4); }
    G.add(trees);
    // 引き手（馬の内がわを歩く人）：1回で描ける InstancedMesh（体＋頭を1つの形に）
    const body = new THREE.CylinderGeometry(0.2, 0.24, 1.1, 8); body.translate(0, 0.95, 0);
    const head = new THREE.SphereGeometry(0.15, 8, 6); head.translate(0, 1.66, 0);
    const legs = new THREE.CylinderGeometry(0.17, 0.15, 0.45, 6); legs.translate(0, 0.22, 0);
    const merge = gs => { const P = [], N = [], C = [], I = []; const cols = [new THREE.Color('#3f7be0'), new THREE.Color('#e9b98f'), new THREE.Color('#2b2f3a')];
      gs.forEach((g, gi) => { const g2 = g.index ? g : g; const b = P.length / 3; P.push(...g2.attributes.position.array); N.push(...g2.attributes.normal.array); for (let i = 0; i < g2.attributes.position.count; i++) C.push(cols[gi].r, cols[gi].g, cols[gi].b); for (const i of g2.index.array) I.push(i + b); });
      const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); o.setIndex(I); return o; };
    handlers = new THREE.InstancedMesh(merge([body, head, legs]), new THREE.MeshLambertMaterial({ vertexColors: true }), 18);
    handlers.frustumCulled = false; G.add(handlers);
    G.visible = false; scene.add(G);
    return G;
  }
  let pre = null;                                         // { phase:'paddock'|'warm', t, focus:[馬の番号], shots, cb }
  const preP = {}, PRE_M4 = new THREE.Matrix4(), PRE_Q = new THREE.Quaternion(), PRE_UP = new THREE.Vector3(0, 1, 0), PRE_S = new THREE.Vector3(1, 1, 1), PRE_V = new THREE.Vector3();
  // カットの予定：[はじまり, 種類, 馬]
  function preShots(phase, focus) {
    const out = []; let t = 0;
    if (phase === 'paddock') { out.push([0, 'wide']); t = 3.5; for (const i of focus) { out.push([t, 'focus', i]); t += 2.8; } out.push([t, 'wide2']); t += 2.4; }
    else { out.push([0, 'enter']); t = 4; for (const i of focus.slice(0, 3)) { out.push([t, 'focus', i]); t += 2.6; } out.push([t, 'wide']); t += 2.6; }   // 大事な順の3頭（その馬たちは先にコースへ出る）
    return { list: out, end: t };
  }
  function warmDist(i, t) {                               // 返し馬：i 番の馬が t 秒までに進んだ長さ（はじめは歩き → 軽く走る）
    const tau = t - 0.5 - (pre.order ? pre.order[i] : i) * 0.35;   // コースに出る順：アップで見せる馬が先 if (tau <= 0) return { d: 0, v: 0, on: tau > -0.01 };
    const vc = 8.6 + ((i * 37) % 10) / 4, w = 1.8, t1 = 1.2, t2 = 1.6;
    if (tau < t1) return { d: w * tau, v: w, on: true };
    if (tau < t1 + t2) { const s2 = tau - t1, a = (vc - w) / t2; return { d: w * t1 + w * s2 + a * s2 * s2 / 2, v: w + a * s2, on: true }; }
    return { d: w * t1 + (w + vc) / 2 * t2 + vc * (tau - t1 - t2), v: vc, on: true };
  }
  function prePlace(dt) {
    const n = horses.length, ph = pre.phase, t = pre.t, out = [];
    let hc = 0;
    for (let i = 0; i < n; i++) {
      const g = horses[i], d = g.userData; d.walk = true;
      if (ph === 'paddock') {
        padAt(t * PAD.v - i * (PAD.len / Math.max(n, 12)), 0, preP);
        g.position.set(preP.x, 0, preP.z); g.rotation.y = Math.atan2(-preP.tz, preP.tx); g.visible = true; d.jk.visible = false; d.push = false;
        animHorse(g, PAD.v, dt);
        // 引き手：馬の頭の横（外がわ）を、同じ向きで歩く
        const hx = preP.x + preP.tx * 1.0 + preP.nx * 0.9, hz = preP.z + preP.tz * 1.0 + preP.nz * 0.9;
        PRE_Q.setFromAxisAngle(PRE_UP, g.rotation.y + Math.sin(t * 7 + i) * 0.05); PRE_M4.compose(PRE_V.set(hx, Math.abs(Math.sin(t * 7.5 + i)) * 0.04, hz), PRE_Q, PRE_S); handlers.setMatrixAt(hc++, PRE_M4);
        out.push({ x: preP.x, z: preP.z });
      } else {
        const w = warmDist(i, t), u = 45 - w.d, lane = 3.5 + (i % 5) * 2.3;
        pos(u, lane, preP); g.position.set(preP.x, 0, preP.z); g.rotation.y = Math.atan2(-preP.tz, preP.tx) + Math.PI;   // コースを逆に（ゴールの方からスタートの方へ）
        g.visible = w.on; d.jk.visible = true; d.push = false;
        animHorse(g, w.v, dt);
        out.push({ u, lane, x: preP.x, z: preP.z });
      }
    }
    if (handlers) { handlers.count = hc; handlers.instanceMatrix.needsUpdate = true; }
    return out;
  }
  function preCamera(st) {
    const L = pre.shots.list; let k = 0; while (k + 1 < L.length && pre.t >= L[k + 1][0]) k++;
    const [, kind, fi] = L[k], key = pre.phase + kind + (fi == null ? '' : fi);
    if (key !== pre.lastKey) { pre.lastKey = key; snapCam = true; }
    let cp, ly = 1.2, look, fov = 1;
    if (pre.phase === 'paddock') {
      if (kind === 'wide') { cp = { x: -4, y: 9, z: PAD.b + 19 }; look = { x: 1, z: -1 }; fov = 0.95; }
      else if (kind === 'wide2') { cp = { x: PAD.a + 14, y: 6, z: PAD.b + 9 }; look = { x: -3, z: 0 }; fov = 0.9; }
      else { const h = horses[fi], d = padAt(pre.t * PAD.v - fi * (PAD.len / Math.max(horses.length, 12)), 0); cp = { x: d.x - d.nx * 5.6 + d.tx * 2.0, y: 1.9, z: d.z - d.nz * 5.6 + d.tz * 2.0 }; look = { x: h.position.x + d.tx * 0.4, z: h.position.z + d.tz * 0.4 }; fov = 0.85; ly = 1.25; }   // 輪の内がわ（芝の上）から、見ている人を背景にうつす
    } else {
      if (kind === 'enter') { const a = pos(8, 24), b = pos(40, 6); cp = { x: a.x, y: 5, z: a.z }; look = { x: b.x, z: b.z }; fov = 0.55; }
      else if (kind === 'wide') { const a = pos(-150, 44), b = pos(-55, 6); cp = { x: a.x, y: 16, z: a.z }; look = { x: b.x, z: b.z }; fov = 0.85; }
      else { const s = st[fi], a = pos(s.u - 7, s.lane + 13); cp = { x: a.x, y: 2.8, z: a.z }; look = { x: s.x, z: s.z }; fov = 0.55; ly = 1.4; }
    }
    camPos.set(cp.x, cp.y, cp.z); camLook.set(look.x, ly, look.z); snapCam = false;
    const f = baseFov * fov; if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); }
    camera.position.copy(camPos); camera.lookAt(camLook);
    return { kind, focus: kind === 'focus' ? fi : null };
  }
  function preEnter(phase) {
    pre.phase = phase; pre.t = 0; pre.lastKey = ''; pre.shots = preShots(phase, pre.focus);
    const pad = phase === 'paddock'; buildPaddock().visible = pad;
    if (trackGroup) trackGroup.visible = !pad; if (gateGroup) gateGroup.visible = !pad;
    scene.fog.near = pad ? 120 : 250;
  }
  function preOff() {
    if (!pre) return; pre = null;
    if (padGroup) padGroup.visible = false; if (trackGroup) trackGroup.visible = true;
    scene.fog.near = 250; snapCam = true;
    horses.forEach(g => { g.visible = true; g.userData.walk = false; g.userData.jk.visible = true; });
  }
  // はじめる：focus＝アップで見せる馬（人気・買った馬・自分の馬）。cb.tick(info)・cb.end()
  V.preStart = function (focus, cb) {
    pre = { focus: focus.slice(0, 5), cb, paused: false };
    const ord = focus.slice(0, 3).concat(horses.map((_, i) => i).filter(i => !focus.slice(0, 3).includes(i))); pre.order = []; ord.forEach((i, k) => pre.order[i] = k);
    preEnter('paddock'); playing = true; };
  V.prePause = on => { if (pre) pre.paused = !!on; };   // 情報カードを見ている間は止める
  V.preSkip = function () { if (!pre) return; if (pre.phase === 'paddock') { preEnter('warm'); return 'warm'; } const cb = pre.cb; preOff(); clockT = -1.6; if (cb && cb.end) cb.end(); return 'race'; };
  V.preEnd = function () { if (!pre) return; const cb = pre.cb; preOff(); clockT = -1.6; if (cb && cb.end) cb.end(); };
  V.preActive = () => !!pre;
  function preFrame(dt) {
    if (pre.paused) dt = 0;
    pre.t += dt;
    if (pre.t > pre.shots.end) { if (pre.phase === 'paddock') preEnter('warm'); else return V.preEnd(); }
    const st = prePlace(dt), info = preCamera(st);
    renderer.render(scene, camera);
    if (pre && pre.cb && pre.cb.tick) pre.cb.tick({ phase: pre.phase, t: pre.t, end: pre.shots.end, ...info, calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
  }
  // テスト用：レース前の中継の phase の t 秒に飛んで1枚描く
  V.preSeek = function (phase, t, focus) { if (!pre) pre = { focus: focus || [0, 1, 2], cb: null }; if (pre.phase !== phase) preEnter(phase); pre.t = t; snapCam = true; const st = prePlace(0.016); const info = preCamera(st); renderer.render(scene, camera); return { ...info, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; };
  V.preBench = function (phase, n, at) { V.preSeek(phase, at == null ? 5 : at); const t0 = performance.now(); for (let k = 0; k < n; k++) { pre.t += 1 / 60; const st = prePlace(1 / 60); preCamera(st); renderer.render(scene, camera); } renderer.getContext().finish(); const ms = (performance.now() - t0) / n; return { ms, tris: renderer.info.render.triangles, calls: renderer.info.render.calls }; };
  V.setSpeed = s => speed = s;
  V.cam = () => { camMode = (camMode + 1) % 3; snapCam = true; return ['おまかせ', '横から', '上から'][camMode]; };
  V.skip = () => { clockT = res.rows[0].time + 0.3; };
  V.replay = () => { preOff(); clockT = -0.5; finishedShown = false; playing = true; snapCam = true; };
  V.stop = () => { playing = false; };

  // ---- 毎コマ ----
  let last = 0, msAvg = 16;
  V.frame = function (now) {
    const dt = Math.max(0, Math.min(0.05, (now - (last || now)) / 1000)); last = now;   // 時間がもどることはない（6代目：念のため）
    if (!playing || !res) return null;
    const t0 = performance.now();
    if (pre) { preFrame(dt); msAvg = msAvg * 0.92 + (performance.now() - t0) * 0.08; return null; }   // レース前の中継のあいだは、レースの時計を進めない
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
  V.seek = function (t) { preOff(); clockT = t; snapCam = true; const st = V.place(0.016); const info = director(st, 0.016); renderer.render(scene, camera); if (onTick) onTick({ t: clockT, st, ...info, calls: renderer.info.render.calls, ms: msAvg }); return info; };
  V.bench = function (n) { preOff(); const t0 = performance.now(); for (let k = 0; k < n; k++) { clockT += 1 / 60; const st = V.place(1 / 60); director(st, 1 / 60); renderer.render(scene, camera); } renderer.getContext().finish(); return (performance.now() - t0) / n; };
  // テスト用：i 番の馬を横から近くで描く（side＝横からの向き）
  // テスト用（2026-12-21）：馬 i が t0〜t1 秒のあいだ、地面についている脚のひづめが何 cm すべったか・地面から何 cm 浮いたか
  V.hoofTest = function (i, t0, t1) {
    preOff();
    const g = horses[i], d = g.userData, HV = new THREE.Vector3(), out = { slip: [], lift: [], air: 0, n: 0 };
    const cur = {}; let lastP = -1;
    for (let t = t0; t < t1; t += 1 / 120) {
      clockT = t; V.place(1 / 120); g.updateMatrixWorld(true);
      const p = d.phase; let ground = 0;
      for (const L of LEGS) {
        const q = (p - FOOT[L.n] + 1) % 1; d.B[L.n + '2'].localToWorld(HV.set(0, -L.fet, 0));
        if (q < DUTY) { ground++; const c = cur[L.n] || (cur[L.n] = { x0: HV.x, z0: HV.z, m: 0, y: 0 }); c.m = Math.max(c.m, Math.hypot(HV.x - c.x0, HV.z - c.z0)); c.y = Math.max(c.y, Math.abs(HV.y)); }
        else if (cur[L.n]) { out.slip.push(cur[L.n].m * 100); out.lift.push(cur[L.n].y * 100); cur[L.n] = null; }
      }
      out.n++; if (!ground) out.air++;
    }
    const st = a => a.length ? { avg: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1), max: +Math.max(...a).toFixed(1) } : null;
    return { slipCm: st(out.slip), liftCm: st(out.lift), airPct: +(100 * out.air / out.n).toFixed(0), P: d.P };
  };
  V.closeup = function (i, t, side, dist, solo, cy) { V.seek(t); const g = horses[i]; const d = dist || 6, a = g.rotation.y + (side || 0);   // solo：ほかの馬をかくす（写真・テスト用）
    horses.forEach(o => o.visible = !solo || o === g);
    camera.position.set(g.position.x + Math.sin(a) * d, cy || 1.6, g.position.z + Math.cos(a) * d); camera.lookAt(g.position.x, 1.2, g.position.z); renderer.render(scene, camera);
    horses.forEach(o => o.visible = true); };
  V.renderInfo = () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geo: renderer.info.memory.geometries, tex: renderer.info.memory.textures });
  window.V3D = V;
})();
