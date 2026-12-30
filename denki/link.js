// =====================================================
//  ZAPPY SEATS ── ちかくの2人でたいせん用の道具（外のライブラリなし・自分で作った）
//   1) QR コードを作る  2) SHA-256（ずるができない「しかけの封筒」用）
//   3) WebRTC のつなぐ情報（SDP）をみじかいコードにする / もどす
// =====================================================
(function (root) {
  'use strict';

  // ---------- 1) QR コード（バイトモード・誤り訂正 L・バージョン1〜12）----------
  const EXP = new Array(512), LOG = new Array(256);
  { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
  const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  function rsEnc(data, n) {
    let g = [1];
    for (let i = 0; i < n; i++) { const ng = new Array(g.length + 1).fill(0); for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= gmul(g[j], EXP[i]); } g = ng; }
    const res = new Array(n).fill(0);
    for (const d of data) { const f = d ^ res.shift(); res.push(0); if (f) for (let i = 0; i < n; i++) res[i] ^= gmul(g[i + 1], f); }
    return res;
  }
  // [ec/ブロック, ブロック数1, データ数1, ブロック数2, データ数2]
  const VT = [null, [7, 1, 19, 0, 0], [10, 1, 34, 0, 0], [15, 1, 55, 0, 0], [20, 1, 80, 0, 0], [26, 1, 108, 0, 0], [18, 2, 68, 0, 0], [20, 2, 78, 0, 0],
    [24, 2, 97, 0, 0], [30, 2, 116, 0, 0], [18, 2, 68, 2, 69], [20, 4, 81, 0, 0], [24, 2, 92, 2, 93]];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58]];
  const dataCw = v => VT[v][1] * VT[v][2] + VT[v][3] * VT[v][4];

  function qrMatrix(bytes) {
    let v = 1;
    for (; v <= 12; v++) { if (Math.ceil((4 + (v < 10 ? 8 : 16) + 8 * bytes.length) / 8) <= dataCw(v)) break; }
    if (v > 12) throw new Error('QRにはながすぎる');
    const bits = [];
    const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    push(4, 4); push(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => push(b, 8));
    const cap = dataCw(v) * 8;
    for (let i = 0; i < 4 && bits.length < cap; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    for (let p = 0; bits.length < cap; p ^= 1) push(p ? 0x11 : 0xEC, 8);
    const cw = []; for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]; cw.push(b); }
    // ブロックに分けて、誤り訂正をつけて、まぜる
    const [ecn, n1, d1, n2, d2] = VT[v]; const blocks = []; let pos = 0;
    for (let i = 0; i < n1 + n2; i++) { const d = i < n1 ? d1 : d2; const dat = cw.slice(pos, pos + d); pos += d; blocks.push({ dat, ec: rsEnc(dat, ecn) }); }
    const out = []; const maxD = Math.max(d1, d2);
    for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.dat.length) out.push(b.dat[i]);
    for (let i = 0; i < ecn; i++) for (const b of blocks) out.push(b.ec[i]);
    const dbits = []; out.forEach(b => { for (let i = 7; i >= 0; i--) dbits.push((b >>> i) & 1); });

    const size = 17 + 4 * v;
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));
    const base = Array.from({ length: size }, () => new Array(size).fill(false));
    const setFn = (x, y, d) => { if (x < 0 || y < 0 || x >= size || y >= size) return; base[y][x] = !!d; fn[y][x] = true; };
    for (let i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); setFn(cx + dx, cy + dy, d !== 2 && d !== 4); }
    const ap = ALIGN[v];
    for (let a = 0; a < ap.length; a++) for (let b = 0; b < ap.length; b++) {
      if ((a === 0 && b === 0) || (a === 0 && b === ap.length - 1) || (a === ap.length - 1 && b === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFn(ap[a] + dx, ap[b] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    const fmt = mask => {
      const data = (1 << 3) | mask; let rem = data; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const b = ((data << 10) | rem) ^ 0x5412; const bit = i => (b >>> i) & 1;
      for (let i = 0; i <= 5; i++) setFn(8, i, bit(i)); setFn(8, 7, bit(6)); setFn(8, 8, bit(7)); setFn(7, 8, bit(8));
      for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(i));
      setFn(8, size - 8, true);
    };
    fmt(0);
    if (v >= 7) {
      let rem = v; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      const b = (v << 12) | rem;
      for (let i = 0; i < 18; i++) { const bit = (b >>> i) & 1, a = size - 11 + (i % 3), c = Math.floor(i / 3); setFn(a, c, bit); setFn(c, a, bit); }
    }
    // データをジグザグにおく
    const data = Array.from({ length: size }, () => new Array(size).fill(false)); let k = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
        const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
        if (!fn[y][x] && k < dbits.length) data[y][x] = dbits[k++] === 1;
      }
    }
    const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
      (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
    const build = m => { const g = []; for (let y = 0; y < size; y++) { g.push([]); for (let x = 0; x < size; x++) g[y].push(fn[y][x] ? base[y][x] : (data[y][x] !== MASKS[m](x, y))); } return g; };
    const penalty = g => {
      let p = 0;
      for (let t = 0; t < 2; t++) for (let a = 0; a < size; a++) { let run = 1; for (let b = 1; b < size; b++) { const c = t ? g[b][a] : g[a][b], d = t ? g[b - 1][a] : g[a][b - 1]; if (c === d) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; } }
      for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) if (g[y][x] === g[y][x + 1] && g[y][x] === g[y + 1][x] && g[y][x] === g[y + 1][x + 1]) p += 3;
      let dark = 0; g.forEach(r => r.forEach(c => { if (c) dark++; })); p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
      return p;
    };
    let best = 0, bestG = null, bestP = 1e9;
    for (let m = 0; m < 8; m++) { const g = build(m); const p = penalty(g); if (p < bestP) { bestP = p; best = m; bestG = g; } }
    fmt(best);   // 形式情報を ほんとうのマスクで かきなおす
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (fn[y][x]) bestG[y][x] = base[y][x];
    return { size, version: v, mask: best, get: (x, y) => bestG[y][x] };
  }
  function strBytes(s) { return Array.from(new TextEncoder().encode(s)); }
  function drawQR(canvas, text, px) {
    const q = qrMatrix(strBytes(text)), quiet = 4, n = q.size + quiet * 2, m = px || Math.max(3, Math.floor(300 / n));
    canvas.width = canvas.height = n * m; const c = canvas.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height); c.fillStyle = '#000';
    for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.get(x, y)) c.fillRect((x + quiet) * m, (y + quiet) * m, m, m);
    return q;
  }

  // ---------- 2) SHA-256 ----------
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function sha256(str) {
    const msg = strBytes(str), l = msg.length; msg.push(0x80); while (msg.length % 64 !== 56) msg.push(0);
    const hi = Math.floor(l * 8 / 4294967296), lo = (l * 8) >>> 0; [hi, lo].forEach(w => { for (let i = 3; i >= 0; i--) msg.push((w >>> (i * 8)) & 255); });
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], W = new Array(64);
    const rr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < msg.length; o += 64) {
      for (let i = 0; i < 16; i++) W[i] = (msg[o + i * 4] << 24) | (msg[o + i * 4 + 1] << 16) | (msg[o + i * 4 + 2] << 8) | msg[o + i * 4 + 3];
      for (let i = 16; i < 64; i++) { const s0 = rr(W[i - 15], 7) ^ rr(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = rr(W[i - 2], 17) ^ rr(W[i - 2], 19) ^ (W[i - 2] >>> 10); W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0; }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0, t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }

  // ---------- 3) つなぐ情報（SDP）⇄ みじかいコード ----------
  const b64 = bytes => { let s = ''; bytes.forEach(b => s += String.fromCharCode(b)); return (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64 = t => { t = t.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; const s = typeof atob === 'function' ? atob(t) : Buffer.from(t, 'base64').toString('binary'); return Array.from(s, c => c.charCodeAt(0)); };
  // SDP から「大事なところだけ」とりだす：ufrag・pwd・指紋(32バイト)・候補(IPv4 か mDNS名 と ポート)
  function sdpToCode(sdp) {
    const g = re => { const m = sdp.match(re); return m ? m[1] : null; };
    const ufrag = g(/a=ice-ufrag:(\S+)/), pwd = g(/a=ice-pwd:(\S+)/), fp = g(/a=fingerprint:sha-256 (\S+)/);
    if (!ufrag || !pwd || !fp) throw new Error('つなぐ情報が足りない');
    const AB = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const fpb = fp.split(':').map(h => parseInt(h, 16));
    let out;
    const cs = ufrag + pwd;
    if ([...cs].every(c => AB.includes(c)) && ufrag.length <= 15 && pwd.length >= 16 && pwd.length <= 31) {   // ふつうの形：6ビットずつ つめて みじかくする
      out = [2, (ufrag.length << 4) | (pwd.length - 16)];
      let acc = 0, nb = 0;
      for (const c of cs) { acc = (acc << 6) | AB.indexOf(c); nb += 6; while (nb >= 8) { out.push((acc >>> (nb - 8)) & 255); nb -= 8; } acc &= (1 << nb) - 1; }
      if (nb) out.push((acc << (8 - nb)) & 255);
      out.push(...fpb);
    } else out = [ufrag.length, ...strBytes(ufrag), pwd.length, ...strBytes(pwd), ...fpb];
    const cands = [];
    for (const m of sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/g)) {
      const host = m[1], port = +m[2]; let e = null;
      if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) e = [0, ...host.split('.').map(Number)];
      else { const u = host.match(/^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i); if (u) { const hex = u.slice(1).join(''); e = [1]; for (let i = 0; i < 32; i += 2) e.push(parseInt(hex.substr(i, 2), 16)); } }
      if (e) cands.push([...e, port >> 8, port & 255]);
      if (cands.length >= 2) break;
    }
    if (!cands.length) throw new Error('つながる場所が見つからない');
    out.push(cands.length); cands.forEach(c => out.push(...c));
    return b64(out);
  }
  function codeToSdp(code, role) {   // role: 'offer' か 'answer'
    const b = unb64(code); let i = 0;
    const str = n => { const s = String.fromCharCode(...b.slice(i, i + n)); i += n; return s; };
    let ufrag, pwd, fp;
    if (b[0] === 2) {
      const AB = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      const ul = b[1] >> 4, pl = (b[1] & 15) + 16, nch = ul + pl, nbytes = Math.ceil(nch * 6 / 8); i = 2;
      let acc = 0, nb = 0, cs = '';
      for (let k = 0; k < nbytes && cs.length < nch; k++) { acc = (acc << 8) | b[i + k]; nb += 8; while (nb >= 6 && cs.length < nch) { cs += AB[(acc >>> (nb - 6)) & 63]; nb -= 6; } acc &= (1 << nb) - 1; }
      i += nbytes; ufrag = cs.slice(0, ul); pwd = cs.slice(ul);
    } else { ufrag = str(b[i++]); pwd = str(b[i++]); }
    fp = b.slice(i, i + 32).map(x => x.toString(16).padStart(2, '0').toUpperCase()).join(':'); i += 32;
    const n = b[i++], lines = [];
    for (let c = 0; c < n; c++) {
      const t = b[i++]; let host;
      if (t === 0) { host = b.slice(i, i + 4).join('.'); i += 4; }
      else { const h = b.slice(i, i + 16).map(x => x.toString(16).padStart(2, '0')).join(''); i += 16; host = `${h.substr(0, 8)}-${h.substr(8, 4)}-${h.substr(12, 4)}-${h.substr(16, 4)}-${h.substr(20)}.local`; }
      const port = (b[i] << 8) | b[i + 1]; i += 2;
      lines.push(`a=candidate:${c + 1} 1 udp ${2113937151 - c} ${host} ${port} typ host`);
    }
    if (!ufrag || !pwd || i > b.length) throw new Error('コードがへん');
    return ['v=0', 'o=- 4611731400430051336 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'a=msid-semantic: WMS',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', 'a=ice-ufrag:' + ufrag, 'a=ice-pwd:' + pwd, 'a=fingerprint:sha-256 ' + fp,
      'a=setup:' + (role === 'offer' ? 'actpass' : 'active'), 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ...lines, 'a=end-of-candidates', ''].join('\r\n');
  }

  // ---------- 4) チャットの ひどいことばフィルター（子ども向け）----------
  // ひらがな・全角半角・大文字小文字・すきま(空白や記号)を ならして さがし、見つけた文字を ＊ に する。30文字まで。
  const BAD = ['しね', '死ね', 'ころす', '殺す', 'しんで', 'きもい', 'きしょい', 'うざい', 'うぜえ', 'うぜぇ', 'ばか', 'ばーか', 'あほ', 'くそ', 'くたばれ', 'ぶす', 'でぶ', 'ごみ', 'まぬけ', 'だまれ', 'きえろ', 'むかつく', 'fuck', 'shit', 'bitch', 'ちんこ', 'まんこ', 'せっくす', 'sex', 'ぶっころ'];
  const norm1 = c => { let n = c.normalize('NFKC').toLowerCase(); n = n[0] || c; const k = n.charCodeAt(0); if (k >= 0x30A1 && k <= 0x30F6) n = String.fromCharCode(k - 0x60); return n; };
  const SEP = /[\s\u3000・\-_.,，。、!！?？~〜*＊'"`´ー]/;
  function chatFilter(text) {
    const chars = Array.from(String(text == null ? '' : text)).slice(0, 30);
    const mask = new Array(chars.length).fill(false);
    const comp = [], idx = [];
    chars.forEach((c, i) => { const n = norm1(c); if (!SEP.test(n) && !SEP.test(c)) { comp.push(n); idx.push(i); } });
    const cs = comp.join('');
    for (const w of BAD) {
      const wn = Array.from(w).map(norm1).join(''); if (!wn) continue;
      let at = 0; while ((at = cs.indexOf(wn, at)) >= 0) { for (let j = idx[at]; j <= idx[at + wn.length - 1]; j++) mask[j] = true; at += 1; }
    }
    // 名前・電話・ID・URL などの もとに なりそうなもの：5けた以上の数字・@・http / www
    const full = chars.map(norm1).join('');
    for (const re of [/[0-9][0-9\-]{4,}/g, /@\S*/g, /(https?:|www\.)\S*/g, /line\s*(id|あいでぃー?)?\s*[:：]?\s*[a-z0-9._-]{3,}/g]) {
      let m; while ((m = re.exec(full)) !== null) { for (let j = m.index; j < m.index + m[0].length; j++) mask[j] = true; if (m[0].length === 0) re.lastIndex++; }
    }
    return chars.map((c, i) => (mask[i] ? '＊' : c)).join('');
  }

  root.ChairLink = { qrMatrix, drawQR, sha256, sdpToCode, codeToSdp, b64, unb64, chatFilter };
  if (typeof module !== 'undefined') module.exports = root.ChairLink;
})(typeof window !== 'undefined' ? window : globalThis);
