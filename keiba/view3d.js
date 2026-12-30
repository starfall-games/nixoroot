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
  // 2026-12-24 7代目：筋肉の骨（肩・太もも 左右）。走るとき、ちぢむ（ふくらむ）・のびるを、この骨の大きさで見せる（形はふやさない）
  [['mShL', 0.47, 1.28, 0.13], ['mShR', 0.47, 1.28, -0.13], ['mThL', -0.76, 1.34, 0.13], ['mThR', -0.76, 1.34, -0.13]].forEach(m => BONES.push([m[0], 0, m[1], m[2], m[3]]));
  const BI = {}; BONES.forEach((b, i) => BI[b[0]] = i);
  // 色の種類：0 毛色・1 黒（たてがみ・しっぽ・ひづめ）・2 目・3 流星（顔の白）・4〜7 白い足（脚ごと・球節より下）・8〜11 脚の下（鹿毛などは黒い）・12 鼻先
  // 2026-12-19（3回目）：球の重ね合わせ → 「輪切りをつないだ形（ロフト）」に作り直し。胴・首・頭・脚が1本につながって、なめらか
  let HORSE_GEO = null;
  function buildHorseGeo() {
    const P = [], N = [], I = [], SI = [], SW = [], K = [], SH = [], HT = [], HS = [];   // 11代目：HT＝毛の流れの向き・HS＝たてがみ/しっぽの毛すじ（-1＝体）
    let HAIR = [-1, -0.12, 0], STRAND = null;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
    function push(g, wfn, kfn) {                          // g（インデックスつき）を足す。wfn(x,y,z,i)→[[骨,重み],…]、kfn→色の種類
      const base = P.length / 3, pa = g.attributes.position.array, na = g.attributes.normal.array;
      for (let i = 0; i < pa.length / 3; i++) {
        const x = pa[i * 3], y = pa[i * 3 + 1], z = pa[i * 3 + 2];
        P.push(x, y, z); N.push(na[i * 3], na[i * 3 + 1], na[i * 3 + 2]);
        const w = wfn(x, y, z, i); SI.push(w[0][0], w[1] ? w[1][0] : 0, w[2] ? w[2][0] : 0, 0); SW.push(w[0][1], w[1] ? w[1][1] : 0, w[2] ? w[2][1] : 0, 0);
        const k = kfn(x, y, z, i); K.push(k);
        HT.push(HAIR[0], HAIR[1], HAIR[2]); HS.push(STRAND ? STRAND(i) : -1);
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
    // 2026-12-24 7代目：サラブレッドの筋肉の地図（図鑑の文章の「肩・上腕三頭筋・胸・でん部・大腿二頭筋・半腱様筋・背中」を、自分で形にした）
    //   前の版（10こ）より、肩の先・三頭筋・おしりの丸み・もものうしろの線（みぞ）・背中の長い筋肉・わき腹の線をはっきり
    const MUS = [   // [x, y, 横の半径, 縦の半径, かたむき, 高さ(m)]
      [0.56, 1.44, 0.25, 0.09, -0.98, 0.03],     // 肩（肩甲骨のまわり）：き甲から前下へななめ
      [0.46, 1.2, 0.13, 0.11, 0.15, 0.042],      // 上腕三頭筋（ひじの上・肩のうしろの大きい三角の筋肉）
      [0.76, 1.24, 0.075, 0.085, 0, 0.03],       // 肩の先（上腕のつけ根）
      [0.66, 1.12, 0.06, 0.07, 0, 0.02],         // 胸の横（上腕の前）
      [0.35, 1.12, 0.045, 0.12, 0.2, -0.024],    // ひじのうしろのくぼみ
      [0.62, 1.33, 0.028, 0.15, -0.98, -0.016],  // 肩と三頭筋のさかい目（みぞ）
      [0.3, 1.5, 0.12, 0.08, 0.3, -0.01],        // 肩のうしろのくぼみ（き甲の下）
      [-0.2, 1.57, 0.5, 0.045, 0, 0.012],        // 背中の長い筋肉（背骨にそって）
      [-0.66, 1.58, 0.22, 0.11, 0, 0.03],        // でん部（おしりの上・まるく高い）
      [-0.86, 1.3, 0.11, 0.22, 0.15, 0.044],     // 大腿二頭筋（もものうしろの大きい筋肉）
      [-0.97, 1.22, 0.05, 0.2, 0.1, 0.02],       // 半腱様筋（いちばんうしろ・うしろから見た丸み）
      [-0.92, 1.24, 0.02, 0.2, 0.12, -0.016],    // もものうしろの線（2つの筋肉の間のみぞ）
      [-0.52, 1.22, 0.1, 0.11, 0, 0.034],        // 大腿四頭筋（ひざの前・ももの前）
      [-0.69, 1.27, 0.025, 0.21, 0.1, -0.022],   // ももの前とうしろのさかい目（みぞ）
      [-0.38, 1.34, 0.08, 0.07, 0, -0.016],      // わき腹のくぼみ（ひばら）
      [-0.05, 1.2, 0.42, 0.025, -0.18, -0.008],  // おなかの横の線（腹の筋肉のふち）
    ];
    const muscle = (x, y, z, nx, ny, nz) => {
      const lat = sm(0.15, 0.65, Math.abs(nz)); let d = 0;
      for (const m of MUS) d += m[5] * g2(x, y, m[0], m[1], m[2], m[3], m[4]);
      d *= lat * 1.5;
      if (nx > 0.3) d += (0.028 * (g2(Math.abs(z), y, 0.08, 1.16, 0.055, 0.13) - 0.7 * g2(z, y, 0, 1.16, 0.024, 0.15))) * sm(0.3, 0.8, nx);   // 胸の左右のふくらみ（7代目：少し大きく）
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
    // 7代目：筋肉の骨のきき方（三頭筋・もものうしろの山にだけ）
    const musShW = (x, y) => 0.55 * g2(x, y, 0.47, 1.24, 0.17, 0.17), musThW = (x, y) => 0.55 * g2(x, y, -0.8, 1.32, 0.2, 0.22);
    push(torso, (x, y, z) => {                           // 肩・太ももは、脚の骨にも少しついて動く（走ると筋肉のかげが動く）
      const lat = sm(0.03, 0.15, Math.abs(z)), ws = shoulderW(x, y) * lat, wt = thighW(x, y) * lat;
      const ms = musShW(x, y) * lat, mt = musThW(x, y) * lat, L = z > 0;
      if (ws > 0.02) return ms > 0.02 ? [[LEGS[L ? 0 : 1].b0, ws], [BI[L ? 'mShL' : 'mShR'], ms], [R, 1 - ws - ms]] : [[LEGS[L ? 0 : 1].b0, ws], [R, 1 - ws]];
      if (wt > 0.02) return mt > 0.02 ? [[LEGS[L ? 2 : 3].b0, wt], [BI[L ? 'mThL' : 'mThR'], mt], [R, 1 - wt - mt]] : [[LEGS[L ? 2 : 3].b0, wt], [R, 1 - wt]];
      if (ms > 0.02) return [[BI[L ? 'mShL' : 'mShR'], ms], [R, 1 - ms]];
      if (mt > 0.02) return [[BI[L ? 'mThL' : 'mThR'], mt], [R, 1 - mt]];
      return [[R, 1]];
    }, () => 0);
    for (let i = 0; i < TD.length; i++) SH[tBase + i] *= Math.max(0.64, Math.min(1.3, 1 + TD[i] * 6.6));   // 11代目：筋肉のかげを少し強く（4.6→6.6）
    HORSE_TORSO = TORSO;
    // ---- 首：つけ根は太くて縦に長い。上はゆるい弓なり（たてがみの線） ----
    const nk = BI.neck, hd = BI.head;
    const NECK = [[0.42, 1.42, 0.36, 0.22], [0.63, 1.6, 0.31, 0.175], [0.84, 1.76, 0.24, 0.135], [1.04, 1.89, 0.19, 0.11], [1.2, 1.98, 0.15, 0.095], [1.29, 2.02, 0.12, 0.085]];
    const neck = loft(NECK.map(r => ({ c: [r[0], r[1], 0], a: r[2], b: r[3], p: 2.2 })), 14, 'auto', 2);
    // 7代目：首の筋肉。上（たてがみの下）のもりあがり＝クレスト、横下の筋肉（腕頭筋）と、その下のみぞ（頸静脈溝）
    { const A = neck.attributes.position, Nn = neck.attributes.normal, ND = [];
      for (let i = 0; i < A.count; i++) { const [t, sn, cs] = neck.info[i], ac = Math.abs(cs), mid = Math.sin(Math.PI * Math.min(1, t * 1.15));
        let d = 0.028 * Math.pow(Math.max(0, sn), 2) * mid * (1 - 0.6 * t);                               // クレスト（つけ根の方が太い）
        d += 0.016 * Math.exp(-((sn + 0.3) ** 2) / 0.05) * ac * mid - 0.012 * Math.exp(-((sn + 0.72) ** 2) / 0.02) * ac * mid;   // 腕頭筋とみぞ
        d += 0.02 * Math.exp(-((t - 0.05) ** 2) / 0.02) * ac;                                              // つけ根の肩へのつながり
        A.setXYZ(i, A.getX(i) + Nn.getX(i) * d, A.getY(i) + Nn.getY(i) * d, A.getZ(i) + Nn.getZ(i) * d); ND.push(d); }
      neck.computeVertexNormals(); neck.ND = ND; }
    const nBase = P.length / 3;
    HAIR = [0.45, -0.89, 0];   // 首の毛は下へ（少し前へ）
    push(neck, (x, y, z, i) => { const t = neck.info[i][0], w = sm(0.05, 0.4, t); return [[nk, w], [R, 1 - w]]; }, () => 0);
    for (let i = 0; i < neck.ND.length; i++) SH[nBase + i] *= Math.max(0.66, Math.min(1.26, 1 + neck.ND[i] * 8));   // 首の筋肉のかげ
    // ---- 頭：ほお（あご）が大きく、鼻先へ細くなる。前の上がわ（顔）に流星 ----
    const HEAD = [[1.2, 2.06, 0.1, 0.08], [1.29, 2.0, 0.17, 0.11, 1.25], [1.4, 1.88, 0.15, 0.105, 1.1], [1.52, 1.75, 0.11, 0.085], [1.62, 1.64, 0.09, 0.075], [1.7, 1.56, 0.08, 0.07], [1.74, 1.51, 0.05, 0.05]];
    HAIR = [0.75, -0.66, 0];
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
    HAIR = [0.1, -1, 0]; STRAND = i => { const q = mane.info[i]; return (Math.atan2(q[1], q[2]) / 6.2832 + 1) % 1; };
    push(mane, (x, y, z, i) => { const t = mane.info[i][0], w = sm(0.0, 0.3, t); return [[BI.mane, w * 0.7], [nk, 1 - w * 0.7]]; }, () => 1);
    STRAND = null;
    part(new THREE.ConeGeometry(0.05, 0.16, 6), [1.32, 2.06, 0], [0, 0, -2.3], [1, 1, 0.7], () => [[hd, 1]], () => 1);   // 前髪
    // ---- しっぽ：つけ根は細く、毛はふさっと広がって長い ----
    const TAIL = [[-0.97, 1.56, 0.05, 0.05], [-1.06, 1.5, 0.08, 0.07], [-1.15, 1.36, 0.11, 0.075], [-1.2, 1.16, 0.13, 0.07], [-1.22, 0.96, 0.12, 0.055], [-1.21, 0.8, 0.07, 0.03]];
    HAIR = [-0.2, -1, 0];
    const tail = loft(TAIL.map(r => ({ c: [r[0], r[1], 0], a: r[2], b: r[3], p: 1.6 })), 8, 'auto', 2);
    STRAND = i => { const q = tail.info[i]; return (Math.atan2(q[1], q[2]) / 6.2832 + 1) % 1 + q[0] * 0.03; };
    push(tail, (x, y, z, i) => { const t = tail.info[i][0]; return t < 0.35 ? [[BI.tail0, 1 - sm(0.2, 0.35, t) * 0.5], [BI.tail1, sm(0.2, 0.35, t) * 0.5]] : t < 0.7 ? [[BI.tail1, 1 - sm(0.55, 0.7, t) * 0.5], [BI.tail2, sm(0.55, 0.7, t) * 0.5]] : [[BI.tail2, 1]]; }, () => 1);
    STRAND = null; HAIR = [0, -1, 0];   // 脚の毛は下へ
    // ---- 脚：上は筋肉で太く、ひざから下は細い骨。球節がふくらみ、つなぎ→ひづめ ----
    LEGS.forEach((L, k) => {
      const z = L.z, F = L.fore, sock = 4 + k, low = 8 + k;
      const S = F ? [   // [x, y, 前後の半分, 横の半分]
        [0.5, 1.3, 0.17, 0.12], [0.55, 1.1, 0.155, 0.115], [0.555, 0.97, 0.12, 0.09], [0.545, 0.88, 0.085, 0.064], [0.54, 0.82, 0.068, 0.054],   // 7代目：前うで（ひざの上）の筋肉を太く→ひざへ急に細く [0.54, 0.76, 0.07, 0.06], [0.54, 0.68, 0.044, 0.037],
        [0.54, 0.45, 0.04, 0.032], [0.54, 0.37, 0.058, 0.048], [0.55, 0.3, 0.05, 0.042], [0.58, 0.2, 0.043, 0.04], [0.6, 0.15, 0.05, 0.05]]
        : [[-0.5, 1.36, 0.24, 0.16], [-0.6, 1.12, 0.215, 0.145], [-0.665, 1.0, 0.145, 0.1], [-0.685, 0.9, 0.105, 0.072], [-0.69, 0.83, 0.078, 0.058],   // 7代目：下もも（飛節の上）の筋肉 [-0.69, 0.75, 0.075, 0.055], [-0.67, 0.66, 0.05, 0.039],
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
    g.setAttribute('hairT', new THREE.Float32BufferAttribute(HT, 3)); g.setAttribute('hairS', new THREE.Float32BufferAttribute(HS, 1));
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
  // ---- 人の形の部品（2026-12-24 7代目）：騎手と引き手で使う ----
  const HM = { m4: new THREE.Matrix4(), q: new THREE.Quaternion(), v: new THREE.Vector3(), s: new THREE.Vector3(), e: new THREE.Euler(), up: new THREE.Vector3(0, 1, 0), d: new THREE.Vector3() };
  function hSeg(a, b, r0, r1, seg) {                    // a から b への円柱（はしは関節の球でふさぐので、ふたなし）
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    const g = new THREE.CylinderGeometry(r1, r0, len, seg || 8, 1, true); g.translate(0, len / 2, 0);
    HM.q.setFromUnitVectors(HM.up, HM.d.set(dx, dy, dz).normalize()); HM.m4.compose(HM.v.set(a[0], a[1], a[2]), HM.q, HM.s.set(1, 1, 1)); g.applyMatrix4(HM.m4); return g;
  }
  function hEll(c, r, rot, w, h, part) {               // だ円の球（part＝球の一部だけ：ヘルメットなど）
    const g = part ? new THREE.SphereGeometry(1, w || 10, h || 8, part[0], part[1], part[2], part[3]) : new THREE.SphereGeometry(1, w || 10, h || 8);
    HM.e.set(rot[0], rot[1], rot[2]); HM.q.setFromEuler(HM.e); HM.m4.compose(HM.v.set(c[0], c[1], c[2]), HM.q, HM.s.set(r[0], r[1], r[2])); g.applyMatrix4(HM.m4); return g;
  }
  function hTube(S, seg) {                              // 胴：輪切り S=[[x,y,z, 上下の半分, 横の半分],…] をつなぐ（uv つき＝勝負服の模様がのる）
    const pos = [], uv = [], idx = [], n = S.length, tg = new THREE.Vector3(), up = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const a = S[Math.max(0, i - 1)], b = S[Math.min(n - 1, i + 1)]; tg.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); up.set(-tg.y, tg.x, 0).normalize();
      for (let k = 0; k <= seg; k++) { const th = k / seg * Math.PI * 2; pos.push(S[i][0] + up.x * S[i][3] * Math.sin(th), S[i][1] + up.y * S[i][3] * Math.sin(th), S[i][2] + S[i][4] * Math.cos(th)); uv.push(k / seg, i / (n - 1)); }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) { const a = i * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, c, b, b, c, d); }   // 外向きの面（馬の loft と同じ向き）
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  function hMerge(list) {                               // [[形, 色], …] を、色つきの1つの形に（InstancedMesh で1回で描く）
    const P = [], N = [], C = [], I = []; const col = new THREE.Color();
    for (const [g, c] of list) { const b = P.length / 3, pa = g.attributes.position.array, na = g.attributes.normal.array; col.set(c);
      for (let i = 0; i < pa.length; i++) { P.push(pa[i]); N.push(na[i]); } for (let i = 0; i < pa.length / 3; i++) C.push(col.r, col.g, col.b); for (const i of g.index.array) I.push(i + b); g.dispose(); }
    const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); o.setIndex(I); return o;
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
    // 2026-12-24 7代目：しっかりした人の形に作り直し（前は だ円の体＋円柱のうで・あし）。
    //   こし → おなか → むね → かた の胴（輪切りをつないだ形）・首・頭・ヘルメット（ひさし・ゴーグル）・
    //   かた／ひじ／手首、こし／ひざ／足首の関節（球でつなぐ）・手ぶくろ・白いズボン・ひざまでの黒い長ぐつ。
    //   モンキー乗り：こしをうかせて胴はほぼ水平、ひざは馬のき甲の横、手は首の上で手綱をもつ
    const P0 = [0, 0, 0], R0 = [0, 0, 0], S1 = [1, 1, 1];
    const A = (T, g, k) => add(T, g, P0, R0, S1, k);
    A(silk, hTube([[-0.11, 2.05, 0, 0.1, 0.15], [0.0, 2.1, 0, 0.095, 0.135], [0.12, 2.18, 0, 0.115, 0.16], [0.24, 2.25, 0, 0.115, 0.175], [0.33, 2.3, 0, 0.07, 0.12]], 12), 0);   // 胴（勝負服）
    A(rest, hEll([-0.1, 2.04, 0], [0.1, 0.095, 0.15], [0, 0, -0.3], 10, 6), 1);          // こし（ズボン）
    A(silk, hEll([0.29, 2.28, 0], [0.07, 0.08, 0.17], [0, 0, -0.5], 10, 6), 0);          // かたの丸み
    A(rest, hSeg([0.32, 2.29, 0], [0.42, 2.36, 0], 0.045, 0.04, 8), 4);                 // 首
    A(rest, hEll([0.45, 2.38, 0], [0.1, 0.105, 0.088], [0, 0, 0], 12, 9), 4);            // 頭（顔）
    A(rest, hEll([0.44, 2.4, 0], [0.118, 0.115, 0.104], [0, 0, -0.25], 14, 7, [0, Math.PI * 2, 0, Math.PI * 0.55]), 3);   // ヘルメット（帽子の色）
    A(rest, hEll([0.535, 2.43, 0], [0.055, 0.012, 0.085], [0, 0, -0.15], 10, 4), 3);    // ひさし
    A(rest, hEll([0.535, 2.385, 0], [0.022, 0.03, 0.075], [0, 0, 0], 8, 5), 5);         // ゴーグル
    [1, -1].forEach(sd => {
      const sh = [0.28, 2.28, 0.15 * sd], el = [0.43, 2.12, 0.2 * sd], wr = [0.69, 2.03, 0.09 * sd];
      A(silk, hEll(sh, [0.056, 0.056, 0.056], R0, 8, 6), 0); A(silk, hSeg(sh, el, 0.052, 0.043, 8), 0);   // かた・上うで
      A(silk, hEll(el, [0.044, 0.044, 0.044], R0, 8, 6), 0); A(silk, hSeg(el, wr, 0.042, 0.033, 8), 0);   // ひじ・前うで
      A(rest, hEll([0.725, 2.025, 0.085 * sd], [0.045, 0.036, 0.036], R0, 8, 6), 0);                      // 手ぶくろ（手綱をにぎる）
      const hp = [-0.04, 2.02, 0.11 * sd], kn = [0.27, 1.95, 0.24 * sd], an = [0.12, 1.67, 0.25 * sd];
      A(rest, hSeg(hp, kn, 0.078, 0.058, 9), 1); A(rest, hEll(kn, [0.06, 0.06, 0.058], R0, 8, 6), 1);   // ふともも・ひざ（白いズボン）
      A(rest, hSeg([kn[0] - 0.02, kn[1] - 0.04, kn[2]], an, 0.054, 0.04, 8), 2);                         // 長ぐつ（ひざから下）
      A(rest, hEll([0.17, 1.64, 0.25 * sd], [0.085, 0.034, 0.042], [0, 0, 0.1], 8, 5), 2);               // くつの先（あぶみの上）
      A(rest, hSeg([0.1, 1.6, 0.25 * sd], [0.22, 1.6, 0.25 * sd], 0.012, 0.012, 5), 6);                   // あぶみ（金ぞく）
    });
    const out = T => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(T.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(T.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T.U, 2)); g.setIndex(T.I); return g; };
    JOCKEY_GEO = { silk: out(silk), rest: out(rest), restKind: rest.K };
    return JOCKEY_GEO;
  }
  function jockeyColors(capColor) {
    const K = JOCKEY_GEO.restKind, arr = new Float32Array(K.length * 3);
    const C = [new THREE.Color('#fff'), new THREE.Color('#f4f4f0'), new THREE.Color('#1a1a1a'), new THREE.Color(capColor), new THREE.Color('#d9a982'), new THREE.Color('#2a3440'), new THREE.Color('#b8bcc2')];   // 5 ゴーグル・6 あぶみ（7代目）
    for (let i = 0; i < K.length; i++) { const c = C[K[i]]; arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    return new THREE.BufferAttribute(arr, 3);
  }

  // ---- 11代目：毛の質感（自分で書いたシェーダー。MeshPhong に足す）----
  //  ・毛の流れにそった細長いつや（異方性のハイライト・2つ：白っぽい強いつや＋毛色のやわらかいつや）
  //  ・ふちが明るくなる光（リム）・光の当たらない側も真っ黒にしない（毛の中で光がちる感じ）
  //  ・たてがみ/しっぽは、毛すじのしま（hairS）を色にかける
  function hairMat(m, k) {
    const U = { uHair: { value: new THREE.Vector3(0.3 * k, 0.4 * k, 0.42) } };
    m.onBeforeCompile = sh => {
      sh.uniforms.uHair = U.uHair;
      sh.vertexShader = 'attribute vec3 hairT;\nattribute float hairS;\nvarying vec3 vHairT;\nvarying float vHairS;\n' + sh.vertexShader.replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
        vec3 hT = hairT;
        #ifdef USE_SKINNING
          hT = (skinMatrix * vec4(hT, 0.0)).xyz;
        #endif
        vHairT = normalize(normalMatrix * hT); vHairS = hairS;`);
      sh.fragmentShader = 'uniform vec3 uHair;\nvarying vec3 vHairT;\nvarying float vHairS;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (vHairS >= 0.0) { float st = sin(vHairS * 6.2832 * 23.0) * 0.5 + sin(vHairS * 6.2832 * 57.0 + 1.3) * 0.3; diffuseColor.rgb *= 0.78 + 0.22 * st; diffuseColor.rgb += vec3(0.035) * max(0.0, st); }`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          {
            vec3 Nn = normalize(normal), Vv = normalize(vViewPosition);
            vec3 Tt = normalize(vHairT - Nn * dot(Nn, vHairT) + 1e-4);
            #if NUM_DIR_LIGHTS > 0
              vec3 Ld = directionalLights[0].direction, Hh = normalize(Ld + Vv);
              float t1 = dot(normalize(Tt + Nn * 0.08), Hh), t2 = dot(normalize(Tt - Nn * 0.18), Hh);
              float s1 = pow(sqrt(max(0.0, 1.0 - t1 * t1)), 110.0), s2 = pow(sqrt(max(0.0, 1.0 - t2 * t2)), 24.0);
              float wl = clamp(dot(Nn, Ld) * 0.6 + 0.4, 0.0, 1.0);
              float sk = vHairS >= 0.0 ? 1.8 : 1.0;
              reflectedLight.directSpecular += directionalLights[0].color * wl * sk * (s1 * uHair.x + s2 * uHair.y * (diffuseColor.rgb + 0.08));
            #endif
            float rim = pow(1.0 - clamp(dot(Nn, Vv), 0.0, 1.0), 3.0);
            reflectedLight.indirectDiffuse += rim * uHair.z * (diffuseColor.rgb * 0.7 + vec3(0.05, 0.06, 0.07));
          }`);
    };
    m.customProgramCacheKey = () => 'hair11';
    return m;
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
      MAT.horseP = hairMat(new THREE.MeshPhongMaterial({ vertexColors: true, skinning: true, shininess: 26, specular: new THREE.Color('#2a251e') }), 1);   // 毛のつや（光る所が体の動きで動く）。画質「軽い」では使わない
      MAT.jrest = new THREE.MeshLambertMaterial({ vertexColors: true });
    }
    // 形（位置・骨）は全員で共有、色だけ馬ごと
    const geo = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'skinIndex', 'skinWeight', 'hairT', 'hairS']) geo.setAttribute(k, HORSE_GEO.g.attributes[k]);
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
    g.userData = { arai: KB.arai ? KB.arai(h) : 0, B, P, nose, jk, cloth, phase: (hx % 100) / 100, phase0: (hx % 997) / 997, mesh, tail: [0, 0, 0], tailV: [0, 0, 0], mane: 0, pitch: 0, pitchV: 0, t: 0 };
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
  // 8代目：パドックの見え方（index.html の LOOK → V.setLook）。x＝入れこみの強さ（0〜1 に直したもの）
  const LOOK0 = { g: 0, x: 0 }; let LOOKS = [];
  function applyLook() {
    horses.forEach((g, i) => { const L = LOOKS[i]; g.userData.look = L ? { g: L.g, x: Math.max(0, Math.min(1, (L.ex - 0.55) / 0.35)), ex: L.ex } : null; });
  }
  V.setLook = L => { LOOKS = L || []; applyLook(); };
  // 入れこみの馬は汗でつやが多い（つやの強い材料を1つだけ作って、みんなで使う。画質「軽い」はつやなし）
  function sweat(on) {
    if (V.quality === 'low' || !MAT.horseP) return;
    if (!MAT.horseSweat) { MAT.horseSweat = hairMat(new THREE.MeshPhongMaterial({ vertexColors: true, skinning: true, shininess: 70, specular: new THREE.Color('#9a8e7c') }), 1.6); }
    horses.forEach(g => { const d = g.userData; if (d.mesh) d.mesh.material = on && d.look && d.look.ex > 0.66 ? MAT.horseSweat : MAT.horseP; });
  }
  V.lookInfo = () => horses.map(g => g.userData.look);   // テスト用
  V.horsePos = () => horses.map(g => [g.position.x, g.position.z, g.rotation.y]);   // テスト用（ゲートからスタートで馬がとばないか）
  function animWalk(g, v, dt) {
    const d = g.userData, B = d.B, P = d.P;
    d.t += dt;
    // 8代目：調子で歩き方を変える（LK.g＝見た目の調子 −1〜1・LK.x＝入れこみ 0〜1）。地面を進む速さは同じで、歩幅とテンポ・首・はねる量だけ変える
    //  調子よい＝歩幅が大きくゆったり・首を大きく使う／元気がない＝歩幅が小さくせかせか・首が下がる／入れこみ＝首が上がる・ときどき小走りではねる・しっぽをふる
    const LK = d.look || LOOK0, gP = Math.max(0, LK.g), gN = Math.min(0, LK.g), ex = LK.x;
    const jig = Math.min(1, ex + 0.7 * Math.max(0, (d.arai || 0) - 0.3)) * Math.max(0, Math.sin(d.t * 0.8 + d.phase0 * 6.3)) ** 2;   // 12代目：荒い馬もチャカつく   // 入れこみの馬は、ときどき小走り（数秒ごとに強くなる）
    const strideW = 1.75 * P.scale * (1 + 0.1 * gP + 0.14 * gN - 0.18 * jig);   // なみ足の1完歩 約1.75m
    if (v > 0.05) d.phase = (d.phase + v * dt / strideW) % 1;
    const p = d.phase, TAU = Math.PI * 2, S = DUTYW * strideW / P.scale, k = Math.min(1, v / 1.2);
    const lift = Math.cos(TAU * 2 * p) * (0.012 + 0.006 * gP + 0.05 * jig) * k, pitch = Math.cos(TAU * 2 * (p - 0.1)) * (0.012 + 0.02 * jig) * k;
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
      musFlex(B[MUSB[L.n]], (q < DUTYW ? Math.sin(Math.PI * q / DUTYW) * 0.35 : 0) * w);   // なみ足でも少しだけ
    }
    // 首：1完歩に2回、前の脚が出るたびに上下にうなずく
    const nk = Math.sin(TAU * 2 * (p - 0.15)), na = 1 + 0.9 * gP + 0.55 * gN - 0.5 * ex;   // 首のふり（調子よい＝大きく・元気がない＝小さく）
    const nUp = -0.05 * gP + 0.13 * gN + 0.26 * ex + 0.06 * Math.sin(d.t * 2.3 + d.phase0 * 9) * ex;   // 首の高さ（＋＝上がる）：入れこみは高く、ときどき首をふり上げる
    B.neck.rotation.z = -0.07 * na * nk * k + P.neckSet * 0.6 - 0.06 + nUp; B.head.rotation.z = 0.04 * na * nk * k + P.headSet + 0.12 * ex + 0.06 * gN;
    const kk = 1 - Math.exp(-dt * 6);
    for (let i = 0; i < 3; i++) { d.tail[i] += (0.04 - i * 0.02 - d.tail[i]) * kk; B['tail' + i].rotation.z = d.tail[i]; B['tail' + i].rotation.x = Math.sin(d.t * (1.7 + 2.5 * ex) + i) * (0.06 + 0.22 * ex); }
    d.mane += (Math.sin(TAU * 2 * p) * 0.05 * k - d.mane) * kk; B.mane.rotation.x = d.mane;
    d.jk.position.set(0, lift * 0.5, 0); d.jk.rotation.z = 0;
    tempAct(d, B, k);
  }
  // 12代目：気性のくせ（パドック・返し馬・ゲートの前）。荒い馬ほど よく出る。気性（temper）だけで決める（レースの結果は見ない＝落馬のヒントにはならない）
  //  ・首をふる（頭を左右・上下に）・立ち上がる（前脚を上げる：とても荒い馬だけ・十数秒に1回）・チャカつく（小走り：animWalk の jig を強める）
  function tempAct(d, B, k) {
    const a = d.arai || 0; if (a < 0.2) { B.head.rotation.x = 0; B.neck.rotation.x = 0; return; }
    const t = d.t, ph = d.phase0 * 37;
    // 首をふる：数秒ごとに強くなる波
    const sh = Math.max(0, Math.sin(t * 0.55 + ph)) ** 3 * a;
    B.neck.rotation.x = Math.sin(t * 7.5 + ph) * 0.16 * sh; B.head.rotation.x = Math.sin(t * 7.5 + ph + 0.8) * 0.22 * sh;
    B.neck.rotation.z += 0.18 * sh * Math.max(0, Math.sin(t * 3.1 + ph));
    // 立ち上がる：とても荒い馬（a 0.8 より上＝気性 38 以下）。周期 11〜16 秒・1.6 秒くらい
    if (a > 0.8) { const per = 11 + 5 * d.phase0, q = ((t + ph) % per) / 1.6;
      if (q < 1) { const r = Math.sin(Math.PI * q) * (0.4 + 0.3 * (a - 0.8) / 0.2);
        B.root.rotation.z += r; B.root.position.y += Math.sin(r) * 0.95;   // うしろ脚を中心に、前を上げる（体のまん中で回すので、そのぶん上げる）
        for (const L of LEGS) if (L.fore) { B[L.n + '1'].rotation.z = -1.4 * r / 0.7; B[L.n + '2'].rotation.z = -0.9 * r / 0.7; }
        else B[L.n + '0'].rotation.z -= r * 0.9;
        B.neck.rotation.z += r * 0.4; d.rear = r;
        d.jk.rotation.z = r; d.jk.position.x += 1.35 * Math.sin(r); d.jk.position.y += 1.35 * (1 - Math.cos(r)) + Math.sin(r) * 0.95;   // 騎手も馬といっしょにかたむく
      } else d.rear = 0; }
  }
  V.temperInfo = () => horses.map(g => ({ a: +(g.userData.arai || 0).toFixed(2), rear: +(g.userData.rear || 0).toFixed(2) }));   // テスト用
  const MUSB = { FL: 'mShL', FR: 'mShR', HL: 'mThL', HR: 'mThR' };
  function musFlex(b, c) { if (b) b.scale.set(1 - 0.05 * c, 1 + 0.06 * c, 1 + 0.32 * c); }   // c：1＝いちばんちぢむ（ふくらむ）・マイナス＝のびる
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
      // 7代目：筋肉のうごき。脚が地面をけっている間は筋肉がちぢんで横にふくらみ、空中ではのびて少し平らになる
      const c = (q < DUTY ? Math.sin(Math.PI * q / DUTY) : -0.3 * Math.sin(Math.PI * (q - DUTY) / (1 - DUTY))) * amp;
      musFlex(B[MUSB[L.n]], c * (L.fore ? 1 : 1.15));
    }
    // 首と頭：前脚がついている間（0.3〜0.6）に下がり、後脚でけるとき上がる。頭は首と逆に少しうごいて、目線は前のまま
    const nk = Math.sin(TAU * (p - 0.27));
    B.neck.rotation.z = (-P.neckAmp * nk + P.neckSet) * amp;
    B.head.rotation.z = (0.55 * P.neckAmp * nk + P.headSet) * amp;
    if (d.walk && d.look) {   // 8代目：返し馬だけ。のびのび（調子よい＝首を低く大きく）・入れこみ＝首が上がって騎手がおさえる
      const LK = d.look; B.neck.rotation.z += (-0.06 * Math.max(0, LK.g) * nk + 0.2 * LK.x - 0.04 * Math.max(0, LK.g)) * amp; B.head.rotation.z += 0.1 * LK.x * amp;
    }
    if (d.walk && (d.arai || 0) > 0.3) { const a = d.arai, sh = Math.max(0, Math.sin(d.t * 0.7 + d.phase0 * 20)) ** 3 * a;   // 12代目：返し馬で走りたがる（首を上げてふる）
      B.neck.rotation.z += 0.22 * sh * amp; B.head.rotation.x = Math.sin(d.t * 6 + d.phase0 * 9) * 0.18 * sh; } else { B.head.rotation.x = 0; B.neck.rotation.x = 0; }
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
    if (d.walk && d.look && d.look.x > 0.5) { d.jk.rotation.z = 0.1 * (d.look.x - 0.5) * 2; d.jk.position.x = -0.06; }   // 入れこみの馬：騎手が体をうしろにして手綱をおさえる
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
      if (o.isInstancedMesh && o.dispose) o.dispose();   // 7代目：観客・町・木の行列も消す
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) if (!shared.has(m)) { if (m.map) m.map.dispose(); m.dispose(); }
    });
  }
  // ===============================================================
  //  観客（2026-12-24 7代目）：1人＝絵をはった四角（三角2つ）。16種類の人の絵（自分で描いた）を1まいの絵にならべ、
  //  何千人でも InstancedMesh で1回で描く。ゴールが近づくと、人がぴょんぴょんはねる（形を動かすのは GPU）
  // ===============================================================
  const CROWD_U = { uTime: { value: 0 }, uCheer: { value: 0 } };
  function crowdTex() {
    if (GEO.crowdTex) return GEO.crowdTex;
    const shirts = ['#e8463c', '#ffffff', '#3b6fd8', '#f4c430', '#2d2d33', '#59b14a', '#ff8fb8', '#9aa3ad', '#f08a24', '#7a4fc9', '#1e8a8a', '#c9b48a', '#ffffff', '#d23a66', '#3f4f6e', '#a7d84f'];
    const skins = ['#f1c9a5', '#e0ac85', '#c98d62', '#f6d7bd'], hairs = ['#1d1612', '#3b2a1e', '#5c4330', '#8a8a8a', '#1d1612'];
    GEO.crowdTex = canvasTex(128, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      for (let k = 0; k < 16; k++) {
        const cx = (k % 4) * 32 + 16, top = Math.floor(k / 4) * 64, cheer = k % 3 === 0, hat = k % 5 === 2;
        g.fillStyle = shirts[k];                                         // 体（シャツ）
        g.beginPath(); g.moveTo(cx - 9, top + 62); g.lineTo(cx - 10, top + 30); g.quadraticCurveTo(cx, top + 24, cx + 10, top + 30); g.lineTo(cx + 9, top + 62); g.fill();
        g.strokeStyle = shirts[k]; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath();   // うで（3人に1人はバンザイ）
        if (cheer) { g.moveTo(cx - 8, top + 32); g.lineTo(cx - 13, top + 12); g.moveTo(cx + 8, top + 32); g.lineTo(cx + 13, top + 12); }
        else { g.moveTo(cx - 9, top + 32); g.lineTo(cx - 12, top + 50); g.moveTo(cx + 9, top + 32); g.lineTo(cx + 12, top + 50); }
        g.stroke();
        g.fillStyle = skins[k % 4]; g.beginPath(); g.arc(cx, top + 18, 7.5, 0, 7); g.fill();                 // 頭
        if (cheer) { g.beginPath(); g.arc(cx - 13, top + 11, 3, 0, 7); g.arc(cx + 13, top + 11, 3, 0, 7); g.fill(); }   // 手
        g.fillStyle = hat ? shirts[(k + 5) % 16] : hairs[k % 5]; g.beginPath(); g.arc(cx, top + 16, 8, Math.PI, 0); g.fill();   // かみ・ぼうし
        if (hat) g.fillRect(cx - 11, top + 15, 22, 3);
      }
    });
    GEO.crowdTex.magFilter = THREE.LinearFilter; return GEO.crowdTex;
  }
  // list：[x, y, z, 向き(y の回転), 大きさ, はねやすさ 0〜1] → 1つの InstancedMesh
  function crowdMesh(list) {
    if (!GEO.crowdPlane) { GEO.crowdPlane = new THREE.PlaneGeometry(0.66, 1.32); GEO.crowdPlane.translate(0, 0.66, 0); }
    if (!MAT.crowd) {
      MAT.crowd = new THREE.MeshBasicMaterial({ map: crowdTex(), alphaTest: 0.5, color: '#e6e6e6' });
      MAT.crowd.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, CROWD_U);
        sh.vertexShader = 'attribute vec3 aOff;\nuniform float uTime;\nuniform float uCheer;\n' + sh.vertexShader
          .replace('#include <uv_vertex>', '#include <uv_vertex>\n  vUv = uv * 0.25 + aOff.xy;')
          .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position);\n  float jp = max(0.0, sin(uTime * 7.0 + aOff.z * 6.2832));\n  transformed.y += jp * jp * 0.28 * uCheer * fract(aOff.z * 7.31) + sin(uTime * 1.3 + aOff.z * 40.0) * 0.015;');
      };
    }
    const n = list.length, m = new THREE.InstancedMesh(GEO.crowdPlane, MAT.crowd, n), off = new Float32Array(n * 3), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V0 = new THREE.Vector3(), S0 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) { const c = list[i], r = ((i * 2654435761) >>> 0) / 4294967296, k = ((i * 40503) >>> 3) % 16;
      Q.setFromAxisAngle(UP, c[3] + (r - 0.5) * 0.3); M.compose(V0.set(c[0], c[1], c[2]), Q, S0.setScalar(c[4] * (0.9 + r * 0.2))); m.setMatrixAt(i, M);
      off[i * 3] = (k % 4) * 0.25; off[i * 3 + 1] = 0.75 - Math.floor(k / 4) * 0.25; off[i * 3 + 2] = c[5] > 0 ? r * c[5] + (1 - c[5]) * 0.001 : 0; }
    // aOff.z：はねる位相（0 ならはねない）。fract(z*7.31) がはねる高さ
    const g = new THREE.BufferGeometry(); g.index = GEO.crowdPlane.index; for (const k of ['position', 'uv', 'normal']) g.setAttribute(k, GEO.crowdPlane.attributes[k]);
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3)); m.geometry = g; m.frustumCulled = false;
    return m;
  }
  let CROWD_PTS = [];
  // 11代目：カメラからいちばん近い観客までのきょり（m）と、もりあがり（0〜1）。音は index.html の crowdTick が作る
  V.crowdInfo = () => { if (!camera || !CROWD_PTS.length) return null; const c = camera.position; let d = 1e9;
    for (const p of CROWD_PTS) { const dx = p[0] - c.x, dy = p[1] - c.y, dz = p[2] - c.z, q = dx * dx + dy * dy + dz * dz; if (q < d) d = q; }
    return { d: Math.sqrt(d), cheer: CROWD_U.uCheer.value, pre: pre ? pre.phase : '', paused: !!paused, playing: !!playing }; };
  V.crowdCheer = (t, c) => { CROWD_U.uTime.value = t; CROWD_U.uCheer.value = c; };
  // ===============================================================
  //  競馬場のまわりの景色（2026-12-24 7代目）
  //  調べたもの：日本語版 Wikipedia の文章（池・見える山・まわりの地形）と OpenStreetMap（© OpenStreetMap contributors・ODbL）の
  //  地図の情報（中心から 30km 以内の山の名前・高さ・方角、4km 以内の海岸線・川、2.5km 以内の土地の使われ方）。tools/osm-around.js
  //  写真・航空写真は見ていない・なぞっていない。建物の形・看板はまねしない（町は四角い箱のならび）
  //  川・海岸線は「いちばん近い点」の方角ときょり（tools/osm-nearest.js）。山は osm-around.js、函館山・富士山（剣ヶ峰）は名前で調べた。
  //  方角どうしの関係は地図のとおり。ぜんぶを回して、いちばん大事な景色が「向こう正面の先」（中継でよく見える所）にくるようにした（back）
  //  きょりはゲームの中ではちぢめて、高さは「見える角度」がだいたい同じになるようにした
  // ===============================================================
  // m：[名前, 方角(度・北から時計回り), きょり(km), 高さ(m)]・sea：[方角, km]・river：[方角, km, はば(m)]・town/field/wood：0〜1・pond：内馬場の池
  const SCENERY = {
    '札幌': { back: 250, m: [['余市岳', 270, 25.8, 1488], ['白井岳', 268, 21.5, 1301], ['無意根山', 225, 28.8, 1460], ['狭薄山', 220, 24.6, 1296], ['漁岳', 190, 29.6, 1318]], river: [[321, 0.67, 10], [121, 3.53, 60]], town: 0.95, tall: 1, field: 0.05, wood: 0.25, pond: 'small' },
    '函館': { back: 175, sea: [175, 0.71], m: [['函館山', 246, 5.98, 334], ['横津岳', 0, 17.4, 1167], ['袴腰岳', 10, 16.2, 1108], ['三森山', 45, 14.4, 842]], river: [[118, 1.64, 14]], town: 0.6, field: 0.05, wood: 0.3 },
    '福島': { back: 270,   // 信夫山は 275m（OSM）− まわりの土地 約65m ＝ 約210m
      m: [['東吾妻山', 268, 22.7, 1975], ['一切経山', 275, 20.8, 1949], ['西吾妻山', 262, 29.8, 2035], ['中吾妻山', 258, 26.3, 1931], ['信夫山', 269, 1.37, 210]], river: [[100, 1.27, 70], [33, 1.05, 14]], town: 0.6, field: 0.3, wood: 0.25 },
    '新潟': { back: 100, sea: [338, 3.26], m: [['二王子岳', 90, 28.6, 1420], ['二本木山', 85, 29.2, 1424], ['五頭山', 130, 21.7, 913], ['菱ヶ岳', 140, 22.6, 974], ['松平山', 145, 21.1, 954]], river: [[251, 3.16, 80], [191, 0.26, 10]], town: 0.2, field: 0.95, wood: 0.3 },
    '東京': { back: 244, fuji: [244, 76.2], m: [['陣馬山', 270, 28.8, 857], ['醍醐丸', 268, 29.2, 867], ['臼杵山', 272, 29.3, 842], ['鍋嵐', 230, 29.9, 817]], river: [[182, 1.18, 70]], town: 0.85, field: 0.35, wood: 0.5 },
    '中山': { back: 0, hills: 1, m: [], river: [[316, 1.49, 10]], town: 0.6, field: 0.6, wood: 0.6 },
    '中京': { back: 60, m: [['猿投山', 40, 20.9, 629], ['三国山', 30, 26.4, 701], ['炮烙山', 90, 26.3, 684], ['六所山', 85, 24.6, 611]], river: [[139, 2.02, 12]], ponds: 4, town: 0.4, field: 0.5, wood: 0.85 },
    '京都': { back: 315, m: [['愛宕山', 315, 19, 924], ['地蔵山', 318, 21, 947], ['竜ヶ岳', 320, 20.7, 921], ['桟敷ヶ岳', 350, 28.1, 896]], river: [[130, 0.45, 70], [318, 0.98, 60], [191, 2.84, 70]], town: 0.5, field: 0.6, wood: 0.2, pond: 'big' },
    '阪神': { back: 270, m: [['六甲山', 270, 9.2, 931], ['西おたふく山', 268, 9.5, 873], ['蛇谷北山', 285, 8.4, 840], ['湯槽谷山', 255, 11, 801]], river: [[176, 0.3, 14], [71, 0.84, 70]], ponds: 1, town: 0.85, field: 0.3, wood: 0.25 },
    '小倉': { back: 200, m: [['福智山', 225, 12.8, 901], ['貫山', 135, 7.6, 712], ['皿倉山', 270, 7.2, 622], ['権現山', 275, 7.7, 617], ['竜王山', 0, 25.8, 614]], river: [[265, 0.42, 30]], town: 0.7, field: 0.1, wood: 0.35 },
  };
  function buildScenery(G, course, standAt) {
    const C = SCENERY[course] || SCENERY['京都'], lowQ = V.quality === 'low', SKY = new THREE.Color('#b9dcf2');
    let seed = 1; for (const ch of course || '') seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const dirOf = b => { const r = (b - C.back) * Math.PI / 180; return [Math.sin(r), -Math.cos(r)]; };   // 方角 → ゲームの中の向き（back の方角が向こう正面の先＝ −z）
    const nearD = km => Math.min(1250, 330 + km * 260), farD = km => Math.min(2300, 900 + km * 48);
    const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), V4 = new THREE.Vector3(), S4 = new THREE.Vector3();
    const avoid = [];                                      // 町・木をおかない帯（川・海）
    const blocked = (x, z) => { for (const a of avoid) { const d = x * a.dx + z * a.dz; if (a.sea ? d > a.d - 30 : Math.abs(d - a.d) < a.w) return true; } return false; };
    const nearTrack = (x, z) => Math.abs(x) < T.L / 2 + T.R + 70 && Math.abs(z) < T.R + 70;
    // ---- 海（函館は南すぐ・新潟は北東の遠く） ----
    if (C.sea) { const [dx, dz] = dirOf(C.sea[0]), d = Math.max(Math.abs(dx) * T.L / 2 + T.R + 120, nearD(C.sea[1]));
      const far = Math.min(1, d / 1400), col = new THREE.Color('#3f86c4').lerp(SKY, far * 0.45);
      // 海岸線（向きに直角な線）から先を、四角い板でおおう（向きをまちがえないよう、点を直接おく）
      const band = (d0, d1, y, mat) => { const px = -dz, pz = dx, L = 4000, P = [], q = (a, t) => [dx * a + px * t, y, dz * a + pz * t];
        P.push(...q(d0, -L), ...q(d0, L), ...q(d1, -L), ...q(d1, L)); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex([0, 2, 1, 1, 2, 3]); g.computeVertexNormals();
        const m = new THREE.Mesh(g, mat); m.material.side = THREE.DoubleSide; m.frustumCulled = false; G.add(m); };
      band(d, d + 4000, -0.2, new THREE.MeshLambertMaterial({ color: col, fog: false }));
      band(d - 40, d, -0.1, new THREE.MeshLambertMaterial({ color: '#e5d3a8' }));
      avoid.push({ dx, dz, d, sea: true }); }
    // ---- 川（土手の芝＋水） ----
    for (const [b, km, wd] of C.river || []) { const [dx, dz] = dirOf(b), w = Math.max(14, wd * 0.7), d = Math.max(Math.abs(dx) * T.L / 2 + T.R + 28 + 60 + w / 2 + 50, nearD(km));   // コースの張り出し＋蛇行＋川はば＋よゆうより外
      const px = -dz, pz = dx, pts = [], idx = [], N = 60;
      for (const [k0, half, y, col] of [[0, w / 2 + 14, -0.3, '#7fbf5a'], [0, w / 2, -0.15, '#4f8fbf']]) {
        const P = []; const ix = [];
        for (let k = 0; k <= N; k++) { const t = (k / N - 0.5) * 4200, off = Math.sin(t / 700 + b) * 60; const cx = dx * (d + off) + px * t, cz = dz * (d + off) + pz * t; P.push(cx - dx * half, y, cz - dz * half, cx + dx * half, y, cz + dz * half); if (k < N) { const i = k * 2; ix.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); } }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(ix); g.computeVertexNormals();
        const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: col, side: THREE.DoubleSide })); G.add(m); }
      avoid.push({ dx, dz, d, w: w / 2 + 70 }); }
    // ---- 田畑（四角い畑のもようの地面） ----
    if (C.field > 0.05) {
      const tex = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#7c9a55'; g.fillRect(0, 0, w, h); const cs = ['#8fb35a', '#a7b866', '#7ea24c', '#b9a76a', '#96b85e', '#a3934f']; for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) { g.fillStyle = cs[((x * 7 + y * 3) >> 5) % cs.length]; g.fillRect(x + 1, y + 1, 30, 30); } });
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3, 3);
      const fm = new THREE.MeshLambertMaterial({ map: tex }), n = Math.round(C.field * 26);
      for (let k = 0; k < n; k++) { const a = rnd() * Math.PI * 2, r = 420 + rnd() * 800, x = Math.cos(a) * r, z = Math.sin(a) * r; if (blocked(x, z) || Math.abs(x) < T.L / 2 + T.R + 240 && Math.abs(z) < T.R + 240) continue;   // 畑の板は大きいので、コースから 240m はなす
        const f = new THREE.Mesh(new THREE.PlaneGeometry(160 + rnd() * 160, 120 + rnd() * 140), fm); f.rotation.x = -Math.PI / 2; f.rotation.z = rnd() * Math.PI; f.position.set(x, -0.45 + k * 0.004, z); G.add(f); } }
    // ---- 町（四角い建物のならび。色・高さはばらばら） ----
    const nB = Math.round((C.town || 0) * (lowQ ? 380 : 900));
    if (nB) { const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, 0.5, 0);
      const rg = new THREE.CylinderGeometry(0.5, 0.5, 1, 3, 1); rg.rotateZ(Math.PI / 2); rg.rotateX(Math.PI / 6); rg.scale(1, 1, 1.15); rg.translate(0, 0.25, 0);   // 三角柱の屋根
      const roofs = new THREE.InstancedMesh(rg, new THREE.MeshLambertMaterial({ flatShading: true }), nB), RCS = ['#5b5f66', '#7a3b2e', '#40505f', '#8a6a4a', '#3d4a3a', '#6b6f75']; let kr = 0;
      const bm = new THREE.InstancedMesh(bg, new THREE.MeshLambertMaterial(), nB), cs = ['#ece7dc', '#d9d4c8', '#c4c7cc', '#e8dcc6', '#b8bec6', '#f2efe8', '#a9a39a', '#d6c3a5'], col = new THREE.Color(); let k = 0;
      for (let t = 0; t < nB * 3 && k < nB; t++) { const a = rnd() * Math.PI * 2, r = 330 + Math.pow(rnd(), 0.8) * 950, x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (blocked(x, z) || nearTrack(x, z) || (z > 0 && Math.abs(x - standAt.x) < T.L * 0.6 && z < T.R + 150)) continue;
        const hh = (C.tall && r < 800 && rnd() < 0.25 ? 25 + rnd() * 45 : 5 + rnd() * rnd() * 22), w = 10 + rnd() * 22;
        const dd = 8 + rnd() * 20; Q4.setFromAxisAngle(UP, rnd() * 0.4 - 0.2 + Math.atan2(x, z)); M4.compose(V4.set(x, 0, z), Q4, S4.set(w, hh, dd)); bm.setMatrixAt(k, M4); bm.setColorAt(k, col.set(cs[(rnd() * cs.length) | 0])); k++;
        if (!lowQ && hh < 11 && kr < nB) { M4.compose(V4.set(x, hh, z), Q4, S4.set(w * 1.06, 3 + w * 0.12, dd * 1.06)); roofs.setMatrixAt(kr, M4); roofs.setColorAt(kr++, col.set(RCS[(rnd() * RCS.length) | 0])); } }   // 11代目：低い家には三角の屋根
      bm.count = k; G.add(bm); roofs.count = kr; if (kr) G.add(roofs); }
    // ---- 木（近くの列＋まわりの林。木の多さは競馬場ごと） ----
    const treeG = new THREE.ConeGeometry(4, 11, 6); treeG.translate(0, 5.5, 0);
    const nT = Math.round(90 + (C.wood || 0) * (lowQ ? 160 : 420)), trees = new THREE.InstancedMesh(treeG, lam('#2f5e2a'), nT); let k2 = 0;
    // 11代目：木の種類をふやす（まるい広葉樹＝幹つき・細長いポプラ）。1本ずつ色を少しかえる
    const bTop = new THREE.IcosahedronGeometry(4.6, 0); bTop.scale(1, 0.85, 1); bTop.translate(0, 7.2, 0); const bTr = new THREE.CylinderGeometry(0.45, 0.6, 4, 5); bTr.translate(0, 2, 0);
    const pop = new THREE.ConeGeometry(1.8, 15, 6); pop.translate(0, 7.5, 0);
    const nB2 = lowQ ? 0 : Math.round(nT * 0.9), nP = lowQ ? 0 : Math.round(nT * 0.25);
    const broad = new THREE.InstancedMesh(bTop, new THREE.MeshLambertMaterial({ flatShading: true }), Math.max(1, nB2)), trunk = new THREE.InstancedMesh(bTr, lam('#5a4330'), Math.max(1, nB2)), popl = new THREE.InstancedMesh(pop, new THREE.MeshLambertMaterial(), Math.max(1, nP));
    { const tc = new THREE.Color(), TCS = ['#3f7a33', '#4b8a3a', '#356b2e', '#5a9142', '#6b8f3a', '#2f6430']; let kb = 0, kp = 0;
      for (let t = 0; t < (nB2 + nP) * 4 && (kb < nB2 || kp < nP); t++) { const a = rnd() * Math.PI * 2, r = 230 + Math.pow(rnd(), 0.7) * 1000, x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (blocked(x, z) || nearTrack(x, z) || (z > 0 && Math.abs(x - standAt.x) < T.L * 0.6 && z < T.R + 120)) continue;
        // 林は かたまって生える：前の木の近くにもう1本おくことが多い
        const n2 = rnd() < 0.55 ? 3 : 1;
        for (let c2 = 0; c2 < n2; c2++) { const xx = x + (c2 ? (rnd() - 0.5) * 24 : 0), zz = z + (c2 ? (rnd() - 0.5) * 24 : 0), s2 = 0.6 + rnd() * 0.9;
          Q4.setFromAxisAngle(UP, rnd() * 6.28); M4.compose(V4.set(xx, 0, zz), Q4, S4.set(s2, s2 * (0.85 + rnd() * 0.4), s2));
          if (kp < nP && rnd() < 0.22) { popl.setMatrixAt(kp, M4); popl.setColorAt(kp++, tc.set(TCS[(rnd() * TCS.length) | 0]).multiplyScalar(0.85)); }
          else if (kb < nB2) { broad.setMatrixAt(kb, M4); broad.setColorAt(kb, tc.set(TCS[(rnd() * TCS.length) | 0]).offsetHSL((rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.06)); trunk.setMatrixAt(kb++, M4); } } }
      broad.count = trunk.count = kb; popl.count = kp; if (kb) { G.add(broad); G.add(trunk); } if (kp) G.add(popl); }
    for (let i = 0; i < 60 && k2 < nT; i++) { const p = pos(i / 60 * T.C + 40, 95 + (i % 3) * 14); if (blocked(p.x, p.z) || (p.z > T.R + 20 && Math.abs(p.x - standAt.x) < T.L * 0.6)) continue; const s2 = 0.7 + ((i * 53) % 10) / 15; M4.makeScale(s2, s2, s2); M4.setPosition(p.x, 0, p.z); trees.setMatrixAt(k2++, M4); }
    for (let t = 0; t < nT * 4 && k2 < nT; t++) { const a = rnd() * Math.PI * 2, r = 260 + rnd() * 900, x = Math.cos(a) * r, z = Math.sin(a) * r; if (blocked(x, z) || nearTrack(x, z) || (z > 0 && Math.abs(x - standAt.x) < T.L * 0.6 && z < T.R + 120)) continue;
      const s2 = 0.6 + rnd() * 0.8; M4.makeScale(s2, s2 * (0.8 + rnd() * 0.5), s2); M4.setPosition(x, 0, z); trees.setMatrixAt(k2++, M4); }
    trees.count = k2; G.add(trees);
    // ---- ため池（中京・阪神の弁天池）・中山のなだらかな丘 ----
    for (let i = 0; i < (C.ponds || 0); i++) { const a = rnd() * Math.PI * 2, r = 380 + rnd() * 500, x = Math.cos(a) * r, z = Math.sin(a) * r; if (blocked(x, z) || nearTrack(x, z)) continue;
      const pd = new THREE.Mesh(new THREE.CircleGeometry(1, 20), lam('#4f8fbf')); pd.rotation.x = -Math.PI / 2; pd.scale.set(40 + rnd() * 50, 30 + rnd() * 40, 1); pd.position.set(x, -0.2, z); G.add(pd); }
    if (C.hills) { const hg = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      for (let i = 0; i < 9; i++) { const a = rnd() * Math.PI * 2, r = 700 + rnd() * 600; const h = new THREE.Mesh(hg, new THREE.MeshLambertMaterial({ color: new THREE.Color('#4f7f3f').lerp(SKY, 0.25 + r / 4000) })); h.scale.set(160 + rnd() * 160, 18 + rnd() * 26, 140 + rnd() * 140); h.position.set(Math.cos(a) * r, -2, Math.sin(a) * r); G.add(h); } }
    // ---- 11代目：雲（canvas で描いた雲の板を、遠くの空にならべて1回で描く。ゆっくり動かさない＝軽い）----
    if (!lowQ) { const ct = canvasTex(256, 128, (g, w, h) => { g.clearRect(0, 0, w, h); let q = 3; const r = () => { q = (q * 1664525 + 1013904223) >>> 0; return q / 4294967296; };
        for (let i = 0; i < 34; i++) { const x = w * (0.15 + r() * 0.7), y = h * (0.45 + r() * 0.3), rr = 14 + r() * 26; const gr = g.createRadialGradient(x, y, 1, x, y, rr); gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.6, 'rgba(250,252,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
        const sh = g.createLinearGradient(0, h * 0.55, 0, h); sh.addColorStop(0, 'rgba(170,185,205,0)'); sh.addColorStop(1, 'rgba(170,185,205,0.35)'); g.globalCompositeOperation = 'source-atop'; g.fillStyle = sh; g.fillRect(0, 0, w, h); });
      const P = [], UV = [], I = [], nC = 16;
      for (let i = 0; i < nC; i++) { const a = (i + rnd() * 0.6) / nC * Math.PI * 2, d = 2300 + rnd() * 800, cw = 500 + rnd() * 700, chh = cw * (0.3 + rnd() * 0.15), y = 260 + rnd() * 420, cx = Math.cos(a) * d, cz = Math.sin(a) * d, tx = -Math.sin(a), tz = Math.cos(a), b = P.length / 3;
        P.push(cx - tx * cw / 2, y, cz - tz * cw / 2, cx + tx * cw / 2, y, cz + tz * cw / 2, cx + tx * cw / 2, y + chh, cz + tz * cw / 2, cx - tx * cw / 2, y + chh, cz - tz * cw / 2);
        UV.push(0, 0, 1, 0, 1, 1, 0, 1); I.push(b, b + 1, b + 2, b, b + 2, b + 3); }
      const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); cg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); cg.setIndex(I);
      const cm = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ map: ct, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false })); cm.frustumCulled = false; cm.renderOrder = -1; G.add(cm); }
    // ---- 山（1つの形にまとめて1回で描く。遠いほど空の色にかすむ。霧はかけない） ----
    const mlist = (C.m || []).slice(); if (C.fuji) mlist.push(['富士山', C.fuji[0], C.fuji[1], 3776, 1]);
    if (mlist.length) { const P = [], Cc = [], I = [], col = new THREE.Color(), snow = new THREE.Color('#f4f6f8');
      for (const [nm, b, km, ele, isFuji] of mlist) { const [dx, dz] = dirOf(b), d = isFuji ? 2350 : farD(km), H = Math.max(40, ele * d / (km * 1000) * (km < 3 ? 1 : 1.5)), Rb = H * (isFuji ? 3.2 : 2.4 + rnd());
        const base = new THREE.Color(isFuji ? '#5f7396' : km < 12 ? '#456d3e' : '#5b7a62').lerp(SKY, Math.min(0.55, 0.12 + d / 6500));
        const parts = isFuji ? [[0, 0, 1, 1]] : [[0, 0, 1, 1], [-0.9, 0.2, 0.7, 0.8], [0.8, -0.1, 0.62, 0.9], [1.6, 0.3, 0.45, 0.7]];   // 主な山＋となりの山なみ
        for (const [ox, oz, hs, rs] of parts) {
          const cx = dx * d + (-dz) * ox * Rb + dx * oz * Rb, cz = dz * d + dx * ox * Rb + dz * oz * Rb, h = H * hs, r = Rb * rs, seg = 10, b0 = P.length / 3;
          P.push(cx, h, cz); (isFuji ? snow : base).toArray(Cc, Cc.length);
          for (let rg = 1; rg <= 2; rg++) for (let s2 = 0; s2 < seg; s2++) { const a = s2 / seg * Math.PI * 2, jr = isFuji ? 1 : 0.8 + rnd() * 0.4, rr = r * rg / 2 * jr, yy = rg === 1 ? h * (isFuji ? 0.55 : 0.5 + rnd() * 0.15) : -2;
            P.push(cx + Math.cos(a) * rr, yy, cz + Math.sin(a) * rr); col.copy(isFuji && rg === 1 ? snow : base).multiplyScalar(rg === 1 ? 1.06 : 0.92); col.toArray(Cc, Cc.length); }
          for (let s2 = 0; s2 < seg; s2++) { const a1 = b0 + 1 + s2, a2 = b0 + 1 + (s2 + 1) % seg, c1 = a1 + seg, c2 = a2 + seg; I.push(b0, a2, a1, a1, a2, c2, a1, c2, c1); }
        } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); g.setIndex(I); g.computeVertexNormals();
      const mm = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, fog: false })); mm.frustumCulled = false; G.add(mm); }
    // ---- 内馬場の池（京都：大きい池と島・札幌：小さい水あそびの池）----
    if (C.pond) { const big = C.pond === 'big';
      const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 28), lam('#3d7fb0')); pond.rotation.x = -Math.PI / 2; pond.scale.set(T.L * (big ? 0.32 : 0.08), T.R * (big ? 0.42 : 0.12), 1); pond.position.set(big ? 0 : T.L * 0.2, 0.02, big ? -T.R * 0.1 : 0); G.add(pond);
      if (big) { const isl = new THREE.Mesh(new THREE.CircleGeometry(1, 16), lam('#6fae56')); isl.rotation.x = -Math.PI / 2; isl.scale.set(18, 12, 1); isl.position.set(T.L * 0.08, 0.04, -T.R * 0.1); G.add(isl);
        const tr = new THREE.Mesh(treeG, lam('#2f5e2a')); tr.scale.setScalar(0.7); tr.position.set(T.L * 0.08, 0, -T.R * 0.1); G.add(tr); } }
  }
  V.sceneryInfo = c => SCENERY[c];
  function buildTrack(race) {
    if (trackGroup) { scene.remove(trackGroup); disposeTree(trackGroup); }
    const G = trackGroup = new THREE.Group();
    const wet = race.going !== '良';
    // 地面
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), lam(wet ? '#3f6b35' : '#4c8a3c')); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.6; G.add(ground);   // 7代目：遠くでコースとちらつかないよう少し下げた
    // 芝（刈り目のしま）
    const turfTex = canvasTex(128, 128, (g, w, h) => { g.fillStyle = wet ? '#3b7d34' : '#47a03c'; g.fillRect(0, 0, w, h); g.fillStyle = wet ? '#357330' : '#3f9436'; g.fillRect(0, 0, w / 2, h);
      // 11代目：芝の色むら（小さい点と、うすいまだら）。外の画像は使わない
      let q = 7; const r = () => { q = (q * 1664525 + 1013904223) >>> 0; return q / 4294967296; };
      for (let i = 0; i < 26; i++) { const x = r() * w, y = r() * h, rr = 6 + r() * 16; g.fillStyle = `rgba(${r() < 0.5 ? '30,70,20' : '120,160,60'},${0.06 + r() * 0.07})`; g.beginPath(); g.ellipse(x, y, rr, rr * 0.6, r() * 3, 0, 6.3); g.fill(); }
      for (let i = 0; i < 900; i++) { g.fillStyle = r() < 0.5 ? 'rgba(20,60,15,0.18)' : 'rgba(150,200,90,0.16)'; g.fillRect(r() * w, r() * h, 1, 1 + (r() * 2 | 0)); } });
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
    // 7代目：スタンドの観客（すわっている人・前の方ほど多い）。画質「軽い」は人数を 1/3
    const lowQ = V.quality === 'low', ppl = [];
    const maxN = lowQ ? 1800 : 5400, cols = Math.floor(stLen / 0.78), rows = 22, keep = Math.min(0.9, maxN / (cols * rows));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const h = ((r * 73856093) ^ (c * 19349663)) >>> 0; if ((h % 1000) / 1000 > keep * (1.25 - r / rows * 0.5)) continue;
      const zz = -12 + r * 1.08 + 0.3, x = -stLen / 2 + (c + 0.5) * stLen / cols + ((h >> 10) % 100 - 50) / 250;
      ppl.push([x, 8.045 + zz * 0.435 - 0.25, 13 + zz * 0.9 - 0.2, Math.PI, 0.82, 0.6]);
    }
    stand.add(crowdMesh(ppl));
    G.add(stand);
    // 7代目：ゴール前の観客（外ラチの外の芝生に立って見ている人・3〜4列）。前を走る馬をかくさないよう、外ラチより外（31〜35m）
    const apron = [], aN = lowQ ? 260 : 760;
    for (let k = 0; k < aN; k++) {
      const h = ((k * 2246822519) >>> 0) / 4294967296, u = -190 + (k / aN) * 215 + (h - 0.5) * 0.6, lane = 31 + ((k * 7) % 4) * 1.15 + h * 0.4;
      const a = pos(u, lane), b = pos(u, 0); apron.push([a.x, 0, a.z, Math.atan2(b.x - a.x, b.z - a.z), 1, 1]);
    }
    G.add(crowdMesh(apron));
    // 11代目：歓声の音のため、観客のいる所の点（スタンドの前・ゴール前の芝生）。カメラがここに近いほど大きく聞こえる
    CROWD_PTS = [];
    for (let u = -T.L * 0.45 - stLen / 2; u <= -T.L * 0.45 + stLen / 2; u += 12) { const p = pos(u, 44); CROWD_PTS.push([p.x, 9, p.z]); }
    for (let u = -190; u <= 25; u += 12) { const p = pos(u, 33); CROWD_PTS.push([p.x, 1.6, p.z]); }
    // 7代目：競馬場ごとのまわりの景色（山・海・川・町・田畑・林・内馬場の池）
    buildScenery(G, race.course, mid);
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
    camera = new THREE.PerspectiveCamera(45, 1, 0.5, 4200);   // 7代目：遠くの山まで（2500→4200）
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
    if (fallJk) fallJk.visible = false; povI = -1;
    preOff();
    T = result.track; startU = result.startU; res = result; field = fld;
    horses.forEach(h => { scene.remove(h); disposeTree(h); }); horses = [];
    buildTrack(race);
    fld.forEach((h, i) => { const g = makeHorse(h, i); scene.add(g); horses.push(g); });
    applyLook();
    clockT = -1.6; playing = true; paused = false; speed = 1; finishedShown = false; onEnd = cb.end; onTick = cb.tick;
    V.place(0); snapCam = true;
  };
  let snapCam = true;
  // t 秒の位置に馬を置く（0.1秒ごとの記録のあいだをなめらかにつなぐ）
  const P = {};
  V.restart = function () { preOff(); clockT = -1.6; playing = true; paused = false; speed = 1; finishedShown = false; V.place(0); snapCam = true; };   // 8代目：作り直さずに、レースを最初から（ワイプで見ていたレースをそのまま走らせる）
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
  V.setRes = r => { res = r; };   // 10代目：騎手モード。時計はそのままで、計算の結果だけ入れかえる（押した所より前は同じ）
  V.clock = () => clockT;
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
      g.userData.jk.visible = !(povOn && i === povI) && !fallOf(i);   // 12代目：騎手の目線のときは自分の騎手をかくす・落馬した騎手は馬の上にいない
      if (g.userData_mk) g.userData_mk.visible = !(povOn && i === povI);
    });
    fallPlace();
    return st;
  };
  // ---- 12代目：落馬（res.rows の dnf・fellT から毎コマ計算する＝seek・リプレイ・setRes でもこわれない）----
  let fallJk = null, fallKey = null;
  function fallRow() { if (!res || !res.rows) return null; for (const r of res.rows) if (r.dnf) return r; return null; }
  function fallOf(i) { const r = fallRow(); return r && r.i === i && clockT >= r.fellT; }
  function fallPlace() {
    const r = fallRow(); if (!r || clockT < r.fellT) { if (fallJk) fallJk.visible = false; return; }
    const g = horses[r.i]; if (!g) return;
    if (!fallJk || fallKey !== g) { if (fallJk) scene.remove(fallJk); fallJk = new THREE.Group(); g.userData.jk.children.forEach(c => fallJk.add(new THREE.Mesh(c.geometry, c.material))); fallJk.scale.copy(g.scale); scene.add(fallJk); fallKey = g; }
    // 落ちた所（fellT のときの馬の位置）。はじめの 0.7 秒は馬からころげ落ちる → そのあとは地面にすわりこむ
    if (!res._fallAt || res._fallAt.r !== r) { const s0 = V.state(r.fellT)[r.i]; res._fallAt = { r, x: s0.x - 2.2, lane: s0.lane, v: s0.v }; }
    const F = res._fallAt, q = Math.min(1, (clockT - r.fellT) / 0.7), e = 1 - (1 - q) * (1 - q);
    pos(startU + F.x + F.v * 0.35 * e, F.lane + 0.6 * e, P);
    fallJk.position.set(P.x, 0.15 * Math.sin(Math.PI * q), P.z); fallJk.rotation.set(0, Math.atan2(-P.tz, P.tx), -1.42 * e);   // 騎手の形は馬の背の高さにあるので、前へたおすと地面に横になる
    fallJk.visible = true;
  }
  // ---- 12代目：騎手の目線（騎手モードの自分の馬）。V3D.setPov(i)：i＝自分の馬（-1 でやめる）・V3D.povLook('f'|'l'|'r'|'b')：見る向き（カメラだけ・レースは変わらない）----
  let povI = -1, povOn = false, povDir = 'f';
  V.setPov = i => { povI = i == null ? -1 : i; povDir = 'f'; snapCam = true; };
  V.povLook = dir => { povDir = dir || 'f'; };
  V.povState = () => ({ on: povOn, i: povI, dir: povDir });
  const POVL = { f: [12, 1.5, 0], l: [0.8, 1.9, -12], r: [0.8, 1.9, 12], b: [-12, 1.9, 0] }, PV0 = new THREE.Vector3(), PV1 = new THREE.Vector3();
  function povUsable(st) {
    if (povI < 0 || camMode !== 0 || !st[povI] || clockT < -0.5) return false;
    const r = fallRow(); if (r && r.i === povI && clockT >= r.fellT + 1.2) return false;   // 落馬したら、ふつうの中継にもどす
    return st[povI].x < res.D + 6;                                                       // ゴールしたら、ふつうの中継（1着のようす）へ
  }

  // ---- カメラ（2026-12-19 作り直し）：テレビ中継のように「カット」を切りかえる ----
  //  ・どのカットにするかは「時間」と「先頭の残り距離」だけで決める（同じ時間なら同じ絵。G.seek でたしかめられる）
  //  ・カットが変わるときはパッと切りかえ、カットの中では馬についていく
  //  道中：先頭集団 → 中団 → 後方 → 正面 → 上空 を 6.5 秒ずつ。3〜4コーナーは高い所から。直線は横から並走 → 残り 260m から正面寄り
  const SHOTS = { gate: 'スタート', lead: '先頭集団', pack: '中団', rear: '後方', head: '正面から', heli: '上空から', corner: '3〜4コーナー', stretch: '最後の直線', front: 'ゴール前', win: '1着', photo: '写真判定', side: '横から', top: '上から' };
  const ROUND = ['lead', 'pack', 'rear', 'head', 'heli'];
  let lastShot = '', baseFov = 45;
  const SV0 = new THREE.Vector3(), SV1 = new THREE.Vector3(), SV2 = new THREE.Vector3();   // 画面の向きを測る入れもの（毎コマ作らない）
  function pickShot(left, st) {
    if (photoIdx) return 'photo';
    if (povUsable(st)) return 'pov';
    if (camMode === 1) return 'side';   // （騎手の目線は camMode 0 のときだけ）
    if (camMode === 2) return 'top';
    if (clockT < 3) return 'gate';
    if (left <= -8) return 'win';
    if (left <= 260) return 'front';
    if (left <= T.L + 20) return 'stretch';
    if (left <= T.L + 330) return 'corner';
    return ROUND[Math.floor((clockT - 3) / 6.5) % ROUND.length];
  }
  function director(st, dt) {
    const D = res.D, FR = fallRow(), gone = FR && clockT >= FR.fellT ? FR.i : -1;   // 12代目：落馬した馬はカメラの計算に入れない
    const sorted = st.map((s, i) => i).filter(i => i !== gone).sort((a, b) => st[b].x - st[a].x), lead = sorted[0], n = sorted.length;
    const avgX = (from, to) => { let s = 0, c = 0; for (let k = Math.max(0, from); k <= Math.min(n - 1, to); k++) { s += st[sorted[k]].x; c++; } return s / c; };
    const front = st[lead].x, left = D - front;
    const shot = pickShot(left, st);
    povOn = shot === 'pov';
    { const nr = povOn ? 0.12 : 0.5; if (camera.near !== nr) { camera.near = nr; camera.updateProjectionMatrix(); } }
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
      case 'pov': {                                     // 12代目：騎手の目線（馬の首と耳ごしに前を見る）
        const g = horses[povI], d = g.userData; g.updateMatrixWorld();
        PV0.set(-0.1, 2.42 + (d.B.root.position.y - 1.25) * 0.55 + d.jk.position.y * 0.5, 0); g.localToWorld(PV0);
        const L = POVL[povDir] || POVL.f; PV1.set(L[0], L[1], L[2]); g.localToWorld(PV1);
        camera.position.copy(PV0); camPos.copy(PV0); camLook.copy(PV1); camera.lookAt(PV1);
        const f2 = baseFov * 1.55; if (Math.abs(camera.fov - f2) > 0.01) { camera.fov = f2; camera.updateProjectionMatrix(); }
        lastShot = shot; snapCam = false;
        return { lead, sorted, left, shot: '騎手の目線', sx: 1, oy: 1, pov: povDir };
      }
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
    // 引き手（2026-12-24 7代目：しっかりした人の形に）：体・頭・ぼうし・手綱をもつうで は1つの形、
    //   左右の足と、ふるうで は別の形にして、歩くと足が前後に動く（どれも InstancedMesh＝1つの形を1回で描く）。手から馬の口へ引き綱
    const pd = padAt(0, 0), side = Math.sign(pd.nx * -pd.tz + pd.nz * pd.tx) || 1;   // 引き手から見て、馬は z の −side がわ
    const JK = '#2f5d4e', PT = '#e3dccb', SK = '#e2b48c', SH = '#3a2c24', CP = '#f4f1ea';   // 上着（緑）・ズボン（ベージュ）・はだ・くつ・ぼうし（自分で決めた色）
    const inS = -side;                                    // 馬のがわ（引き綱をもつ手のがわ）
    const body = hMerge([
      [hTube([[0, 0.95, 0, 0.11, 0.16], [0.01, 1.12, 0, 0.1, 0.145], [0.01, 1.3, 0, 0.12, 0.18], [0, 1.44, 0, 0.1, 0.19], [0, 1.5, 0, 0.05, 0.1]], 12), JK],   // 胴（上着）：[x, y, z, 前後の半分, 横の半分]
      [hEll([0, 0.93, 0], [0.12, 0.09, 0.17], [0, 0, 0], 10, 6), PT],                                       // こし
      [hSeg([0, 1.48, 0], [0, 1.58, 0], 0.045, 0.042, 8), SK],                                              // 首
      [hEll([0.01, 1.66, 0], [0.095, 0.11, 0.088], [0, 0, 0], 12, 9), SK],                                 // 頭
      [hEll([0, 1.7, 0], [0.105, 0.085, 0.098], [0, 0, 0], 12, 6, [0, Math.PI * 2, 0, Math.PI * 0.5]), CP], // ぼうし
      [hEll([0.08, 1.705, 0], [0.07, 0.01, 0.08], [0, 0, -0.1], 10, 4), CP],                               // ぼうしのつば
      [hEll([0, 1.43, 0.17 * inS], [0.055, 0.055, 0.055], [0, 0, 0], 8, 6), JK],                           // 引き綱をもつうで：かた
      [hSeg([0, 1.43, 0.17 * inS], [0.12, 1.2, 0.22 * inS], 0.05, 0.042, 8), JK],                          //   上うで
      [hEll([0.12, 1.2, 0.22 * inS], [0.043, 0.043, 0.043], [0, 0, 0], 8, 6), JK],                         //   ひじ
      [hSeg([0.12, 1.2, 0.22 * inS], [0.36, 1.18, 0.26 * inS], 0.04, 0.032, 8), JK],                       //   前うで（前へのばす）
      [hEll([0.39, 1.18, 0.26 * inS], [0.04, 0.035, 0.035], [0, 0, 0], 8, 6), SK],                         //   手
      [hEll([0, 1.43, 0.17 * side], [0.055, 0.055, 0.055], [0, 0, 0], 8, 6), JK],                          // もう1本のかた
    ]);
    const legG = sd => hMerge([                           // 足（こしの関節が原点 → 前後にふる）
      [hSeg([0, 0, 0], [0.02, -0.45, 0.01 * sd], 0.075, 0.058, 9), PT], [hEll([0.02, -0.45, 0.01 * sd], [0.058, 0.058, 0.056], [0, 0, 0], 8, 6), PT],
      [hSeg([0.02, -0.45, 0.01 * sd], [0, -0.86, 0.015 * sd], 0.055, 0.042, 8), PT],
      [hEll([0.05, -0.9, 0.015 * sd], [0.11, 0.04, 0.05], [0, 0, 0], 8, 5), SH]]);
    const armG = hMerge([                                 // ふるうで（かたの関節が原点）
      [hSeg([0, 0, 0], [0.02, -0.27, 0], 0.05, 0.042, 8), JK], [hEll([0.02, -0.27, 0], [0.043, 0.043, 0.043], [0, 0, 0], 8, 6), JK],
      [hSeg([0.02, -0.27, 0], [0.06, -0.52, 0], 0.04, 0.032, 8), JK], [hEll([0.065, -0.56, 0], [0.038, 0.045, 0.034], [0, 0, 0], 8, 6), SK]]);
    const hm = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mk = g => { const m = new THREE.InstancedMesh(g, hm, 18); m.frustumCulled = false; G.add(m); return m; };
    const ropeG = new THREE.CylinderGeometry(0.012, 0.012, 1, 4, 1, true); ropeG.translate(0, 0.5, 0);
    handlers = { body: mk(body), legL: mk(legG(1)), legR: mk(legG(-1)), arm: mk(armG), rope: new THREE.InstancedMesh(ropeG, lam('#5b3a22'), 18), side, inS };
    handlers.rope.frustumCulled = false; G.add(handlers.rope);
    G.visible = false; scene.add(G);
    return G;
  }
  let pre = null;                                         // { phase:'paddock'|'warm', t, focus:[馬の番号], shots, cb }
  const preP = {}, PRE_M4 = new THREE.Matrix4(), PRE_Q = new THREE.Quaternion(), PRE_UP = new THREE.Vector3(0, 1, 0), PRE_S = new THREE.Vector3(1, 1, 1), PRE_V = new THREE.Vector3();
  // カットの予定：[はじまり, 種類, 馬]
  //  8代目：phase は 'paddock'（パドック）・'warm'（本馬場入場・返し馬）・'gate'（ファンファーレ → 輪乗り → 枠入り → 体勢完了）
  function preShots(phase, focus) {
    const out = []; let t = 0;
    if (phase === 'paddock') { out.push([0, 'wide']); t = 3.5; for (const i of focus) { out.push([t, 'focus', i]); t += 2.8; } out.push([t, 'wide2']); t += 2.4; }
    else if (phase === 'warm') { out.push([0, 'enter']); t = 4; for (const i of focus.slice(0, 3)) { out.push([t, 'focus', i]); t += 2.6; } out.push([t, 'wide']); t += 2.6; }   // 大事な順の3頭（その馬たちは先にコースへ出る）
    else { const G = gatePlan(); out.push([0, 'fan'], [G.fan, 'load'], [G.done, 'set']); t = G.done + 1.4; }
    return { list: out, end: t };
  }
  function warmDist(i, t) {                               // 返し馬：i 番の馬が t 秒までに進んだ長さ（はじめは歩き → 軽く走る）
    // コースに出る順：アップで見せる馬が先。出る前の馬（tau < 0）は、うしろから歩いて入ってくる（前からこの形。前は「tau<=0 なら止める」の行がコメントの中に入っていた）
    const tau = t - 0.5 - (pre.order ? pre.order[i] : i) * 0.35;
    // 8代目：調子で返し馬の速さを変える（調子よい＝のびのび速い・元気がない＝ゆっくり・入れこみ＝早く走りだして行きたがる）
    const L = horses[i].userData.look || LOOK0;
    const vc = (8.6 + ((i * 37) % 10) / 4) * (1 + 0.1 * L.g + 0.1 * L.x), w = 1.8, t1 = 1.2 - 0.6 * L.x, t2 = 1.6;
    if (tau < t1) return { d: w * tau, v: w, on: true };
    if (tau < t1 + t2) { const s2 = tau - t1, a = (vc - w) / t2; return { d: w * t1 + w * s2 + a * s2 * s2 / 2, v: w + a * s2, on: true }; }
    return { d: w * t1 + (w + vc) / 2 * t2 + vc * (tau - t1 - t2), v: vc, on: true };
  }
  // ---- ゲート（8代目）：ファンファーレのあいだは ゲートのうしろで輪乗り → 奇数番から枠入り → 偶数番 → 最後に大外 → 体勢完了 ----
  //  入った場所は レースの 0 秒の位置（V.state(0)）と同じ → スタートで馬がとばない
  let GP = null;
  // 2026-12-28 9代目：輪乗り（だ円の上をみんなで回る）をやめた。→ 馬ごとにゲートのうしろの「待つ場所」で、ゆっくり数歩あるいては止まって待つ。
  //   よばれた馬から、引き手（ゲートの係の人）に引かれて ゲートのうしろ → ゲートの中へ、ゆっくり歩いて入る
  const GW = { du: -15, v: 0.9, VW: 2.1, FAN: 6.2, GAP: 0.8 };   // 待つ場所の中心（ゲートの 15m うしろ）・待つときの歩く速さ・ゲートへ行く速さ・ファンファーレの長さ・入る間かく   // 輪乗りのだ円（ゲートの 16m うしろ・周り約49m＝16頭で約3m ずつ）・歩く速さ・ゲートへ行く速さ・ファンファーレの長さ・入る間かく
  function gateOrder(n) {
    const last = n - 1, all = [...Array(n).keys()];
    return all.filter(i => i !== last && i % 2 === 0).concat(all.filter(i => i !== last && i % 2 === 1), [last]);   // i は 0 から → i が偶数＝奇数番
  }
  V.gateOrder = gateOrder;
  const hsh = (i, k) => { let x = (i * 374761393 + k * 668265263) >>> 0; x = Math.imul(x ^ (x >>> 13), 1274126177); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
  function waitSpot(i, k) {                                // i 番の馬の k 回目の「立ち止まる所」（待つ場所のまわり 2m くらい）
    // 10代目：自分のゲートのだいたい真うしろで待つ（先によばれる奇数番＝i が偶数は前の列・あとの偶数番はうしろの列）。
    //   前は 3れつにまぜてならべていたので、よばれた馬がななめに歩いて、待っている馬とぶつかった（ブラウザで 0.24m まで近づいた）
    const last = horses.length - 1, row = i === last ? 2 : i % 2, lane0 = 1 + i * 1.05;
    const cu = startU + GW.du + 3 - row * 6.5 + (hsh(i, 51) - 0.5) * 2.4, cl = lane0 + (i === last ? 1.5 : 0) + (hsh(i, 52) - 0.5) * 0.6;   // 列の中では前後に少しばらばら
    if (k < 0) return { u: cu, lane: cl };
    return { u: cu + (hsh(i, k) - 0.5) * 2.6, lane: cl + (hsh(i, k + 99) - 0.5) * 0.7 };
  }
  function waitAt(i, t, o) {                               // 待つ：止まる（3〜6秒）→ 数歩あるく（2〜3m）→ 止まる …
    const P = 6.5 + hsh(i, 7) * 3, ph = t / P + hsh(i, 3), k = Math.floor(ph), f = ph - k, walk = 0.45;   // 1回のうち 前の 55% は止まる
    const a = waitSpot(i, k), b = waitSpot(i, k + 1);
    let du = b.u - a.u, dl = b.lane - a.lane; if (Math.abs(du) + Math.abs(dl) < 0.3) { du = 1; dl = 0.2; }
    if (f < 1 - walk) { o.u = a.u; o.lane = a.lane; o.v = 0; }
    else { const w = (f - (1 - walk)) / walk, e = w * w * (3 - 2 * w); o.u = a.u + (b.u - a.u) * e; o.lane = a.lane + (b.lane - a.lane) * e; o.v = GW.v * Math.sin(w * Math.PI) * 1.4; }
    // 止まっているときは、次に歩く方を少しずつ向く（前に歩いた向きのまま止まる → くるっと回らない）
    if (f < 1 - walk) { const pa = waitSpot(i, k - 1), q = Math.min(1, f / (1 - walk) * 1.4); const pu = a.u - pa.u, pl = a.lane - pa.lane; o.du = pu + (du - pu) * q; o.dl = pl + (dl - pl) * q; }
    else { o.du = du; o.dl = dl; }
    return o;
  }
  function gatePlan() {
    if (GP && GP.res === res && GP.n === horses.length) return GP;
    const n = horses.length, st0 = V.state(0), ord = gateOrder(n), P = [], tmp = {};
    let fuss = -1, fx = 0.78; horses.forEach((g, i) => { const L = g.userData.look; if (L && L.ex > fx) { fx = L.ex; fuss = i; } });   // 入れこみがいちばん強い馬（あれば1頭）は、ゲートの前で少しいやがる
    let tk = GW.FAN, done = 0;
    ord.forEach((i, k) => {
      const s0 = waitAt(i, tk, tmp), p = { k, t0: tk, s0: { u: s0.u, lane: s0.lane }, back: { u: startU - 6.5, lane: st0[i].lane }, end: { u: startU + st0[i].x, lane: st0[i].lane }, extra: i === fuss ? 1.8 : 0 };
      p.L1 = Math.hypot(p.back.u - p.s0.u, p.back.lane - p.s0.lane); p.L2 = p.end.u - p.back.u;
      p.t1 = p.t0 + p.extra + (p.L1 + p.L2) / GW.VW + 0.6; done = Math.max(done, p.t1);
      P[i] = p; tk += GW.GAP + p.extra * 0.6;
    });
    GP = { res, n, P, ord, fan: GW.FAN, fuss, done: done + 0.7 };
    return GP;
  }
  function gatePose(i, t, o) {
    const p = GP.P[i]; o.in = false; o.fuss = false; o.lead = false;
    if (t < p.t0) return waitAt(i, t, o);
    if (t < p.t0 + p.extra) { const w = Math.sin((t - p.t0) * 3.2); o.u = p.s0.u - 0.5 + 0.5 * Math.cos((t - p.t0) * 1.6); o.lane = p.s0.lane + 0.3 * w; o.du = p.back.u - p.s0.u; o.dl = p.back.lane - p.s0.lane + 6 * w; o.v = 0.9; o.fuss = true; return o; }   // いやがって、うしろに下がったり首をふったり
    const tw = t - p.t0 - p.extra, s = Math.max(0, tw < 1.2 ? GW.VW * tw * tw / 2.4 : GW.VW * (tw - 0.6)); o.fuss = false;   // 9代目：止まっている所から ゆっくり歩きだす
    if (s < p.L1) { const f = s / p.L1; o.u = p.s0.u + (p.back.u - p.s0.u) * f; o.lane = p.s0.lane + (p.back.lane - p.s0.lane) * f; o.du = p.back.u - p.s0.u; o.dl = p.back.lane - p.s0.lane; o.v = GW.VW * Math.min(1, tw / 1.2 + 0.2); o.lead = true; return o; }
    if (s < p.L1 + p.L2) { o.u = p.back.u + (s - p.L1); o.lane = p.end.lane; o.du = 1; o.dl = 0; o.v = GW.VW * Math.min(1, (p.L1 + p.L2 - s) / 1.2 + 0.3); o.lead = s < p.L1 + p.L2 - 2.5; return o; }
    o.u = p.end.u; o.lane = p.end.lane; o.du = 1; o.dl = 0; o.v = 0; o.in = true; return o;
  }
  const GPo = {}, GQ0 = {}, GQ1 = {};
  // 7代目：引き手 k 番の形をおく（体・左右の足・ふるうで・引き綱）。ph＝歩きの位相（1で1歩×2）
  const HP = { m: new THREE.Matrix4(), l: new THREE.Matrix4(), r: new THREE.Matrix4(), v: new THREE.Vector3(), w: new THREE.Vector3(), q: new THREE.Quaternion(), e: new THREE.Euler() };
  function handPose(k, x, z, ry, ph, horse) {
    const H = handlers, sw = Math.sin(ph * Math.PI * 2), bob = Math.abs(Math.cos(ph * Math.PI * 2)) * 0.025;
    HP.q.setFromAxisAngle(PRE_UP, ry); HP.m.compose(HP.v.set(x, bob, z), HP.q, PRE_S); H.body.setMatrixAt(k, HP.m);
    const leg = (mesh, zz, a) => { HP.e.set(0, 0, a); HP.l.makeRotationFromEuler(HP.e); HP.l.setPosition(0, 0.95, zz); HP.r.multiplyMatrices(HP.m, HP.l); mesh.setMatrixAt(k, HP.r); };
    leg(H.legL, 0.1, sw * 0.42); leg(H.legR, -0.1, -sw * 0.42);
    HP.e.set(0, 0, (H.side > 0 ? -sw : sw) * 0.38); HP.l.makeRotationFromEuler(HP.e); HP.l.setPosition(0, 1.43, 0.17 * H.side); HP.r.multiplyMatrices(HP.m, HP.l); H.arm.setMatrixAt(k, HP.r);
    // 引き綱：手 → 馬の口（馬の頭の骨の先）
    HP.v.set(0.39, 1.18, 0.26 * H.inS).applyMatrix4(HP.m);
    horse.userData.B.head.updateWorldMatrix(true, false); HP.w.set(0.42, -0.42, 0).applyMatrix4(horse.userData.B.head.matrixWorld);
    const dx = HP.w.x - HP.v.x, dy = HP.w.y - HP.v.y, dz = HP.w.z - HP.v.z, len = Math.hypot(dx, dy, dz) || 1;
    HP.q.setFromUnitVectors(PRE_UP, HP.w.set(dx / len, dy / len, dz / len)); HP.r.compose(HP.v, HP.q, HP.w.set(1, len, 1)); H.rope.setMatrixAt(k, HP.r);
  }
  function prePlace(dt) {
    const n = horses.length, ph = pre.phase, t = pre.t, out = [];
    let hc = 0;
    if (ph === 'gate') { gatePlan(); if (handlers && handlers.body.parent === padGroup) for (const k of ['body', 'legL', 'legR', 'arm', 'rope']) scene.add(handlers[k]); }   // 9代目：係の人はゲートでも出す（パドックのグループの外へ）
    const warm = ph === 'warm' ? horses.map((_, i) => warmDist(i, t)) : null;
    if (warm) {   // 8代目：同じ列（内外）の馬が、うしろから重なってぬけないように（速さが馬ごとにちがうため）
      const byOrd = horses.map((_, i) => i).sort((a, b) => pre.order[a] - pre.order[b]), lastD = {}, lastV = {};
      for (const i of byOrd) { const ln = pre.order[i] % 5; if (lastD[ln] != null && warm[i].d > lastD[ln] - 7) { warm[i].d = lastD[ln] - 7; warm[i].v = Math.min(warm[i].v, lastV[ln]); } lastD[ln] = warm[i].d; lastV[ln] = warm[i].v; }
    }
    for (let i = 0; i < n; i++) {
      const g = horses[i], d = g.userData; d.walk = true;
      if (ph === 'paddock') {
        // 8代目：入れこみの馬は、引き手を引っぱって少し前・外へ出たり、もどったりする
        const lx = Math.min(1, (d.look ? d.look.x : 0) + 0.8 * Math.max(0, (d.arai || 0) - 0.25)), pull = lx * (0.35 + 0.3 * Math.sin(t * 1.3 + i * 2.1)), sway = lx * 0.28 * Math.sin(t * 2.1 + i);   // 12代目：荒い馬は引き手を引っぱる
        padAt(t * PAD.v - i * (PAD.len / Math.max(n, 12)) + pull, sway, preP);
        g.position.set(preP.x, 0, preP.z); g.rotation.y = Math.atan2(-preP.tz, preP.tx) + sway * 0.5; g.visible = true; d.jk.visible = false; d.push = false;
        animHorse(g, PAD.v, dt);
        // 引き手：馬の頭の横（外がわ）を、同じ向きで歩く（入れこみの馬では、馬に引っぱられて少しうしろ）
        padAt(t * PAD.v - i * (PAD.len / Math.max(n, 12)), 0, GQ0);
        const hx = GQ0.x + GQ0.tx * (1.0 - pull * 0.4) + GQ0.nx * 0.9, hz = GQ0.z + GQ0.tz * (1.0 - pull * 0.4) + GQ0.nz * 0.9;
        handPose(hc++, hx, hz, Math.atan2(-GQ0.tz, GQ0.tx), t * 1.85 + i * 0.37, g);
        out.push({ x: preP.x, z: preP.z });
      } else if (ph === 'warm') {
        const w = warm[i], u = 45 - w.d, lane = 3.5 + (pre.order[i] % 5) * 2.3;
        pos(u, lane, preP); g.position.set(preP.x, 0, preP.z); g.rotation.y = Math.atan2(-preP.tz, preP.tx) + Math.PI;   // コースを逆に（ゴールの方からスタートの方へ）
        g.visible = w.on; d.jk.visible = true; d.push = false;
        animHorse(g, w.v, dt);
        out.push({ u, lane, x: preP.x, z: preP.z });
      } else {
        const q = gatePose(i, t, GPo);
        pos(q.u, q.lane, GQ0); pos(q.u + q.du * 0.05, q.lane + q.dl * 0.05, GQ1);
        g.position.set(GQ0.x, 0, GQ0.z);
        // 9代目：向きは少しずつ変える（1秒に 1.6 ラジアンまで）。止まっても向きはそのまま
        const yw = Math.atan2(-(GQ1.z - GQ0.z), GQ1.x - GQ0.x);
        if (d.gYaw == null || dt > 0.2 || dt === 0.016) d.gYaw = yw; else { let dy = yw - d.gYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); d.gYaw += Math.max(-1.6 * dt, Math.min(1.6 * dt, dy)); }
        g.rotation.y = d.gYaw;
        g.visible = true; d.jk.visible = true; d.push = false;
        animHorse(g, q.v, dt);
        if (q.lead && handlers) {   // ゲートの係の人が、頭の横を歩いて引いていく
          const ry = d.gYaw, fx = Math.cos(ry), fz = -Math.sin(ry), nx = Math.sin(ry), nz = Math.cos(ry);
          handPose(hc++, GQ0.x + fx * 1.0 - nx * 0.9, GQ0.z + fz * 1.0 - nz * 0.9, ry, pre.t * 1.4 + i * 0.37, g);
        }
        out.push({ u: q.u, lane: q.lane, x: GQ0.x, z: GQ0.z, in: !!q.in, fuss: !!q.fuss });
      }
    }
    if (handlers) for (const k of ['body', 'legL', 'legR', 'arm', 'rope']) { handlers[k].count = hc; handlers[k].instanceMatrix.needsUpdate = true; }
    return out;
  }
  function preCamera(st) {
    const L = pre.shots.list; let k = 0; while (k + 1 < L.length && pre.t >= L[k + 1][0]) k++;
    let [, kind, fi] = L[k];
    if (pre.pin && pre.phase !== 'gate' && pre.t < pre.pin.until) { kind = 'focus'; fi = pre.pin.i; }   // 8代目：タップでえらんだ馬をしばらくうつす
    const key = pre.phase + kind + (fi == null ? '' : fi);
    if (key !== pre.lastKey) { pre.lastKey = key; snapCam = true; }
    let cp, ly = 1.2, look, fov = 1;
    if (pre.phase === 'paddock') {
      if (kind === 'wide') { cp = { x: -4, y: 9, z: PAD.b + 19 }; look = { x: 1, z: -1 }; fov = 0.95; }
      else if (kind === 'wide2') { cp = { x: PAD.a + 14, y: 6, z: PAD.b + 9 }; look = { x: -3, z: 0 }; fov = 0.9; }
      else { const h = horses[fi], d = padAt(pre.t * PAD.v - fi * (PAD.len / Math.max(horses.length, 12)), 0); cp = { x: d.x - d.nx * 5.6 + d.tx * 2.0, y: 1.9, z: d.z - d.nz * 5.6 + d.tz * 2.0 }; look = { x: h.position.x + d.tx * 0.4, z: h.position.z + d.tz * 0.4 }; fov = 0.85; ly = 1.25; }   // 輪の内がわ（芝の上）から、見ている人を背景にうつす
    } else if (pre.phase === 'warm') {
      if (kind === 'enter') { const a = pos(8, 24), b = pos(40, 6); cp = { x: a.x, y: 5, z: a.z }; look = { x: b.x, z: b.z }; fov = 0.55; }
      else if (kind === 'wide') { const a = pos(-150, 44), b = pos(-55, 6); cp = { x: a.x, y: 16, z: a.z }; look = { x: b.x, z: b.z }; fov = 0.85; }
      else { const s = st[fi], a = pos(s.u - 7, s.lane + 13); cp = { x: a.x, y: 2.8, z: a.z }; look = { x: s.x, z: s.z }; fov = 0.55; ly = 1.4; }
    } else {   // ゲート
      if (kind === 'fan') { const a = pos(startU - 6, -18), b = pos(startU - 15, 8); cp = { x: a.x, y: 7.5, z: a.z }; look = { x: b.x, z: b.z }; fov = 0.85; }
      else if (kind === 'load') { const a = pos(startU - 19, -8), b = pos(startU - 1, 9); cp = { x: a.x, y: 4.6, z: a.z }; look = { x: b.x, z: b.z }; fov = 0.78; ly = 1.4; }
      else { const a = pos(startU + 25, -14), b = pos(startU, 8); cp = { x: a.x, y: 7, z: a.z }; look = { x: b.x, z: b.z }; ly = 1.5; }   // レースの「スタート」のカメラと同じ（つなぎめが自然に）
    }
    camPos.set(cp.x, cp.y, cp.z); camLook.set(look.x, ly, look.z); snapCam = false;
    const f = baseFov * fov; if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); }
    camera.position.copy(camPos); camera.lookAt(camLook);
    const out = { kind, focus: kind === 'focus' ? fi : null };
    if (pre.phase === 'gate') {   // 枠入りの様子（実況用）：入った数・いま入っている馬・いやがっている馬
      let inN = 0, cur = -1, curT = -1; const ins = []; for (let i = 0; i < st.length; i++) { if (st[i].in) { inN++; ins.push(i); } const p = GP.P[i]; if (pre.t >= p.t0 && p.t0 > curT) { curT = p.t0; cur = i; } }
      out.gate = { inN, ins, cur, fuss: GP.fuss >= 0 && st[GP.fuss].fuss ? GP.fuss : -1, fanEnd: GP.fan, order: GP.ord };
    }
    return out;
  }
  const rot = (a, k) => a.length ? a.slice(k % a.length).concat(a.slice(0, k % a.length)) : a;
  function preEnter(phase) {
    pre.phase = phase; pre.t = 0; pre.lastKey = ''; pre.pin = null;
    // 返し馬：アップで見せる3頭が先にコースへ出る（くり返しのときは、毎回ちがう3頭）
    const fo = phase === 'warm' && pre.loopN ? rot(pre.focus, pre.loopN * 3) : pre.focus;
    if (phase === 'warm') { const f3 = fo.slice(0, 3), ord = f3.concat(horses.map((_, i) => i).filter(i => !f3.includes(i))); pre.order = []; ord.forEach((i, k) => pre.order[i] = k); }
    pre.shots = preShots(phase, fo);
    const pad = phase === 'paddock'; buildPaddock().visible = pad;
    if (trackGroup) trackGroup.visible = !pad; if (gateGroup) gateGroup.visible = !pad;
    scene.fog.near = pad ? 120 : 250;
    sweat(true);
  }
  function preOff() {
    if (!pre) return; pre = null;
    if (padGroup) padGroup.visible = false; if (trackGroup) trackGroup.visible = true;
    if (handlers) for (const k of ['body', 'legL', 'legR', 'arm', 'rope']) { handlers[k].count = 0; }
    scene.fog.near = 250; snapCam = true; sweat(false);
    horses.forEach(g => { g.visible = true; g.userData.walk = false; g.userData.jk.visible = true; });
  }
  // はじめる：focus＝アップで見せる馬。cb.tick(info)・cb.end()
  //  8代目：opt.seq＝場面の順番（ふつう ['paddock','warm']・馬券を買ったあと ['gate']・馬主 ['paddock','warm','gate']）・opt.loop＝最後まで行ったら最初にもどる（馬券画面のワイプ）
  V.preStart = function (focus, cb, opt) {
    if (fallJk) fallJk.visible = false;
    opt = opt || {};
    pre = { focus: focus.slice(0, opt.loop ? 99 : 5), cb, paused: false, seq: opt.seq || ['paddock', 'warm'], k: 0, loop: !!opt.loop, loopN: 0 };
    preEnter(pre.seq[0]); playing = true; };
  function preNext() {   // 次の場面へ。もうないとき：くり返しなら最初へ、そうでなければレースへ
    if (!pre) return 'race';
    pre.k++;
    if (pre.k >= pre.seq.length) { if (!pre.loop) { V.preEnd(); return 'race'; } pre.k = 0; pre.loopN++; }
    preEnter(pre.seq[pre.k]); return pre.phase;
  }
  V.prePause = on => { if (pre) pre.paused = !!on; };   // 情報カードを見ている間は止める
  V.preSkip = () => preNext();
  V.preEnd = function () { if (!pre) return; const cb = pre.cb; preOff(); clockT = -1.6; if (cb && cb.end) cb.end(); };
  V.preStop = () => preOff();                            // 8代目：やめる（レースには進まない。馬券画面からもどるとき）
  V.preActive = () => !!pre;
  V.prePhase = () => pre ? pre.phase : '';
  V.prePin = i => { if (pre && i >= 0) { pre.pin = { i, until: pre.t + 6 }; } };   // 8代目：この馬をしばらくアップで
  function preFrame(dt) {
    if (pre.paused) dt = 0;
    pre.t += dt;
    if (pre.t > pre.shots.end) { if (preNext() === 'race') return; }
    const st = prePlace(dt), info = preCamera(st);
    renderer.render(scene, camera);
    if (pre && pre.cb && pre.cb.tick) pre.cb.tick({ phase: pre.phase, t: pre.t, end: pre.shots.end, loopN: pre.loopN, ...info, calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
  }
  // テスト用：レース前の中継の phase の t 秒に飛んで1枚描く
  V.preSeek = function (phase, t, focus) { if (!pre) pre = { focus: focus || [0, 1, 2], cb: null, seq: [phase], k: 0, loopN: 0 }; if (pre.phase !== phase) preEnter(phase); pre.t = t; snapCam = true; const st = prePlace(0.016); const info = preCamera(st); renderer.render(scene, camera); return { ...info, st, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; };
  V.preBench = function (phase, n, at) { V.preSeek(phase, at == null ? 5 : at); const t0 = performance.now(); for (let k = 0; k < n; k++) { pre.t += 1 / 60; const st = prePlace(1 / 60); preCamera(st); renderer.render(scene, camera); } renderer.getContext().finish(); const ms = (performance.now() - t0) / n; return { ms, tris: renderer.info.render.triangles, calls: renderer.info.render.calls }; };
  V.setSpeed = s => speed = s;
  V.cam = () => { camMode = (camMode + 1) % 3; snapCam = true; return ['おまかせ', '横から', '上から'][camMode]; };
  V.skip = () => { clockT = res.rows[0].time + 0.3; };
  V.replay = () => { paused = false; preOff(); clockT = -0.5; finishedShown = false; playing = true; snapCam = true; };
  V.stop = () => { playing = false; };
  // 2026-12-24 7代目：レース中に情報カードを「くわしく」で開いたときの一時停止（時計を止めるだけ）
  let paused = false; V.pause = on => { paused = !!on; }; V.paused = () => paused;
  // 画面の (x, y)（キャンバスの左上から・CSS の px）にいちばん近い馬の番号。r px より遠ければ −1
  V.horseAt = function (x, y, r) {
    if (!lastSt || !camera) return -1; let best = -1, bd = r * r;
    for (let i = 0; i < lastSt.length; i++) { const s = V.screenAt(lastSt[i].x, lastSt[i].lane, 1.4); if (!s.front) continue; const d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; best = i; } }
    return best;
  };

  // ---- 毎コマ ----
  let last = 0, msAvg = 16;
  V.frame = function (now) {
    const dt = Math.max(0, Math.min(0.05, (now - (last || now)) / 1000)); last = now;   // 時間がもどることはない（6代目：念のため）
    if (!playing || !res || paused) return null;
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
    // 7代目：観客のもりあがり（残り 600m からはねはじめ、ゴールでいちばん・そのあと少しずつおさまる）
    CROWD_U.uTime.value += dt; { const lf = info && info.left != null ? info.left : 1e9, want = lf > 600 ? 0.08 : lf > 0 ? 0.25 + 0.75 * (1 - lf / 600) : Math.max(0.3, 1 + lf / 120); CROWD_U.uCheer.value += (want - CROWD_U.uCheer.value) * Math.min(1, dt * 3); }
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
