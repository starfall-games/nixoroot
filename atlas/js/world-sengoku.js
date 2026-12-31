// ===== world-sengoku.js : 世界③「戦国時代、小さな家から天下統一」=====
// 1560年ごろ。小さな家の当主になって、内政・兵・同盟・調略・合戦・城・家臣で、天下統一をめざす。
// 実在の大名の名前は使うが、人がきずつく書きかたはしない（合戦は「勝った・引き分け・おし返された」だけ）。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./engine.js'), require('./world-rail-data.js'));
  else { root.SengokuWorld = factory(root.Core, root.Engine, root.RailData); if (root.Core) root.Core.register(root.SengokuWorld); }
})(typeof self !== 'undefined' ? self : this, function (Core, Engine, RD) {
  'use strict';
  // id | 国の名前 | 経度 | 緯度 | 大名の家 | 規模 | 内政 | 海ぞい
  var T = [
    'matsumae|蝦夷|140.10|41.45|kakizaki|1|1|1', 'tsugaru|津軽|140.45|40.65|nanbu|1|1|1', 'nanbu|南部|141.15|39.70|nanbu|2|1|1', 'dewa|出羽|140.10|39.70|ando|2|1|1',
    'mogami|最上|140.35|38.25|mogami|2|1|0', 'date|伊達|140.85|38.25|date|3|2|1', 'ashina|会津|139.90|37.50|ashina|2|2|0',
    'satake|常陸|140.45|36.35|satake|3|2|1', 'utsunomiya|下野|139.90|36.55|utsunomiya|2|1|0', 'kozuke|上野|139.05|36.40|uesugi|2|2|0',
    'musashi|武蔵|139.60|35.85|hojo|3|2|1', 'sagami|相模|139.35|35.30|hojo|3|3|1', 'shimosa|下総|140.20|35.80|hojo|2|1|1', 'awa|安房|140.00|35.10|satomi|1|1|1',
    'kai|甲斐|138.57|35.66|takeda|2|2|0', 'shinano|信濃|138.00|36.40|takeda|3|1|0', 'echigo|越後|138.90|37.50|uesugi|3|2|1', 'etchu|越中|137.20|36.70|jinbo|2|1|1',
    'kaga|加賀|136.65|36.55|ikko|3|2|1', 'echizen|越前|136.20|36.00|asakura|3|2|1', 'mino|美濃|136.75|35.45|saito|3|3|0', 'owari|尾張|136.95|35.20|oda|3|3|1',
    'mikawa|三河|137.20|34.95|matsudaira|2|2|1', 'totomi|遠江|137.80|34.85|imagawa|2|2|1', 'suruga|駿河|138.40|35.00|imagawa|2|2|1',
    'kitaomi|北近江|136.20|35.50|azai|2|2|0', 'omi|近江|136.10|35.10|rokkaku|3|2|0', 'ise|伊勢|136.40|34.60|kitabatake|3|2|1', 'yamashiro|山城|135.75|35.00|miyoshi|4|3|0',
    'settsu|摂津|135.50|34.70|miyoshi|4|3|1', 'yamato|大和|135.80|34.55|matsunaga|3|2|0', 'kii|紀伊|135.40|34.00|saika|3|2|1', 'tanba|丹波|135.30|35.20|hatano|2|1|0', 'harima|播磨|134.70|34.85|akamatsu|3|2|1',
    'inaba|因幡|134.20|35.40|yamana|2|1|1', 'izumo|出雲|133.00|35.30|amago|3|2|1', 'bizen|備前|133.95|34.75|ukita|3|2|1', 'aki|安芸|132.50|34.45|mori|2|2|1', 'suo|周防|131.60|34.10|ouchi|3|3|1',
    'awa_s|阿波|134.40|34.00|miyoshi|2|2|1', 'sanuki|讃岐|133.95|34.25|miyoshi|2|2|1', 'iyo|伊予|132.80|33.85|kono|2|2|1', 'tosa|土佐|133.50|33.55|chosokabe|2|1|1',
    'chikuzen|筑前|130.50|33.60|otomo|3|3|1', 'hizen|肥前|130.20|33.20|ryuzoji|2|2|1', 'bungo|豊後|131.60|33.25|otomo|3|2|1', 'higo|肥後|130.75|32.70|sagara|3|2|1', 'hyuga|日向|131.40|32.00|ito|2|1|1', 'satsuma|薩摩|130.55|31.60|shimazu|3|2|1'
  ];
  var E = 'matsumae-tsugaru tsugaru-nanbu tsugaru-dewa nanbu-dewa nanbu-date dewa-mogami dewa-date mogami-date mogami-ashina mogami-echigo date-ashina date-satake ashina-satake ashina-utsunomiya ashina-kozuke ashina-echigo satake-utsunomiya satake-shimosa utsunomiya-kozuke utsunomiya-musashi utsunomiya-shimosa kozuke-musashi kozuke-echigo kozuke-shinano musashi-shimosa musashi-sagami musashi-kai musashi-shinano shimosa-awa awa-sagami sagami-kai sagami-suruga kai-shinano kai-suruga shinano-echigo shinano-etchu shinano-mino shinano-mikawa shinano-totomi suruga-totomi totomi-mikawa mikawa-owari mikawa-mino owari-mino owari-ise mino-etchu mino-echizen mino-kitaomi mino-omi mino-ise mino-kaga echigo-etchu etchu-kaga kaga-echizen echizen-kitaomi echizen-yamashiro kitaomi-omi kitaomi-yamashiro omi-ise omi-yamashiro ise-yamato ise-kii yamashiro-settsu yamashiro-yamato yamashiro-tanba settsu-tanba settsu-yamato settsu-kii settsu-harima yamato-kii tanba-harima tanba-inaba harima-inaba harima-bizen harima-awa_s inaba-izumo inaba-bizen inaba-aki izumo-aki izumo-suo bizen-aki bizen-sanuki aki-suo aki-iyo awa_s-sanuki awa_s-iyo awa_s-tosa sanuki-iyo iyo-tosa suo-chikuzen chikuzen-hizen chikuzen-bungo chikuzen-higo hizen-higo bungo-higo bungo-hyuga higo-hyuga higo-satsuma hyuga-satsuma'.split(' ');
  var KANA = { oda: ['織田', 'おだ'], mikawa: ['松平', 'まつだいら'] };
  var nodes = T.map(function (r) {
    var a = r.split('|');
    return { id: a[0], name: a[1], x: +a[2], y: +a[3], owner: a[4], pop: +a[5], dev: +a[6], def: 1, loy: 55, coast: a[7] === '1', alias: [] };
  });
  function F(id, name, color, aggr, power, key) { return { id: id, name: name + '家', key: [name].concat(key || []), color: color, aggr: aggr, power: power }; }
  var factions = [
    F('kakizaki', '蠣崎', '#7a8a9a', 0.2, 16), F('nanbu', '南部', '#6a8a4a', 0.4, 26), F('ando', '安東', '#8a7a5a', 0.3, 20), F('mogami', '最上', '#a84a63', 0.5, 26), F('date', '伊達', '#2a5aa8', 0.6, 34),
    F('ashina', '蘆名', '#7a5a9a', 0.5, 26), F('satake', '佐竹', '#3a8a8a', 0.5, 28), F('utsunomiya', '宇都宮', '#9a8a3a', 0.3, 20), F('uesugi', '上杉', '#1f7a4a', 0.7, 46), F('hojo', '北条', '#b0402a', 0.7, 48),
    F('satomi', '里見', '#5a9ab0', 0.4, 20), F('takeda', '武田', '#c03030', 0.8, 50), F('jinbo', '神保', '#8a6a4a', 0.3, 18), F('ikko', '一向一揆', '#555555', 0.5, 30, ['一向', 'いっこう']), F('asakura', '朝倉', '#8a4a8a', 0.4, 30),
    F('saito', '斎藤', '#2a8a5a', 0.6, 32), F('oda', '織田', '#d09a2a', 0.7, 30), F('matsudaira', '松平', '#4a6aa8', 0.4, 20), F('imagawa', '今川', '#a04a7a', 0.7, 46), F('azai', '浅井', '#4a8aa8', 0.5, 24),
    F('rokkaku', '六角', '#9a6a3a', 0.5, 26), F('kitabatake', '北畠', '#6a9a5a', 0.4, 24), F('miyoshi', '三好', '#c06a2a', 0.7, 52), F('matsunaga', '松永', '#7a3a3a', 0.5, 24), F('saika', '雑賀衆', '#5a5a8a', 0.4, 24, ['雑賀', 'さいか']),
    F('hatano', '波多野', '#8a8a4a', 0.3, 20), F('akamatsu', '赤松', '#a0803a', 0.4, 24), F('yamana', '山名', '#5a7a6a', 0.4, 22), F('amago', '尼子', '#3a6a9a', 0.6, 32), F('ukita', '宇喜多', '#8a5a2a', 0.5, 26),
    F('mori', '毛利', '#2a8a3a', 0.6, 34), F('ouchi', '大内', '#9a3a5a', 0.6, 38), F('kono', '河野', '#6a8a9a', 0.3, 20), F('chosokabe', '長宗我部', '#3a7a6a', 0.5, 22), F('otomo', '大友', '#3a5aa0', 0.7, 44),
    F('ryuzoji', '龍造寺', '#8a3a3a', 0.5, 28), F('sagara', '相良', '#7a8a3a', 0.3, 20), F('ito', '伊東', '#9a7a5a', 0.3, 20), F('shimazu', '島津', '#c05a2a', 0.7, 42)
  ];
  function ST(id, name, text, note) { return { id: id, name: name, text: text, rivalNote: note, mine: [id], boost: 1, defName: 'あおば家' }; }
  var starts = [
    ST('owari', '尾張', '米どころの尾張を治める、小さな家。まわりは大きな家ばかり。', '東に今川、北に斎藤。でも、京はすぐそこ'),
    ST('mikawa', '三河', '東の今川に頭をさげている、がまん強い小さな家。', '今川の力が弱まれば、自立のチャンス'),
    ST('aki', '安芸', '山あいの小さな家。となりには大きな尼子と大内。', '大国のあいだで、同盟と調略がカギ'),
    ST('tosa', '土佐', '四国の南の、山と海にかこまれた家。守りやすい。', '四国から出るには、阿波・伊予を押さえたい'),
    ST('hizen', '肥前', '九州の北西の家。大友と島津にはさまれている。', '大友の力が強い。まずは足もとを固めよう')
  ];
  var def = {
    id: 'sengoku', title: '戦国時代・小さな家から天下統一', short: '戦国・天下統一', kind: 'unify', geo: true,
    intro: '1560年。世は戦国。日本じゅうの大名が、おたがいに領地をあらそっている。あなたは、小さな家の当主。内政で国をゆたかにし、兵と城で守りをかため、同盟と調略で味方をふやし、ときには合戦で道をひらいて、天下統一をめざそう。（半年ごとに時代がすすむ。1600年までに、どこまで広げられるか）',
    nameLabel: '家の名前', defName: 'あおば家',
    V: { money: '金銀', moneyU: '貫', power: '兵力', powerU: '人', support: '人望', talent: '家臣', node: '国', industry: '内政', fort: '城', war: '合戦', pers: '調略', ally: '同盟', att: '合戦', trade: '交易', attV: 'を攻める', persV: 'を調略する' },
    words: { develop: ['内政', 'ないせい', '検地', 'けんち', '新田', '楽市', 'らくいち', '街道', 'かいどう'], attack: ['出陣', '合戦'], hire: ['軍師', '家老', 'かろう', '武将', 'ぶしょう'], fort: ['城下', 'じょうか', '山城'] },
    cal: { style: 'year', y0: 1560, step: 0.5 },
    hard: 1.9, maxTurns: 80, init: { money: 320, power: 30, support: 52, talent: 0 },
    nodes: nodes, edges: E.map(function (s) { return s.split('-'); }), factions: factions, starts: starts,
    land: RD.land, setupViews: RD.views, landColor: '#e8dfbc', box: [129.4, 42.0, 141.9, 31.1], blobs: [],
    icons: { dev: '🌾', dev2: '🏯', fort: '🏯', port: '⛵', town: '🏘', hit: '🔥' },
    newNames: ['新田村', '城下の新町', '湊町', '宿場町', '市場町', '門前町', '開墾の里', '楽市の里', '街道ぞいの町', '川べの里'], spawnDist: 0.28,
    loseText: { none: '領地をすべて失い、家は旅に出ることになった…。', money: '金銀がつづかず、家臣たちが去っていき、家は立ちゆかなくなった…。', support: '人望を失って、国じゅうの人が離れていった…。' },
    winHead: '天下統一！', winText: '日本じゅうの国が、ひとつにまとまった。長い戦国の世は、ついに終わりをむかえた。',
    ranks: [[0, '小さな国の当主'], [0.1, 'ひとつの地方の有力者'], [0.25, '地方をまとめた大名'], [0.4, '天下をうかがう大大名'], [0.6, '天下人にせまる者'], [0.85, 'あと少しで天下統一']],
    events: [
      { t: 0, head: '桶狭間の戦いのうわさ', body: '東の大きな今川家が、西へ向けて動き出した。この戦いが、あちこちの勢力図をかえていく。', tone: 'info' },
      { t: 1, head: '今川家の勢いがおとろえる', body: '桶狭間での敗北で、今川家の力は大きく弱まった。東海の国々に、ゆれが走る。', tone: 'info', facPower: { imagawa: 0.6 } },
      { t: 3, head: '川中島で、上杉と武田が向かいあう', body: '北信濃で、上杉家と武田家が大きく対じ。決着はつかず、どちらも兵をへらした。', tone: 'info', facPower: { uesugi: 0.85, takeda: 0.85 } },
      { t: 8, head: 'ひどい不作で、米の値段が上がる', body: '雨が多く、各地で米が不作に。どの国も、ふところがさびしい。', tone: 'bad', fx: { money: -35 } },
      { t: 16, head: '京の町が大にぎわい', body: '将軍をおむかえする行事で、京はお祭りのよう。うわさを聞いて商人が集まり、景気がよくなる。', tone: 'good', fx: { money: 50, support: 4 } },
      { t: 20, head: '姉川で、浅井と朝倉が兵をそろえる', body: '近江で大きなぶつかり合い。北近江の勢いは、少しおさえられた。', tone: 'info', facPower: { azai: 0.8, asakura: 0.85 } },
      { t: 26, head: '室町の将軍の時代が、おわりをむかえる', body: '長くつづいた室町幕府の力が、完全になくなった。「天下」は、力のある者のものに。', tone: 'info', fx: { support: 3 } },
      { t: 30, head: '鉄砲がひろまる', body: '「鉄砲」を使う戦い方が広まった。城や守りの大切さが、ますます増していく。', tone: 'info', facPower: { takeda: 0.7 } },
      { t: 38, head: '大きな地震が近畿をゆらす', body: '近畿でつよい地震。城や町に被害がでて、どの勢力も立て直しにいそがしい。', tone: 'bad', fx: { money: -25 }, allPower: 0.95 },
      { t: 44, head: '京で大事件。天下の勢力図が動く', body: '京で大きな事件がおき、天下をねらっていた大名の力が一気にくずれた。今こそ、チャンス。', tone: 'info', allPower: 0.9 },
      { t: 60, head: '関東の大きな城が、ときをこえて注目される', body: '関東の名城のまわりで、大きな動きがあった。北条家の力が弱まる。', tone: 'info', facPower: { hojo: 0.7 } },
      { t: 70, head: '天下分け目の時期が近づく', body: '各地の大名が、ふたつの陣営にわかれ始めた。あなたの動きが、天下の行方をかえる。', tone: 'info', fx: { support: 3 } }
    ],
    rand: [
      { p: 0.07, head: '{n}で豊作', body: 'いい天気がつづき、米がたくさんとれた。', tone: 'good', fx: { money: 35, loy: 4 } },
      { p: 0.06, head: '{n}で大水', body: '川があふれ、田んぼと道がいたんだ。', tone: 'bad', fx: { money: -25, dev: -1, loy: -3 }, mark: '💧' },
      { p: 0.05, head: '{n}の祭りが大にぎわい', body: 'お祭りに近くの国からも人が来て、にぎやかな一日になった。', tone: 'good', fx: { support: 4 } },
      { p: 0.04, head: '{n}に市がひらかれた', body: '新しい市に商人があつまり、町が元気になった。', tone: 'good', fx: { dev: 1, pop: 1 } },
      { p: 0.03, head: '{n}で山火事', body: '山火事で、山のふもとの村が少しいたんだ。', tone: 'bad', fx: { money: -15 }, mark: '🔥' },
      { p: 0.03, head: '{n}に旅の名人がやってきた', body: '遠くからやってきた旅の名人が、技をおしえてくれた。', tone: 'good', fx: { power: 6 } }
    ]
  };
  var world = Engine.build(def);
  world.def = def;
  return world;
});
