// The annals: a few plain sentences for each year, chosen from what happened and nothing else.
// Every name and number comes from the ledger. The prose is Chinese; names stay in the valley's speech.
import { stream } from './rng.js';
import { spell, GLOSS_ZH } from './language.js';
import { displayName, person } from './people.js';

const SEASON = ['初春', '春天', '暮春', '初夏', '仲夏', '夏末', '收获时节', '秋天', '深秋', '初冬', '隆冬', '冬末'];
// Water is told in chi (a third of a metre), land in mu (a cell of 25 m by 25 m is close to one).
const chi = (dm) => Math.max(1, Math.round(dm * 0.3));

const SIGNAL_TEXT = { coldMarch: '正月冷', drySpring: '春播时旱', earlySnow: '叶未落先下雪', berries: '浆果结得多', geese: '雁飞得早' };
const ACTION_TEXT = { sowLate: '晚下种', hardy: '种糙粮', stockWood: '柴备双份' };
export const sayingText = (saying) => `${SIGNAL_TEXT[saying.signal]}，${ACTION_TEXT[saying.action]}。`;

const CUSTOM_TEXT = { 'own-law': '谷里的事不出谷的规矩', 'first-loaf': '送头饼的习俗', 'cold-hearth': '天黑封灶的规矩', procession: '走祠的习俗', 'wolf-hunt': '头场雪赶狼的习俗' };
const TECH_TEXT = { threeField: '分三圃轮作', hedges: '给田地栽树篱', stone: '用石头盖房', ironShare: '用铁犁头', chimney: '给屋子砌烟囱', legumes: '在歇着的地里种豆子',
  drains: '给湿地埋排水沟', spinning: '用纺车纺线', potato: '种马铃薯', inoculation: '给孩子种痘', stove: '用铁炉子烧火', terraces: '把坡地垒成梯田' };
const WORK_ZH = { smithy: '铁匠铺', school: '学堂', market: '集场', granary: '公仓', weir: '鱼梁', inn: '客店', kiln: '炭窑' };

// The lie of the land, told once at the founding: what kind of valley this is.
function landText(make) {
  const parts = [];
  parts.push(make.wide >= 1.12 ? '谷底宽，平地多' : make.wide <= 0.9 ? '谷底窄，平地少' : '谷底不宽不窄');
  parts.push(make.steep >= 1.15 ? '两边山坡陡' : make.steep <= 0.85 ? '两边山坡缓' : null);
  parts.push(make.high >= 0.66 ? '地势高，林子只长到半山，再往上是不长树的荒沼，春天霜走得晚' : make.high <= 0.25 ? '地势低，背风，林子一直长到山脊下' : null);
  parts.push(make.wet >= 0.66 ? '河边到处是水泽，秋收时雨多' : make.wet <= 0.2 ? '谷底干爽，少有水泽' : null);
  parts.push(make.through ? '谷头有一道山口，翻过去是别处' : '谷头是山，没有路出去，进出只有谷口一条道');
  return `这条谷${parts.filter(Boolean).join('；')}。`;
}
const TECH_HAS = { ironShare: '用上了铁犁头', chimney: '屋里砌了烟囱', legumes: '在歇着的地里种豆子', drains: '给湿地埋了排水沟', spinning: '用上了纺车', potato: '种马铃薯', inoculation: '给孩子种了痘', stove: '用上了铁炉子' };
const TECH_NAME = { ironShare: '铁犁头', chimney: '屋里砌烟囱', legumes: '歇着的地里种豆子', drains: '湿地底下埋暗沟', spinning: '纺车', potato: '马铃薯', inoculation: '种痘', stove: '铁炉子' };

