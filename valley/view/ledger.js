// The floating window of figures: who lives in the valley this year, what the land is under, which rules and
// customs hold, how the speech has moved, what has come in from outside. It follows the year on show; a click on a chart goes to that year.

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, name, text) => { const node = document.createElement(tag); if (name) node.className = name; if (text !== undefined) node.textContent = text; return node; };
const svg = (tag, attrs) => { const node = document.createElementNS(SVG, tag); for (const k of Object.keys(attrs || {})) node.setAttribute(k, attrs[k]); return node; };

// Identity colours, fixed to what they stand for and checked on this dark ground for colour-blind readers.
const INK = { plough: '#d28e05', meadow: '#00a888', wood: '#9887ef', waste: '#e76624', water: '#338ced', people: '#d28e05' };
const AGES = ['#f3cf8a', '#c79433', '#86621f'];      // one hue, light to dark: young, grown, old

const CUSTOM = { 'own-law': '谷里的争执不出谷', 'hunger-stone': '河床的石头上刻着荒年', 'flood-stone': '洪水石以下不盖房', 'first-loaf': '头一个饼送邻家', 'cold-hearth': '天黑前封灶', procession: '每年走祠', 'wolf-hunt': '头场雪赶狼', 'bank-day': '开春上堤添土' };
const TALE = { flood: '洪水', famine: '饥荒', fire: '大火', plague: '疫病', wolves: '狼灾', slide: '山崩' };
const TECH = { threeField: '三圃轮作', hedges: '田边栽树篱', stone: '石头盖房', terraces: '坡地垒成梯田' };
const TRADE = { miller: '磨坊主', smith: '铁匠', weaver: '织户', teacher: '先生', collier: '烧炭的', fisher: '打鱼的', mason: '石匠', innkeeper: '店家', keeper: '看林的', hayward: '看栏的' };
const measure = {
  flood: (v) => `水涨了 ${Math.round(v * 0.3)} 尺`, famine: (v) => `缺粮 ${Math.max(1, Math.round(v / 10))} 成`, fire: (v) => `烧了 ${Math.round(v)} 户`,
  headman: (v) => `当了 ${Math.round(v)} 年的家`, plague: (v) => `死了 ${Math.round(v)} 人`, wolves: (v) => `丢了 ${Math.round(v)} 只羊`, slide: (v) => `埋了 ${Math.round(v)} 亩`,
};
const OUTSIDE = { ironShare: '铁犁头', chimney: '屋里的烟囱', legumes: '歇地里种豆', drains: '湿地的排水暗沟', spinning: '纺车', potato: '马铃薯', inoculation: '种痘', stove: '铁炉子',
  writing: '记事的簿子', moneyRent: '租子改收钱', townWork: '城里招工', rail: '铁路', enclosure: '领主圈走公地', cheapCloth: '机器织的布' };
const TABS = [['people', '人口'], ['living', '生计'], ['ways', '规矩'], ['speech', '语言'], ['outside', '山外']];
const recall = (key, fallback) => { try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; } };
const keep = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

