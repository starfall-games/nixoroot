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
  // 色の種類：0 毛色・1 黒（たてがみ・しっぽ・ひづめ）・2 目・3 流星（顔の白）・4〜7 白い足（脚ごと）
  let HORSE_GEO = null;
  function buildHorseGeo() {
    const P = [], N = [], I = [], SI = [], SW = [], K = [];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
    // geo を「位置 at・回転 rot・大きさ sc」で置いて、骨 bone に付ける。blend＝つけ根を親の骨とまぜる長さ
    function add(geo, at, rot, sc, bone, kind, blend, kindFn) {
      geo = geo.index ? geo : geo; const g = geo.clone();
      const pos0 = g.attributes.position.array.slice();
      e3.set(rot[0], rot[1], rot[2]); q.setFromEuler(e3); m4.compose(v3.set(at[0], at[1], at[2]), q, s3.set(sc[0], sc[1], sc[2]));
      g.applyMatrix4(m4);
      const base = P.length / 3, pa = g.attributes.position.array, na = g.attributes.normal.array;
      const parent = BONES[bone][1];
      for (let i = 0; i < pa.length / 3; i++) {
        P.push(pa[i * 3], pa[i * 3 + 1], pa[i * 3 + 2]); N.push(na[i * 3], na[i * 3 + 1], na[i * 3 + 2]);
        const ly = pos0[i * 3 + 1];                       // 部品の中での高さ（0＝つけ根、下がマイナス）
        let w = 1; if (blend && parent >= 0 && ly > -blend) w = 0.5 + 0.5 * Math.min(1, -ly / blend);
        SI.push(bone, parent >= 0 ? parent : 0, 0, 0); SW.push(w, 1 - w, 0, 0);
        K.push(kindFn ? kindFn(pos0[i * 3], ly, pos0[i * 3 + 2]) : kind);
      }
      const ix = g.index.array; for (let i = 0; i < ix.length; i++) I.push(ix[i] + base);
    }
    const sph = (w, h) => new THREE.SphereGeometry(1, w || 14, h || 10);
    const cyl = (r0, r1, len, seg) => { const g = new THREE.CylinderGeometry(r0, r1, len, seg || 9, 2, false); g.translate(0, -len / 2, 0); return g; };   // つけ根が 0、下へのびる
    const R = BI.root;
    // ---- 胴（おなか・胸・おしり）：だ円の球を重ねて、なめらかな形に ----
    add(sph(16, 12), [0, 1.36, 0], [0, 0, 0.03], [0.74, 0.34, 0.29], R, 0);
    add(sph(), [0.48, 1.36, 0], [0, 0, -0.25], [0.42, 0.4, 0.3], R, 0);           // 胸
    add(sph(), [-0.5, 1.42, 0], [0, 0, 0.1], [0.43, 0.38, 0.32], R, 0);           // おしり
    add(sph(10, 8), [0.62, 1.2, 0], [0, 0, 0], [0.22, 0.24, 0.24], R, 0);         // 胸の前（肩）
    // ---- 首（つけ根が太く、頭の方は細い）・頭・耳・目 ----
    const nk = BI.neck, hd = BI.head, nAng = 2.21;     // 首は前に 35° くらい上がる（円柱は下向きに作るので、ぐるっと回す）
    add(cyl(0.3, 0.16, 0.86, 12), [0.62, 1.52, 0], [0, 0, nAng], [1, 1, 0.72], nk, 0, 0.12);
    add(sph(10, 8), [1.27, 2.0, 0], [0, 0, 0], [0.17, 0.17, 0.13], nk, 0);       // 首と頭のつなぎ
    add(sph(14, 10), [1.47, 1.86, 0], [0, 0, -0.75], [0.34, 0.15, 0.12], hd, 0, 0, (x, y) => x > 0.55 && y > 0.1 ? 3 : 0);   // 頭（前の上は流星）
    add(sph(10, 8), [1.66, 1.62, 0], [0, 0, -0.75], [0.12, 0.11, 0.1], hd, 0);    // 鼻先
    [0.07, -0.07].forEach(z => {
      add(new THREE.ConeGeometry(0.045, 0.16, 5), [1.3, 2.13, z], [0, 0, 0.5], [1, 1, 1], hd, 0);   // 耳
      add(sph(6, 4), [1.47, 1.94, z * 1.6], [0, 0, 0], [0.035, 0.035, 0.03], hd, 2);           // 目
    });
    // ---- たてがみ：首の上にそった、うすい板 ----
    add(new THREE.BoxGeometry(0.78, 0.13, 0.05, 6, 1, 1), [0.86, 1.92, 0], [0, 0, 0.635], [1, 1, 1], BI.mane, 1);
    // ---- しっぽ：3つの骨でゆれる ----
    add(cyl(0.09, 0.07, 0.3, 7), [-0.86, 1.6, 0], [0, 0, -0.85], [1, 1, 0.8], BI.tail0, 1, 0.08);
    add(cyl(0.08, 0.1, 0.32, 7), [-1.05, 1.42, 0], [0, 0, -0.4], [1, 1, 0.7], BI.tail1, 1, 0.08);
    add(cyl(0.1, 0.02, 0.45, 7), [-1.16, 1.15, 0], [0, 0, -0.15], [1, 1, 0.6], BI.tail2, 1, 0.1);
    // ---- 脚（上は太く、下は細い。ひざ・球節は丸く。ひづめは黒） ----
    LEGS.forEach((L, k) => {
      const sock = 4 + k, x1 = L.x + (L.fore ? 0 : -0.06);
      add(cyl(L.fore ? 0.12 : 0.15, 0.075, L.top - L.knee, 9), [L.x, L.top, L.z], [0, 0, L.fore ? 0 : -0.12], [1, 1, 1], L.b0, 0, 0.1);
      add(sph(8, 6), [x1, L.knee, L.z], [0, 0, 0], [0.075, 0.08, 0.07], L.b1, 0);
      add(cyl(0.062, 0.05, L.knee - L.fet, 8), [x1, L.knee, L.z], [0, 0, 0], [1, 1, 0.9], L.b1, 0, 0.06, (x, y) => y < -0.28 ? sock : 0);
      add(sph(8, 6), [x1, L.fet, L.z], [0, 0, 0], [0.065, 0.06, 0.06], L.b2, sock);
      add(cyl(0.05, 0.06, 0.24, 8), [x1, L.fet, L.z], [0, 0, 0.25], [1, 1, 0.9], L.b2, sock, 0.04);
      add(cyl(0.065, 0.075, 0.1, 8), [x1 + 0.06, 0.1, L.z], [0, 0, 0.25], [1, 1, 1], L.b2, 1);   // ひづめ
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    g.setIndex(I); g.computeBoundingSphere(); g.boundingSphere.radius += 1.5;   // 脚を動かしても消えないように少し大きく
    HORSE_GEO = { g, kind: K };
    return HORSE_GEO;
  }
  // 馬ごとの色：毛色・白い足（0〜4本）・流星
  function horseColors(hx) {
    const H = HORSE_GEO, n = H.kind.length, arr = new Float32Array(n * 3);
    const coat = new THREE.Color(COATS[hx % COATS.length][0]), gray = hx % COATS.length === 5;
    const dark = gray ? new THREE.Color('#8d8780') : new THREE.Color('#15100c'), white = new THREE.Color('#f1ede6'), eye = new THREE.Color('#0b0806');
    const socks = [(hx >> 4) % 5 === 0, (hx >> 6) % 6 === 0, (hx >> 8) % 3 === 0, (hx >> 10) % 4 === 0], blaze = (hx >> 12) % 3 === 0;
    for (let i = 0; i < n; i++) {
      const k = H.kind[i];
      const c = k === 1 ? dark : k === 2 ? eye : k === 3 ? (blaze ? white : coat) : k >= 4 ? (socks[k - 4] ? white : coat) : coat;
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
      GEO.cloth = new THREE.BoxGeometry(0.62, 0.3, 0.66);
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
    const cloth = new THREE.Mesh(GEO.cloth, new THREE.MeshLambertMaterial({ map: numTex(h.no) })); cloth.position.set(-0.06, 0.25, 0); bones[0].add(cloth);   // 背中の骨につける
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
    B.neck.rotation.z = -0.13 * Math.sin(TAU * (p - 0.32)) * amp - 0.06 * amp;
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
