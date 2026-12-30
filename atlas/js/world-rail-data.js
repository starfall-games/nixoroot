// ===== world-rail-data.js : 「戦後の鉄道」世界のデータ（町・地図・ライバル・時代のできごと）=====
// ここは「データ」だけ。ルール（成功のしやすさなど）は world-rail.js にある。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RailData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // 町: id, 名前, よみ, 経度, 緯度, 1946の人口(万人), 島(h本州 k北海道 s四国 q九州), 地方,
  //     成長(0ゆっくり 1ふつう 2大きく), 雪(1=雪ぐに), 反対(0〜1), 山(0平地 1山ち 2山おく), 別名
  function C(id, name, kana, lon, lat, pop, isl, reg, g, snow, opp, mt, alias) {
    return { id: id, name: name, kana: kana, lon: lon, lat: lat, pop: pop, isl: isl, reg: reg, g: g, snow: snow, opp: opp, mt: mt, alias: alias || [] };
  }
  var places = [
    C('sapporo', '札幌', 'さっぽろ', 141.35, 43.06, 22, 'k', 'hokkaido', 1, 1, .2, 0),
    C('hakodate', '函館', 'はこだて', 140.73, 41.77, 20, 'k', 'hokkaido', 0, 1, .2, 1),
    C('asahikawa', '旭川', 'あさひかわ', 142.36, 43.77, 8, 'k', 'hokkaido', 1, 1, .15, 0),
    C('kushiro', '釧路', 'くしろ', 144.38, 42.98, 7, 'k', 'hokkaido', 0, 1, .15, 0),
    C('muroran', '室蘭', 'むろらん', 140.97, 42.32, 9, 'k', 'hokkaido', 1, 1, .2, 1),
    C('aomori', '青森', 'あおもり', 140.74, 40.82, 10, 'h', 'tohoku', 0, 1, .2, 1),
    C('morioka', '盛岡', 'もりおか', 141.15, 39.70, 9, 'h', 'tohoku', 0, 1, .2, 1),
    C('akita', '秋田', 'あきた', 140.10, 39.72, 10, 'h', 'tohoku', 0, 1, .18, 1),
    C('yamagata', '山形', 'やまがた', 140.36, 38.24, 10, 'h', 'tohoku', 0, 1, .18, 1),
    C('sendai', '仙台', 'せんだい', 140.87, 38.27, 34, 'h', 'tohoku', 1, 0, .28, 1),
    C('fukushima', '福島', 'ふくしま', 140.47, 37.76, 9, 'h', 'tohoku', 0, 0, .2, 1),
    C('koriyama', '郡山', 'こおりやま', 140.38, 37.40, 8, 'h', 'tohoku', 0, 0, .2, 0),
    C('iwaki', 'いわき', 'いわき', 140.89, 37.05, 8, 'h', 'tohoku', 0, 0, .18, 0, ['平', '磐城']),
    C('tokyo', '東京', 'とうきょう', 139.69, 35.69, 350, 'h', 'kanto', 2, 0, .38, 0, ['都心', '新宿', '渋谷', '池袋', '上野']),
    C('yokohama', '横浜', 'よこはま', 139.64, 35.45, 62, 'h', 'kanto', 2, 0, .32, 1),
    C('kawasaki', '川崎', 'かわさき', 139.70, 35.53, 25, 'h', 'kanto', 2, 0, .32, 0),
    C('chiba', '千葉', 'ちば', 140.12, 35.61, 12, 'h', 'kanto', 2, 0, .25, 0),
    C('omiya', '大宮', 'おおみや', 139.63, 35.91, 12, 'h', 'kanto', 2, 0, .25, 0, ['さいたま', '埼玉', '浦和']),
    C('hachioji', '八王子', 'はちおうじ', 139.33, 35.66, 9, 'h', 'kanto', 2, 0, .22, 1),
    C('odawara', '小田原', 'おだわら', 139.16, 35.26, 7, 'h', 'kanto', 1, 0, .22, 1, ['箱根', '熱海']),
    C('utsunomiya', '宇都宮', 'うつのみや', 139.88, 36.56, 12, 'h', 'kanto', 1, 0, .2, 0),
    C('mito', '水戸', 'みと', 140.45, 36.37, 8, 'h', 'kanto', 0, 0, .2, 0),
    C('maebashi', '前橋', 'まえばし', 139.06, 36.39, 11, 'h', 'kanto', 1, 0, .2, 1, ['高崎']),
    C('niigata', '新潟', 'にいがた', 139.04, 37.92, 15, 'h', 'chubu', 1, 1, .2, 0),
    C('nagano', '長野', 'ながの', 138.19, 36.65, 10, 'h', 'chubu', 0, 1, .2, 2),
    C('matsumoto', '松本', 'まつもと', 137.97, 36.24, 8, 'h', 'chubu', 0, 1, .2, 2),
    C('kofu', '甲府', 'こうふ', 138.57, 35.66, 8, 'h', 'chubu', 0, 0, .2, 2),
    C('numazu', '沼津', 'ぬまづ', 138.86, 35.10, 6, 'h', 'chubu', 1, 0, .2, 1, ['三島']),
    C('shizuoka', '静岡', 'しずおか', 138.38, 34.98, 21, 'h', 'chubu', 1, 0, .22, 0),
    C('hamamatsu', '浜松', 'はままつ', 137.73, 34.71, 16, 'h', 'chubu', 1, 0, .2, 0),
    C('toyohashi', '豊橋', 'とよはし', 137.39, 34.77, 12, 'h', 'chubu', 1, 0, .2, 0),
    C('nagoya', '名古屋', 'なごや', 136.91, 35.18, 90, 'h', 'chubu', 2, 0, .34, 0),
    C('gifu', '岐阜', 'ぎふ', 136.72, 35.42, 17, 'h', 'chubu', 1, 0, .22, 0),
    C('yokkaichi', '四日市', 'よっかいち', 136.62, 34.97, 10, 'h', 'chubu', 1, 0, .22, 0, ['津']),
    C('kanazawa', '金沢', 'かなざわ', 136.65, 36.56, 20, 'h', 'chubu', 0, 1, .28, 1),
    C('toyama', '富山', 'とやま', 137.21, 36.70, 13, 'h', 'chubu', 0, 1, .2, 0),
    C('fukui', '福井', 'ふくい', 136.22, 36.06, 8, 'h', 'chubu', 0, 1, .2, 1),
    C('osaka', '大阪', 'おおさか', 135.50, 34.69, 110, 'h', 'kansai', 2, 0, .38, 0, ['梅田', 'なんば', '難波']),
    C('kyoto', '京都', 'きょうと', 135.77, 35.01, 100, 'h', 'kansai', 1, 0, .45, 1),
    C('kobe', '神戸', 'こうべ', 135.20, 34.69, 38, 'h', 'kansai', 2, 0, .32, 1, ['三宮']),
    C('himeji', '姫路', 'ひめじ', 134.69, 34.82, 17, 'h', 'kansai', 1, 0, .2, 0),
    C('nara', '奈良', 'なら', 135.83, 34.69, 6, 'h', 'kansai', 1, 0, .45, 1),
    C('wakayama', '和歌山', 'わかやま', 135.17, 34.23, 19, 'h', 'kansai', 0, 0, .22, 1),
    C('otsu', '大津', 'おおつ', 135.87, 35.00, 6, 'h', 'kansai', 1, 0, .25, 1, ['滋賀']),
    C('okayama', '岡山', 'おかやま', 133.93, 34.66, 17, 'h', 'chugoku', 1, 0, .2, 0),
    C('fukuyama', '福山', 'ふくやま', 133.36, 34.49, 10, 'h', 'chugoku', 1, 0, .2, 0),
    C('hiroshima', '広島', 'ひろしま', 132.46, 34.39, 14, 'h', 'chugoku', 2, 0, .25, 1),
    C('yamaguchi', '山口', 'やまぐち', 131.47, 34.18, 6, 'h', 'chugoku', 0, 0, .18, 1),
    C('shimonoseki', '下関', 'しものせき', 130.94, 33.96, 20, 'h', 'chugoku', 0, 0, .22, 1),
    C('matsue', '松江', 'まつえ', 133.05, 35.47, 7, 'h', 'chugoku', 0, 1, .18, 1),
    C('tottori', '鳥取', 'とっとり', 134.24, 35.50, 8, 'h', 'chugoku', 0, 1, .18, 1),
    C('takamatsu', '高松', 'たかまつ', 134.05, 34.34, 11, 's', 'shikoku', 1, 0, .2, 0),
    C('tokushima', '徳島', 'とくしま', 134.56, 34.07, 11, 's', 'shikoku', 0, 0, .2, 0),
    C('matsuyama', '松山', 'まつやま', 132.77, 33.84, 11, 's', 'shikoku', 1, 0, .2, 0),
    C('kochi', '高知', 'こうち', 133.53, 33.56, 12, 's', 'shikoku', 0, 0, .2, 1),
    C('kitakyushu', '北九州', 'きたきゅうしゅう', 130.88, 33.88, 30, 'q', 'kyushu', 1, 0, .25, 0, ['小倉', '門司', '八幡']),
    C('fukuoka', '福岡', 'ふくおか', 130.40, 33.59, 30, 'q', 'kyushu', 2, 0, .28, 0, ['博多']),
    C('kurume', '久留米', 'くるめ', 130.52, 33.32, 11, 'q', 'kyushu', 0, 0, .2, 0),
    C('sasebo', '佐世保', 'させぼ', 129.72, 33.18, 14, 'q', 'kyushu', 0, 0, .2, 1),
    C('nagasaki', '長崎', 'ながさき', 129.87, 32.75, 20, 'q', 'kyushu', 0, 0, .25, 1),
    C('kumamoto', '熊本', 'くまもと', 130.74, 32.80, 20, 'q', 'kyushu', 1, 0, .2, 0),
    C('oita', '大分', 'おおいた', 131.61, 33.24, 11, 'q', 'kyushu', 1, 0, .2, 1),
    C('miyazaki', '宮崎', 'みやざき', 131.42, 31.91, 8, 'q', 'kyushu', 0, 0, .15, 0),
    C('kagoshima', '鹿児島', 'かごしま', 130.56, 31.60, 18, 'q', 'kyushu', 0, 0, .2, 1)
  ];

  // 国の大きな鉄道（灰色の線）。町をつなぐ順番
  var nationalChains = [
    ['tokyo', 'yokohama', 'odawara', 'numazu', 'shizuoka', 'hamamatsu', 'toyohashi', 'nagoya', 'gifu', 'otsu', 'kyoto', 'osaka', 'kobe', 'himeji', 'okayama', 'fukuyama', 'hiroshima', 'yamaguchi', 'shimonoseki', 'kitakyushu', 'fukuoka', 'kurume', 'kumamoto', 'kagoshima'],
    ['tokyo', 'omiya', 'utsunomiya', 'koriyama', 'fukushima', 'sendai', 'morioka', 'aomori'],
    ['tokyo', 'mito', 'iwaki', 'sendai'],
    ['tokyo', 'hachioji', 'kofu', 'matsumoto', 'nagano'],
    ['omiya', 'maebashi', 'niigata'],
    ['niigata', 'toyama', 'kanazawa', 'fukui', 'otsu'],
    ['fukushima', 'yamagata', 'akita', 'aomori'],
    ['hakodate', 'sapporo', 'asahikawa'], ['sapporo', 'kushiro'], ['sapporo', 'muroran'],
    ['osaka', 'nara'], ['osaka', 'wakayama'], ['kyoto', 'tottori', 'matsue', 'yamaguchi'],
    ['takamatsu', 'tokushima', 'kochi', 'matsuyama', 'takamatsu'],
    ['kitakyushu', 'oita', 'miyazaki', 'kagoshima'], ['fukuoka', 'sasebo'], ['kurume', 'nagasaki'], ['kumamoto', 'oita']
  ];
  var ferries = [['aomori', 'hakodate'], ['okayama', 'takamatsu'], ['kobe', 'tokushima']];

  // 民間のライバル会社（ぜんぶ架空の名前）
  var rivals = [
    { id: 'toto', name: '東都急行電鉄', key: ['東都', 'とうと'], color: '#2a6fb0', regions: ['kanto'], aggr: 0.6, lines: [['tokyo', 'yokohama'], ['yokohama', 'odawara'], ['tokyo', 'kawasaki']] },
    { id: 'naniwa', name: '浪速電気鉄道', key: ['浪速', 'なにわ'], color: '#2f9e6b', regions: ['kansai'], aggr: 0.7, lines: [['osaka', 'kobe'], ['osaka', 'kyoto'], ['osaka', 'nara'], ['osaka', 'wakayama']] },
    { id: 'chukyo', name: '中京あおぞら鉄道', key: ['中京', 'ちゅうきょう', 'あおぞら'], color: '#8a5ab8', regions: ['chubu'], aggr: 0.5, lines: [['nagoya', 'gifu'], ['nagoya', 'yokkaichi'], ['nagoya', 'toyohashi']] },
    { id: 'seikai', name: '西海道鉄道', key: ['西海道', 'さいかいどう'], color: '#c26a1b', regions: ['kyushu'], aggr: 0.5, lines: [['fukuoka', 'kitakyushu'], ['fukuoka', 'kurume'], ['kurume', 'kumamoto']] },
    { id: 'michinoku', name: 'みちのく急行', key: ['みちのく', 'ミチノク'], color: '#a84a63', regions: ['tohoku', 'hokkaido'], aggr: 0.4, lines: [['sendai', 'fukushima'], ['sendai', 'yamagata'], ['sendai', 'morioka']] }
  ];

  // はじめの町（最初の線・まわりの状態）
  var starts = [
    { id: 'kanto', name: '関東', text: '東京の西、八王子へ向かう小さな電車の会社', boost: 1.15, line: ['tokyo', 'hachioji'], stage: [['tokyo', 'hachioji']], rivalNote: '東都急行電鉄が、東京〜横浜〜小田原を走っている' },
    { id: 'kansai', name: '関西', text: '神戸から姫路へ向かう、瀬戸内ぞいの会社', boost: 1.5, line: ['kobe', 'himeji'], rivalNote: '浪速電気鉄道が、大阪のまわりを固めている' },
    { id: 'chukyo', name: '東海', text: '浜松から豊橋へ、東海道ぞいの会社', boost: 2.1, line: ['hamamatsu', 'toyohashi'], rivalNote: '中京あおぞら鉄道が、名古屋まわりを走っている' },
    { id: 'kyushu', name: '九州', text: '佐世保から長崎へ向かう、九州西の会社', boost: 1.6, line: ['sasebo', 'nagasaki'], rivalNote: '西海道鉄道が、福岡〜熊本を走っている' }
  ];

  // 地図の陸地（経度,緯度）。ぜんぶ手で描いた、かんたんな形
  var land = {
    honshu: [[140.35, 41.4], [141.2, 41.4], [141.5, 40.5], [141.9, 39.7], [141.9, 39.0], [141.5, 38.3], [141.0, 37.7], [141.0, 36.9], [140.6, 36.3], [140.85, 35.7], [140.4, 35.2], [139.9, 34.95], [139.8, 35.3], [139.75, 35.6], [139.6, 35.3], [139.15, 35.2], [139.1, 34.9], [138.85, 34.65], [138.8, 35.0], [138.5, 34.6], [138.2, 34.6], [137.7, 34.6], [137.0, 34.6], [136.9, 34.8], [136.6, 34.3], [136.2, 33.9], [135.8, 33.45], [135.1, 33.8], [135.15, 34.3], [135.4, 34.6], [134.7, 34.7], [133.9, 34.5], [133.0, 34.3], [132.4, 34.2], [131.8, 34.0], [130.9, 33.95], [131.0, 34.4], [131.6, 34.7], [132.6, 35.4], [133.3, 35.5], [134.2, 35.55], [135.2, 35.7], [136.0, 35.7], [136.2, 36.2], [136.7, 36.9], [137.3, 37.5], [137.0, 36.8], [137.3, 36.75], [138.3, 37.1], [139.0, 37.9], [139.5, 38.4], [139.8, 39.2], [140.0, 39.8], [139.9, 40.4], [140.3, 40.9], [140.0, 41.2]],
    hokkaido: [[140.0, 41.5], [140.1, 42.3], [140.4, 43.2], [141.0, 43.3], [141.5, 43.7], [141.7, 45.4], [142.3, 44.6], [143.5, 44.2], [144.7, 44.0], [145.3, 43.4], [145.5, 43.2], [144.4, 42.95], [143.3, 42.0], [142.5, 42.4], [141.6, 42.6], [140.9, 42.5], [140.4, 42.1], [141.0, 41.8], [140.6, 41.5]],
    kyushu: [[130.9, 33.95], [131.7, 33.6], [131.9, 33.2], [131.7, 32.5], [131.5, 31.9], [131.3, 31.4], [130.7, 31.0], [130.2, 31.2], [130.6, 31.6], [130.2, 32.2], [130.3, 32.7], [129.8, 32.8], [129.7, 33.2], [129.8, 33.5], [130.4, 33.7]],
    shikoku: [[132.4, 33.9], [133.0, 34.1], [134.2, 34.3], [134.6, 34.0], [134.3, 33.6], [134.15, 33.25], [133.5, 33.4], [133.0, 32.7], [132.5, 33.3], [132.0, 33.4]]
  };
  // 地図の見かた（ひだりうえ経度,緯度,みぎしたの経度,緯度）
  var views = {
    all: { name: '全国', box: [128.6, 45.6, 145.9, 30.9] },
    kanto: { name: '関東', box: [138.3, 37.1, 141.0, 34.6] },
    tokai: { name: '東海', box: [135.9, 36.0, 139.2, 34.2] },
    kansai: { name: '関西', box: [133.6, 36.0, 137.0, 33.9] },
    chugoku: { name: '中四国', box: [130.5, 35.8, 135.0, 33.0] },
    kyushu: { name: '九州', box: [129.3, 34.2, 132.2, 31.2] },
    tohoku: { name: '東北', box: [138.6, 41.8, 142.4, 36.6] },
    hokkaido: { name: '北海道', box: [139.8, 45.6, 145.8, 41.2] }
  };

  // 時代の数字：[年, 景気, 資材の出やすさ, 人の集めやすさ, 免許のゆるさ, 銀行の貸しやすさ, 物価]
  var eraKeys = [
    [1946, 0.55, 0.25, 0.9, 0.35, 0.35, 1.0],
    [1948, 0.65, 0.35, 0.85, 0.40, 0.35, 2.2],
    [1950, 0.80, 0.50, 0.80, 0.50, 0.50, 3.0],
    [1953, 1.00, 0.70, 0.75, 0.60, 0.60, 3.3],
    [1956, 1.20, 0.85, 0.65, 0.65, 0.70, 3.6],
    [1960, 1.50, 0.90, 0.50, 0.70, 0.75, 4.2],
    [1964, 1.80, 0.95, 0.40, 0.70, 0.80, 5.2],
    [1970, 2.20, 1.00, 0.30, 0.70, 0.80, 7.5],
    [1975, 2.40, 0.95, 0.35, 0.60, 0.50, 12.0]
  ];

  // 歴史の大きな流れ。y=年, h=0(4〜9月)か1(10〜3月)。ここでは「背景」。
  // fx: ショック(景気)・フラグなど（world-rail.js が読む）
  var events = [
    { y: 1946, h: 1, head: '南海地震、西日本をゆらす', body: '12月、西日本で大きな地震があった。近畿・四国・中国の線路がいたんだ。', tone: 'bad', quake: ['kansai', 'shikoku', 'chugoku'] },
    { y: 1946, h: 1, head: 'ゼネストの計画、中止に', body: '全国の労働組合が大きなストライキを計画したが、中止になった。働く人たちの声が強まっている。', tone: 'info', laborHot: 4 },
    { y: 1948, h: 0, head: '福井地震', body: '北陸で大地震。北陸の線路と駅に被害が出た。', tone: 'bad', quake: ['chubu'], only: ['fukui', 'kanazawa', 'toyama'] },
    { y: 1948, h: 1, head: '「ドッジ・ライン」でインフレがおさまる', body: '国がお金をひきしめる政策を始めた。物価は落ち着いたが、不景気になり、銀行は貸しぶりがきびしい。', tone: 'bad', shock: { econ: -0.2, bank: -0.25, left: 3 } },
    { y: 1950, h: 0, head: '朝鮮戦争で「特需」景気', body: '隣の国の戦争で、日本の工場に注文がふえた。景気が上向き、資材も出まわってきた。', tone: 'good', shock: { econ: 0.25, mat: 0.15, left: 6 } },
    { y: 1951, h: 0, head: '平和条約に調印', body: '日本が世界の国々と平和条約を結んだ。', tone: 'info' },
    { y: 1952, h: 0, head: '日本、独立を回復', body: '占領が終わった。GHQの命令はなくなり、国が自分で決めるようになった。', tone: 'good', ghqEnd: true },
    { y: 1952, h: 1, head: 'テレビ放送が始まる', body: 'テレビの放送が始まった。おもしろい番組の話題が町にひろがる。', tone: 'info' },
    { y: 1954, h: 0, head: '台風が北日本をおそう', body: '大きな台風が北海道と東北をおそい、船も線路も大きな被害を受けた。', tone: 'bad', typhoon: ['hokkaido', 'tohoku'], big: true },
    { y: 1954, h: 1, head: '「神武景気」はじまる', body: '工場がどんどん動き、景気がぐんぐん上がっている。', tone: 'good', shock: { econ: 0.15, left: 6 } },
    { y: 1956, h: 0, head: '経済白書「もはや戦後ではない」', body: '国の白書が「もう戦後ではない」と書いた。復興の時代から、成長の時代へ。', tone: 'good' },
    { y: 1957, h: 1, head: '「なべ底」不況', body: '景気が一時、落ちこんだ。', tone: 'bad', shock: { econ: -0.15, left: 3 } },
    { y: 1958, h: 1, head: '東京タワーが完成', body: '東京にあたらしい高いタワーができ、見に来る人でにぎわう。', tone: 'good', boom: { tokyo: 1.06 } },
    { y: 1959, h: 0, head: '伊勢湾台風', body: '東海地方に大きな台風。名古屋のあたりが大きな被害を受けた。', tone: 'bad', typhoon: ['chubu'], big: true },
    { y: 1959, h: 0, head: 'テレビが家に届く', body: '皇太子さまのご結婚をきっかけに、テレビを買う家がふえた。広告のききめが大きくなる。', tone: 'info', tvAge: true },
    { y: 1960, h: 0, head: '安保のデモがひろがる', body: '政治をめぐるデモで町がさわがしい。労働組合も動きが活発になった。', tone: 'info', laborHot: 4 },
    { y: 1960, h: 1, head: '国が「所得を倍にする」計画', body: '10年で収入を倍にする計画が発表された。景気は大きく伸びていく。', tone: 'good', shock: { econ: 0.2, bank: 0.15, left: 8 } },
    { y: 1961, h: 1, head: '東京の人口が1000万人をこえる', body: '都会に人が集まっている。', tone: 'info', boom: { tokyo: 1.04, osaka: 1.03, nagoya: 1.03 } },
    { y: 1963, h: 0, head: '最初の高速道路が一部開通', body: '自動車の時代が少しずつ近づいている。', tone: 'info' },
    { y: 1964, h: 0, head: '新潟地震', body: '6月、新潟で大きな地震。', tone: 'bad', quake: ['chubu'], only: ['niigata', 'nagano'] },
    { y: 1964, h: 1, head: '新幹線が開業、東京でオリンピック', body: '国の鉄道が時速200キロの「新幹線」を走らせた。東京オリンピックで町は大にぎわい。', tone: 'good', shock: { econ: 0.25, left: 1 }, boom: { tokyo: 1.05 } },
    { y: 1965, h: 0, head: '「40年不況」', body: '景気がすこし冷えこんだ。', tone: 'bad', shock: { econ: -0.12, left: 2 } },
    { y: 1966, h: 0, head: 'マイカーが家にやってくる', body: '自動車を買う家がふえ始めた。地方では、電車に乗る人が少しずつ減るかもしれない。', tone: 'info', carStart: true },
    { y: 1969, h: 0, head: '東名高速道路が全通', body: '東京と名古屋が高速道路でつながった。', tone: 'info' },
    { y: 1970, h: 0, head: '大阪で万国博覧会', body: '大阪で万博が開かれ、近畿の電車は大にぎわい。', tone: 'good', expo: true },
    { y: 1973, h: 1, head: '石油ショック', body: '石油の値段が急に上がり、物の値段もはね上がった。景気は急ブレーキ。', tone: 'bad', shock: { econ: -0.25, bank: -0.2, left: 3 }, priceJump: 1.2 }
  ];

  return { places: places, nationalChains: nationalChains, ferries: ferries, rivals: rivals, starts: starts, land: land, views: views, eraKeys: eraKeys, events: events };
});