export function createLedger(root, index, onYear) {
  const body = root.querySelector('.ledger-body'), bar = root.querySelector('.ledger-bar');
  const last = index.last, series = index.series || {};
  let tab = recall('valley.tab', 'people'), year = null, at = 0, serial = 0;
  let open = innerWidth > 1100 && recall('valley.ledger', '1') === '1';
  const charts = [];

  // ---------- parts ----------
  const section = (title) => { const s = el('section'); if (title) s.append(el('h3', '', title)); body.append(s); return s; };
  const row = (parent, label, value, note) => { const r = el('p', 'row'); r.append(el('span', 'label', label), el('span', 'value', value)); if (note) r.append(el('span', 'note', note)); parent.append(r); return r; };
  const key = (colour, line) => { const k = el('i', line ? 'key line' : 'key'); k.style.background = colour; return k; };

  // A line through all the years, bright up to the year on show.
  function chart(parent, title, lines, unit = '') {
    const WIDE = 264, HIGH = 50, PAD = 5;
    const top = Math.max(1, ...lines.map((l) => Math.max(...l.data)));
    const x = (y) => (y / last) * WIDE, h = (v) => HIGH - PAD - (v / top) * (HIGH - PAD * 2);
    const valueAt = (data, y) => { const a = Math.max(0, Math.min(last, Math.floor(y))), b = Math.min(last, a + 1), t = y - a; return data[a] + (data[b] - data[a]) * t; };

    const box = el('div', 'chart'), head = el('p', 'chart-head'), reads = [];
    const name = el('span', 'label', title);
    head.append(name);
    for (const l of lines) {
      const read = el('span', 'read'), value = el('strong');
      read.append(key(l.colour, true)); if (lines.length > 1) read.append(el('span', 'who', l.name));
      read.append(value); head.append(read); reads.push(value);
    }
    const id = `ledger-clip-${++serial}`;
    const plot = svg('svg', { viewBox: `0 0 ${WIDE} ${HIGH}`, role: 'img', 'aria-label': `${title}，第 0 年到第 ${last} 年` });
    const clip = svg('clipPath', { id }), shown = svg('rect', { x: 0, y: 0, width: 0, height: HIGH });
    clip.append(shown); plot.append(clip, svg('line', { class: 'base', x1: 0, x2: WIDE, y1: HIGH - PAD + 0.5, y2: HIGH - PAD + 0.5 }));
    const dots = [];
    for (const l of lines) {
      const points = l.data.map((v, y) => `${x(y).toFixed(1)},${h(v).toFixed(1)}`).join(' ');
      plot.append(svg('polyline', { class: 'ahead', points, stroke: l.colour }), svg('polyline', { class: 'past', points, stroke: l.colour, 'clip-path': `url(#${id})` }));
    }
    const hair = svg('line', { class: 'hair', y1: 0, y2: HIGH }), probe = svg('line', { class: 'probe', y1: 0, y2: HIGH, visibility: 'hidden' });
    plot.append(probe, hair);
    for (const l of lines) { const dot = svg('circle', { class: 'dot', r: 3.5, fill: l.colour }); plot.append(dot); dots.push(dot); }
    const foot = el('p', 'chart-foot'); foot.append(el('span', '', '第 0 年'), el('span', '', `最高 ${Math.round(top)}${unit}`), el('span', '', `第 ${last} 年`));
    box.append(head, plot, foot); parent.append(box);

    const say = (y, probing) => {
      name.textContent = probing ? `${title} · 第 ${Math.round(y)} 年` : title;
      lines.forEach((l, k) => { reads[k].textContent = `${Math.round(valueAt(l.data, probing ? Math.round(y) : y))}${unit}`; });
    };
    let probing = false;
    const yearAt = (event) => { const r = plot.getBoundingClientRect(); return Math.max(0, Math.min(last, Math.round(((event.clientX - r.left) / r.width) * last))); };
    plot.addEventListener('pointermove', (event) => { probing = true; const y = yearAt(event); probe.setAttribute('x1', x(y)); probe.setAttribute('x2', x(y)); probe.setAttribute('visibility', 'visible'); say(y, true); });
    plot.addEventListener('pointerleave', () => { probing = false; probe.setAttribute('visibility', 'hidden'); say(at, false); });
    plot.addEventListener('click', (event) => onYear(yearAt(event)));
    charts.push((y) => {
      shown.setAttribute('width', x(y)); hair.setAttribute('x1', x(y)); hair.setAttribute('x2', x(y));
      lines.forEach((l, k) => { dots[k].setAttribute('cx', x(y)); dots[k].setAttribute('cy', h(valueAt(l.data, y))); });
      if (!probing) say(y, false);
    });
  }

  // Parts of a whole, side by side, with a gap between them and a legend that names each.
  function shares(parent, parts, unit) {
    const total = parts.reduce((sum, p) => sum + p.value, 0) || 1;
    const strip = el('div', 'shares'), legend = el('p', 'legend-row');
    for (const p of parts) {
      if (!p.value) continue;
      const piece = el('i'); piece.style.background = p.colour; piece.style.flexGrow = String(p.value); piece.title = `${p.name} ${p.value}${unit}，占 ${Math.round((100 * p.value) / total)}%`;
      strip.append(piece);
      const item = el('span', 'item'); item.append(key(p.colour), el('span', '', p.name), el('strong', '', `${p.value}`)); legend.append(item);
    }
    parent.append(strip, legend);
  }
  const meter = (parent, share) => { const track = el('span', 'meter'), fill = el('i'); fill.style.width = `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`; track.append(fill); parent.append(track); };
  const item = (parent, text, tag, share) => { const line = el('li'); line.append(el('span', 'text', text)); if (tag) line.append(el('span', `tag ${tag[1] || ''}`, tag[0])); if (share !== undefined) meter(line, share); parent.append(line); return line; };

  // ---------- the four pages ----------
  const pages = {
    people(c, y) {
      const s = section();
      const big = el('p', 'figures'); big.append(el('strong', '', `${y.households}`), el('span', '', '户'), el('strong', '', `${y.pop}`), el('span', '', '口'), el('span', 'aside', `今年生 ${c.births}，亡 ${c.deaths}`)); s.append(big);
      if (series.pop) chart(s, '人口', [{ name: '人口', colour: INK.people, data: series.pop }], ' 口');
      const ages = section('年纪');
      shares(ages, [{ name: '未满 14', colour: AGES[0], value: c.ages[0] }, { name: '14 到 49', colour: AGES[1], value: c.ages[1] }, { name: '50 以上', colour: AGES[2], value: c.ages[2] }], ' 人');
      const who = section('人');
      const seat = c.seat;
      const came = seat ? (seat.line >= 2 ? `他家接连第 ${seat.line} 个` : { contest: '争来的位子', passed: '村里越过大户推的', heir: '接的父辈', land: '' }[seat.by] || '') : '';
      const nature = seat ? { grim: '冷脸', glad: '乐呵', quiet: '寡言' }[seat.temper] || '' : '';
      row(who, '头人', c.headman || '空缺', seat ? [`${seat.age} 岁`, seat.years ? `在任 ${seat.years} 年` : '今年上任', nature, came].filter(Boolean).join('，') : '');
      if (c.sizes) row(who, '一户人家', `中等 ${c.sizes.median} 口`, `最大的 ${c.sizes.largest} 口`);
      if (c.feuds && c.feuds.n) row(who, '不说话的人家', `${c.feuds.n} 对`, `最久的已经 ${c.feuds.oldest} 年`);
      if (c.roofs && c.roofs.oldest >= 30) row(who, '最老的屋子', `${c.roofs.oldest} 年`, [c.roofs.who ? `${c.roofs.who} 家住着` : '', c.roofs.empty ? `另有 ${c.roofs.empty} 座空着` : ''].filter(Boolean).join('，'));
      if (c.strangers) row(who, '还被叫作外来的人家', `${c.strangers} 户`, '还没有同老户结亲');
      if (c.away) row(who, '在山外帮工的孩子', `${c.away} 个`, '荒年里送出去的，这十年');
      row(who, '在用的名字', `${c.nameCount} 个`);
      if (c.names.length) who.append(el('p', 'small', `叫得最多的：${c.names.map(([name, n]) => `${name} ${n} 人`).join('，')}。`));
      if (c.hamlets && c.hamlets.length) {
        const far = section('村子以外的小村'), list = el('ul', 'list');
        for (const p of c.hamlets) item(list, `${p.name}（“${p.gloss}”）${p.deserted ? '' : ` ${p.houses} 户`}`, p.deserted ? [`第 ${p.deserted} 年起没人住了`, 'warn'] : [`自第 ${p.since} 年`]);
        far.append(list);
      }
    },
    living(c, y) {
      // The lie of the land does not change: it is what this valley was given.
      if (c.make) {
        const lie = section('地势');
        const have = el('p', 'chips');
        for (const word of [c.make.wide >= 1.12 ? '谷底宽' : c.make.wide <= 0.9 ? '谷底窄' : '谷底不宽不窄', c.make.steep >= 1.15 ? '山坡陡' : c.make.steep <= 0.85 ? '山坡缓' : null,
          c.make.high >= 0.66 ? '地势高、冷' : c.make.high <= 0.25 ? '地势低、背风' : null, c.make.wet >= 0.66 ? '多水泽' : c.make.wet <= 0.2 ? '干爽' : null,
          c.make.through ? '谷头有山口' : '谷头不通']) if (word) have.append(el('span', 'chip on', word));
        lie.append(have);
      }
      const land = section('地（亩）');
      shares(land, [{ name: '耕地', colour: INK.plough, value: c.land.plough }, { name: '草甸', colour: INK.meadow, value: c.land.meadow }, { name: '林', colour: INK.wood, value: c.land.wood },
        { name: '荒坡', colour: INK.waste, value: c.land.moor + c.land.scrub + c.land.bare }, { name: '水泽', colour: INK.water, value: c.land.water }], ' 亩');
      if (series.plough) chart(land, '耕地与林', [{ name: '耕地', colour: INK.plough, data: series.plough }, { name: '林', colour: INK.wood, data: series.wood }], '');
      const food = section('口粮');
      row(food, '每口人的耕地', `${y.pop ? Math.round((c.land.plough / y.pop) * 10) / 10 : 0} 亩`);
      if (c.crop) row(food, '今年收的粮', `够吃 ${c.crop} 年`, '交租留种之前');
      if (c.dues) row(food, '租税', `每百担交 ${c.dues} 担`);
      row(food, '今年缺粮', c.lack > 0.005 ? `${Math.round(c.lack * 100)}%` : '不缺');
      if (series.sheep) chart(food, '羊', [{ name: '羊', colour: INK.meadow, data: series.sheep }], ' 只');
      if (c.wild) {
        // What runs wild is counted, not drawn: two small charts on their own scales.
        const wood = section('山林里');
        row(wood, '鹿', c.wild.deer ? `约 ${c.wild.deer} 头` : '绝迹', c.wild.law ? `第 ${c.wild.law} 年起归领主` : '谁都可以打');
        row(wood, '狼', c.wild.wolves ? `约 ${c.wild.wolves} 头` : `绝迹（第 ${c.wild.gone} 年）`, c.wild.bounty ? `第 ${c.wild.bounty} 年起悬赏` : '');
        if (series.deer) chart(wood, '鹿', [{ name: '鹿', colour: INK.wood, data: series.deer }], ' 头');
        if (series.wolves) chart(wood, '狼', [{ name: '狼', colour: INK.waste, data: series.wolves }], ' 头');
      }
      const own = section('田产');
      row(own, '地最多的一户占', `${c.holdings.top}%`);
      row(own, '中等人家', `${c.holdings.median} 亩`);
      row(own, '没有地的', `${c.holdings.landless} 户`);
      const made = section('营造与手艺');
      const have = el('p', 'chips');
      for (const [name, on] of [[c.works.stoneBridge ? '石桥' : c.works.highBridge ? '石墩高桥' : '桥', c.works.bridge], [c.works.leat ? '磨坊（引渠）' : '磨坊', c.works.mill], ['祠', c.works.shrine], ['通谷口的大路', c.road]]) {
        // Piers standing with no deck on them are worth a word of their own.
        have.append(el('span', on ? 'chip on' : 'chip', on ? name : name === '桥' && c.works.piers ? '桥面已毁，石墩还在' : `无${name}`));
      }
      // Later things are named only once the valley has them.
      for (const [name, on] of [['铁匠铺', c.works.smithy], ['集场', c.works.market], ['学堂', c.works.school], ['公仓', c.works.granary],
        ['山上的夏牧棚', c.works.shieling], ['炭窑', c.works.kiln], ['鱼梁', c.works.weir], ['石场', c.works.quarry], ['桥头的客店', c.works.inn], ['畜栏', c.works.pound], ['水井', c.works.well]]) if (on) have.append(el('span', 'chip on', name));
      made.append(have);
      // A cell of bank is 25 metres, about seven and a half zhang; a cell of ground is one mu.
      if (c.works.bank) {
        const b = c.works.bank;
        row(made, '河堤', `${Math.round((b.cells * 7.5) / 10) * 10} 丈，圈住 ${b.inside} 亩`, `第 ${b.since} 年筑${b.breaches ? `，溃过 ${b.breaches} 回` : ''}${b.gap ? '，眼下有口子' : b.kept ? '' : '，多年失修'}`);
      }
      if (c.meres && c.meres.stones) row(made, '界石', `${c.meres.stones} 块`, `立在 ${c.meres.lines} 处地边`);
      for (const k of Object.keys(TECH)) if (c.tech[k]) row(made, TECH[k], `${c.tech[k]} 户`, `共 ${y.households} 户`);
      if (c.trades && c.trades.length) row(made, '不只靠种地的', c.trades.map(([k, n]) => `${TRADE[k] || k} ${n} 户`).join('，'));
    },
    ways(c) {
      const rules = section('规矩'), list = el('ul', 'list');
      item(list, c.rules.inheritance.kind === 'partible' ? '家业由诸子平分' : '家业整份传给长子', [`自第 ${c.rules.inheritance.since} 年`]);
      if (c.rules.woodBan) item(list, `村子上方 ${c.rules.woodBan.cells} 亩林子封禁`, [`自第 ${c.rules.woodBan.since} 年`]);
      if (c.rules.stint !== null) item(list, '公地上每户放羊有定数', [`自第 ${c.rules.stint} 年`]);
      if (c.rules.alluvion !== null) item(list, '河水淤出的新地归近岸人家', [`自第 ${c.rules.alluvion} 年`]);
      if (c.rules.surnames !== null) item(list, '各户有姓，父子相传', [`自第 ${c.rules.surnames} 年`]);
      rules.append(list);
      const customs = section('习俗');
      if (!c.customs.length && !c.lapsed.length) customs.append(el('p', 'small', '还没有。'));
      const held = el('ul', 'list');
      for (const k of c.customs) item(held, CUSTOM[k.kind] || k.kind, k.forgotten !== null ? ['缘由已没人记得', 'warn'] : [`始于第 ${k.founded} 年`], k.strength / 100);
      customs.append(held);
      if (c.customs.length) customs.append(el('p', 'small', '横条是还有多少人照着做。'));
      if (c.lapsed.length) customs.append(el('p', 'small', `已经废了的：${c.lapsed.map((k) => `${CUSTOM[k.kind] || k.kind}（第 ${k.founded}–${k.lapsed === null ? '?' : k.lapsed} 年）`).join('，')}。`));
      const tales = section('还在讲的旧事');
      if (!c.tales.length) tales.append(el('p', 'small', '没有。'));
      const told = el('ul', 'list');
      for (const t of c.tales) {
        const say = measure[t.kind] || ((v) => `${Math.round(v)}`), same = say(t.truth) === say(t.said);
        item(told, `${t.kind === 'headman' ? `老头人 ${t.who}` : `第 ${t.year} 年的${TALE[t.kind] || t.kind}`}：${same ? `${say(t.truth)}。` : `实际${say(t.truth)}，如今说成${say(t.said).replace(/^[^\d]*/, ' ')}。`}`, same ? null : ['越传越大', 'warn'], t.strength / 100);
      }
      tales.append(told);
    },
    speech(c, y) {
      const name = section('村名');
      name.append(el('p', 'forms', c.village.map((f) => `${f.form}（第 ${f.y} 年）`).join(' → ')));
      const sound = section('口音的变化');
      if (!c.sound.length) sound.append(el('p', 'small', '还和祖辈说的一样。'));
      const changes = el('ul', 'list');
      for (const s of c.sound) item(changes, s.text, [`第 ${s.y} 年`]);
      sound.append(changes);
      if (c.words.length) { const words = section('同一个词，祖辈与如今'); for (const w of c.words) row(words, w.gloss, `${w.first} → ${w.now}`); }
      const lore = section('谚语');
      if (!c.lore.length) lore.append(el('p', 'small', '还没有。'));
      const sayings = el('ul', 'list');
      for (const s of [...c.lore].sort((a, b) => b.holders - a.holders).slice(0, 6)) item(sayings, `${s.text} ${s.holders} 户信`, s.sound ? ['有道理', 'good'] : ['没根据', 'warn'], s.holders / Math.max(1, y.households));
      lore.append(sayings);
      if (c.lore.length) lore.append(el('p', 'small', '有没有道理，是拿这条河谷真实的天气来对的；谷里人自己并不知道。'));
    },
    outside(c, y) {
      const o = c.outside;
      if (!o) { section().append(el('p', 'small', '这份数据里没有山外的记录，重新导出一次即可。')); return; }
      const head = section();
      const here = o.list.filter((x) => x.since !== null).length;
      const big = el('p', 'figures'); big.append(el('strong', '', `${o.list.length}`), el('span', '', '样山外已通行'), el('strong', '', `${here}`), el('span', '', '样进了谷')); head.append(big);
      if (series.abroad) chart(head, '山外与谷里', [{ name: '山外', colour: INK.water, data: series.abroad }, { name: '谷里', colour: INK.people, data: series.inside }], ' 样');
      head.append(el('p', 'small', '山外没有地图，只有一条时间线。一样东西在山外通行之后，要等货郎、外来户或回乡的人把它带进来；谷里人信不信、学不学，是谷里的事。'));
      const things = section('一样一样看');
      if (!o.list.length) things.append(el('p', 'small', '眼下山外还没有谷里没有的东西。'));
      const list = el('ul', 'list');
      for (const x of o.list) {
        const name = OUTSIDE[x.key] || x.key;
        if (x.refused) item(list, `${name}，山外自第 ${x.out} 年`, [`试过，谷里不肯再碰，到第 ${x.refused} 年`, 'warn']);
        else if (x.since === null) item(list, `${name}，山外自第 ${x.out} 年`, x.lost ? ['进过谷，又断了', 'warn'] : [`还没进谷，已晚 ${y.year - x.out} 年`, 'warn']);
        else if (x.kind === 'tide') item(list, name, [`自第 ${x.since} 年`]);
        else item(list, `${name} ${x.holders} 户`, x.doubted ? ['别家还不信', 'warn'] : [`第 ${x.since} 年进谷，晚 ${Math.max(0, x.since - x.out)} 年`], x.holders / Math.max(1, o.houses));
      }
      things.append(list);
      if (o.list.some((x) => x.kind === 'craft' && x.since !== null)) things.append(el('p', 'small', '横条是谷里多少户在用。'));
      if (o.blight) things.append(el('p', 'small', '今年马铃薯在闹病。'));
      if (o.war) things.append(el('p', 'small', '山外正在打仗：征兵的来得勤，租税也重。'));
    },
  };

  function render() {
    body.replaceChildren(); charts.length = 0;
    if (!year) return;
    if (!year.census) { body.append(el('p', 'small', '这份数据里没有这一年的统计，重新导出一次即可。')); return; }
    pages[tab](year.census, year);
    for (const move of charts) move(at);
  }

  // ---------- the window itself ----------
  const tabs = root.querySelector('.ledger-tabs');
  for (const [id, name] of TABS) {
    const button = el('button', '', name);
    button.type = 'button'; button.dataset.tab = id; button.setAttribute('aria-pressed', String(id === tab));
    button.addEventListener('click', () => { tab = id; keep('valley.tab', id); for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.tab === id)); render(); });
    tabs.append(button);
  }
  const apply = () => { root.classList.toggle('off', !open); keep('valley.ledger', open ? '1' : '0'); };
  apply();
  root.querySelector('.ledger-close').addEventListener('click', () => { open = false; apply(); root.dispatchEvent(new Event('closed')); });
  // It can be put anywhere on the page by its bar.
  let grip = null;
  bar.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button')) return;
    const r = root.getBoundingClientRect();
    grip = { dx: event.clientX - r.left, dy: event.clientY - r.top }; bar.setPointerCapture(event.pointerId);
  });
  bar.addEventListener('pointermove', (event) => {
    if (!grip) return;
    root.style.left = `${Math.max(4, Math.min(innerWidth - 80, event.clientX - grip.dx))}px`;
    root.style.top = `${Math.max(4, Math.min(innerHeight - 40, event.clientY - grip.dy))}px`;
    root.style.bottom = 'auto';
  });
  const drop = () => { grip = null; };
  bar.addEventListener('pointerup', drop); bar.addEventListener('pointercancel', drop);

  return {
    get open() { return open; },
    toggle() { open = !open; apply(); return open; },
    show(next) { year = next; at = next.year; render(); },
    // Between two years the marks on the charts slide; the figures change when the year does.
    cursor(y) { at = y; for (const move of charts) move(y); },
  };
}
