// ===== gen.js : 「新しい世界を作る」=====
// テーマ（ことば）を入れると、AIを使わずに、ことばの辞書から「型」と「ようす」をえらんで、世界のデータ(def)をうめる。
//   型：統一する(unify) ／ 会社を広げる(expand) ／ 生きのびる(survive) ／ 町を育てる(town)
//   同じテーマなら、いつも同じ世界ができる（テーマのことばから乱数のたねを作る）。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./engine.js'));
  else root.Gen = factory(root.Core, root.Engine);
})(typeof self !== 'undefined' ? self : this, function (Core, Engine) {
  'use strict';
  var norm = Core.norm;

  // ---- 型をえらぶことば ----
  var TYPES = {
    unify: { name: '統一する', words: ['統一', 'とういつ', '天下', 'てんか', '制覇', 'せいは', '征服', '帝国', 'ていこく', '王国', 'おうこく', '支配', '戦国', 'せんごく', '国をまとめ', 'まとめる', '勇者', 'ゆうしゃ', '魔王', '戦争', '対立', '覇', '王に', '連合'], ex: '「〇〇を統一する」「〇〇の国をまとめる」「〇〇の天下をとる」' },
    expand: { name: '会社を広げる', words: ['会社', 'かいしゃ', '店', 'みせ', '広げ', 'チェーン', 'ちぇーん', '企業', '事業', '商売', 'しょうばい', '屋', 'や', '工場', '電力', '鉄道', '銀行', '出店', '販売', '社長', 'ビジネス', '経営', 'けいえい', 'レストラン', 'カフェ', 'ラーメン'], ex: '「〇〇の会社を広げる」「〇〇の店をチェーンにする」「〇〇のビジネス」' },
    survive: { name: '生きのびる', words: ['生き', 'いき', 'サバイバル', 'さばいばる', '無人島', 'むじんとう', '遭難', 'そうなん', '砂漠', 'さばく', '氷', 'こおり', '雪山', '脱出', 'だっしゅつ', '避難', 'ひなん', '荒野', 'あれの', '植民地', 'しょくみんち', '移住', 'いじゅう', '開拓団', '漂流', 'ひょうりゅう', 'ゾンビ', 'ぞんび'], ex: '「〇〇で生きのびる」「〇〇のサバイバル」「〇〇に不時着」' },
    town: { name: '町を育てる', words: ['町', 'まち', '村', 'むら', '都市', 'とし', '育て', 'そだて', '街', 'ふるさと', '地区', 'ニュータウン', 'まちづくり', '島を', '牧場', 'ぼくじょう', '農園', 'のうえん', '学校', 'がっこう', '公園', 'こうえん'], ex: '「〇〇の町を育てる」「〇〇の村づくり」「〇〇の学校を大きくする」' }
  };
  var TYPE_ORDER = ['unify', 'survive', 'expand', 'town'];

  // ---- ようす（テーマ）----
  function TH(o) { return o; }
  var THEMES = {
    space: TH({
      name: '宇宙', words: ['宇宙', 'うちゅう', '星', 'ほし', '惑星', 'わくせい', 'ロケット', '火星', 'かせい', '月', '銀河', 'ぎんが', 'コロニー', '植民地', 'しょくみんち', 'スペース', 'sf', 'えすえふ'],
      places: ['アルテミス', 'ケプラー', 'ルナベース', 'オリオン', 'ヴェガ', 'アトラス', 'ティコ', 'セレス', 'エウロパ', 'ガニメデ', 'タイタン', 'イカロス', 'ネプチューン', 'ハーモニア', 'ノヴァ', 'オーロラ', 'ステラ', 'コメット', 'ミラ', 'シリウス'],
      rivals: ['銀河商会', 'ノヴァ連邦', 'ケプラー社', '星くず団', 'オリオン艦隊', 'アトラス同盟'], money: ['資源', 'ユニット'], power: ['クルー', '人'], node: '基地', industry: '開発', fort: '要塞', talent: '博士', support: '信頼', trade: '資源交換',
      icons: { dev: '🛰', dev2: '🛰', fort: '🛸', port: '🚀', town: '🌐', hit: '☄' }, sea: '#0e1a33', land: '#2a3a66', myColor: '#ffb020',
      good: '新しい資源の星が見つかり、みんなが大よろこびした。', bad: '小さな隕石があたり、設備の一部がこわれてしまった。', setup: '星々のあいだに、いくつもの基地がうかんでいる。'
    }),
    edo: TH({
      name: '江戸', words: ['江戸', 'えど', '時代劇', '侍', 'さむらい', '城下', '忍者', 'にんじゃ', 'そば', '蕎麦', '寿司', 'すし', '着物', '昔', 'むかし', '町人', '大名', '長屋'],
      places: ['日本橋', '浅草', '両国', '深川', '神田', '上野', '品川', '新宿', '吉原', '築地', '芝', '湯島', '本所', '千住', '赤坂', '四谷', '麹町', '亀戸', '向島', '飯田橋'],
      rivals: ['越後屋', '大黒屋', '山城屋', '鳴子屋', '富士屋', '浪花屋'], money: ['小判', '両'], power: ['手代', '人'], node: '町', industry: '商い', fort: '蔵', talent: '番頭', support: '評判', trade: '行商',
      icons: { dev: '🏮', dev2: '🏮', fort: '🏯', port: '⛵', town: '🏘', hit: '🔥' }, sea: '#a9c0cf', land: '#efe0b8', myColor: '#c0392b',
      good: '花火大会で町じゅうが大にぎわいになった。', bad: '火事でお店の一部がやけてしまった。', setup: '大きな川と堀がめぐる、にぎやかな町々。'
    }),
    future: TH({
      name: '未来', words: ['未来', 'みらい', 'ロボット', 'ろぼっと', 'ai', 'エーアイ', 'サイバー', '近未来', 'きんみらい', 'ネオ', '東京', 'とうきょう', 'ハイテク', 'デジタル'],
      places: ['ネオ東京', 'サイバー湾', 'ライトタワー', 'クラウド区', 'ネットシティ', 'ソーラー台', 'ルミナス', 'ドローンポート', 'ネオ新宿', 'アクア特区', 'オービタル', 'テクノ丘', 'ゼロ区', 'メガフロート', 'スカイ島', 'ホロ町', 'ナノ坂', 'ワープ駅', 'ギガ橋', 'ロボ原'],
      rivals: ['ネオ電力', 'ソーラーテック', 'ヒカリ社', 'グリッドワークス', 'ゼロ・エナジー', '風力ユニオン'], money: ['資金', '万円'], power: ['技術者', '人'], node: '地区', industry: '開発', fort: '本部', talent: '専門家', support: '評判', trade: '販売',
      icons: { dev: '⚡', dev2: '🏙', fort: '🏢', port: '🛰', town: '🌆', hit: '⚠' }, sea: '#0f2a44', land: '#1d4a6a', myColor: '#ffcc33',
      good: '新しい技術が大ヒットして、みんなが注目した。', bad: 'システムが止まり、一部の地区で大さわぎになった。', setup: 'ガラスの塔とロボットが行き交う、未来の街。'
    }),
    sea: TH({
      name: '海', words: ['海', 'うみ', '島', 'しま', '船', 'ふね', '港', 'みなと', '海賊', 'かいぞく', '魚', 'さかな', '漁', 'りょう', 'ヨット', '航海'],
      places: ['真珠島', 'サンゴ岬', 'あさり浜', 'カモメ島', '潮見の港', 'ひとで島', 'くじら湾', 'ほたて浜', 'イルカ岬', 'ヨット港', '灯台島', 'なぎさ浜', '黒潮の瀬', 'マリン湾', '錨の入江', '貝殻島', 'しおかぜ島', 'うず潮の峡'],
      rivals: ['黒ひげ団', '潮風商会', 'あおい船団', '大波一家', 'カモメ海運'], money: ['宝', '枚'], power: ['船乗り', '人'], node: '島', industry: '漁業', fort: '灯台', talent: '航海士', support: '人気', trade: '海運',
      icons: { dev: '🐟', dev2: '🐟', fort: '🗼', port: '⚓', town: '🏝', hit: '🌀' }, sea: '#6fb0d0', land: '#f0e2a8', myColor: '#c0392b',
      good: '大漁になって、港じゅうがにぎわった。', bad: '嵐で船の一部がこわれてしまった。', setup: '青い海に、島々がちらばっている。'
    }),
    forest: TH({
      name: '森', words: ['森', 'もり', '山', 'やま', '自然', 'しぜん', '動物', 'どうぶつ', 'キャンプ', 'きゃんぷ', '川', 'かわ', '虫', 'むし', '熊', 'くま'],
      places: ['どんぐりの森', 'きりの谷', 'せせらぎ川', 'ひなたの丘', 'こもれびの道', 'ふくろうの木', 'きのこ山', 'あかね沼', 'たき壺', 'つくし野', '苔の岩場', 'とんぼ池', 'ほたるの里', 'しらかばの尾根', 'くるみ平', '霧ヶ原', 'ささやきの崖', 'せみ時雨の丘'],
      rivals: ['オオカミの群れ', 'キツネ一家', 'クマの縄張り', 'タヌキ商会', 'カラス団'], money: ['木の実', 'こ'], power: ['仲間たち', '匹'], node: '縄張り', industry: '畑づくり', fort: '巣穴', talent: '長老', support: '人気', trade: '物々交換',
      icons: { dev: '🌰', dev2: '🌰', fort: '🕳', port: '🌊', town: '🏡', hit: '🍂' }, sea: '#8fb98a', land: '#d8e8b8', myColor: '#c0392b',
      good: '木の実がたくさん実って、みんなが元気になった。', bad: '大雨で川があふれ、巣がぬれてしまった。', setup: '深い森と、いくつもの谷や川。'
    }),
    school: TH({
      name: '学校', words: ['学校', 'がっこう', 'クラス', 'くらす', '部活', 'ぶかつ', '文化祭', 'ぶんかさい', '生徒', 'せいと', '先生', '教室', '体育祭'],
      places: ['1年A組', '体育館', '図書室', '校庭', '屋上', '理科室', '音楽室', '購買部', '中庭', '美術室', '放送室', '部室棟', '食堂', '保健室', '講堂', 'プール', '昇降口', '職員室'],
      rivals: ['生徒会', '放送部', '運動部連合', '文化部連合', '先輩グループ'], money: ['ポイント', 'pt'], power: ['メンバー', '人'], node: '場所', industry: '活動', fort: '部室', talent: '副部長', support: '人気', trade: '出し物',
      icons: { dev: '🎒', dev2: '🎒', fort: '🏫', port: '🎵', town: '🏟', hit: '📢' }, sea: '#cfe3f0', land: '#f4ecd0', myColor: '#c0392b',
      good: '文化祭が大成功して、みんなが盛り上がった。', bad: '行事の準備がおくれて、あわてることになった。', setup: '朝のチャイムがなる、にぎやかな学校。'
    }),
    magic: TH({
      name: '魔法', words: ['魔法', 'まほう', 'ファンタジー', 'ふぁんたじー', '異世界', 'いせかい', 'ドラゴン', 'どらごん', '勇者', 'ゆうしゃ', '魔王', 'まおう', '王国', '妖精', 'ようせい', '剣'],
      places: ['ルミナスの城', 'ドラゴン岬', '妖精の森', '賢者の塔', '水晶の谷', '月影の湖', '黄金の砂漠', '星屑の丘', '闇の沼', '虹の橋', 'エルフの里', 'ドワーフ鉱山', '竜の巣', '風の神殿', '氷の洞窟', '炎の山', '白銀の街', '遠見の岬'],
      rivals: ['黒魔術団', 'ドラゴン騎士団', '妖精女王の国', 'ドワーフ連合', '砂漠の商人団'], money: ['金貨', '枚'], power: ['魔法兵', '人'], node: '領地', industry: '魔法産業', fort: '魔法の塔', talent: '賢者', support: '人気', trade: '魔法交易',
      icons: { dev: '🔮', dev2: '🔮', fort: '🏰', port: '⛵', town: '🏘', hit: '✨' }, sea: '#4a3f7a', land: '#8a7a5a', myColor: '#ffd35a',
      good: '妖精たちが祝福して、国じゅうがにぎわった。', bad: '森で魔物があばれ、一部がいたんだ。', setup: '魔法が生きている、ふしぎな世界。'
    }),
    ancient: TH({
      name: '原始', words: ['恐竜', 'きょうりゅう', '原始', 'げんし', '古代', 'こだい', 'ジュラ', '縄文', 'じょうもん', '化石', 'かせき', 'マンモス', '石器'],
      places: ['火山のふもと', 'シダの谷', 'ティラノ岩', 'たまご沼', '化石の丘', 'こはくの森', 'マンモス平原', '石器の里', '溶岩の洞くつ', '恐竜の水場', '翼竜の崖', '岩絵の洞窟', 'とうもろこし原', '黒い湖', '雷の丘', '貝塚の浜'],
      rivals: ['恐竜の群れ', 'マンモスの一族', '翼竜の一団', '石の民', '火山の部族'], money: ['石器', 'こ'], power: ['戦士', '人'], node: '土地', industry: '狩り', fort: 'たき火の砦', talent: '長老', support: '人気', trade: '物々交換',
      icons: { dev: '🍖', dev2: '🍖', fort: '🔥', port: '🛶', town: '🛖', hit: '🌋' }, sea: '#a0c0a0', land: '#e0cf9a', myColor: '#c0392b',
      good: '大きな獲物がとれて、みんなでごちそうを食べた。', bad: '火山がゆれて、ふもとが少しいたんだ。', setup: '火山と大きな森がひろがる、大昔の大地。'
    }),
    food: TH({
      name: '食べ物', words: ['料理', 'りょうり', 'カレー', 'かれー', 'ラーメン', 'らーめん', 'パン', 'ぱん', 'ケーキ', 'けーき', '食べ物', 'たべもの', 'カフェ', 'かふぇ', 'レストラン', 'そば屋', 'うどん', 'たこやき', 'ハンバーガー', '弁当'],
      places: ['駅前通り', '商店街', '港町', '大学前', '公園通り', 'モール', '川べの道', '神社の参道', '温泉街', '空港ロビー', '住宅街', 'オフィス街', '港の市場', '新興住宅地', '学園通り', '下町横丁', '海ぞいの道', 'バスターミナル'],
      rivals: ['ミラクル食堂', 'ゴールデン亭', 'ふわふわベーカリー', 'ミスターカレー', 'スイーツ王国'], money: ['売上', '万円'], power: ['スタッフ', '人'], node: '商圏', industry: '店づくり', fort: '本店', talent: '料理長', support: '評判', trade: '販売',
      icons: { dev: '🍜', dev2: '🍜', fort: '🏬', port: '🚚', town: '🏙', hit: '⚠' }, sea: '#e7dcc2', land: '#fbf2d8', myColor: '#c0392b',
      good: 'テレビで紹介されて、お店に行列ができた。', bad: '材料のねだんが上がって、お店がこまった。', setup: 'おいしいにおいがただよう、にぎやかな街。'
    }),
    energy: TH({
      name: 'エネルギー', words: ['電力', 'でんりょく', '電気', 'でんき', '発電', 'はつでん', 'エネルギー', 'えねるぎー', 'ガス', '水道', '太陽光', '風力'],
      places: ['太陽の丘', '風の岬', 'ダム湖', '地熱の谷', '海ぞい発電所', '屋根ソーラー街', '蓄電の町', '変電所前', 'ひかり台', '高圧線の原', '潮力の港', 'バイオの里', '送電塔の丘', 'スマート団地', '工業地帯', 'そよ風平野'],
      rivals: ['東日電力', 'ソーラーネット', 'ひかり電気', '風力ユニオン', 'ガスワークス'], money: ['売上', '万円'], power: ['技術者', '人'], node: '供給エリア', industry: '発電所', fort: '制御センター', talent: '専門家', support: '評判', trade: '販売',
      icons: { dev: '⚡', dev2: '⚡', fort: '🏭', port: '🌬', town: '💡', hit: '⚠' }, sea: '#c9dde8', land: '#eef0d8', myColor: '#c0392b',
      good: '新しい発電所が動きだし、みんなが安心した。', bad: '台風で送電線が切れて、あちこちが停電した。', setup: '送電線がのびる、ひろい平野と海ぞいの街。'
    }),
    plain: TH({
      name: 'ふつう', words: [],
      places: ['あおば町', 'ひので町', 'さくら台', 'みどり野', 'こもれび町', 'なぎさ町', 'つばさ町', 'ほし野', 'あかね町', 'はるかぜ台', 'ことり野', 'ひまわり町', 'せせらぎ町', 'ゆうひが丘', 'たんぽぽ町', 'にじ町', 'ぽかぽか台', 'わかば野'],
      rivals: ['あおぞら商会', 'ひので組', 'みどり団', 'つばさ連合', 'ほしぞら会'], money: ['資金', '万円'], power: ['仲間', '人'], node: '町', industry: '産業', fort: '本部', talent: '助っ人', support: '人気', trade: '交易',
      icons: { dev: '🏭', dev2: '🏙', fort: '🏢', port: '⚓', town: '🏘', hit: '⚠' }, sea: '#bcd5de', land: '#efe5c8', myColor: '#c0392b',
      good: 'みんなで取り組んだことが実って、よろこびが広がった。', bad: 'とつぜんのトラブルで、少しこまったことになった。', setup: 'のどかな風景が広がる世界。'
    })
  };
  var THEME_ORDER = ['space', 'edo', 'future', 'sea', 'forest', 'school', 'magic', 'ancient', 'food', 'energy'];

  // ---- 型ごとのことばづかい・数字 ----
  var KT = {
    unify: { n: 16, rivals: 4, maxTurns: 60, att: '勝負', attV: 'に勝負をいどむ', war: 'ぶつかり合い', pers: '説得', persV: 'を説得する', ally: '同盟', noMoney: 'お金がつづかず、勢力が立ちゆかなくなった…。',
      words: { attack: ['勝負', 'しょうぶ'] }, winHead: '統一達成！', mil: 1 },
    expand: { n: 15, rivals: 3, maxTurns: 60, att: '進出', attV: 'に進出する', war: '出店競争', pers: '交渉', persV: 'と交渉する', ally: '提携', noMoney: 'お金がつづかず、会社は立ちゆかなくなった…。',
      words: { persuade: ['交渉', 'こうしょう', '買収', 'ばいしゅう'], ally: ['提携', 'ていけい'], attack: ['進出', '出店'] }, mil: 0.7 },
    survive: { n: 14, rivals: 3, maxTurns: 40, att: '撃退', attV: 'を追いはらう', war: '防衛戦', pers: '呼びかけ', persV: 'を味方に引き込む', ally: '協力', noMoney: '物資がつきて、みんなが動けなくなった…。',
      words: { attack: ['撃退', 'げきたい', '追いはら'], trade: ['交換', 'こうかん'], rally: ['士気', 'しき'], persuade: ['呼びかけ', 'よびかけ'], ally: ['協力', 'きょうりょく'] }, winHead: '生きのびた！', mil: 1.2 },
    town: { n: 13, rivals: 2, maxTurns: 60, att: '開拓', attV: 'を開拓する', war: '開拓競争', pers: '交渉', persV: 'と交渉する', ally: '協力', noMoney: 'お金がつづかず、町の計画が止まってしまった…。',
      words: { persuade: ['交渉', 'こうしょう'], ally: ['協力', 'きょうりょく'], attack: ['開拓', 'かいたく'] }, mil: 0.6 }
  };

  // ---- 乱数（テーマのことばから）----
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function mkRng(seed) { var s = seed | 0; return function () { s = (s + 0x6D2B79F5) | 0; var t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shuffle(a, rng) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function score(h, hh, list) { var n = 0, got = []; list.forEach(function (w) { var k = norm(w); if (k && (h.indexOf(k) >= 0 || hh.indexOf(Core.toHira(k)) >= 0)) { n++; got.push(w); } }); return { n: n, got: got }; }

  function detect(text, forceType) {
    var h = norm(text), hh = Core.toHira(h), info = { matched: [], guessedType: false, guessedTheme: false };
    var best = null, bs = 0;
    TYPE_ORDER.forEach(function (k) { var sc = score(h, hh, TYPES[k].words); if (sc.n > bs) { bs = sc.n; best = k; info.matched = sc.got; } });
    var type = forceType && TYPES[forceType] ? forceType : best;
    if (!type) { type = 'town'; info.guessedType = true; }
    var tb = null, ts = 0;
    THEME_ORDER.forEach(function (k) { var sc = score(h, hh, THEMES[k].words); if (sc.n > ts) { ts = sc.n; tb = k; } });
    var theme = tb; if (!theme) { theme = 'plain'; info.guessedTheme = true; }
    info.type = type; info.theme = theme; info.forced = !!(forceType && TYPES[forceType]);
    return info;
  }
  var HINT_EX = ['宇宙の植民地を生きのびる', '江戸のそば屋を広げる', '未来の東京の電力会社', '魔法の王国を統一する', '海の島の町を育てる'];

  // ---- 地図づくり：ゆれた格子に、場所をならべる ----
  function layout(n, rng) {
    var cols = n <= 13 ? 4 : 5, rows = Math.ceil(n / cols), pts = [], i;
    for (i = 0; i < n; i++) {
      var c = i % cols, r = Math.floor(i / cols);
      pts.push({ x: c * 1.6 + (r % 2 ? 0.5 : 0) + (rng() - 0.5) * 0.7, y: (rows - 1 - r) * 1.5 + (rng() - 0.5) * 0.7 });
    }
    return pts;
  }
  function makeEdges(pts) {
    var edges = [], n = pts.length, i, j, d, par = [];
    function find(a) { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; }
    for (i = 0; i < n; i++) par[i] = i;
    var all = [];
    for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) { d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y); all.push([d, i, j]); }
    all.sort(function (a, b) { return a[0] - b[0]; });
    all.forEach(function (e) { if (e[0] < 2.1) { edges.push([e[1], e[2]]); par[find(e[1])] = find(e[2]); } });
    all.forEach(function (e) { if (find(e[1]) !== find(e[2])) { edges.push([e[1], e[2]]); par[find(e[1])] = find(e[2]); } });
    return edges;
  }

  // ---- 世界のデータ(def)を作る ----
  function make(text, opts) {
    opts = opts || {};
    var title = String(text || '').trim().slice(0, 16) || 'ふしぎな世界';
    var info = detect(title, opts.type), type = info.type, K = KT[type], th = THEMES[info.theme];
    var rng = mkRng(hash(title + '|' + type + '|' + info.theme));
    var n = K.n, pts = layout(n, rng), ed = makeEdges(pts);
    var places = shuffle(th.places, rng);
    while (places.length < n) places.push(th.node + (places.length + 1));
    var nodeIds = pts.map(function (p, i) { return 'p' + i; });
    // 勢力の出発点：できるだけ遠くにちらばらせる
    var seeds = [0], k;
    for (k = 1; k <= K.rivals; k++) {
      var bi = -1, bd = -1;
      pts.forEach(function (p, i) { var dmin = 1e9; seeds.forEach(function (s) { dmin = Math.min(dmin, Math.hypot(p.x - pts[s].x, p.y - pts[s].y)); }); if (dmin > bd) { bd = dmin; bi = i; } });
      seeds.push(bi);
    }
    // 自分は、はしの小さな場所から
    var rivalNames = shuffle(th.rivals, rng).slice(0, K.rivals);
    var colors = ['#2a6fb0', '#2f9e6b', '#8a5ab8', '#c26a1b', '#a84a63'];
    var factions = rivalNames.map(function (nm, i) { return { id: 'r' + i, name: nm, key: [], color: colors[i % colors.length], aggr: type === 'survive' ? 0.7 : type === 'town' ? 0.3 : type === 'expand' ? 0.45 : 0.6, power: 26 + Math.floor(rng() * 14) }; });
    // 所有者：いちばん近い出発点の勢力のもの（自分は 'me'）。統一型いがいは、近い所だけ。ほかは だれのものでもない
    var owner = pts.map(function (p, i) {
      var bi2 = 0, dm = 1e9;
      seeds.forEach(function (s, si) { var d = Math.hypot(p.x - pts[s].x, p.y - pts[s].y); if (d < dm) { dm = d; bi2 = si; } });
      if (type === 'unify' || dm < 1.7) return bi2 === 0 ? 'me' : factions[bi2 - 1].id;
      return null;
    });
    owner[seeds[0]] = 'me';
    var adj = {}; ed.forEach(function (e) { (adj[e[0]] = adj[e[0]] || []).push(e[1]); (adj[e[1]] = adj[e[1]] || []).push(e[0]); });
    if (owner.filter(function (o) { return o === 'me'; }).length < 2 && adj[seeds[0]]) owner[adj[seeds[0]][0]] = 'me';
    seeds.slice(1).forEach(function (s, si) { owner[s] = factions[si].id; });
    var mineIdx = []; owner.forEach(function (o, i) { if (o === 'me') mineIdx.push(i); });
    var nodes = pts.map(function (p, i) {
      var big = i === seeds[0] || seeds.indexOf(i) > 0;
      return { id: nodeIds[i], name: places[i], x: p.x, y: p.y, owner: owner[i], pop: big ? 3 : 1 + Math.floor(rng() * 3), dev: big ? 2 : Math.floor(rng() * 2), def: 1, loy: 55, coast: i % 3 === 0, alias: [] };
    });
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var box = [Math.min.apply(0, xs) - 1.0, Math.max.apply(0, ys) + 1.0, Math.max.apply(0, xs) + 1.0, Math.min.apply(0, ys) - 1.0];
    var moneyL = th.money[0], moneyU = th.money[1], powL = th.power[0], powU = th.power[1];
    var supportN = type === 'survive' ? '士気' : th.support;
    var V = { money: moneyL, moneyU: moneyU, power: powL, powerU: powU, support: supportN, talent: th.talent, node: th.node, industry: th.industry, fort: th.fort, war: K.war, pers: K.pers, ally: K.ally, att: K.att, trade: th.trade, attV: K.attV, persV: K.persV };
    var words = JSON.parse(JSON.stringify(K.words));
    var id = opts.id || Core.newCustomId();
    var intros = {
      unify: th.setup + 'いくつもの勢力が、にらみ合っている。あなたは、小さな勢力のリーダー。' + K.ally + 'や' + K.pers + '、' + th.industry + 'や守りの力で、すべての' + th.node + 'を、ひとつにまとめよう。',
      expand: th.setup + 'あなたは、ひとつの' + th.node + 'ではじまった小さな会社の社長。' + th.industry + 'をきたえ、' + K.ally + 'や' + K.pers + 'をつかいながら、ほかの' + th.node + 'へ' + K.att + 'していこう。ライバルの会社もねらっている。',
      survive: th.setup + 'きびしい環境の中、あなたたちは身をよせあって暮らしている。' + th.industry + 'で' + th.money[0] + 'をたくわえ、' + powL + 'を集めて守りをかため、' + (KT.survive.maxTurns) + '期をのりこえよう。',
      town: th.setup + 'あなたは、ちいさな' + th.node + 'を預かるリーダー。' + th.industry + 'を育て、' + K.pers + 'や' + K.ally + 'で人を集め、まわりの土地を' + K.att + 'して、すてきな町にしていこう。'
    };
    var def = {
      id: id, custom: true, title: title, short: title, kind: type, geo: false, theme: info.theme, themeText: title, forcedType: opts.type || null, intro: intros[type],
      nameLabel: type === 'expand' ? '会社の名前' : type === 'unify' ? '勢力の名前' : type === 'survive' ? 'チームの名前' : '町の名前', defName: type === 'expand' ? 'わたしの会社' : type === 'unify' ? 'わたしの勢力' : type === 'survive' ? 'わたしたち' : 'わたしの町',
      V: V, words: words, cal: { style: 'term', termName: type === 'expand' ? '期' : '季' },
      maxTurns: K.maxTurns, init: { money: 300, power: 30, support: 52, talent: 0 }, hard: type === 'unify' ? 1.8 : type === 'survive' ? 2.0 : 3.2, aggrMul: type === 'survive' ? 1.0 : 0.9,
      nodes: nodes, edges: ed.map(function (e) { return [nodeIds[e[0]], nodeIds[e[1]]]; }), factions: factions,
      starts: [{ id: 'std', name: 'ここから', text: th.node + '「' + nodes[mineIdx[0]].name + '」からスタート', rivalNote: rivalNames.join('・') + 'が、ライバル', mine: mineIdx.map(function (i) { return nodeIds[i]; }), defName: '' }],
      box: box, blobR: 0.85, sea: th.sea, landColor: th.land, myColor: th.myColor,
      icons: th.icons, newNames: shuffle(th.places, rng).slice(0, 6).map(function (x) { return '新' + x; }), spawnDist: 0.75, maxNodes: n + 8,
      loseText: { none: 'すべての' + th.node + 'を失ってしまった…。', money: K.noMoney, support: V.support + 'がなくなり、みんなが離れていった…。' },
      winHead: K.winHead || '大成功！', winText: type === 'unify' ? '「' + title + '」は、ひとつにまとまった。長い対立は終わった。' : type === 'survive' ? 'ついに、きびしい日々をのりこえた。みんなで生きのびることができた！' : '大成功！',
      ranks: type === 'expand' ? [[0, '小さな会社'], [0.2, '地元で知られる会社'], [0.4, '地方の大手'], [0.65, '全国に知られる会社'], [0.9, '業界の王者']]
        : type === 'town' ? [[0, 'ちいさな町'], [0.2, '活気ある町'], [0.4, '人気の町'], [0.65, '大きな都市'], [0.9, '夢のような大都市']]
        : type === 'survive' ? [[0, 'なんとか生きのびた'], [0.2, '暮らしが安定した'], [0.4, 'ゆたかな拠点にした'], [0.65, 'みんなの楽園にした']]
        : [[0, '小さな勢力'], [0.2, '有力な勢力'], [0.4, '天下をうかがう勢力'], [0.65, 'ほぼ統一'], [0.9, 'あと少しで統一']],
      events: [
        { t: 6, head: 'ふいに景気がよくなる', body: '人の行き来がふえて、みんなの顔が明るくなった。', tone: 'good', fx: { money: 40 } },
        { t: 14, head: '大きなさわぎが起きる', body: 'あちこちでトラブルが続き、どの勢力も立て直しにいそがしい。', tone: 'bad', allPower: 0.92, fx: { money: -20 } },
        { t: 24, head: '大きな行事が開かれる', body: '遠くからも人が集まり、' + th.node + 'どうしの交流が盛んになった。', tone: 'good', fx: { support: 6, money: 25 } }
      ],
      rand: [
        { p: 0.08, head: '{n}で大にぎわい', body: th.good, tone: 'good', fx: { money: 30, support: 3 } },
        { p: 0.06, head: '{n}でトラブル', body: th.bad, tone: 'bad', fx: { money: -22, dev: -1, loy: -3 }, mark: '⚠' },
        { p: 0.05, head: '{n}で新しい発見', body: 'あたらしい工夫がうまれて、' + th.industry + 'がはかどりそうだ。', tone: 'good', fx: { dev: 1 } },
        { p: 0.04, head: '{n}に人が集まる', body: 'うわさを聞いて、人がふえた。', tone: 'good', fx: { pop: 1 } }
      ]
    };
    // unify でない型は、時間切れまでの「ランキング型」。survive は maxTurns で勝ち。
    var hint = [];
    if (info.guessedType) hint.push('テーマに「型」のことばがなかったので、「町を育てる」型で作りました。' + '「統一する」「会社を広げる」「生きのびる」「町を育てる」のどれかを入れると、型を選べます。');
    if (info.guessedTheme) hint.push('テーマの「ようす」がわからなかったので、ふつうの世界にしました。「宇宙」「江戸」「未来」「海」「森」「学校」「魔法」「恐竜」「食べ物」「電力」などのことばを入れると、その世界らしくなります。');
    if (hint.length) hint.push('たとえば：' + HINT_EX.map(function (x) { return '「' + x + '」'; }).join(''));
    return { def: def, info: { type: type, typeName: TYPES[type].name, theme: info.theme, themeName: th.name, guessedType: info.guessedType, guessedTheme: info.guessedTheme, forced: info.forced, matched: info.matched, hint: hint, typeExample: TYPES[type].ex } };
  }

  // 保存された def から world を作る（所有者'me'などの実行時の状態はここでは作らない）
  function buildWorld(def) { var w = Engine.build(def); w.def = def; return w; }
  return { make: make, detect: detect, buildWorld: buildWorld, TYPES: TYPES, THEMES: THEMES, HINT_EX: HINT_EX, KT: KT };
});
