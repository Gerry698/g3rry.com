// The wallpaper's part of Wallpaper Engine's project file: its settings as they show in the list, in English and Chinese
// (other languages get the English), and what the Workshop's form is filled in with. What each setting does is in
// host.js. Wallpaper Engine keeps some names for itself (volume, rate, alignment...) and drops a setting called one of
// them; once the wallpaper is on the Workshop a setting is never renamed or taken out, as people's choices are kept by
// its name. stops: the page's camps and chapters, { id, label }.
const WORDS = {
  camera: ['Camera', '镜头'], camera_tour: ['Tour the camps', '自动巡游各站'], camera_stay: ['Stay at one view', '停在一处'],
  stage: ['View', '停留位置'], stage_overview: ['The whole mountain, circling', '全景（缓慢绕山）'],
  turning: ['Turning speed (%, 0 stands still)', '转动速度（%，0 为静止）'],
  dwell: ['Minutes before the camera moves on or back', '停留多久后继续或返回（分钟）'],
  offtrail: ['Tour the moon, the Heart and the Valley too', '巡游包括月球、山心和山谷'],
  time: ['Time of day', '时间'], time_live: ['Your clock', '跟随本机时间'], time_set: ['Always the same hour', '固定时刻'],
  hour: ['Hour', '时刻（点）'],
  weather: ['Weather', '天气'], weather_live: ['Where you are, live', '所在地实时天气'],
  weather_clear: ['Clear', '晴'], weather_cloud: ['Cloud', '多云'], weather_fog: ['Fog', '雾'], weather_rain: ['Rain', '雨'], weather_storm: ['Storm', '雷雨'], weather_snow: ['Snow', '雪'],
  strength: ['How heavy', '强度'],
  clock: ['Clock', '时钟'], clock_sky: ['In the sky, behind the mountain', '天空中，被山体遮挡'], clock_corner: ['Lower right corner', '右下角'], clock_off: ['Off', '关'],
  clock24: ['24-hour clock', '24 小时制'],
  readout: ['Show time, weather and altitude', '显示时间、天气和海拔'], route: ['Show the camps to click', '显示可点击的营地路线'],
  sound: ['Sound', '声音'], sound_off: ['Off', '关'], sound_piano: ['Piano and nature', '钢琴与自然声'], sound_nature: ['Nature only', '仅自然声'],
  musicvolume: ['Volume', '音量'],
  textsize: ['Size of the text (%)', '文字大小（%）'],
  lines: ['Resolution', '渲染清晰度'], lines_720: ['720p, lightest', '720p（最省显卡）'], lines_1080: ['1080p', '1080p'], lines_1440: ['1440p', '1440p'], lines_2160: ['2160p, heaviest', '2160p（最吃显卡）']
};
// The stops, whose English names are the page's own.
const STOPS = {
  trailhead: '起点 · 路线', photography: '二号营地 · 摄影', phantom: '三号营地 · 幻影', tools: '四号营地 · 工具', notes: '五号营地 · 笔记', mail: '六号营地 · 信箱',
  summit: '山顶 · 留言簿', moonward: '山顶之外 · 月球', heart: '山路之下 · 山心', valley: '顺流而下 · 山谷'
};
const DESCRIPTION = `A snow mountain at your own hour of the day, under the weather outside your window. The camera circles it slowly. With a click it flies to a camp, the summit, the moon, the heart of the mountain or the valley.

- Stay at one view, or tour every stop. Set how fast the camera circles, down to standing still.
- Live weather and time, or your own choice of both.
- A clock with the date in the sky, behind the mountain, or in the lower right corner, or none. It steps aside while the camera flies.
- Click a stop on the right to fly there, or go one by one with the arrows. Click the time for the hour, the weather and a free camera.
- Piano and nature sounds, off at first.
- Drawn live in 3D within your FPS limit. On a weaker graphics card choose 1080p or 720p.

Network: it asks g3rry.com for the weather when it starts and then once an hour. The place is your city as read from your IP address, and it is not stored. When it starts it also reads the public guestbook and the list of flags there, to know how many flags fly on the summit. Offline it keeps the last weather it had, or makes its own, and everything else works.

雪山，跟随你的本机时间和所在地的天气。镜头绕着它缓缓转动；点一下，就能飞到营地、山顶、月球、山心或山谷。

- 默认停在一处，也可以自动巡游各站；转动的快慢可以调，调到 0 就静止。
- 时间和天气默认实时，也可以自己定。
- 时钟和日期可以放在天空中（被山体遮挡）、放在右下角，或者关掉；镜头飞行时它会自动隐去。
- 点右侧的站名，镜头就飞过去，也可以用上下箭头逐站走；点时间，可以调时刻、天气，或打开自由镜头。
- 有钢琴和自然声，默认关闭。
- 画面上的文字是英文，大小可调。
- 实时 3D 渲染，遵守你设的帧率上限；显卡较弱请选 1080p 或 720p。

联网：启动时和之后每小时向 g3rry.com 查一次天气，位置是按 IP 得出的城市，不会保存；启动时还会读取网站的公开留言簿和旗子名单，用来决定山顶有几面旗。断网时沿用上次的天气，或自己生成，其余照常。

Weather data by Open-Meteo.com, CC BY 4.0. Recordings are public domain or CC0; the list is in LICENSES.txt.`;

