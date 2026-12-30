// =====================================================================
//  talk.js（2026-12-24 8代目）：実況の「読み」と、しゃべる文を作るところ
//  ・TALK.yomi(文)：読み上げる前に、数字＋単位・競馬のことば・レース名を ひらがな に直す
//      （画面の字幕は漢字のまま。読み上げだけ直す）
//      例：16頭 → じゅうろくとう（前は「じゅうろくあたま」と読まれた）・1着 → いっちゃく
//  ・node でもテストできる（tools/yomi-test.js）
// =====================================================================
(function (root) {
  const TALK = {};
  // ---------- 数字 → ひらがな ----------
  const D1 = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
  const DIGIT = ['ぜろ', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];   // 小数のあとの数字
  function under1e4(n) {               // 0〜9999
    let s = '';
    const th = Math.floor(n / 1000), hu = Math.floor(n / 100) % 10, te = Math.floor(n / 10) % 10, on = n % 10;
    if (th) s += th === 1 ? 'せん' : th === 3 ? 'さんぜん' : th === 8 ? 'はっせん' : D1[th] + 'せん';
    if (hu) s += hu === 1 ? 'ひゃく' : hu === 3 ? 'さんびゃく' : hu === 6 ? 'ろっぴゃく' : hu === 8 ? 'はっぴゃく' : D1[hu] + 'ひゃく';
    if (te) s += te === 1 ? 'じゅう' : D1[te] + 'じゅう';
    if (on) s += D1[on];
    return s;
  }
  function num(n) {                    // 整数（0〜99,999,999）
    n = Math.floor(Math.abs(n));
    if (n === 0) return 'ぜろ';
    const man = Math.floor(n / 10000), rest = n % 10000;
    return (man ? under1e4(man) + 'まん' : '') + under1e4(rest);
  }
  TALK.num = num;
  // 「つまる」音：1頭 いっとう・8着 はっちゃく・10分 じゅっぷん・6回 ろっかい・100回 ひゃっかい
  function geminate(k, roku) {
    if (/いち$/.test(k)) return k.replace(/いち$/, 'いっ');
    if (/はち$/.test(k)) return k.replace(/はち$/, 'はっ');
    if (/じゅう$/.test(k)) return k.replace(/じゅう$/, 'じゅっ');
    if (roku && /ろく$/.test(k)) return k.replace(/ろく$/, 'ろっ');
    if (roku && /ひゃく$/.test(k)) return k.replace(/ひゃく$/, 'ひゃっ');
    return k;
  }
  // 単位ごとの読み（長いものから先に）。g：つまるか（'g'＝1/8/10・'gr'＝6/100 も）
  const UNITS = [
    ['番人気', n => num(n) + 'ばんにんき'],
    ['番手', n => num(n) + 'ばんて'],
    ['番', n => num(n) + 'ばん'],
    ['頭目', n => geminate(num(n)) + 'とうめ'],
    ['頭', n => geminate(num(n)) + 'とう'],
    ['着', n => geminate(num(n)) + 'ちゃく'],
    ['馬身', n => num(n) + 'ばしん'],
    ['分', n => { const k = geminate(num(n), true); return k + (/[っん]$/.test(k) ? 'ぷん' : 'ふん'); }],
    ['秒', n => num(n) + 'びょう'],
    ['回', n => geminate(num(n), true) + 'かい'],
    ['勝', n => geminate(num(n)) + 'しょう'],
    ['週', n => geminate(num(n)) + 'しゅう'],
    ['歳', n => geminate(num(n)) + 'さい'],
    ['才', n => geminate(num(n)) + 'さい'],
    ['年生', n => num(n) + 'ねんうまれ'],
    ['年', n => (n === 4 ? 'よ' : num(n)) + 'ねん'],
    ['枠', n => num(n) + 'わく'],
    ['倍', n => num(n) + 'ばい'],
    ['位', n => num(n) + 'い'],
    ['kg', n => num(n) + 'きろ'],
    ['キロ', n => num(n) + 'きろ'],
    ['m', n => num(n) + 'めーとる'],
    ['メートル', n => num(n) + 'めーとる'],
    ['%', n => num(n) + 'ぱーせんと'],
    ['人', n => n === 1 ? 'ひとり' : n === 2 ? 'ふたり' : num(n) + 'にん'],
    ['コーナー', n => num(n) + 'こーなー'],
    ['レース', n => num(n) + 'れーす'],
  ];
  const UNIT_RE = new RegExp('(\\d+)(' + UNITS.map(u => u[0].replace(/[%]/g, '\\$&')).join('|') + ')', 'g');
  const UNIT_FN = Object.fromEntries(UNITS);
  // ---------- ことばの読み（漢字 → ひらがな）。長いものから先に置きかえる ----------
  //  レース名・競馬場・競馬のことば。読みまちがえやすいものだけ（ふつうに読めることばは入れない）
  const WORDS = {
    // 競馬場
    '札幌': 'さっぽろ', '函館': 'はこだて', '福島': 'ふくしま', '新潟': 'にいがた', '中山': 'なかやま', '中京': 'ちゅうきょう', '阪神': 'はんしん', '小倉': 'こくら', '府中': 'ふちゅう',
    // レース名（data/real.json の重賞の名前から、読みにくい所）
    '中山金杯': 'なかやまきんぱい', '京都金杯': 'きょうときんぱい', '日経新春杯': 'にっけいしんしゅんはい', '京成杯': 'けいせいはい', '東京新聞杯': 'とうきょうしんぶんはい',
    '共同通信杯': 'きょうどうつうしんはい', '阪急杯': 'はんきゅうはい', '大賞典': 'だいしょうてん', '弥生賞': 'やよいしょう', '金鯱賞': 'きんしゃちしょう', '愛知杯': 'あいちはい',
    '日経賞': 'にっけいしょう', '毎日杯': 'まいにちはい', '高松宮記念': 'たかまつのみやきねん', 'ダービー卿': 'だーびーきょう', '大阪杯': 'おおさかはい', '桜花賞': 'おうかしょう',
    '皐月賞': 'さつきしょう', '青葉賞': 'あおばしょう', '京王杯': 'けいおうはい', '天皇賞（春）': 'てんのうしょう、はる', '天皇賞（秋）': 'てんのうしょう、あき', '天皇賞': 'てんのうしょう',
    '京都新聞杯': 'きょうとしんぶんはい', '平安': 'へいあん', '優駿牝馬（オークス）': 'ゆうしゅんひんば、おーくす', '東京優駿（日本ダービー）': 'とうきょうゆうしゅん、にっぽんだーびー',
    '葵': 'あおい', '目黒記念': 'めぐろきねん', '安田記念': 'やすだきねん', '宝塚記念': 'たからづかきねん', '七夕賞': 'たなばたしょう', '北九州記念': 'きたきゅうしゅうきねん',
    '関屋記念': 'せきやきねん', '紫苑': 'しおん', '神戸新聞杯': 'こうべしんぶんはい', '毎日王冠': 'まいにちおうかん', '富士': 'ふじ', '秋華賞': 'しゅうかしょう', '菊花賞': 'きっかしょう',
    '共和国杯': 'きょうわこくはい', '武蔵野': 'むさしの', 'デイリー杯': 'でいりーはい', '女王杯': 'じょおうはい', 'スポーツ杯': 'すぽーつはい', '京阪杯': 'けいはんはい',
    '鳴尾記念': 'なるおきねん', '中日新聞杯': 'ちゅうにちしんぶんはい', '朝日杯': 'あさひはい', '有馬記念': 'ありまきねん', '牝馬': 'ひんば', '牡馬': 'ぼば',
    'NHK': 'えぬえいちけい', 'NIKKEI': 'にっけい', 'CBC': 'しーびーしー', '2歳ステークス': 'にさいすてーくす', '2世': 'にせい', 'II': 'つー',
    // 競馬のことば（2026-12-28 9代目：ふつうに読めることば＝先頭・直線・人気・芝など は漢字のまま。ひらがなにするとアクセントが消えて棒読みになるため。読みまちがえることばだけ残す）
    '本馬場入場': 'ほんばばにゅうじょう', '本馬場': 'ほんばば', '返し馬': 'かえしうま', '馬場': 'ばば', '稍重': 'ややおも', '重馬場': 'おもばば', '不良馬場': 'ふりょうばば',
    '馬場 良': 'ばば、りょう', '馬場 重': 'ばば、おも', '馬場 不良': 'ばば、ふりょう',
    '大外': 'おおそと', '外目': 'そとめ', '内目': 'うちめ', '内ラチ': 'うちらち', '外ラチ': 'そとらち', '内から': 'うちから', '外から': 'そとから', '外を': 'そとを', '外に': 'そとに', '外へ': 'そとへ', '内を': 'うちを', '内に': 'うちに', '内へ': 'うちへ', '最内': 'さいうち',
    '追込': 'おいこみ', '追い込み': 'おいこみ', '好スタート': 'こうすたーと',
    '番手': 'ばんて',
    '向こう正面': 'むこうじょうめん', '急坂': 'きゅうはん',
    '鞍上': 'あんじょう', '末脚': 'すえあし', '脚色': 'あしいろ', '一杯': 'いっぱい', '手ごたえ': 'てごたえ', 
    '枠入り': 'わくいり', 
    '大差': 'たいさ', '母の父': 'ははのちち',
    '1000メートル': 'せんめーとる', 
    // 2026-12-28 11代目：iPhone で「前の方」を「まえのかた」と読んだ → 「〜の方」は「のほう」。後方・最後方も念のため（ほかのふつうのことばは、アクセントを残すため漢字のまま）
    '前の方': 'まえのほう', '後ろの方': 'うしろのほう', 'うしろの方': 'うしろのほう', '外の方': 'そとのほう', '内の方': 'うちのほう', 'の方': 'のほう',
    '最後方': 'さいこうほう', '後方': 'こうほう',
  };
  const WORD_KEYS = Object.keys(WORDS).sort((a, b) => b.length - a.length);
  // 着差（1 1/2馬身・3/4馬身・1/2馬身）
  const FRAC = { '1/2': 'はん', '1/4': 'よんぶんのいち', '3/4': 'よんぶんのさん' };
  TALK.yomi = function (s) {
    s = String(s);
    // 着差：「1 1/2馬身」→ いちばしんはん・「1/2馬身」→ はんばしん・「3/4馬身」→ よんぶんのさんばしん
    s = s.replace(/(\d+)\s+(1\/2|1\/4|3\/4)\s*馬身/g, (m, a, f) => num(+a) + 'ばしん' + (f === '1/2' ? 'はん' : 'と' + FRAC[f]));
    s = s.replace(/(1\/2|1\/4|3\/4)\s*馬身/g, (m, f) => (f === '1/2' ? 'はん' : FRAC[f]) + 'ばしん');
    // ダートの短い書き方「ダ1200m」
    s = s.replace(/ダ(\d)/g, 'だーと$1');
    // ことば（数字の前にやる：「1000メートル」「2歳ステークス」など）
    for (const k of WORD_KEYS) if (s.includes(k)) s = s.split(k).join(WORDS[k]);
    // 時計：「1分35秒2」「59秒8」→ 秒のあとの数字は1けたずつ
    s = s.replace(/(\d+)秒(\d)/g, (m, a, b) => num(+a) + 'びょう' + DIGIT[+b]);
    // 小数「12.5倍」→ じゅうにてんごばい
    const DEC_U = { '倍': 'ばい', '秒': 'びょう', 'kg': 'きろ', 'キロ': 'きろ', 'm': 'めーとる', '%': 'ぱーせんと', '馬身': 'ばしん' };
    s = s.replace(/(\d+)\.(\d+)(倍|秒|kg|キロ|m|%|馬身)?/g, (m, a, b, u) => num(+a) + 'てん' + [...b].map(c => DIGIT[+c]).join('') + (u ? DEC_U[u] : ''));
    // 数字＋単位
    s = s.replace(UNIT_RE, (m, n, u) => UNIT_FN[u](+n));
    // のこった数字
    s = s.replace(/\d+/g, m => num(+m));
    // 「＋4」「−6」（馬体重の増減）
    s = s.replace(/[＋+]\s*(?=[ぁ-ん])/g, 'ぷらす').replace(/[−-]\s*(?=[ぁ-ん])/g, 'まいなす').replace(/±\s*ぜろ/g, 'ぷらまいぜろ');
    return s;
  };
  // ---------- パドックの見え方（8代目）：調子は数字では見せず、パドックと返し馬の「動き」で見せる ----------
  //  g：見た目の調子（−1〜1）＝本当の調子 cond ＋ 見まちがい（ゆらぎ）。答えが分かりすぎないように
  //  ex：気合いが入りすぎ（0〜1）＝レースでかかる馬（rows[i].kakaru）ほど高い＋気性＋ゆらぎ（外れることもある）
  //  key：レースと馬ごとに同じ数（同じレースなら何回見ても同じ動き）
  TALK.NOISE_G = 0.8;   // 見まちがいの大きさ（tools/look-test.js：0.35 だと「見た目よい馬の複勝」が回収 120% の穴になった → 0.8）
  TALK.look = function (KB, cond, kakaru, temper, key) {
    const R = KB.rng(key * 7 + 13);
    const g = Math.max(-1, Math.min(1, cond + R.n() * TALK.NOISE_G));
    const ex = Math.max(0, Math.min(1, (kakaru ? 0.34 : 0) + (62 - (temper || 60)) * 0.012 + 0.22 + R.n() * 0.24));
    return { g, ex };
  };
  // オッズにも、パドックの見え方を少しだけ入れる（ほかのお客さんもパドックを見ている、という考え）。
  //  これがないと「見た目のいい馬だけ買う」で回収率が 100% をこえた（tools/look-test.js）
  //  オッズのために裏で走らせる1回ごとに、調子＝ CROWD × 見た目 ＋ ゆらぎ
  TALK.CROWD = 0.3;   // look-test：0.16 で単勝 95%・0.2 で「見た目のいい3頭のワイドのボックス」が 101%（tools/look-bet-test.js）→ 0.3 で 94.5%
  TALK.crowdCond = function (KB, looks, key) {
    const R = KB.rng(key * 131 + 7);
    return () => looks.map(l => Math.max(-1, Math.min(1, TALK.CROWD * l.g + 0.42 * R.n())));
  };
  // =====================================================================
  //  レースの実況の文（8代目）：しゃべり終わるたびに「いまの様子」から次の1文を作る
  //   → 古い文がたまらない（レースの速さに追いつかないときも、いまの状況を言う）
  //   ・できごと（スタート・出遅れ・ハナ・1000m の通過・コーナー・直線・残り400/200・先頭が変わる・まくり）は先に言う
  //   ・できごとがないときは、隊列を前から後ろへ 2〜3頭ずつ・リード・ペース・自分の買った馬の位置 などを順番に
  //   ・言い方は何種類も。同じ言い方が続かないようにする
  // =====================================================================
  const BODYM = 2.4;
  const pick = (M, key, arr) => { const last = M.used[key]; let k = Math.floor(Math.random() * arr.length); if (arr.length > 1 && k === last) k = (k + 1) % arr.length; M.used[key] = k; return arr[k]; };
  const fill = (t, o) => t.replace(/\{(\w+)\}/g, (m, k) => o[k] != null ? o[k] : '');
  TALK.margin = d => { const b = d / BODYM; return b < 0.3 ? 'クビ差' : b < 0.7 ? '半馬身' : b < 1.3 ? '1馬身' : b < 1.8 ? '1馬身半' : b < 2.6 ? '2馬身' : b < 3.4 ? '3馬身' : Math.round(b) + '馬身'; };
  TALK.newRace = () => ({ used: {}, said: {}, ev: [], walk: 0, fillK: 0, leader: -1, leaderT: 0, hist: [], lastSeg: '', moved: {} });
  // 区間：u＝コースの上の位置（ゴール＝0）。1〜2コーナー → 向こう正面 → 3〜4コーナー → 直線
  function seg(T, u) { const a = Math.PI * T.R; u = ((u % T.C) + T.C) % T.C; return u < a ? 'c12' : u < a + T.L ? 'back' : u < a + T.L + a / 2 ? 'c3' : u < 2 * a + T.L ? 'c4' : 'home'; }
  TALK.seg = seg;
  // c：{ st:[{x,lane,v}], sorted:[馬], t, D, T, startU, names, nos, mine:[買った馬], late:[出遅れた馬], split1000, pace, real }（real＝いまの本当の時間 秒）
  TALK.watch = function (M, c) {        // 毎コマ：できごとを見つけて M.ev にためる（言うのは、しゃべり終わってから）
    const lead = c.sorted[0], xl = c.st[lead].x, left = c.D - xl, sg = seg(c.T, c.startU + xl);
    const ev = (k, extra) => { if (!M.said[k]) { M.said[k] = 1; M.ev.push(Object.assign({ k, real: c.real, t: c.t }, extra || {})); } };
    if (c.t >= 0) ev('start');
    if (c.t > 1.3 && c.late.length) ev('late');
    if (c.fall && c.t >= c.fall.fellT + 0.2) ev('fall', { i: c.fall.i });   // 12代目：落馬
    if (c.t > 7 && left > 500) ev('hana');
    if (c.split1000 && c.t > c.split1000 && left > 300) ev('1000');
    if (sg !== M.lastSeg) { M.lastSeg = sg; if (c.t > 4 && left > 120) ev('seg_' + sg + (sg === 'c12' && left < c.T.L + 500 ? '_x' : '')); }
    for (const m of [600, 400, 200]) if (left < m && left > m - 150) ev('left' + m);
    // 先頭が変わった（1秒たってもそのまま）
    if (lead !== M.leader) { if (M.leaderNew !== lead) { M.leaderNew = lead; M.leaderT = c.t; } else if (c.t - M.leaderT > 1 && c.t > 10 && left > 60) { const old = M.leader; M.leader = lead; if (old >= 0 && !M.said['lc' + lead + '_' + Math.floor(c.t / 8)]) { M.said['lc' + lead + '_' + Math.floor(c.t / 8)] = 1; M.ev.push({ k: 'lc', i: lead, o: old, real: c.real, t: c.t }); } } }
    else M.leaderNew = lead;
    if (M.leader < 0 && c.t > 2) M.leader = lead;
    // まくり：4秒で 4つ以上 順位を上げた（前の半分に入った馬）
    const rank = []; c.sorted.forEach((i, k) => rank[i] = k);
    M.hist.push({ t: c.t, rank }); while (M.hist.length && M.hist[0].t < c.t - 4) M.hist.shift();
    if (M.hist.length > 5 && c.t > 15 && left > 250 && c.t - (M.moveT || -99) > 10) {   /* まくりは10秒に1回まで */ const r0 = M.hist[0].rank; for (const i of c.sorted.slice(0, Math.ceil(c.sorted.length / 2))) { if (r0[i] - rank[i] >= 4 && !M.moved[i]) { M.moved[i] = 1; M.moveT = c.t; M.ev.push({ k: 'move', i, real: c.real, t: c.t }); break; } } }
    return { left, sg };
  };
  // 次に言う文（しゃべり終わったときに1回よぶ）。null ならだまる
  TALK.next = function (M, c) {
    const st = c.st, S = c.sorted, n = S.length, lead = S[0], xl = st[lead].x, left = c.D - xl, sg = seg(c.T, c.startU + xl);
    const nm = i => c.names[i], nb = i => c.nos[i] + '番' + c.names[i];
    const side = i => st[i].lane < 2.3 ? '内' : st[i].lane > 4.6 ? '外' : '';
    const gap = (a, b) => TALK.margin(Math.max(0, st[a].x - st[b].x));
    // ① できごと（古いもの＝3秒より前・もう過ぎたものは言わない）
    while (M.ev.length) {
      const e = M.ev.shift(); if (c.real - e.real > 3 || c.t - e.t > 3.5) continue;   // 古いできごと（本当の時間で3秒・レースの時間で3.5秒より前）は言わない
      const t = evText(M, c, e, { nm, nb, side, gap, left, lead, S, st }); if (t) return t;
    }
    if (left <= 0 || c.t < 2.5) return null;
    // ゴールまでの時間のめやす。最後の声（ゴール）がおくれないように、間に合わない長い文は言わない
    const tl = left / Math.max(8, st[lead].v) / (c.speed || 1), fits = t => t && TALK.estSec(t, c.rate) < tl - 0.4;
    // ② 直線：短く、熱く（前の3頭と、のびている馬）
    if (sg === 'home' && left < c.T.L + 20) {
      const top = S.slice(0, 4), fast = S.slice(1, Math.min(n, 8)).sort((a, b) => st[b].v - st[a].v)[0];
      const A = nm(S[0]), B = nm(S[1]), C = nm(S[2]), F = nm(fast), lead2 = st[S[0]].x - st[S[1]].x;
      if (left < 130) { const t = fill(pick(M, 'h100', ['{A}か！{B}か！', '{A}、{B}、ならんでゴールへ！', '{A}だ！{B}も来ている！', '{A}、がんばる！{B}、せまる！']), { A, B }); return fits(t) ? t : fits(A + '、先頭！') ? A + '、先頭！' : null; }   // 名前だけを1つで読ませない（声のコツ）
      const opts = [
        lead2 > 5 ? '{A}、リードは{G}、これは強い！' : '{A}が先頭、{B}が{G}差で追う！',
        side(fast) === '外' ? '外から{F}がのびてくる！' : side(fast) === '内' ? '内をついて{F}！' : 'まん中から{F}！',
        '{B}、{C}、うしろから必死に追う！', '{A}、まだ先頭！{B}がじりじりとせまる！', '残り{L}メートル、{A}と{B}の争い！',
      ];
      const t = fill(pick(M, 'home', opts), { A, B, C, F, G: gap(S[0], S[1]), L: Math.round(left / 50) * 50 });
      return fits(t) ? t : fits(A + '、先頭！') ? A + '、先頭！' : null;
    }
    // ③ 道中：隊列を前から後ろへ（2〜3頭ずつ）。ときどき、リード・ペース・隊列の長さ・自分の買った馬
    M.fillK++;
    const mineI = c.mine.filter(i => i !== lead);
    if (M.fillK % 4 === 0 && mineI.length) { const i = mineI[(M.fillK / 4) % mineI.length | 0], r = S.indexOf(i) + 1;
      return fill(pick(M, 'mine', ['{X}は{R}番手あたり、{P}', '{X}はいま{R}番手、{P}', '気になる{X}、位置は{R}番手']), { X: nb(i), R: r, P: r <= 3 ? '前のほうにつけています' : r <= n / 2 ? '中団の前' : r < n - 2 ? '中団のうしろ' : 'うしろから行きます' }); }
    if (M.fillK % 6 === 3) { const len = (st[lead].x - st[S[n - 1]].x) / BODYM;
      return fill(pick(M, 'shape', len > 16 ? ['先頭から最後方まで、およそ{N}馬身。たて長の流れ', '馬群はたてに長くなりました、{N}馬身ほど'] : len < 9 ? ['馬群はひとかたまり。先頭から最後方まで{N}馬身ほど', '一団となって進んでいます'] : ['先頭から最後方まで、{N}馬身くらい', 'ほどよい長さの隊列です']), { N: Math.max(2, Math.round(len)) }); }
    if (M.fillK % 6 === 5 && c.pace && !M.said['pace' + sg]) { M.said['pace' + sg] = 1; return pick(M, 'pace', c.pace > 0.995 ? ['ペースは速め、うしろの馬にも出番がありそう', '速い流れ、前の馬はがまんできるか', 'かなり速い流れになっています'] : c.pace < 0.975 ? ['ゆったりとした流れ、前の馬に楽な展開', 'ペースは落ちついています', 'スローな流れ、うしろの馬はどこで動くか'] : ['平均的なペースで進んでいます', 'ペースはふつう、ここからどう動くか', 'よどみのない、平均的な流れ']); }
    // 隊列のよみ上げ
    let k = M.walk; if (k >= n) k = M.walk = 0;
    let out;
    if (k === 0) { out = fill(pick(M, 'w0', ['先頭は{A}、リードは{G}', '{A}が先頭で引っぱります、2番手との差は{G}', 'ハナを行くのは{A}', '先頭、{A}']), { A: nb(S[0]), G: gap(S[0], S[1]) }); M.walk = 1; }
    else if (k < 3) { const a = S[k], b = S[k + 1]; out = fill(pick(M, 'w1', ['{K}番手に{A}、その{SI}に{B}', '{A}が{K}番手、{B}がつづきます', 'そのうしろに{A}、{B}']), { K: k + 1, A: nm(a), B: nm(b), SI: side(b) === '内' ? '内' : '外' }); M.walk = k + 2; }
    else if (k < n - 3) { const g = S.slice(k, Math.min(k + 3, n - 2)), L = g.map(nm).join('、'); out = fill(pick(M, 'wm', k < n / 2 ? ['中団の前に{L}', 'つづいて{L}', '{L}がこのあたり', 'その後ろ、{L}'] : ['中団から{L}', 'さらに{L}', '{L}は中団のうしろ', 'このあたりに{L}']), { L }); M.walk = k + g.length; }
    else { const a = S[n - 2], b = S[n - 1]; out = fill(pick(M, 'wr', ['うしろから{A}、最後方に{B}', '後方に{A}、しんがりは{B}', '最後方は{B}、その前に{A}']), { A: nm(a), B: nm(b) }); M.walk = n; }
    return out;
  };
  function evText(M, c, e, h) {
    const { nm, nb, side, gap, left, lead, S, st } = h;
    switch (e.k) {
      case 'start': return pick(M, 'st', ['スタートしました！', 'ゲートが開いて、いっせいにスタート！', 'スタート！各馬いい出です']);
      case 'fall': return fill(pick(M, 'fall', ['あっと！{X}、落馬！競走中止です', 'ああっと、{X}が落馬！{X}は競走中止です']), { X: nm(e.i) });
      case 'late': return fill(pick(M, 'late', ['あっと、{X}は出遅れました', '{X}、スタートで少しおくれました']), { X: c.late.map(nm).join('、') });
      case 'hana': return fill(pick(M, 'hana', ['ハナを切ったのは{A}、2番手に{B}', '先頭に立ったのは{A}。{B}が2番手', '{A}が先手を取りました、{B}がつづきます']), { A: nb(S[0]), B: nm(S[1]) });
      case '1000': { const t = c.split1000, m = Math.floor(t / 60), sec = (t % 60).toFixed(1).replace('.', '秒'); const p = c.pace > 0.995 ? '速いペースです' : c.pace < 0.975 ? 'ゆったりとしたペース' : '平均的な流れ';
        return fill(pick(M, 'k1', ['1000メートルの通過は{T}、{P}', '前半1000メートル、{T}。{P}']), { T: (m ? m + '分' : '') + sec, P: p }); }
      case 'seg_c12': return fill(pick(M, 'c12', ['1コーナーから2コーナーへ、先頭は{A}', '1コーナーに入っていきます、先頭は{A}']), { A: nm(lead) });
      case 'seg_c12_x': return null;
      case 'seg_back': return fill(pick(M, 'bk', ['向こう正面に入りました、先頭は{A}', '向こう正面、{A}が先頭で{G}のリード']), { A: nm(lead), G: gap(S[0], S[1]) });
      case 'seg_c3': return fill(pick(M, 'c3', ['3コーナーカーブ、{A}が先頭', '3コーナー、ここから各馬が動き出す', '3コーナーへ。先頭は{A}、うしろの馬も上がってきた']), { A: nm(lead) });
      case 'seg_c4': return fill(pick(M, 'c4', ['4コーナーをまわって、{A}が先頭', '4コーナー、{A}先頭のまま直線へ', '4コーナーから直線へ！先頭は{A}']), { A: nm(lead) });
      case 'seg_home': return fill(pick(M, 'hm', ['さあ最後の直線！{A}が先頭、{B}が2番手', '直線コースに入りました！先頭は{A}！', '直線！{A}がねばる、{B}が追う！']), { A: nm(S[0]), B: nm(S[1]) });
      case 'left600': return left > 500 ? fill(pick(M, 'l6', ['残り600メートル、{A}が先頭', '残り600、さあ勝負どころ']), { A: nm(lead) }) : null;
      case 'left400': return left > 300 ? fill(pick(M, 'l4', ['残り400！{A}が先頭！', '残り400メートル、{A}、{B}']), { A: nm(S[0]), B: nm(S[1]) }) : null;
      case 'left200': return left > 120 ? fill(pick(M, 'l2', ['残り200！{A}、{B}！', '残り200メートル！{A}か！']), { A: nm(S[0]), B: nm(S[1]) }) : null;
      case 'lc': return S[0] === e.i ? fill(pick(M, 'lc', ['先頭が変わって{A}', '{A}が先頭に立ちました！', 'ここで{A}が先頭をうばう']), { A: nm(e.i) }) : null;
      case 'move': { const r = S.indexOf(e.i) + 1; return r > 0 && r <= Math.ceil(S.length / 2) ? fill(pick(M, 'mv', ['{SD}から{A}が上がってきた！', '{A}、ぐんぐん位置を上げて{R}番手', '{A}がまくっていく！']), { A: nm(e.i), SD: side(e.i) || 'まん中', R: r }) : null; }
    }
    return null;
  }
  // 1文をしゃべる時間（秒）のめやす：ひらがなにしてから数える（速さ 1 で 1秒に約8.5字）
  TALK.estSec = (text, rate) => 0.35 + TALK.yomi(text).replace(/[、。！？\s]/g, '').length / (8.5 * (rate || 1)) + (text.match(/[、。！？]/g) || []).length * 0.12;
  // ---------- 声のえらび方（2026-12-28 9代目）：端末にある日本語の声から、いちばん人っぽい声を点数でえらぶ ----------
  //  プレミアム/拡張（Enhanced）・Siri・Microsoft の Natural（Nanami など）・Google 日本語 を先に。男の人の声は同じくらいなら先に
  //  Apple のおもしろ声（Eddy・Flo・Grandma など）はロボットっぽいので最後
  TALK.voiceScore = function (v) {
    const s = ((v.name || '') + ' ' + (v.voiceURI || '')).toLowerCase(); let p = 0;
    if (/premium|プレミアム/.test(s)) p += 60; else if (/enhanced|拡張|高品質/.test(s)) p += 50;
    if (/siri/.test(s)) p += 55;
    if (/natural/.test(s)) p += 50; else if (/online/.test(s)) p += 30;
    if (/google/.test(s)) p += 40;
    if (/nanami|keita|otoya|kyoko|hattori|o-ren|ichiro|haruka|ayumi|sayaka/.test(s)) p += 5;
    if (/compact|コンパクト/.test(s)) p -= 20;
    if (/eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley|bad news|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|albert|fred|junior|ralph|kathy|bahh/.test(s)) p -= 100;
    if (/otoya|hattori|ichiro|takumi|daichi|keita|男|male/.test(s)) p += 4;
    if (/hattori/.test(s)) p += 200;   // 2026-12-28 ユーザーが iPhone に Hattori（拡張）を入れた → Hattori をいちばんに（拡張/Enhanced 版はその中でさらに上）
    return p;
  };
  TALK.rankVoices = vs => vs.filter(v => /^ja/i.test(v.lang || '')).map(v => ({ v, p: TALK.voiceScore(v) })).sort((a, b) => b.p - a.p).map(x => x.v);
  // ---------- 歓声の大きさ（2026-12-28 11代目）：d＝カメラから観客までのきょり(m)・cheer＝もりあがり 0〜1（直線・ゴール前で大きい）・phase＝レース前の中継の場面
  //  近いほど大きく、遠いと小さく（0 にはしない：遠くのスタンドもかすかに聞こえる）。実況より小さく（いちばん大きくて CROWD_MAX）
  TALK.CROWD_MAX = 0.5;   // 11代目：OfflineAudioContext で はかった：0.5 で約 −22dB（ファンファーレ −20dB・実況より小さい）
  TALK.crowdGain = function (d, cheer, phase) {
    if (d == null || !isFinite(d)) return 0;
    const near = 1 / (1 + Math.pow(Math.max(0, d - 15) / 55, 2));
    const ex = phase === 'paddock' ? 0.05 : phase === 'warm' ? 0.12 : phase === 'gate' ? 0.18 : Math.max(0, Math.min(1, cheer || 0));
    return TALK.CROWD_MAX * (0.12 + 0.88 * ex) * (0.1 + 0.9 * near);
  };
  root.TALK = TALK;
  if (typeof module !== 'undefined') module.exports = TALK;
})(typeof window !== 'undefined' ? window : globalThis);
