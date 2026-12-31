// ===== world-pref.js : 世界②「分かれた県を、ひとつにまとめる」（架空の歴史）=====
// 47の都道府県が、10の「会」にわかれてにらみ合っている世界。自分の県から、外交・同盟・産業・説得・防衛で国を一つにする。
// 実在の知事や政治家は出てこない（ぜんぶ架空の「会」の名前）。戦いは「県境の勝負」と、おだやかに書く。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./engine.js'), require('./world-rail-data.js'));
  else { root.PrefWorld = factory(root.Core, root.Engine, root.RailData); if (root.Core) root.Core.register(root.PrefWorld); }
})(typeof self !== 'undefined' ? self : this, function (Core, Engine, RD) {
  'use strict';
  // id | 名前 | 経度 | 緯度 | 会 | 規模 | 産業 | 海ぞい(1)
  var T = [
    'hokkaido|北海道|141.35|43.06|kita|4|1|1', 'aomori|青森|140.74|40.82|kita|2|1|1', 'iwate|岩手|141.15|39.70|kita|2|1|1', 'akita|秋田|140.10|39.72|kita|2|1|1',
    'miyagi|宮城|140.87|38.27|michi|3|2|1', 'yamagata|山形|140.36|38.24|michi|2|1|0', 'fukushima|福島|140.47|37.75|michi|3|1|0', 'niigata|新潟|139.02|37.90|michi|3|2|1',
    'ibaraki|茨城|140.45|36.34|kanto|3|2|1', 'tochigi|栃木|139.88|36.57|kanto|2|2|0', 'gunma|群馬|139.06|36.39|kanto|2|2|0', 'saitama|埼玉|139.65|35.86|kanto|4|2|0',
    'chiba|千葉|140.12|35.61|kanto|4|2|1', 'tokyo|東京|139.69|35.69|kanto|5|3|1', 'kanagawa|神奈川|139.64|35.45|kanto|4|3|1',
    'toyama|富山|137.21|36.70|hokuriku|2|2|1', 'ishikawa|石川|136.63|36.59|hokuriku|2|2|1', 'fukui|福井|136.22|36.07|hokuriku|2|1|1',
    'yamanashi|山梨|138.57|35.66|koshin|1|1|0', 'nagano|長野|138.18|36.65|koshin|3|2|0', 'gifu|岐阜|136.72|35.39|tokai|3|2|0',
    'shizuoka|静岡|138.38|34.98|tokai|4|2|1', 'aichi|愛知|136.91|35.18|tokai|5|3|1', 'mie|三重|136.51|34.73|tokai|2|2|1',
    'shiga|滋賀|135.87|35.00|kinki|2|2|0', 'kyoto|京都|135.76|35.02|kinki|3|2|0', 'osaka|大阪|135.52|34.69|kinki|5|3|1', 'hyogo|兵庫|135.18|34.69|kinki|4|2|1', 'nara|奈良|135.83|34.55|kinki|1|1|0', 'wakayama|和歌山|135.17|34.23|kinki|2|1|1',
    'tottori|鳥取|134.24|35.50|chugoku|1|1|1', 'shimane|島根|133.05|35.47|chugoku|1|1|1', 'okayama|岡山|133.93|34.66|chugoku|3|2|1', 'hiroshima|広島|132.46|34.40|chugoku|3|2|1', 'yamaguchi|山口|131.47|34.19|chugoku|2|2|1',
    'tokushima|徳島|134.56|34.07|shikoku|1|1|1', 'kagawa|香川|134.04|34.34|shikoku|2|1|1', 'ehime|愛媛|132.77|33.84|shikoku|2|2|1', 'kochi|高知|133.53|33.56|shikoku|1|1|1',
    'fukuoka|福岡|130.42|33.61|kyushu|4|3|1', 'saga|佐賀|130.30|33.25|kyushu|1|1|1', 'nagasaki|長崎|129.87|32.75|kyushu|2|1|1', 'kumamoto|熊本|130.74|32.79|kyushu|3|2|1', 'oita|大分|131.61|33.24|kyushu|2|2|1', 'miyazaki|宮崎|131.42|31.91|kyushu|2|1|1', 'kagoshima|鹿児島|130.56|31.60|kyushu|2|1|1',
    'okinawa|沖縄|128.95|30.95|kyushu|2|1|1'
  ];
  var KANA = { hokkaido: 'ほっかいどう', aomori: 'あおもり', iwate: 'いわて', akita: 'あきた', miyagi: 'みやぎ', yamagata: 'やまがた', fukushima: 'ふくしま', niigata: 'にいがた', ibaraki: 'いばらき', tochigi: 'とちぎ', gunma: 'ぐんま', saitama: 'さいたま', chiba: 'ちば', tokyo: 'とうきょう', kanagawa: 'かながわ', toyama: 'とやま', ishikawa: 'いしかわ', fukui: 'ふくい', yamanashi: 'やまなし', nagano: 'ながの', gifu: 'ぎふ', shizuoka: 'しずおか', aichi: 'あいち', mie: 'みえ', shiga: 'しが', kyoto: 'きょうと', osaka: 'おおさか', hyogo: 'ひょうご', nara: 'なら', wakayama: 'わかやま', tottori: 'とっとり', shimane: 'しまね', okayama: 'おかやま', hiroshima: 'ひろしま', yamaguchi: 'やまぐち', tokushima: 'とくしま', kagawa: 'かがわ', ehime: 'えひめ', kochi: 'こうち', fukuoka: 'ふくおか', saga: 'さが', nagasaki: 'ながさき', kumamoto: 'くまもと', oita: 'おおいた', miyazaki: 'みやざき', kagoshima: 'かごしま', okinawa: 'おきなわ' };
  var E = ['hokkaido-aomori', 'aomori-iwate', 'aomori-akita', 'iwate-akita', 'iwate-miyagi', 'akita-miyagi', 'akita-yamagata', 'miyagi-yamagata', 'miyagi-fukushima', 'yamagata-fukushima', 'yamagata-niigata', 'fukushima-niigata', 'fukushima-gunma', 'fukushima-tochigi', 'fukushima-ibaraki',
    'ibaraki-tochigi', 'ibaraki-saitama', 'ibaraki-chiba', 'tochigi-gunma', 'tochigi-saitama', 'gunma-saitama', 'gunma-nagano', 'gunma-niigata', 'saitama-chiba', 'saitama-tokyo', 'saitama-yamanashi', 'saitama-nagano', 'chiba-tokyo', 'tokyo-kanagawa', 'tokyo-yamanashi', 'kanagawa-yamanashi', 'kanagawa-shizuoka',
    'niigata-nagano', 'niigata-toyama', 'toyama-nagano', 'toyama-gifu', 'toyama-ishikawa', 'ishikawa-fukui', 'ishikawa-gifu', 'fukui-gifu', 'fukui-shiga', 'fukui-kyoto', 'yamanashi-nagano', 'yamanashi-shizuoka', 'nagano-gifu', 'nagano-shizuoka', 'nagano-aichi', 'gifu-shiga', 'gifu-mie', 'gifu-aichi', 'shizuoka-aichi', 'aichi-mie',
    'mie-shiga', 'mie-kyoto', 'mie-nara', 'mie-wakayama', 'shiga-kyoto', 'kyoto-osaka', 'kyoto-hyogo', 'kyoto-nara', 'osaka-hyogo', 'osaka-nara', 'osaka-wakayama', 'hyogo-tottori', 'hyogo-okayama', 'nara-wakayama',
    'tottori-okayama', 'tottori-shimane', 'tottori-hiroshima', 'shimane-hiroshima', 'shimane-yamaguchi', 'okayama-hiroshima', 'hiroshima-yamaguchi', 'okayama-kagawa', 'hyogo-tokushima', 'hiroshima-ehime', 'yamaguchi-fukuoka',
    'tokushima-kagawa', 'tokushima-ehime', 'tokushima-kochi', 'kagawa-ehime', 'ehime-kochi', 'fukuoka-saga', 'fukuoka-kumamoto', 'fukuoka-oita', 'saga-nagasaki', 'kumamoto-oita', 'kumamoto-miyazaki', 'kumamoto-kagoshima', 'oita-miyazaki', 'miyazaki-kagoshima', 'kagoshima-okinawa'];
  var nodes = T.map(function (r) {
    var a = r.split('|'), id = a[0];
    return { id: id, name: a[1], x: +a[2], y: +a[3], owner: a[4], pop: +a[5], dev: +a[6], def: 1, loy: 55, coast: a[7] === '1', alias: [KANA[id], a[1] + '県'] };
  });
  var factions = [
    { id: 'kita', name: '北辰連合', key: ['北辰', 'ほくしん'], color: '#3d6fb5', aggr: 0.5, power: 30 },
    { id: 'michi', name: 'みちのく県会', key: ['みちのく'], color: '#a84a63', aggr: 0.5, power: 32 },
    { id: 'kanto', name: '関八州会', key: ['関八州', 'かんはっしゅう'], color: '#2a8a8a', aggr: 0.7, power: 45 },
    { id: 'hokuriku', name: '北陸同盟', key: ['北陸', 'ほくりく'], color: '#6a9a2f', aggr: 0.4, power: 28 },
    { id: 'koshin', name: '甲信連合', key: ['甲信', 'こうしん'], color: '#8a6a2a', aggr: 0.6, power: 26 },
    { id: 'tokai', name: '東海同盟', key: ['東海', 'とうかい'], color: '#8a5ab8', aggr: 0.7, power: 40 },
    { id: 'kinki', name: '近畿会議', key: ['近畿', 'きんき'], color: '#d07a2a', aggr: 0.6, power: 42 },
    { id: 'chugoku', name: '山陽山陰の会', key: ['山陽', '山陰', 'さんよう', 'さんいん'], color: '#4a7a5a', aggr: 0.5, power: 30 },
    { id: 'shikoku', name: '四国連盟', key: ['四国', 'しこく'], color: '#b0a020', aggr: 0.4, power: 24 },
    { id: 'kyushu', name: '九州連合', key: ['九州', 'きゅうしゅう'], color: '#2f7fbf', aggr: 0.6, power: 38 }
  ];
  function ST(id, name, text, note, mine) { return { id: id, name: name, text: text, rivalNote: note, mine: mine, defName: name + '勢' }; }
  var starts = [
    ST('tokyo', '東京', '人も産業も多い大きな県。まわりは関八州会がにらみをきかせている。', 'となりに強い県が多く、はじめから忙しい', ['tokyo', 'kanagawa']),
    ST('osaka', '大阪', '商売の力が強い県。近畿会議の中で、いちばん元気。', '京都・兵庫・奈良がすぐとなり', ['osaka', 'nara']),
    ST('aichi', '愛知', 'ものづくりの県。東海同盟の中心。', '静岡・岐阜・三重と、東西のはざま', ['aichi', 'gifu']),
    ST('fukuoka', '福岡', '大陸への玄関口。九州連合の中心の県。', '九州の中で、いちばん広く手を出せる', ['fukuoka', 'saga']),
    ST('hokkaido', '北海道', '広くて、まわりと海でへだてられた県。ゆっくり力をためやすい。', '北辰連合が、本州のはしからこちらを見ている', ['hokkaido', 'aomori']),
    ST('miyagi', '宮城', '東北の中ほど。みちのく県会の中の一県。', '岩手・山形・福島にかこまれている', ['miyagi', 'yamagata']),
    ST('hiroshima', '広島', '瀬戸内の港の県。山陽山陰の会に属している。', '岡山・山口・島根と、四国が海をはさんで見える', ['hiroshima', 'okayama']),
    ST('kochi', '高知', '山と海にかこまれた、静かな県。守りやすいが、広がりにくい。', '四国連盟の中の一県。山のむこうに本州が見える', ['kochi', 'tokushima'])
  ];
  var def = {
    id: 'pref', title: '分かれた県をひとつにまとめる', short: '県の統一', kind: 'unify', geo: true,
    intro: 'むかし、ひとつだった国は、いくつもの県に分かれて、おたがいを警戒している。「会」と呼ばれる県のグループが10もあり、国境ぞいは今日もにらみ合いだ。あなたは、自分の県のリーダー。話し合い（同盟・説得・交易）と、産業・守りの力で、少しずつ県を増やして、国をひとつにまとめよう。（ぜんぶ架空の歴史。戦いは、県境の「おだやかな勝負」で書かれる）',
    nameLabel: '自分の県のグループの名前', defName: '東京勢',
    V: { money: '予算', moneyU: '貫', power: '警備隊', powerU: '人', support: '支持', talent: '補佐役', node: '県', industry: '産業', fort: '関所', war: '県境の勝負', pers: '説得', ally: '同盟', att: '勝負', trade: '交易', attV: 'に勝負をいどむ', persV: 'を説得する' },
    words: { attack: ['勝負', 'しょうぶ', '編入', 'へんにゅう', '圧力', 'あつりょく'], fort: ['関所', 'せきしょ'], hire: ['補佐', 'ほさ'], recruit: ['警備', 'けいび'] },
    cal: { style: 'year', y0: 1, step: 0.5, prefix: '統一暦' },
    aggrMul: 0.7, maxTurns: 80, init: { money: 320, power: 30, support: 52, talent: 0 },
    nodes: nodes, edges: E.map(function (s) { return s.split('-'); }), factions: factions, starts: starts,
    land: RD.land, setupViews: RD.views, blobs: [{ x: 128.95, y: 30.95, r: 0.32 }], box: [128.2, 45.6, 145.9, 30.4], landColor: '#e8e2c4',
    icons: { dev: '🏭', dev2: '🏙', fort: '🚧', port: '⚓', town: '🏘', hit: '⚠' },
    newNames: ['あさひ新町', 'ひので台', 'みどり野', 'さくら台', 'つばさ町', 'なぎさ町', 'ひかり野', 'あおば台', 'こもれび町', 'ほし野'], spawnDist: 0.5,
    loseText: { none: 'すべての県を失って、リーダーの座をおりた…。', money: '予算がつづかず、県の仕事がまわらなくなってしまった…。', support: '県民の支持がなくなり、リーダーをやめることになった…。' },
    winHead: '国がひとつに！', winText: '47の県が、ひとつにまとまった。話し合いと産業の力で、長い対立は終わった。',
    ranks: [[0, 'ひとつの県のリーダー'], [0.15, 'となりの県の相談役'], [0.3, '地方をまとめる実力者'], [0.5, '国の半分をまとめた人'], [0.75, '国をまとめる大リーダー'], [0.95, '統一まであと少し']],
    events: [
      { t: 6, head: '大きな台風が太平洋がわを通る', body: '雨と風で、海ぞいの県の産業が止まった。どの会も、立て直しにいそがしい。', tone: 'bad', fx: { money: -30 } },
      { t: 12, head: '「県をつなぐ道」が話題に', body: '県と県をつなぐ新しい道ができ、行き来がさかんになった。交易がもうかりやすい。', tone: 'good', fx: { money: 60 } },
      { t: 20, head: '大きな地震が西日本をゆらす', body: '西日本の県で建物がいたんだ。各地から支援が出た。', tone: 'bad', fx: { money: -40, support: -3 } },
      { t: 30, head: '国じゅうに「ひとつにまとまろう」の声', body: '県民のあいだで、統一を願う声が高まっている。支持を集めやすい時期。', tone: 'good', fx: { support: 8 } },
      { t: 44, head: '大雪で北の県が動けない', body: '北の県は雪にうもれた。産業が止まる一方で、人々は助け合いを始めた。', tone: 'info', fx: { money: -20 } },
      { t: 58, head: '大きな博覧会が開かれる', body: '各地から人が集まる博覧会。県のよさを知ってもらうチャンス。', tone: 'good', fx: { support: 6, money: 40 } }
    ],
    rand: [
      { p: 0.07, head: '{n}で豊作', body: '今年は作物がよくとれた。県が元気づいている。', tone: 'good', fx: { money: 35, loy: 4 } },
      { p: 0.06, head: '{n}で大雨', body: '川があふれて、田畑や道がいたんだ。', tone: 'bad', fx: { money: -25, dev: -1, loy: -3 }, mark: '⚠' },
      { p: 0.05, head: '{n}のお祭りに大にぎわい', body: '遠くからも人が来て、県がもりあがった。', tone: 'good', fx: { support: 4 } },
      { p: 0.04, head: '{n}に大きな工場ができた', body: '新しい工場に人が集まり、まちが元気づく。', tone: 'good', fx: { dev: 1, pop: 1 } },
      { p: 0.03, head: '{n}の山で小さな土砂くずれ', body: '道がふさがれたが、みんなで直した。', tone: 'bad', fx: { money: -15 }, mark: '⚠' }
    ]
  };
  var world = Engine.build(def);
  world.def = def;
  return world;
});