const token = name => 'user_' + name;
const combo = (name, values) => ({ type: 'combo', options: values.map(value => ({ label: token(name + '_' + value), value })) });
const slider = (min, max) => ({ type: 'slider', min, max, fraction: false });
const tenths = (min, max) => ({ type: 'slider', min, max, fraction: true, precision: 2, step: .1 });

export function project(stops) {
  const properties = {
    camera: { ...combo('camera', ['stay', 'tour']), value: 'stay' },
    stage: { type: 'combo', options: ['overview', ...stops.map(stop => stop.id)].map(id => ({ label: token('stage_' + id), value: id })), value: 'overview', condition: "camera.value == 'stay'" },
    turning: { ...slider(0, 100), value: 20 },
    dwell: { ...tenths(.5, 60), value: 3 },
    offtrail: { type: 'bool', value: true, condition: "camera.value == 'tour'" },
    time: { ...combo('time', ['live', 'set']), value: 'live' },
    hour: { ...tenths(0, 24), value: 12, condition: "time.value == 'set'" },
    weather: { ...combo('weather', ['live', 'clear', 'cloud', 'fog', 'rain', 'storm', 'snow']), value: 'live' },
    strength: { ...slider(15, 100), value: 70, condition: "weather.value != 'live' && weather.value != 'clear'" },
    clock: { ...combo('clock', ['sky', 'corner', 'off']), value: 'sky' },
    clock24: { type: 'bool', value: true },
    readout: { type: 'bool', value: true },
    route: { type: 'bool', value: true },
    textsize: { ...slider(60, 200), value: 100 },
    sound: { ...combo('sound', ['off', 'piano', 'nature']), value: 'off' },
    musicvolume: { ...slider(0, 100), value: 60, condition: "sound.value != 'off'" },
    lines: { ...combo('lines', ['720', '1080', '1440', '2160']), value: '1440' }
  };
  Object.entries(properties).forEach(([name, property], i) => Object.assign(property, { text: token(name), order: 100 + i }));
  const names = Object.fromEntries(stops.map(stop => ['stage_' + stop.id, [stop.label, STOPS[stop.id] || stop.label]]));
  const words = column => Object.fromEntries(Object.entries({ ...WORDS, ...names }).map(([name, texts]) => [token(name), texts[column]]));
  return {
    // One genre from Wallpaper Engine's list and nothing else in tags: anything more there gets the account banned.
    form: { title: '此刻雪山 · The Mountain, Now', description: DESCRIPTION, tags: ['Landscape'], contentrating: 'Everyone', ratingsex: 'none', ratingviolence: 'none' },
    properties, localization: { 'en-us': words(0), 'zh-chs': words(1) }
  };
}