export function compileYear(world, from) {
  const rng = stream(world, 'annals', world.year);
  const events = world.events.slice(from);
  const byType = (type) => events.filter((e) => e.type === type);
  const one = (type) => events.find((e) => e.type === type) || null;
  const name = (id) => { const p = person(world, id); return p ? ` ${displayName(world, p)} ` : '有人'; };
  const ta = (id) => { const p = person(world, id); return p && p.sex === 'f' ? '她' : '他'; };
  const placeFor = (event) => {
    const named = events.find((e) => e.type === 'place-named' && e.causes.includes(event.id));
    return named ? ` ${spell(named.form)}（“${named.glossZh}”）` : null;
  };
  const called = (event, lead) => { const p = placeFor(event); return p ? `${lead}${p}` : ''; };
  // The name an empty house had already been given, where the event carries its place.
  const stead = (event) => { const p = event.place >= 0 ? world.places[event.place] : null; return p && p.form ? `，就是人们叫作 ${spell(p.form)}（“${p.glossZh}”）的那一处` : ''; };
  const lines = [];
  const tidy = (text) => text.replace(/^ +/, '').replace(/([，。；：、]) +/g, '$1').replace(/ +([，。；：、”）])/g, '$1').replace(/([“（]) +/g, '$1')
    .replace(/([一-鿿]) +(?=[一-鿿])/g, '$1').replace(/  +/g, ' ');
  // A line knows what kind of thing it tells (so that the tenth flood is not told like the first), when in the
  // year it happened, and which events it covers.
  const say = (salience, text, event, group = null, kind = null) => {
    if (!text) return null;
    const line = { salience, text: tidy(text), id: event ? event.id : -1, group, kind: kind || group || (event ? event.type : 'other'), m: event ? event.m : 12, ids: event ? [event.id] : [] };
    lines.push(line);
    return line;
  };
  const pick = (...options) => options[rng.int(options.length)];
  const memory = world.told || (world.told = { kinds: {}, events: new Set() });
  const toldLately = (kind, years = 30) => (memory.kinds[kind] || []).filter((y) => y > world.year - years).length;
  const used = new Set();
  const cause = (event, ...types) => event.causes.map((id) => world.events[id]).find((c) => types.includes(c.type));

  const founding = one('founding');
  if (founding) {
    const village = world.places[world.village], river = world.places[world.riverName];
    say(100, `${founding.households} 户人家、共 ${founding.people} 口，溯谷而上，在河岸上方的台地定居。他们把这地方叫作 ${spell(village.form)}（“${village.glossZh}”），把这条河叫作 ${spell(river.form)}（“${river.glossZh}”）。${landText(world.make)}`, founding);
  }

  // Outside.
  const epidemic = one('epidemic'), plague = one('epidemic-deaths');
  if (plague) say(plague.n >= 3 ? 85 : 20, `疫病${epidemic && epidemic.road ? '顺着新路' : ''}传进山谷，死了 ${plague.n} 人。`, plague);
  else if (epidemic) say(30, '低地闹疫病，没有传进山谷。', epidemic);
  const levy = one('levy');
  if (levy) {
    const who = levy.n === 1 ? `：${name(levy.who)}` : '';
    say(levy.n >= 4 && !toldLately('levy', 20) ? 70 : 46, toldLately('levy') ? pick(`领主又派人来征兵，${levy.n} 个年轻人跟着走了${who}。`, `又到征兵的年头，谷里出了 ${levy.n} 个人${who}。`) : `领主的人来征兵，带走了 ${levy.n} 个年轻人${who}。`, levy);
  }
  const tax = one('tax-change');
  if (tax && tax.up) say(42, `领主的租税加到了百取 ${Math.round(tax.tax * 100)}。`, tax);
  else if (tax) say(24, '领主减了租税。', tax);
  if (one('road')) say(75, one('road').through ? '大路修进了谷，过了渡口，又翻过谷头的山口往外去。从此谷里常有过路的生人。' : '大路修到了谷口，车马可以直抵渡口。路到村子为止，再往里只有山。', one('road'));

  // Flood and what it took.
  const flood = one('flood');
  const houses = byType('house-lost');
  const floodHouses = houses.find((e) => e.how === 'flood');
  const bridgeFlood = byType('bridge-lost').find((e) => e.how === 'flood');
  const millFlood = byType('mill-lost').find((e) => e.how === 'flood');
  // The bank: what it kept out, and the years it did not.
  const breach = one('bank-breached');
  const held = !!(flood && world.weather.bankHeld && flood.stage >= 30);
  const breachText = (e) => {
    const land = e.tilled ? `堤里 ${e.tilled} 亩庄稼` : '堤里的地';
    if (e.how === 'neglect') return `堤已经多年没人添土，这一回垮了一段，${land}全淹了。`;
    const before = world.events.some((x) => x.type === 'bank-breached' && x.id < e.id && x.y > world.year - 40);
    return before ? pick(`水又漫过了堤顶，冲开一个口子，${land}没能保住。`, `堤又被冲开了，${land}全淹了。`) : `水漫过堤顶，把堤冲开了一个口子，${land}全淹了。`;
  };
  if (flood) {
    const took = [];
    if (floodHouses) took.push(`${floodHouses.n} 户人家`);
    if (bridgeFlood) took.push(bridgeFlood.piers ? '桥面（石墩还立在河里）' : '桥');
    if (millFlood) took.push('磨坊');
    let text;
    if (took.length) {
      const list = took.length > 1 ? `${took.slice(0, -1).join('、')}和${took[took.length - 1]}` : took[0];
      text = `${SEASON[flood.month]}，河水涨了 ${chi(flood.stage)} 尺${flood.highest ? '，是在世的人见过最高的一次' : ''}，冲走了 ${list}`;
      if (floodHouses && floodHouses.drowned) text += `，淹死 ${floodHouses.drowned} 人`;
      text += '。';
      if (floodHouses) text += called(floodHouses, '那几户原来的地方，如今叫') + (placeFor(floodHouses) ? '。' : '');
      if (cause(flood, 'clearing')) text += '老人们说，坡上砍秃了，水下来得比从前快。';
      if (floodHouses && floodHouses.behind && breach) text += floodHouses.behind >= floodHouses.n ? '被冲走的，正是这些年盖到堤后低地上的房子。' : '被冲走的房子里，有这些年盖到堤后低地上的。';
      else if (floodHouses && cause(floodHouses, 'built-below-stone')) text += '被冲走的，正是盖在洪水石以下的那几户。';
    } else if (breach) text = `${SEASON[flood.month]}，河水涨了 ${chi(flood.stage)} 尺。`;
    else if (held && !toldLately('bank-held', 40)) text = `${SEASON[flood.month]}河水涨了 ${chi(flood.stage)} 尺，堤挡住了，堤里的庄稼没有淹。`;
    else if (world.weather.bankHeld) text = pick(`${SEASON[flood.month]}涨水，堤外的低地泡了好几天。`, `${SEASON[flood.month]}河水上了滩，堤里没事。`, `${SEASON[flood.month]}河水涨到了堤脚，几天后才退。`);
    else text = pick(`${SEASON[flood.month]}涨水，低地泡了好几天。`, `${SEASON[flood.month]}河水漫过了岸，没有造成什么损失。`, `${SEASON[flood.month]}河水上了滩，几天后才退。`);
    if (breach) text += breachText(breach);
    const line = say(took.length || breach ? 88 : held && !toldLately('bank-held', 40) ? 44 : 30, text, flood, null, took.length || breach ? 'flood' : held && !toldLately('bank-held', 40) ? 'bank-held' : 'high-water');
    for (const e of [floodHouses, bridgeFlood, millFlood, breach]) if (e) { used.add(e.id); line.ids.push(e.id); }
  } else if (breach) say(70, `河水只是平常地涨了涨。${breachText(breach)}`, breach);
  for (const e of houses) {
    if (used.has(e.id)) continue;
    if (e.how === 'river') say(55, `河岸塌了，${name(e.who)}的房子落进河里。`, e);
  }
  const moved = one('house-moved');
  if (moved) say(52, moved.n === 1 ? `${name(moved.who)}把家搬到了台地更高处。` : `${moved.n} 户人家搬到了台地更高处。`, moved);
  for (const e of byType('drowned')) if (e.where === 'ford') say(58, `涨水时${name(e.who)}在渡口淹死${called(e, '，那渡口从此叫')}。`, e);

  // The river.
  for (const e of byType('cutoff')) say(60, `河水冲穿了一道河湾的颈口，旧河道成了一弯湖${called(e, '，如今叫')}。`, e);
  for (const e of byType('land-lost')) {
    if (e.share >= 0.5) say(52, `河水把${name(e.who)}的地吞去了大半。`, e, 'land-lost');
    else if (e.share >= 0.2) say(36, `河水吞了${name(e.who)}${e.cells} 亩地，是${ta(e.who)}家的${e.share >= 0.3 ? '三成' : '两成'}。`, e, 'land-lost');
  }
  // A cell is 25 metres; a zhang is a little over three.
  const zhang = (cells) => Math.round((cells * 25) / 3.33 / 10) * 10;
  for (const e of byType('bank-built')) {
    say(80, e.again ? `村里重新筑了堤，${zhang(e.cells)} 丈长，圈住河边 ${e.tilled} 亩地。`
      : `${e.years} 年里，河水 ${e.times} 回淹了河边的庄稼。这年冬天，头人${name(e.who)}领着各家在河边筑起一道 ${zhang(e.cells)} 丈长的土堤，把 ${e.tilled} 亩地圈在堤里。`, e);
  }
  for (const e of byType('bank-mended')) {
    if (e.raised) say(50, toldLately('bank-raised', 60) ? `口子堵上了，堤又加高了 ${chi(e.raised)} 尺。` : `水退之后，各家上堤堵住口子，又把堤加高了 ${chi(e.raised)} 尺。`, e, null, 'bank-raised');
    else if (e.how === 'neglect') say(40, '水退之后，各家又上了堤，把垮的一段补了起来。', e);
    else say(16, '秋后，口子堵上了。', e, null, 'bank-mended');
  }
  for (const e of byType('bank-moved')) if (!toldLately('bank-moved', 50)) say(30, '河岸塌进了水里，堤跟着往里挪了一段。', e, null, 'bank-moved');
  for (const e of byType('bank-left')) say(60, `人少了，${e.river ? '河又改了道，' : ''}垮了的堤再没有人去修。`, e);
  for (const e of byType('bank-quarrel')) {
    say(toldLately('bank-quarrel', 200) ? 30 : 52, toldLately('bank-quarrel', 200) ? `堤外的${name(e.who)}又为淹地的事和头人吵了一场。`
      : `${name(e.who)}的地在堤外。${ta(e.who)}说，自从有了堤，水全往${ta(e.who)}家地里来，和头人${name(e.with)}吵了一场。`, e, null, 'bank-quarrel');
  }
  for (const e of byType('built-behind-bank')) {
    say(toldLately('built-behind-bank', 80) ? 24 : 56, toldLately('built-behind-bank', 80) ? `${name(e.who)}也把房子盖到了堤后的低地上。`
      : `堤 ${e.years} 年没出过事。${name(e.who)}把房子盖在了堤后的低地上，从前没有人敢在那里盖房。`, e, null, 'built-behind-bank');
  }
  for (const e of byType('mill-stranded')) say(62, e.leat ? `河走得太远，渠也引不来水了，磨坊只好废掉${called(e, '；那地方叫')}。` : `河道移开，磨坊断了水${called(e, '；那地方叫')}。`, e);
  for (const e of byType('leat-dug')) {
    if (!e.again) say(68, `河改了道，磨坊离了水。这已经不是头一回，${name(e.who)}没有再跟着河搬：${ta(e.who)}带人挖了一条 ${zhang(e.cells)} 丈长的渠，把水引到磨坊跟前。`, e);
    // Told in full once in a lifetime; after that it is upkeep, like mending a roof.
    else if (!toldLately('leat-again', 60)) say(56, `河挪远了，磨坊的渠断了水。${name(e.who)}带人把渠重新挖到河边，如今 ${zhang(e.cells)} 丈长。`, e, null, 'leat-again');
    else say(30, pick(`磨坊的渠又跟着河改了一回道，如今 ${zhang(e.cells)} 丈长。`, `河又挪了，${name(e.who)}带人把渠接了过去。`), e, null, 'leat-again');
  }
  for (const e of byType('bridge-lost')) {
    if (used.has(e.id)) continue;
    if (e.how === 'stranded') say(64, `河道改走，桥架在了干地上${called(e, '，人们叫它')}。`, e);
    else if (e.how === 'rot') say(45, `用了 ${e.age} 年的桥塌了。`, e);
  }
  for (const e of byType('mill-lost')) if (!used.has(e.id) && e.how === 'river') say(55, toldLately('mill-lost') ? '磨坊的地基又被河水掏空，塌进了河里。' : '河水掏空了磨坊的地基，把它卷走了。', e);
  for (const e of byType('oxbow-silted')) { const p = e.place >= 0 ? world.places[e.place] : null; if (p) say(24, `${spell(p.form)} 已经淤平，如今用来割草。`, e); }

  // Slopes, woods, beasts.
  for (const e of byType('landslide')) {
    const cleared = cause(e, 'clearing');
    const again = cleared && world.events.some((x) => x.type === 'landslide' && x.id < e.id && x.causes.includes(cleared.id));
    say(e.buried ? 70 : placeFor(e) ? 50 : cleared && !again ? 30 : 15, `雨后，${cleared ? `${name(cleared.who)}开垦的那片` : ''}山坡塌了下来${e.buried ? `，埋了 ${e.buried} 户` : ''}${called(e, '。那道崩痕叫')}。`, e, 'slide');
  }
  for (const e of byType('wildfire')) say(50, `旱夏，山火烧过了林子${called(e, '；那片地方叫')}。`, e);
  for (const e of byType('village-fire')) say(86, `火从${name(e.who)}家烧起，${e.n === e.of ? '全村的房子都烧了' : `${e.of} 户里烧了 ${e.n} 户`}${e.dead ? `，死了 ${e.dead} 人` : ''}。`, e);
  for (const e of byType('wolf-winter')) {
    const again = toldLately('wolf-winter', 40);
    say(again ? 26 : 46, again ? pick(`狼又下了山，叼走 ${e.sheep} 只羊。`, `这个冬天狼咬死了 ${e.sheep} 只羊。`, `雪大，狼进了羊圈，少了 ${e.sheep} 只羊。`) : `严冬里狼群下山，咬死了 ${e.sheep} 只羊。`, e, null, 'wolf-winter');
  }
  // What runs wild, and whose it is.
  for (const e of byType('wolf-bounty')) say(60, toldLately('wolf-bounty', 400) ? '领主又悬了赏：一颗狼头，一份赏钱。' : e.clerk ? '丢羊的事传到了领主的管事那里。他派人进谷传话：谁打死一头狼，拿狼头去领赏。' : '领主的管事在集上放出话来：谁打死一头狼，拿狼头来领赏。', e, null, 'wolf-bounty');
  for (const e of byType('last-wolf')) say(76, `${e.who >= 0 ? `${name(e.who)}打死了一头狼，领了赏。` : ''}这是谷里最后一头：悬赏 ${e.years} 年，山上再也听不见狼叫。`, e);
  for (const e of byType('wolves-back')) say(64, `隔了 ${e.years} 年，冬夜里山上又有了狼叫。林子里鹿多，它们是跟着鹿来的。`, e);
  for (const e of byType('game-law')) say(66, '领主把林子里的鹿划归自己。从这一年起，村里人打鹿算偷猎。', e);
  for (const e of byType('keeper')) {
    if (e.first) say(52, `领主雇了${name(e.who)}看林子。${ta(e.who)}家地少，靠这份工钱过活。`, e);
    else say(18, `${name(e.who)}接了看林子的差事。`, e, null, 'keeper');
  }
  for (const e of byType('poaching')) {
    const end = e.taken ? '家里交不出罚钱，人被带走了' : '罚了钱';
    if (!toldLately('poaching', 40)) say(58, `缺粮的年头，${name(e.who)}进林子打鹿，被看林的${name(e.keeper)}拿住，${end}。两家从此结了怨。`, e, null, 'poaching');
    else say(e.taken ? 40 : 26, pick(`${name(e.who)}打鹿被看林的拿住，${end}。`, `又有人偷猎被拿住：${name(e.who)}，${end}。`), e, null, 'poaching');
  }
  for (const e of byType('deer-browse')) {
    const why = cause(e, 'last-wolf') ? '老人说，是狼没了的缘故。' : e.law ? '鹿是领主的，谁也不敢打。' : '';
    say(58, `林子里的鹿多得成了灾：砍过的坡上小树长不起来，靠林的庄稼年年被啃。${why}`, e);
  }
  if (one('deer-gone')) say(54, '林子砍得差不多了，谷里再没人见过鹿。', one('deer-gone'));
  for (const e of byType('deer-back')) say(40, `林子长回来了一些。隔了 ${e.years} 年，又有人在坡上看见了鹿。`, e);
  if (one('wood-exhausted')) say(48, toldLately('wood-exhausted', 80) ? pick('打柴的路又远了一程。', '近处又没有柴可砍了，要往更深的林子里去。') : '近处的林子砍光了，打柴要走上半天。', one('wood-exhausted'));
  if (one('overgrazing')) say(44, '羊多草少，公地被啃秃了。', one('overgrazing'));
  for (const e of byType('clearing')) {
    if (!e.slope) continue;
    const origin = cause(e, 'inheritance');
    const first = !world.events.some((x) => x.type === 'clearing' && x.slope && x.who === e.who && x.id < e.id);
    say(placeFor(e) ? 36 : origin && first ? 34 : 14, `${name(e.who)}上坡开荒${origin ? (origin.split ? `，因为父亲的地分成了 ${origin.heirs} 份，他只得一份` : '，因为家业归了兄长') : ''}${called(e, '；那块地叫')}。`, e, 'clearing');
  }

  // Hunger and what followed.
  const hunger = one('famine') || one('dearth');
  if (hunger) {
    const why = [];
    for (const id of hunger.causes) {
      const c = world.events[id];
      if (c.type === 'late-frost') why.push('晚霜冻死了青苗');
      else if (c.type === 'drought') why.push('仲夏到收获滴雨未下');
      else if (c.type === 'wet-harvest') why.push('割下的庄稼烂在了地里');
      else if (c.type === 'flood') why.push('洪水冲走了地里的庄稼');
      else if (c.type === 'tax-change') why.push('领主加了租税');
      else if (c.type === 'rent-raised') why.push('交完加过的租子，各家剩的粮本来就不多');
      else if (c.type === 'holdings-small') why.push('各家的地分得太小，扛不住歉年');
      else if (c.type === 'levy') why.push('年轻人被征去打仗');
      else if (c.type === 'blight') why.push('马铃薯烂在了地里');
    }
    const dead = world.yearStats.hungerDead || 0;
    // Who it took, where the ledger says more than a count: one house above the rest, the small children, the old.
    const toll = one('hunger-deaths');
    const whom = !toll ? '' : toll.worst ? `，${name(toll.worst.who)}家一家就没了 ${toll.worst.n} 口` : dead === 1 ? (toll.young ? '，是个没长大的孩子' : toll.old ? '，是位老人' : '')
      : toll.young >= 2 && toll.young * 2 > dead ? '，多半是没长大的孩子' : toll.old >= 2 && toll.old * 2 > dead ? '，多半是老人' : toll.houses >= 3 && toll.houses === dead ? `，${toll.houses} 户人家各没了一口` : '';
    // What was sold to get through: told for a first year of hunger, when the flocks are still there to sell.
    const sold = hunger.sheep >= 10 ? `为了换粮，各家卖掉了 ${hunger.sheep} 只羊。` : '';
    const reason = why.length ? `：${why.slice(0, 2).join('，')}` : '';
    // How many years running the valley has gone short before this one.
    const short = new Set();
    for (let k = hunger.id - 1; k >= 0 && world.events[k].y >= world.year - 12; k--) if (world.events[k].type === 'famine' || world.events[k].type === 'dearth') short.add(world.events[k].y);
    let run = 0;
    while (short.has(world.year - 1 - run)) run++;
    if (hunger.type === 'famine') {
      const lead = run >= 2 ? `连着第 ${run + 1} 年缺粮，这一年成了饥荒` : run === 1 ? '又是饥荒' : '饥荒';
      say(dead >= 3 || run === 0 ? 92 : 62, `${lead}${reason}。${run === 0 ? sold : ''}${dead ? `开春前饿死了 ${dead} 人${whom}。` : run ? '' : '没有饿死人，但也只差一点。'}`, hunger, null, 'hunger');
    } else {
      const lead = run >= 2 ? `连着第 ${run + 1} 年歉收` : run === 1 ? '又是荒年' : '荒年';
      say(run === 0 ? 55 : 40, `${lead}${reason || (run ? '' : '，收的粮不够吃到开春')}。${dead ? `死了 ${dead} 人${whom}。` : ''}`, hunger, null, 'hunger');
    }
    // Children sent out of the valley to work for strangers, and the ones who come back.
    const sent = one('sent-out');
    if (sent) {
      const child = sent.girl ? '女儿' : '儿子';
      if (toldLately('sent-out', 40)) say(34, sent.n === 1 ? `${name(sent.from)}也把 ${sent.age} 岁的${child}送出谷帮工去了。` : `又有 ${sent.n} 个半大的孩子被送出谷帮工。`, sent, null, 'sent-out');
      else say(56, sent.n === 1 ? `${name(sent.from)}养不活一家人，把 ${sent.age} 岁的${child}${name(sent.who)}送出了谷，去山外给人帮工，家里少一张嘴。`
        : `${sent.n} 户人家把半大的孩子送出了谷，去山外给人帮工，家里少一张嘴。最先走的是${name(sent.from)} ${sent.age} 岁的${child}。`, sent, null, 'sent-out');
    }
  }
  {
    // Those who come home the same year are told together; one who brings a new way home is told with it.
    const home = byType('service-return').filter((e) => !byType('technique-adopted').some((t) => t.causes.includes(e.id)));
    const weight = toldLately('service-return', 40) ? 30 : 44;
    if (home.length === 1) {
      const e = home[0];
      say(weight, `${name(e.who)}回来了。${e.years} 年前的荒年里，家里把${ta(e.who)}送出谷帮工，走的时候还是个孩子。`, e, null, 'service-return');
    } else if (home.length >= 2) {
      const years = home.map((e) => e.years), least = Math.min(...years), most = Math.max(...years);
      const who = home.length <= 3 ? home.map((e) => name(e.who)).join('、') : `${home.slice(0, 2).map((e) => name(e.who)).join('、')}等 ${home.length} 人`;
      say(weight, `${who}回来了。他们都是荒年里被家里送出谷帮工的孩子，在山外待了 ${least === most ? least : `${least} 到 ${most}`} 年。`, home[0], null, 'service-return');
    }
  }
  // The winter the seed was eaten, and the spring after it.
  const seedEaten = one('seed-eaten');
  // Told the first time, and after that once in a lifetime, in a winter when many houses did it.
  if (seedEaten && seedEaten.houses >= 2) {
    const before = toldLately('seed-eaten', 2000);
    if (!before) say(44, `这个冬天，${seedEaten.houses} 户人家把留着下种的粮也吃了。`, seedEaten, null, 'seed-eaten');
    else if (seedEaten.houses >= 5 && !toldLately('seed-eaten', 45)) say(40, pick(`这个冬天，${seedEaten.houses} 户人家连种子都没留住。`, `熬到开春，${seedEaten.houses} 户人家的种子已经下了锅。`), seedEaten, null, 'seed-eaten');
  }
  const seedStore = one('seed-store');
  if (seedStore && seedStore.houses >= 2 && !toldLately('seed-store', 30)) say(46, `开春，公仓借出了种子，${seedStore.houses} 户人家才下得了地。`, seedStore, null, 'seed-store');
  const seedLent = byType('seed-lent').sort((a, b) => b.cells - a.cells || a.id - b.id)[0];
  if (seedLent && !toldLately('seed-lent', 45)) {
    const more = byType('seed-lent').length - 1;
    const others = more >= 2 ? `这样借种的还有 ${more} 户。` : '';
    const line = say(44, toldLately('seed-lent', 2000)
      ? pick(`${name(seedLent.who[0])}这一年种的 ${seedLent.cells} 亩地，种子是向${name(seedLent.who[1])}借的，秋后要多还三成。${others}`, `开春下地，${name(seedLent.who[0])}的种子是从${name(seedLent.who[1])}家借来的，够种 ${seedLent.cells} 亩。${others}`)
      : `${name(seedLent.who[0])}家冬天把种子吃了，开春向${name(seedLent.who[1])}借了够种 ${seedLent.cells} 亩的，说好秋后借十还十三。${others}`, seedLent, null, 'seed-lent');
    if (line) line.m = 3;
  }
  const seedLord = one('seed-lord');
  if (seedLord && seedLord.houses >= 2 && !toldLately('seed-lord', 40)) {
    const line = say(48, toldLately('seed-lord', 400) ? `开春，又有 ${seedLord.houses} 户人家种的是管事放的种子。` : `开春，领主的管事放了种子，${seedLord.houses} 户冬天吃掉了种子的人家靠它下了地。他要的是打下粮来先还他一份半，然后才轮到租子。`, seedLord, null, 'seed-lord');
    if (line) line.m = 3;
  }
  const unsown = one('unsown');
  if (unsown && unsown.cells >= 8 && !toldLately('unsown', unsown.cells >= 30 ? 10 : 30)) {
    const line = say(46, unsown.houses === 1 ? `${name(unsown.who[0])}家冬天吃掉了种子，开春又借不到，${unsown.cells} 亩地这一年没有下种。` : `${unsown.houses} 户人家冬天吃掉了种子，开春又借不到，一共 ${unsown.cells} 亩地这一年没有下种。`, unsown, null, 'unsown');
    if (line) line.m = 3;
  }
  for (const e of byType('land-seized')) {
    const hungry = e.causes.some((id) => world.events[id].type === 'debt' && world.events[id].causes.length) || !!cause(e, 'famine', 'dearth');
    const before = world.events.some((x) => x.type === 'land-seized' && x.from === e.from && x.id < e.id);
    const debt = e.seed ? '还不上那年借的种子' : `还不上${hungry ? '荒年里' : ''}借的粮`;
    if (e.left < 6) say(50, `${name(e.who[0])}${debt}，最后一块地也归了${name(e.who[1])}。`, e, 'seized');
    else say(!before && e.cells >= 15 ? 42 : 20, pick(`${name(e.who[0])}${debt}，${name(e.who[1])}拿走了${ta(e.who[0])} ${e.cells} 亩地抵债。`, `${name(e.who[0])}${debt}，把 ${e.cells} 亩地抵给了${name(e.who[1])}。`), e, 'seized');
  }
  for (const e of byType('land-engrossed')) {
    const by = cause(e, 'land-seized') ? '，多是别人还不上粮抵过来的' : '';
    say(66, e.half ? `到这一年，谷里一半的地都在${name(e.who)}一家名下。` : `到这一年，谷里 ${e.houses} 户人家的地，${name(e.who)}一家独占了${e.share >= 40 ? '四成' : '三成多'}${by}。`, e);
  }
  for (const e of byType('sharecropping')) say(52, `地多的人家种不过来，这一年有 ${e.cells} 亩地是分给别家种的，收成对半分。`, e);
  if (one('good-harvest')) say(26, pick('大丰收，谷仓都装不下。', '多年未见的好收成。', '这一年风调雨顺，家家收得多。'), one('good-harvest'));
  if (one('holdings-small')) say(50, toldLately('holdings-small', 60) ? '村会上又有人提起：地分得太碎，一家人靠它吃不饱。' : '有人在村会上明说：地越分越小，已经养不活一家人了。', one('holdings-small'));

  // People.
  const splits = byType('inheritance').filter((e) => e.split);
  if (splits.length === 1) { const e = splits[0]; const dead = world.events[e.causes[0]]; say(28, `${dead && dead.who !== undefined ? `${name(dead.who)}去世，${ta(dead.who)}` : '一户人家'}的地由 ${e.heirs} 个儿子平分。`, e); }
  else if (splits.length > 1) say(30, `这一年有 ${splits.length} 户分了家产。`, splits[0]);
  for (const e of byType('household-split')) {
    const land = e.land ? `，分得 ${e.land} 亩地` : '，没有分到地';
    say(e.n >= 8 ? 34 : 26, e.son ? `${name(e.who)}成了家，带着 ${e.n} 口人从父亲家里分出去，另立门户${land}。` : pick(`${name(e.head)}家里住不下了，${name(e.who)}带着自己这一支 ${e.n} 口人分出去另过${land}。`, `${name(e.who)}一支 ${e.n} 口人从${name(e.head)}家分了出去${land}。`), e, null, 'household-split');
  }
  for (const e of byType('inheritance')) if (!e.split && e.displaced) say(36, `家业整份传给长子，${e.displaced} 个弟弟只能自己开荒，或者离开。`, e);
  for (const e of byType('emigration')) {
    const noLand = !!cause(e, 'holdings-small', 'rule-made', 'land-seized', 'inheritance');
    const lately = world.events.some((x) => x.type === 'emigration' && !x.whole && x.id < e.id && x.y >= world.year - 8);
    const shunned = cause(e, 'incomers-blamed');
    if (e.whole && shunned) say(54, `${name(e.who)}一家在谷里待不下去，收拾东西走了。他们来了不过 ${world.year - shunned.y + shunned.years} 年。`, e, null, 'household-left');
    else if (e.whole) say(40, pick(`${name(e.who)}一家${noLand ? '没了地，' : ''}离开了山谷。`, `${name(e.who)}${noLand ? '没了地，' : ''}带着全家出了谷，没有再回来。`), e, null, 'household-left');
    else say(e.n >= 5 ? 40 : lately ? 18 : noLand ? 36 : 26, e.town ? pick(`${e.n} 个年轻人去了城里做工。`, `又有 ${e.n} 个年轻人进城找活路。`) : pick(`${e.n} 个年轻人${noLand ? '因为无地可种，' : ''}离开了山谷。`, `${noLand ? '家里的地不够分，' : ''}${e.n} 个年轻人出谷另谋生路。`), e, 'emigration');
  }
  for (const e of byType('immigration')) {
    // Why they came is told where the ledger has it: war outside, a father who once left, ground left empty.
    const n = name(e.who);
    let text = e.why === 'war' ? pick(`山外在打仗。${n}一家逃进谷里，除了背上的东西什么也没有，村里让他们在村边住下了。`, `${n}带着一家人从打仗的地方逃来，身上没有粮，也没有牲口。村里让他们住下了。`)
      : e.why === 'kin' ? `${n}带着一家人回到谷里：他的父亲${name(e.kin)}是 ${e.away} 年前出谷的${e.away <= 35 ? '，村里还有人记得' : '，村里已经没人见过他'}。`
        : e.why === 'land' && e.after === 'plague' ? `疫病过后谷里空出了地，${n}一家从下游搬来接了手。`
          : e.why === 'land' && e.after === 'famine' ? `荒年过后有地没人种，${n}一家从低地上来种了。`
            : e.why === 'land' && e.after === 'ended' ? (e.of >= 0 && person(world, e.of)
              ? (e.ago >= 2 ? `${name(e.of)}那一户绝了以后，地荒了 ${e.ago} 年。${n}一家从下游搬来接了手。` : `${name(e.of)}家没人了，地荒着。${n}一家从下游搬来种了起来。`)
              : `有人家绝了户，地荒着，${n}一家从下游搬来接了手。`)
              : e.foreign ? pick(`外乡人${n}带着一家人来了，村里准他们落户。`, `一户外乡人来到谷里，当家的叫${n}，村里让他们住下了。`, `${n}一家从山外迁来落户。`)
                : e.why === 'road' ? pick(`${n}一家沿着河谷上来，在村边落了脚。`, `${n}一家从下游搬来，村里让他们住下了。`)
                  : pick(`${n}一家从低地上来，种起了无主的地。`, `有地荒着没人种，${n}一家从下游搬来接了手。`);
    // Where they live: an empty house taken the year they came is part of the same telling.
    // It is said when the house is the one whose land they took, a house with a name, an old one, or the first
    // such in a long while; otherwise it goes without saying.
    const home = byType('house-taken').find((t) => t.hh === e.hh);
    if (home) {
      used.add(home.id);
      if (home.of >= 0 && home.of === e.of) text += '那家的空屋，他们也住了进去。';
      else if (stead(home) || home.age >= 80 || !toldLately('house-taken', 40)) {
        text += `他们住进了${name(home.of)}家${home.age >= 80 ? `那座立了 ${home.age} 年的老屋` : '空着的屋子'}${stead(home)}。`;
        memory.kinds['house-taken'] = [...(memory.kinds['house-taken'] || []), world.year];
      }
    }
    if (e.threeField) text += '这家人种地分三圃轮作，而谷里人一向分两圃。';
    say(e.threeField ? 55 : e.why === 'war' || e.why === 'kin' ? 46 : e.foreign ? 40 : 32, text, e, 'immigration');
  }
  // Houses change hands, are pulled down for what is in them, and a few outlast everyone who built them.
  for (const e of byType('house-taken')) {
    if (used.has(e.id)) continue;
    const text = e.came === 'household-split' ? `${name(e.who)}分家出来没有另盖，搬进了${name(e.of)}家空了 ${e.empty} 年的屋子${stead(e)}。`
      : cause(e, 'house-lost') ? `${name(e.who)}家的房子叫水冲走了，一家人搬进了${name(e.of)}家留下的空屋${stead(e)}。`
        : `${name(e.who)}一家搬进了${name(e.of)}家空了 ${e.empty} 年的屋子${stead(e)}。`;
    if (!stead(e) && e.age < 80 && toldLately('house-taken', 40)) continue;
    say(stead(e) || e.age >= 80 ? 36 : 30, e.age >= 80 ? `${text}那屋子立了 ${e.age} 年了。` : text, e, null, 'house-taken');
  }
  for (const e of byType('ruin')) {
    const what = e.stone ? '石头' : '梁木';
    // A named house pulled down is worth a line once in thirty years; a nameless one once in fifty.
    if (toldLately('ruin', stead(e) ? 30 : 50)) continue;
    const left = toldLately('ruin', 50) ? (stead(e) ? '名字还在，屋子没有了。' : '') : '那片宅基上如今只剩地基。';
    say(stead(e) ? 38 : 28, `${name(e.who)}盖新屋，拆了${name(e.of)}家空了 ${e.empty} 年的旧屋的${what}${stead(e)}。${left}`, e, null, 'ruin');
  }
  // What the oldest house has stood through, counted from the ledger.
  const seen = (e) => {
    const since = world.events.filter((x) => x.y > world.year - e.years);
    const floods = since.filter((x) => x.type === 'house-lost' && x.how === 'flood').length, fires = since.filter((x) => x.type === 'village-fire').length;
    return floods >= 2 ? `它立着的这些年里，大水冲走过别家的房子 ${floods} 回${fires ? `，村里烧过 ${fires} 回` : ''}。` : '';
  };
  for (const e of byType('old-house')) {
    // Told differently as it gets older: what is still original, then how often it has been mended, then that
    // nobody knows who built it.
    const since = e.since < e.years - 5 ? `${name(e.who)}家住进去是 ${e.since} 年前的事，屋子是别人盖的。` : '';
    const text = e.years === 100 ? `${name(e.who)}家住的屋子立了 100 年了，${e.stone ? '石墙还是当年的' : '梁换过几回，墙还是那几堵'}。谷里再没有比它更老的屋子${stead(e)}。${since}`
      : e.years === 200 ? `谷里最老的屋子立了 200 年了${stead(e)}，${e.stone ? '屋顶翻过不知多少回，墙没有动过' : '屋顶翻过不知多少回，柱脚也换过'}。如今住着${name(e.who)}一家${e.since < e.years - 5 ? `，他们住进去是 ${e.since} 年前的事` : ''}。`
        : `谷里最老的屋子已经立了 ${e.years} 年${stead(e)}。${(e.years / 100) % 2 || !seen(e) ? '没有人说得清最初是谁盖的。' : seen(e)}${e.since < e.years - 5 ? `${name(e.who)}家住进去是 ${e.since} 年前的事。` : `一直是${name(e.who)}这一家住着。`}`;
    say(e.years >= 200 ? 54 : 46, text, e, null, 'old-house');
  }
  for (const e of byType('old-house-lost')) {
    const how = e.how === 'flood' ? '这一年叫大水冲走了' : e.how === 'fire' ? '这一年烧没了' : e.how === 'slide' ? '这一年埋在了塌下来的山坡底下' : '这一年随着河岸落进了水里';
    say(58, `谷里最老的那座屋子立了 ${e.years} 年，${how}。最后住在里面的是${name(e.of)}家。`, e, null, 'old-house-lost');
  }
  for (const e of byType('incomers-blamed')) {
    // Told after the sickness itself, which the ledger puts later in the year.
    const line = say(62, `村里有人说，这场病是跟着新来的${name(e.who)}一家进谷的。没有人上门说什么，也没有人再同他们搭话。`, e);
    if (line) line.m = 12;
  }
  for (const e of byType('married-in')) {
    // Told for a family whose coming was itself a story (they ran from a war), and otherwise once in a long while.
    const origin = world.households[e.hh].origin >= 0 ? world.events[world.households[e.hh].origin] : null;
    const fled = origin && origin.why === 'war';
    if ((!fled && toldLately('married-in', 60)) || e.who < 0 || e.with < 0) continue;
    const who = fled ? `当年逃难来的${name(e.who)}家，` : `${name(e.who)}家来了 ${e.years} 年，`;
    const text = e.widow ? (e.bride ? `${fled ? '当年逃难来的' : `来了 ${e.years} 年的`}${name(e.who)}死后，他的遗孀这一年改嫁给了${name(e.groom)}` : `${who}这一年${e.groom === e.who ? '他' : name(e.groom)}娶了${name(e.with)}的遗孀`)
      : e.bride ? `${who}这一年把女儿嫁进了${name(e.with)}家` : `${who}这一年娶了${name(e.with)}家的女儿`;
    say(44, `${text}，头一回同谷里的老户结了亲。${fled ? `他们进谷已经 ${e.years} 年。` : '从此没有人再叫他们外来的。'}`, e, null, 'married-in');
  }
  for (const e of byType('household-ended')) {
    const h = world.households[e.hh]; const last = person(world, h.head);
    if (last) say(placeFor(e) ? 34 : 20, `${pick(`${name(last.id)}这一户绝了`, `${name(last.id)}死后，这一家再没有人了`)}${called(e, '；旧宅基如今叫')}。`, e, 'ended');
  }
  for (const e of byType('orphans')) { const to = world.households[e.to]; say(22, `留下的孩子由${name(to.head)}收养。`, e); }
  // The seat. A man leaves it by dying, by standing aside, or by no longer being listened to; the next takes it as
  // his father's son, as the biggest holder, after a contest, or over the head of a man the village would not have.
  const DEED = { 'bridge-built': '修过桥', 'bank-built': '筑了堤', 'bank-mended': '补过堤', 'granary-built': '立了公仓', 'shrine-built': '建了祠', 'bell-hung': '挂了钟',
    'market-granted': '讨来了集市', 'school-built': '办了学堂', 'rule-made': '立过规矩', 'granary-sold': '卖过公仓的粮' };
  for (const e of byType('headman-removed')) {
    const who = name(e.who);
    say(66, e.why === 'granary' ? `公仓的粮是${who}卖掉的。${e.dead ? '这一年饿死了人' : '这一年粮不够吃'}，村里不再认他做头人。`
      : e.why === 'breach' ? `堤是在${who}手里荒掉的。溃了口，村里不再认他做头人。`
        : `${who}家的地一年比一年少，村里渐渐不听他的了。`, e);
  }
  for (const e of byType('headman')) {
    const old = name(e.after), same = old === name(e.who);
    // Two men can carry the same name; only kin are called kin.
    const next = same ? (e.son ? '与他同名的儿子' : e.kin ? '他家与他同名的后人' : `另一个${name(e.who)}`) : name(e.who);
    const son = same ? '' : e.son ? '他的儿子' : e.kin ? '他家的' : '';
    // What he did, and the one thing that is held against him, which is never left off the end.
    const fair = (e.did || []).filter((t) => DEED[t] && t !== 'granary-sold').slice(0, 3).map((t) => DEED[t]).join('、');
    const deeds = (e.did || []).includes('granary-sold') ? (fair ? `${fair}，也${DEED['granary-sold']}` : DEED['granary-sold']) : fair;
    const record = e.term >= 12 && deeds ? `${old}做了 ${e.term} 年头人，${deeds}。` : '';
    const line = e.line >= 3 ? `这一家已经接连出了 ${e.line} 个头人。` : '';
    const odds = e.foes >= 2 ? '同好几家有过节' : e.foe >= 0 ? `同${name(e.foe)}家结着怨` : '同人结着怨';
    let text;
    if (e.end === 'removed') {
      text = e.by === 'contest' ? `${next}和${name(e.rival)}两家都想接，争到开春，定了${next}。` : `村里改推了${next}。`;
    } else if (e.end === 'aside') {
      const lead = `${old}已经 ${e.age} 岁，${record ? `做了 ${e.term} 年头人，${deeds}。这一年他` : ''}把头人让了出来`;
      text = e.by === 'heir' || e.son ? `${lead}，${son || ''}${next}接了手。${line}`
        : e.by === 'contest' ? `${lead}。${next}和${name(e.rival)}两家都想接，争到开春，定了${next}。`
          : e.by === 'passed' ? `${lead}。论地是${name(e.over)}家最多，可他${odds}，村里推了${next}。`
            : `${lead}，村里推了${next}。`;
    } else if (e.by === 'heir') {
      text = `${record}他死后，村里仍推${son}${next}做头人。${line}`;
    } else if (e.by === 'contest') {
      text = `${record}${record ? '他死后，' : `${old}死后，`}${next}和${name(e.rival)}两家都想做头人，争到开春，定了${next}。`;
    } else if (e.by === 'passed') {
      text = `${record}${record ? '他死后，' : `${old}死后，`}论地是${name(e.over)}家最多，可他${odds}，村里推了${next}做头人。`;
    } else if (e.end === undefined) {
      text = pick(`${old}之后，${next}当了头人。`, `${next}接替${old}，做了头人。`);
    } else if (e.kin) {
      text = record ? `${record}他死后，头人还是他家的：${son}${next}接了手。${line}` : pick(`${old}死后，${son}${next}接着做头人。${line}`, `头人${old}去世，${son}${next}接了手。${line}`);
    } else {
      text = record ? `${record}他死后，${pick(`头人轮到了地最多的${next}`, `${next}当了头人`)}。` : pick(`${old}之后，${next}当了头人。`, `${next}接替${old}，做了头人。`);
    }
    say(e.by === 'contest' || e.by === 'passed' || e.end === 'removed' || record ? 52 : 40, text, e);
  }
  for (const e of byType('headman-remembered')) say(46, `谷里人往后说起从前的头人，头一个说的就是${name(e.who)}。`, e);
  for (const e of byType('people-count')) say(58, `谷里的人口头一回过了 ${e.n}，共 ${e.households} 户。`, e);
  const lastSettler = one('last-settler');
  if (lastSettler) say(72, lastSettler.who >= 0 ? `${name(lastSettler.who)}去世，活了 ${lastSettler.age} 岁。当年溯谷而上的那些人，到此一个也不在了。` : '当年溯谷而上的那些人，到这一年一个也不在了。', lastSettler);
  // A quarrel that ended in stones the same year is told once, with the stones.
  // One taken to the steward is told with his judgment.
  const settled = new Set([...byType('mere-stones'), ...byType('court')].map((e) => e.causes[0]));
  for (const e of byType('dispute')) {
    if (!e.sour || settled.has(e.id)) continue;
    const what = e.kind === 'boundary' ? '地界' : e.kind === 'new-land' ? '河水新淤出来的地' : '跑散的羊';
    if (e.creep) say(36, toldLately('creep', 40) ? `${name(e.who[0])}和${name(e.who[1])}也为犁过了界的事吵了一场。` : `${name(e.who[0])}说${name(e.who[1])}的犁年年多耕出一垄，两家在地头吵了起来。`, e, 'dispute', 'creep');
    else say(e.kind === 'strays' ? 27 : 36, `${name(e.who[0])}和${name(e.who[1])}为${what}争执，不欢而散。`, e, 'dispute');
  }
  for (const e of byType('mere-stones')) {
    if (e.court) continue;
    const witness = e.by >= 0 ? `头人${name(e.by)}带着两家` : '两家请了村里的老人作见证，';
    if (toldLately('mere-stones', 40)) say(30, `${name(e.who[0])}和${name(e.who[1])}两家的地边也埋了界石。`, e, null, 'mere-stones');
    else {
      const row = world.events[e.causes[0]];
      const lead = row && row.creep ? `${name(row.who[0])}说${name(row.who[1])}的犁年年多耕出一垄，两家${e.again ? '不是头一回为这个吵' : '吵翻了'}。`
        : `${name(e.who[0])}和${name(e.who[1])}两家为地界${e.again ? '吵了不止一回' : '吵翻了'}。`;
      say(48, `${lead}${witness}沿地边走了一遍，埋下 ${e.n} 块界石。从此两家的地，以石头为准。`, e, null, 'mere-stones');
    }
  }
  const stoneCases = new Map(byType('court').filter((c) => c.matter === 'stone').map((c) => [c.causes[0], c]));
  for (const e of byType('mere-moved')) {
    if (stoneCases.has(e.id)) continue;
    say(54, `有人夜里把界石往${name(e.who[1])}的地里挪了 ${e.steps} 步。人人都知道是${name(e.who[0])}干的，石头挪了回去，话却收不回去了。`, e);
  }
  for (const e of byType('feud')) say(62, `从这一年起，${name(e.who[0])}和${name(e.who[1])}两家不再说话。`, e);
  for (const e of byType('court')) {
    const heard = toldLately('court', 400) || toldLately('court-lean', 400);
    const first = heard ? '' : '谷里的事，头一回由外人来断。';
    // Said once people have seen more than one judgment, and not of a case where the facts were plain.
    const lean = e.bigger && !e.plain && heard && !toldLately('court-lean', 60) ? '村里人说，管事向来偏着地多的人家。' : '';
    const rule = e.against ? '村里有规矩，谷里的事不出谷。' : '';
    const kind = lean ? 'court-lean' : 'court';
    if (e.matter === 'stone') {
      const moved = world.events[e.causes[0]];
      say(58, `有人夜里把界石往${name(e.who[0])}的地里挪了 ${moved.steps} 步。人人都知道是${name(e.who[1])}干的。${rule}${name(e.who[0])}${rule ? '还是' : '没有上门去吵，'}告到了领主的管事那里；管事的人把石头埋回原处，牵走了${name(e.who[1])}两只羊。${first}`, e, null, kind);
    } else if (e.matter === 'line') {
      const won = e.plaintiff === e.who[0], p = name(e.plaintiff), other = name(won ? e.who[1] : e.who[0]);
      const row = world.events[e.causes[0]];
      const what = row.creep ? `说${other}的犁年年多耕出一垄` : row.kind === 'new-land' ? `和${other}争河水新淤出来的那块地` : `和${other}分家以后为地界吵翻了`;
      // Where two are named as quarrelling, say again which of them went.
      const why = e.strange ? `${p}${what}。他家是外来的，信不过村里人断事，` : e.over === 'party' ? `${p}${what}。${other}就是头人，这件事在村里没处说理，${p}` : e.over === 'grim' ? `${p}${what}。头人一开口就偏着${other}，${p}不服，` : `${p}${what}，${row.creep ? '' : p}`;
      const went = `${rule ? '还是' : ''}${row.creep || e.strange || e.over ? '' : '把这件事'}告到了领主的管事面前。`;
      const verdict = won ? `管事派人来量了地，判${other}理亏` : `管事派人来量了地，判的却是${p}自己理亏`;
      const fine = e.paid ? '，罚了两只羊的钱' : '；罚钱没有交，管事的人牵走了两只羊';
      const stones = row.kind === 'boundary' && byType('mere-stones').some((m) => m.court && m.causes[0] === e.id) ? '，又沿地边埋了界石' : '';
      say(58, `${rule}${why}${went}${verdict}${fine}${stones}。${first}${lean}`, e, null, kind);
    } else if (e.paid) say(58, `${name(e.who[0])}和${name(e.who[1])}两家 ${e.years} 年不说话，这一年闹到了领主的管事面前。管事判${name(e.who[1])}理亏，罚了两只羊的钱。钱交了，这件事也就算了结了。${first}`, e, null, 'court');
    else say(58, `${name(e.who[0])}和${name(e.who[1])}两家 ${e.years} 年不说话，这一年闹到了领主的管事面前。管事判${name(e.who[1])}理亏，罚钱他没有交，管事的人牵走了他两只羊。两家的怨更深了。${first}${lean}`, e, null, kind);
  }
  for (const e of byType('reconciliation')) {
    const feud = world.events[e.causes[0]];
    const years = feud ? world.year - feud.y : 0;
    if (e.how === 'court') continue;
    if (e.how === 'flood') say(60, `${name(e.who[0])}和${name(e.who[1])}两家 ${years} 年不说话，洪水过后却互相帮着从泥里挖墙。`, e);
    else say(38, `${name(e.who[0])}和${name(e.who[1])}两家的旧怨，不再提了。`, e);
  }

  // Works.
  for (const e of byType('mill-built')) {
    if (e.leat) say(66, `八十年里磨坊毁了 ${e.gone} 回。新的一座没有再贴着河岸，盖在了高处，从上游挖了一条 ${zhang(e.leat)} 丈长的渠引水，由${name(e.who)}看管。`, e);
    else if (e.old) say(46, `磨坊在老渠的尽头重新盖了起来，由${name(e.who)}看管。`, e, null, 'mill-rebuilt');
    else if (!e.again) say(56, `河边建起了磨坊，由${name(e.who)}看管，${ta(e.who)}也因此得名。`, e);
    else say(46, pick(`磨坊在新河道边重建，由${name(e.who)}看管。`, `村里又把磨坊建了起来，这回交给${name(e.who)}看管。`), e, null, 'mill-rebuilt');
  }
  for (const e of byType('bridge-built')) {
    const first = cause(e, 'drowned'), cut = cause(e, 'trade-cut');
    const drowned = first && !world.events.some((x) => x.type === 'bridge-built' && x.id > first.id && x.id < e.id) ? first : null;
    if (e.high && !e.piers && e.known) say(58, `新渡口的桥照着老桥的样子，在河里垒了石墩，桥面架得高高的${called(e, '。人们叫它')}。`, e);
    else if (e.high && !e.piers) say(72, `七十年里，大水冲走了 ${e.lost} 座桥。这一回村里在河里垒了石墩，把桥面架到了老人记得的最高水位之上${called(e, '。人们叫它')}。`, e);
    else if (e.high) {
      if (!toldLately('bridge-on-piers', 90)) say(54, '桥面没了，石墩还在。村里在老墩子上重新架了桥，比头一回省了一多半的工。', e, null, 'bridge-on-piers');
      else say(32, pick('老墩子上又铺了新桥面。', '桥又在老墩子上架了起来。', '村里给石墩换了新桥面。'), e, null, 'bridge-on-piers');
    }
    else say(64, `村里在渡口${e.again ? '重新' : ''}架了桥${e.stone ? '，这回用的是石场采的石头' : ''}${drowned ? `，因为${name(drowned.who)}淹死在那里` : cut ? '，因为那一年车马过不了河' : ''}${called(e, '。人们叫它')}。`, e);
  }
  if (one('shrine-built')) say(50, `小丘上建了一座祠${called(one('shrine-built'), '，那里叫')}。`, one('shrine-built'));
  if (one('bell-hung')) say(44, '村里买了一口钟，挂在祠里。', one('bell-hung'));
  const below = one('built-below-stone');
  if (below) {
    const before = world.events.some((x) => x.type === 'built-below-stone' && x.id < below.id && x.y > world.year - 60);
    say(before ? 40 : 58, before ? `${name(below.who)}也把房子盖到了洪水石以下。` : `${name(below.who)}把房子盖在了洪水石以下，${ta(below.who)}是头一个。`, below);
  }

  // Culture.
  for (const e of byType('custom-founded')) {
    const text = {
      'flood-stone': `人们在水停住的地方立了一块石头${called(e, '，叫它')}，约定石头以下不许盖房。`,
      'first-loaf': '饥荒过后有了规矩：每年新粮做的头一个饼，要送到邻居门口。',
      'cold-hearth': '大火之后立了规矩：天黑前各家都要封灶。',
      procession: '疫病过后有了习俗：每年那一天，全村人走到祠里去。',
      'wolf-hunt': '那个冬天之后，头场雪时各家出一人，一起赶狼。',
      'bank-day': e.again ? '开春上堤的规矩又立了起来：各家出一人，添土补缺。' : '从此有了规矩：每年开春，各家出一人上堤，添土补缺。',
      'hunger-stone': `这年夏天河水落得露出了河床。有人在水边一块大石上凿下了这一年${called(e, '，后来人们叫它')}：水再落到这道刻痕，就又是一个荒年。`,
      'own-law': `${e.since} 年里闹到管事面前的 ${e.cases} 桩事，判的都是地多的人家有理。村里议定：往后谷里的争执，由头人和各家的老人来断，不出谷。`,
    }[e.kind];
    say(66, text, e);
  }
  // The stone in the river bed shows again.
  for (const e of byType('stone-seen')) {
    const cut = byType('stone-marked').find((m) => m.custom === e.custom);
    if (cut) used.add(cut.id);
    // Shown again within a few years and nothing came of it: not worth a line.
    if (!cut && e.known && e.last < 15) continue;
    const years = e.marks.length <= 3 ? `石上刻的第 ${e.marks.join('、')} 年` : `石上的 ${e.marks.length} 道年份`;
    const lead = !e.known ? '河水落下去，露出一块刻着年份的石头。没有人说得清那是谁刻的，为了什么。'
      : toldLately('stone-seen', 60) ? `河里那块石头又露出来了，上一回是 ${e.last} 年前。` : `河水又落到了那块石头的刻痕底下，${years}露了出来。${e.last >= 25 ? '在世的人里见过它的不多。' : ''}`;
    let after = '';
    if (cut && !e.known) {
      // The hunger that follows brings the meaning back; the line about remembering is this one.
      const again = byType('custom-renewed').find((r) => r.custom === e.custom);
      if (again) used.add(again.id);
      after = '这一年饿了人。有老人想起上一辈说过，石头上的年份都是荒年，于是又添了一道。';
    } else if (cut) after = `这一年果然饿了人，石上又添了一道${cut.lowest ? '，比旧的都低' : ''}。`;
    else if (e.known) after = e.strain > 0 ? '各家没等粮价涨起来就先备了粮，这个冬天没有人断粮。' : '这一年的收成却还过得去。';
    const line = say(56, lead + after, e, null, 'stone-seen');
    if (line && cut) line.m = 7;
  }
  for (const e of byType('cause-forgotten')) {
    const what = { 'flood-stone': '那块石头为什么立在那里', 'first-loaf': '头一个饼为什么要送人', 'cold-hearth': '为什么天黑前要封灶',
      procession: '那一天为什么全村要走去祠里', 'wolf-hunt': '为什么头场雪要赶狼', 'hunger-stone': '河里那块石头上的年份是什么意思', 'own-law': '谷里的争执为什么不去找管事' }[e.kind];
    // Nobody forgets what a bank is for; what goes is the belief that it needs them.
    if (e.kind === 'bank-day') say(48, e.again ? '又是多年太平。开春上堤添土，去的人又少了。' : '堤多年没出过事。开春上堤添土，去的人一年比一年少。', e);
    else say(48, e.again ? `又过了一两代人，${what}，再一次没人说得清了。` : `到这时，在世的人已经说不出${what}，只知道向来如此。`, e);
  }
  for (const e of byType('custom-renewed')) {
    const what = { 'flood-stone': '那块石头是为什么立的', 'first-loaf': '头一个饼为什么要送邻家', 'cold-hearth': '天黑前为什么要封灶',
      procession: '每年为什么要走去祠里', 'wolf-hunt': '头场雪为什么要赶狼', 'hunger-stone': '河里那块石头上的年份是什么意思', 'own-law': '谷里的争执为什么不去找管事' }[e.kind];
    if (used.has(e.id)) continue;
    if (e.kind === 'bank-day') say(34, '经过这一回，开春上堤添土，各家又都到齐了。', e);
    else say(54, `经过这一回，人们又想起了${what}。`, e);
  }
  for (const e of byType('custom-lapsed')) {
    if (e.kind === 'hunger-stone') say(50, e.how === 'river' ? `河道挪开了，那块刻着 ${e.marks} 道年份的石头埋进了河滩的卵石里，再没有人见过它。` : '河里那块刻着年份的石头，已经没有人去看了。', e);
    else if (e.kind === 'own-law') say(52, '谷里的事不出谷的规矩，已经没有人提了。再有争执，各家自己掂量去不去找管事。', e);
    else say(52, e.kind === 'flood-stone' ? '洪水石的规矩没人再守了。' : e.kind === 'bank-day' ? '开春再没有人上堤添土了。' : `${CUSTOM_TEXT[e.kind]}不再有人做了。`, e);
  }
  // The dry summer at the mill and at the well.
  for (const e of byType('mill-idle')) {
    // The first time a wheel stands still is news; after that, once in a long lifetime.
    const first = !world.events.some((x) => x.type === 'mill-idle' && x.y < world.year);
    if (!first && toldLately('mill-idle', 100)) continue;
    say(34, first ? `河水小得推不动水轮，磨坊停了 ${e.weeks} 个星期，各家又搬出了手磨。`
      : pick(`夏天河水太小，水轮停了 ${e.weeks} 个星期。`, '又是水小的一年，磨坊一直歇到秋雨下来。'), e, null, 'mill-idle');
  }
  const wellDry = one('well-dry');
  for (const e of byType('bad-water')) {
    if (e.failed && wellDry) used.add(wellDry.id);
    const text = e.failed ? `这个夏天井也见了底，人们只好去喝河里不流的水，${e.n} 个老人孩子没有熬过去。`
      : e.well ? `离井远的几户还是喝河里不流的水，这个夏天死了 ${e.n} 个老人孩子。`
        : `河里只剩下几洼不流的水，人和牲口都喝它。这个夏天 ${e.n} 个老人孩子泻肚死了。`;
    say(toldLately('bad-water', 40) && !e.failed ? 36 : 52, text, e, null, 'bad-water');
  }
  if (wellDry && !used.has(wellDry.id)) say(38, wellDry.before ? '这个夏天村里的井又见了底。' : `村里的井打成 ${wellDry.age} 年了，这个夏天头一回见了底。`, wellDry);
  for (const e of byType('well-dug')) {
    const why = cause(e, 'bad-water') ? '喝河水死了人以后，' : '接连几个旱年，';
    say(58, e.again ? `村子挪了地方，离老井远了。${name(e.who)}带人在新村里又打了一口井，${e.deep} 丈见水。` : `${why}${name(e.who)}带人在村里打了一口井，挖到 ${e.deep} 丈见了水。`, e);
  }
  for (const e of byType('well-deepened')) { const line = say(42, `秋天趁水位还低，${name(e.who)}带人把井又往下挖了一丈，如今 ${e.deep} 丈深。`, e); if (line) line.m = 12; }
  for (const e of byType('tale-grew')) {
    if (e.kind === 'flood') say(40, `如今人们说，第 ${e.of} 年那场洪水有 ${chi(e.said)} 尺深。其实是 ${chi(e.truth)} 尺。`, e);
    if (e.kind === 'headman') {
      const told = world.events[world.tales[e.tale].event];
      say(42, `如今人们说，老头人${name(told.who)}当了 ${e.said} 年的家。其实是 ${e.truth} 年。`, e);
    }
  }
  for (const e of byType('rule-made')) {
    const text = {
      impartible: '村里议定：从今以后，家业整份传给长子。',
      stint: '每户能往公地上放多少羊，定了数。',
      'wood-ban': `村子上方的林子封了：不许砍伐，不许开荒${called(e, '。那片林子叫')}。`,
      alluvion: '村里议定：河水淤出来的新地，归近岸的人家。',
    }[e.rule];
    say(70, text, e);
  }
  for (const e of byType('rule-dropped')) {
    const text = {
      impartible: '走的人太多，地荒着没人种，家业又改回诸子平分。',
      stint: '放羊的定数没人再提，谁也不记得当初为什么要定。',
      'wood-ban': '荒年里，村子上方那片林子的禁令解了。',
    }[e.rule];
    say(68, text, e);
  }
  if (one('surnames')) say(72, '领主的书记官来了，给每户登记了一个姓。从此姓氏父子相传。', one('surnames'));
  // What came in from outside, and how.
  const arrival = (e) => {
    // What a child sent into service brings home is told under that child's name, not the head of the house's.
    const served = cause(e, 'service-return');
    const n = served ? `当年被送出谷帮工的${name(served.who)}` : name(e.who), way = e.way;
    const did = way === 'strangers' ? `新来的${n}一家照老家的做法，` : way === 'returner' ? `${n}从山外回来，照外面的做法，` : way === 'decree' ? `${n}不知从哪里学来，` : `${n}听货郎说了山外的做法，`;
    const got = way === 'strangers' ? `新来的${n}一家带来了` : way === 'returner' ? `${n}从山外回来，带回了` : way === 'decree' ? `${n}不知从哪里弄来了` : null;
    const text = {
      ironShare: got ? `${got}铁打的犁头。同样的人手，一季能多翻一成的地。` : `一个货郎背着铁打的犁头进了谷，${n}拿钱换了一副。同样的人手，一季能多翻一成的地。`,
      chimney: `${did}在屋里砌了烟囱。烟顺着烟道出去，不再从屋顶的茅草里往外钻。`,
      legumes: `${did}在歇着的地里种上了豆子，说这样地歇得快。`,
      drains: `${did}在湿地底下埋了排水的暗沟，原先下不去犁的地能种了。`,
      spinning: got ? `${got}一架纺车。同样的羊毛，纺成线能多卖一半的钱。` : `货郎带来一架纺车，${n}买下了。同样的羊毛，纺成线能多卖一半的钱。`,
      potato: got ? `${got}一种块根，叫马铃薯，种在了坡地上。别家都不肯吃。` : `${n}从货郎手里换了一袋山外的块根，叫马铃薯，种在了坡地上。别家都不肯吃。`,
      inoculation: way === 'pedlar' ? `一个走方的郎中进了谷，${n}让他给家里的孩子种了痘，说是能防疫病。别家都说这是胡闹。` : `${did}给家里的孩子种了痘，说是能防疫病。别家都说这是胡闹。`,
      stove: got ? `${got}一只铁炉子，烧的柴比敞着的火塘少三成。` : `${n}从货郎那里买了一只铁炉子，烧的柴比敞着的火塘少三成。`,
    }[e.tech];
    return e.late >= 25 ? `${text}山外用它已经 ${e.late} 年了。` : text;
  };
  const brought = byType('technique-adopted').filter((e) => e.first && e.way);
  for (const e of brought) {
    // One household bringing several things at once is told once.
    const same = brought.filter((x) => x.who === e.who && x.way === e.way);
    if (same.length === 1) say(64, arrival(e), e);
    else if (same[0] === e) {
      const lead = e.way === 'strangers' ? `新来的${name(e.who)}一家带来了` : `${name(e.who)}从山外回来，带回了`;
      say(66, `${lead}${same.length === 2 ? '两' : same.length}样山外的东西：${same.map((x) => TECH_NAME[x.tech]).join('、')}。`, e);
    }
  }
  for (const e of byType('technique-adopted')) {
    if (e.first && e.way) continue;
    if (e.first && e.tech === 'terraces') { say(56, `山崩埋了地，${name(e.who)}在坡上垒起一道道石埂，把坡地改成了梯田。`, e); continue; }
    if (e.first) say(50, e.tech === 'hedges' ? `${name(e.who)}受够了为羊吵架，在自家地边栽了一圈树篱。` : `大火之后，${name(e.who)}用石头重盖了房子。`, e);
    else say(46, `别的人家也学着${name(e.from)}${TECH_TEXT[e.tech]}。`, e);
  }
  const single = byType('technique-lost').filter((e) => e.spread === false);
  if (single.length) say(44, `谷里只有一户${single.map((e) => TECH_TEXT[e.tech]).join('、')}，这户人家没了，做法也跟着断了，前后 ${Math.max(...single.map((e) => e.kept))} 年。`, single[0]);
  for (const e of byType('technique-lost')) if (e.spread !== false) say(56, `${TECH_TEXT[e.tech]}的做法在谷里失传了。`, e);
  for (const e of byType('technique-trusted')) say(62, e.tech === 'potato' ? `荒年里，种马铃薯的人家没怎么挨饿。别家看在眼里，开始上门讨种。` : `疫病过后，谷里人看到种过痘的人家病得轻，不再说这是胡闹。`, e);
  for (const e of byType('technique-common')) say(46, `到这一年，谷里 ${e.of} 户里已有 ${e.holders} 户${TECH_HAS[e.tech]}，离头一户过去了 ${e.years} 年。`, e, null, 'technique-common');
  for (const e of byType('outside-way')) say(76, {
    writing: '从这一年起，谷里的事有人一笔一笔记在簿子上。写下来的事，不会越传越大，也不会忘。',
    moneyRent: '领主改了规矩：租子不再收粮，改收钱。粮价低的年头，要卖更多的粮才交得上。',
    enclosure: world.make.high >= 0.6 ? '领主把村边的公地圈走了一块，立了界桩。能放羊的草场少了三成多。高处的荒沼他看不上，还归大家。' : '领主把公地圈走了一块，立了界桩。能放羊的草场少了三成多。',
    cheapCloth: '山外有了机器织的布，又便宜又匀。纺车纺出的线卖不上价了。',
    townWork: '山外的城里开始招工。年轻人出谷，不再只是因为没地可种。',
    rail: '铁路修到了离谷口一天路程的地方。粮食运进运出都快了，山外的粮价传到谷里，起落也小了。',
  }[e.way], e);
  // The steps are told as what changes, a twentieth of the crop at a time; the whole of what is owed moves with the
  // king's taxes too, so it is given beside it and not as the thing that was raised.
  for (const e of byType('rent-raised')) {
    if (e.step <= 0) say(60, `年景缓过来了，领主把先前免掉的租子收回去一部分。眼下每收一百担粮，一共交 ${e.share} 担。`, e);
    else if (!toldLately('rent-steward', 200)) say(74, `领主的管事进谷看了几年收成，说这里的地担得起更重的租。从这一年起每一百担多交五担，连同别的捐税一共交 ${e.share} 担。`, e, null, 'rent-steward');
    else say(70, pick(`租子又加了五担。眼下每收一百担粮，一共要交出 ${e.share} 担。`, `管事又来了一趟，每一百担再多交五担，一共 ${e.share} 担。地里多打的粮，一多半没留在谷里。`), e);
  }
  for (const e of byType('rent-eased')) say(66, e.step < 0 && !e.empty
    ? `饿了人，头人去求领主。领主免了五担租子，这几年每一百担一共交 ${e.share} 担。`
    : e.empty ? `谷里空着的地没人肯接。领主把租子减了五担，每一百担一共交 ${e.share} 担。`
      : `交完租，一半人家撑不到开春。管事看实在收不上来，把租子减了五担，每一百担一共交 ${e.share} 担。`, e);
  for (const e of byType('technique-refused')) say(70, e.tech === 'potato' ? `马铃薯烂在了地里，种它的 ${e.houses} 户人家把它全刨了。往后很多年，谷里没人再提这东西。` : `种过痘的孩子还是死了。那 ${e.houses} 户人家不再信它，别家更不肯碰。`, e);
  for (const e of byType('war')) say(70, toldLately('war', 400) ? '山外又打起了仗。征兵的人来得勤了，租税也加了。' : '山外打起了仗。谷里没人知道为了什么，只知道征兵的人来得勤了，租税也加了。', e, null, 'war');
  for (const e of byType('peace')) say(44, `山外的仗打完了，前后 ${e.years} 年。`, e);
  for (const e of byType('smithy-built')) say(66, e.again ? `铁匠炉又生起了火，这回掌锤的是${name(e.who)}。` : `${name(e.who)}在村里支起了铁匠炉。犁头坏了，不用再等货郎。`, e);
  for (const e of byType('weavers')) say(62, `${name(e.who)}家里添了一架织机，收别家纺的线织成布，卖到山外。从此谷里有人靠织布过活。`, e);
  for (const e of byType('trade-ended')) say(60, {
    weaver: `山外的机器布进了谷，${e.n > 1 ? `${e.n} 户织户` : '织户'}没了生意。`,
    smith: `用铁犁头的人家太少，铁匠炉冷了，前后 ${e.years} 年。`,
    collier: e.wood ? `近处的林子砍得差不多了，炭窑熄了火，前后烧了 ${e.years} 年。` : `铁匠炉不用炭了，炭窑也跟着熄了，前后 ${e.years} 年。`,
    fisher: e.drained ? `水泽一块块排干成了田，鱼梁下没有鱼了，前后打了 ${e.years} 年鱼。` : `没人接手，鱼梁荒了，前后 ${e.years} 年。`,
    mason: `人少了，没有人家再盖石头房，石场停了，前后 ${e.years} 年。`,
    hayward: e.idle >= 25 ? `${e.hedged ? '家家地边都栽了树篱，' : ''}畜栏已经 ${e.idle} 年没关过牲口，墙塌了也没人修，看栏的差事也就没了。` : `没人接看栏的差事，畜栏荒了，前后 ${e.years} 年。`,
    innkeeper: e.bridge ? `桥断了多年没修，过路的人改走别处，客店关了门，前后开了 ${e.years} 年。` : e.market ? `集散了，客店也关了门，前后 ${e.years} 年。` : `客店没人接手，关了门，前后 ${e.years} 年。`,
  }[e.craft], e);
  for (const e of byType('pound-built')) {
    say(58, `这十年里为跑散的羊吵了 ${e.n} 回。头人${name(e.who)}叫各家出工，在村边垒了一圈矮石墙做畜栏：谁家的牲口进了别人的地，就关进去，交了钱再领回。看栏的差事归了${name(e.hayward)}。`, e);
  }
  for (const e of byType('impounded')) {
    if (toldLately('impounded', 30)) say(16, `${name(e.who)}的羊又进了畜栏。`, e);
    else say(34, `${name(e.who)}家的羊又被关进了畜栏，十年里第 ${e.times} 回。他认定看栏的${name(e.hayward)}专盯着他一家，两家结了怨。`, e, null, 'impounded');
  }
  for (const e of byType('shieling-built')) say(68, `村边的草不够吃了。${name(e.who)}领头，夏天把全村的羊赶上高处的荒沼，在那里搭了棚子住人${called(e, '；那地方叫')}。从此夏天山上有人，村边的草地留着打草过冬。`, e);
  for (const e of byType('shieling-left')) say(60, e.fenced ? `高处的草场也被圈了进去，夏天不再有人赶羊上山。山上的棚子用了 ${e.years} 年，塌了。` : `羊少了，夏天不再有人上山，山上的棚子空了，前后 ${e.years} 年。`, e);
  for (const e of byType('kiln-built')) say(60, e.again ? `林子又长起来了，${name(e.who)}重新在林边起了炭窑。` : `${name(e.who)}在林边挖窑烧炭，卖给铁匠。铁匠不必自己上山砍柴，打一副犁头便宜了。`, e);
  for (const e of byType('weir-built')) say(62, e.again ? `${name(e.who)}在水泽边重新扎了鱼梁。` : `荒年过后，${name(e.who)}在水泽边扎了一道鱼梁。地少的人家，缺粮的年头有了一口鱼吃。`, e);
  for (const e of byType('quarry-opened')) say(64, `盖石头房的人家多了，${name(e.who)}在陡坡上开了一处石场${called(e, '，那里叫')}。`, e);
  for (const e of byType('inn-built')) say(68, e.again ? `桥头的客店又开了，店家是${name(e.who)}。` : `过路的人多了，${name(e.who)}在桥头开了一间客店。住店的人带来钱，也带来山外的消息和病。`, e);
  for (const e of byType('centre-moved')) say(72, cause(e, 'hamlet-founded') ? '住在外头小村的人家，已经比老村里的多了。集、祠堂还在原处，可人们说起“村里”，指的已经是另一个地方。' : '老村的房子毁的毁、搬的搬，人家最密的地方换了一处。', e);
  const marsh = byType('clearing').find((e) => e.drained >= 2);
  if (marsh && !toldLately('marsh-drained', 250)) say(52, `${name(marsh.who)}在水泽里开沟排水，把泽地改成了田。`, marsh, null, 'marsh-drained');
  for (const e of byType('market-granted')) say(74, `领主准了谷里每年秋后开集。${e.houses} 户人家，够得上一个集了。`, e);
  for (const e of byType('market-lapsed')) say(60, `人太少，集开不起来了，前后办了 ${e.years} 年。`, e);
  for (const e of byType('school-built')) say(70, e.again ? `学堂又开了，教书的是${name(e.teacher)}。` : `村里凑钱盖了一间学堂，请${name(e.teacher)}教孩子认字、记账。`, e);
  for (const e of byType('school-closed')) say(58, e.book ? '簿子没了，学堂也跟着散了。' : `学堂关了门，前后 ${e.years} 年。`, e);
  for (const e of byType('granary-built')) say(66, e.again ? '又一场饥荒过后，人们重新修起了公仓。' : '饥荒过后，各家商定每年秋收交一点粮，存进一间公仓，荒年开仓。', e);
  for (const e of byType('granary-opened')) say(32, pick(`开了公仓，${e.houses} 户人家领到了粮。`, `公仓又开了一回，${e.houses} 户人家靠它过了这一年。`), e, null, 'granary-opened');
  for (const e of byType('granary-sold')) say(68, `山外粮价高，头人${name(e.who)}把公仓的粮卖了。`, e);
  for (const e of byType('granary-lapsed')) say(58, e.sold ? '公仓被卖空之后，没有人肯再往里交粮，仓房空了下来。' : `${e.idle} 年没有闹过饥荒，没人再往公仓交粮，仓房空了下来。`, e);
  for (const e of byType('work-lost')) say(56, `河水冲走了${WORK_ZH[e.kind] || e.kind}。`, e);
  for (const e of byType('hamlet-founded')) { const called = placeFor(e); say(64, `离村子远的 ${e.houses} 户人家聚成了一个小村${called ? `，人们叫它${called}` : ''}。`, e); }
  for (const e of byType('hamlet-deserted')) say(54, ` ${spell(e.form)} 的最后一户也走了，那里只剩空屋。`, e);
  for (const e of byType('way-lost')) say(78, `大火烧掉了记事的簿子，${e.kept} 年的记载没了。往后的事又只能靠嘴传。`, e);
  for (const e of byType('blight')) say(72, `马铃薯在地里成片发黑、烂掉，这病是从山外传进来的。${e.houses >= e.of ? `谷里 ${e.of} 户都种它` : `谷里 ${e.of} 户里有 ${e.houses} 户种它`}。`, e);
  for (const e of byType('saying-common')) say(36, `一句话传开了：“${sayingText(world.lore[e.saying])}”`, e);
  for (const e of byType('saying-lost')) say(30, `“${sayingText(world.lore[e.saying])}”这句话没人再说了。`, e);
  for (const e of byType('sound-change')) {
    const x = e.examples[0];
    if (x) say(38, `年轻人如今把“${GLOSS_ZH[x.gloss] || x.gloss}”说成 ${spell(x.after)}，祖辈说的是 ${spell(x.before)}。`, e);
  }
  for (const e of byType('name-worn')) say(12, `${spell(e.before)} 如今念作 ${spell(e.after)}。`, e);

  // Weather, when nothing else came of it.
  if (one('cold-years')) say(34, '夏天转冷了。', one('cold-years'));
  if (!hunger) {
    if (one('late-frost')) say(18, pick('暮春下了霜，收成薄。', '暮春一场晚霜，这年收得少。'), one('late-frost'));
    if (one('drought')) say(18, pick('夏旱。', '夏天少雨，庄稼长得矮。'), one('drought'));
  }
  if (one('harsh-winter') && !byType('wolf-winter').length) say(16, pick('冬天严寒。', '这年冬天冷得厉害。'), one('harsh-winter'));

  // Keep the few lines worth keeping. What has been told two or three times in living memory is worth less the
  // next time, unless it is grave; what is passed over is gathered into a line at the end of the decade.
  for (const l of lines) {
    const n = toldLately(l.kind);
    l.weight = l.salience >= 60 ? l.salience : l.salience * (n === 0 ? 1 : n === 1 ? 0.8 : n === 2 ? 0.62 : 0.5);
  }
  lines.sort((a, b) => b.weight - a.weight || a.id - b.id);
  const groups = new Set();
  const once = lines.filter((l) => { if (!l.group) return true; if (groups.has(l.group)) return false; groups.add(l.group); return true; });
  let kept = once.filter((l) => l.weight >= 30).slice(0, 5);
  if (!kept.length && once.length && once[0].weight >= 16) kept = [once[0]];
  // In the order of the year: early spring first, the depth of winter last.
  kept.sort((a, b) => a.m - b.m || a.id - b.id);
  for (const l of kept) {
    (memory.kinds[l.kind] || (memory.kinds[l.kind] = [])).push(world.year);
    if (memory.kinds[l.kind].length > 8) memory.kinds[l.kind].shift();
    for (const id of l.ids) memory.events.add(id);
  }
  if (world.year >= 10 && world.year % 10 === 0) {
    const text = decade(world, memory);
    if (text) kept.push({ salience: 33, weight: 33, text, id: -1, group: null, kind: 'decade', m: 12, ids: [] });
  }
  return kept;
}

// What the last ten years held that was not worth a line of its own at the time.
function decade(world, memory) {
  const since = world.year - 9, seen = [];
  for (let k = world.events.length - 1; k >= 0 && world.events[k].y >= since; k--) if (!memory.events.has(world.events[k].id)) seen.push(world.events[k]);
  const of = (type, test = null) => seen.filter((e) => e.type === type && (!test || test(e)));
  const parts = [];
  let weight = 0;
  const add = (n, text) => { if (n > 0) { parts.push(text); weight += n; } };

  const came = of('immigration').length, went = of('emigration', (e) => e.whole).length, ended = of('household-ended').length;
  const young = of('emigration', (e) => !e.whole).reduce((sum, e) => sum + e.n, 0);
  const folk = [];
  if (came) folk.push(`迁来 ${came} 户`);
  if (went) folk.push(`搬走 ${went} 户`);
  if (ended) folk.push(`绝了 ${ended} 户`);
  const parted = of('household-split').length;
  if (parted) folk.push(`分出 ${parted} 户`);
  if (folk.length) add(came + went + ended + parted, `谷里${folk.join('，')}`);
  add(young >= 3 ? 2 : 0, `${young} 个年轻人出谷另谋生路`);

  const seized = of('land-seized');
  if (seized.length >= 2) {
    const count = new Map();
    for (const e of seized) count.set(e.to, (count.get(e.to) || 0) + 1);
    const [to, n] = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    const head = world.households[to] ? person(world, world.households[to].head) : null;
    add(seized.length, `${seized.length} 户人家拿地抵了债${n * 2 > seized.length && n >= 2 && head ? `，多半归了 ${displayName(world, head)} 家` : ''}`);
  }
  const water = of('flood').length;
  add(water >= 2 ? water : 0, `河水漫过岸 ${water} 次，都没有伤到人家`);
  const eaten = of('land-lost').reduce((sum, e) => sum + e.cells, 0);
  const held = world.stats.length ? world.stats[world.stats.length - 1].land : 0;
  add(eaten * 12 >= held && eaten >= 40 ? 2 : 0, `河水前后吞掉 ${eaten} 亩田地`);
  const slides = of('landslide').length;
  add(slides >= 2 ? slides : 0, `坡上塌了 ${slides} 回`);
  const levies = of('levy');
  add(levies.length, `领主来征过 ${levies.length} 次兵，带走 ${levies.reduce((sum, e) => sum + e.n, 0)} 人`);
  if (of('mill-lost').length && of('mill-built').length) add(1, '磨坊毁了又建');

  const then = world.stats.find((s) => s.year === world.year - 10), now = world.stats[world.stats.length - 1];
  if (then && now && Math.abs(now.pop - then.pop) * 8 >= then.pop) add(2, `人口从 ${then.pop} 口${now.pop > then.pop ? '添' : '减'}到 ${now.pop} 口`);

  for (const e of seen) memory.events.add(e.id);
  if (weight < 5) return null;
  const lead = ['这十年间', '十年下来', '回头数这十年'][Math.floor(world.year / 10) % 3];
  return `${lead}，${parts.join('；')}。`;
}
