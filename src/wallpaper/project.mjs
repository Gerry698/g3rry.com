// The wallpaper's part of Wallpaper Engine's project file: its settings as they show in the list, in English and Chinese
// (other languages get the English), and what the Workshop's form is filled in with. What each setting does is in
// host.js. Wallpaper Engine keeps some names for itself (volume, rate, alignment...) and drops a setting called one of
// them; once the wallpaper is on the Workshop a setting is never renamed or taken out, as people's choices are kept by
// its name. stops: the page's camps and chapters, { id, label }.
const WORDS = {
  camera: ['Camera', '镜头'], camera_tour: ['Tour the camps', '自动巡游各站'], camera_stay: ['Stay at one view', '停在一处'],
  stage: ['View', '停留位置'], stage_overview: ['The whole mountain, circling', '全景（缓慢绕山）'],
  dwell: ['Minutes at each stop', '每站停留（分钟）'],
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
  lines: ['Resolution', '渲染清晰度'], lines_1080: ['1080p, lightest', '1080p（最省显卡）'], lines_1440: ['1440p', '1440p'], lines_2160: ['2160p, heaviest', '2160p（最吃显卡）']
};
const DESCRIPTION = `A snow mountain at your own hour of the day, under the weather outside your window. The camera flies from camp to camp up to the summit, then on to the moon, into the heart of the mountain and down to the valley.

- Tour every stop, or stay at one view.
- Live weather and time, or your own choice of both.
- A clock with the date in the sky, behind the mountain, or in the lower right corner, or none. It steps aside while the camera flies.
- Click a camp on the right to fly there. Click the time to set the hour and the weather.
- Piano and nature sounds, off at first.
- Drawn live in 3D within your FPS limit. On a weaker graphics card choose 1080p.

Network: it asks g3rry.com for the weather at most once an hour. The place is your city as read from your IP address, and it is not stored. When it starts it also asks for the number of flags on the summit. Offline it makes its own weather, and everything else works.

雪山，跟随你的本机时间和所在地的天气。镜头从一个营地飞到下一个，直到山顶，再去月球、山心和山谷。

- 可以自动巡游各站，也可以停在一处。
- 时间和天气默认实时，也可以自己定。
- 时钟和日期可以放在天空中（被山体遮挡）、放在右下角，或者关掉；镜头飞行时它会自动隐去。
- 点右侧的营地，镜头就飞过去；点时间，可以调时刻和天气。
- 有钢琴和自然声，默认关闭。
- 实时 3D 渲染，遵守你设的帧率上限；显卡较弱请选 1080p。

联网：最多每小时向 g3rry.com 查一次天气，位置是按 IP 得出的城市，不会保存；启动时还会查一次山顶旗子的数量。断网时会自己生成天气，其余照常。

Weather data by Open-Meteo.com, CC BY 4.0. Recordings are public domain or CC0; the list is in LICENSES.txt.`;

const token = name => 'user_' + name;
const combo = (name, values) => ({ type: 'combo', options: values.map(value => ({ label: token(name + '_' + value), value })) });
const slider = (min, max) => ({ type: 'slider', min, max, fraction: false });
const tenths = (min, max) => ({ type: 'slider', min, max, fraction: true, precision: 2, step: .1 });

export function project(stops) {
  const properties = {
    camera: { ...combo('camera', ['tour', 'stay']), value: 'tour' },
    stage: { type: 'combo', options: [{ label: token('stage_overview'), value: 'overview' }, ...stops.map(stop => ({ label: stop.label, value: stop.id }))], value: 'overview', condition: "camera.value == 'stay'" },
    dwell: { ...tenths(.5, 60), value: 3 },
    offtrail: { type: 'bool', value: true, condition: "camera.value == 'tour'" },
    time: { ...combo('time', ['live', 'set']), value: 'live' },
    hour: { ...tenths(0, 24), value: 12, condition: "time.value == 'set'" },
    weather: { ...combo('weather', ['live', 'clear', 'cloud', 'fog', 'rain', 'storm', 'snow']), value: 'live' },
    strength: { ...slider(15, 100), value: 70, condition: "weather.value != 'live' && weather.value != 'clear'" },
    clock: { ...combo('clock', ['sky', 'corner', 'off']), value: 'sky' },
    clock24: { type: 'bool', value: true, condition: "clock.value != 'off'" },
    readout: { type: 'bool', value: true },
    route: { type: 'bool', value: true },
    sound: { ...combo('sound', ['off', 'piano', 'nature']), value: 'off' },
    musicvolume: { ...slider(0, 100), value: 60, condition: "sound.value != 'off'" },
    lines: { ...combo('lines', ['1080', '1440', '2160']), value: '1440' }
  };
  Object.entries(properties).forEach(([name, property], i) => Object.assign(property, { text: token(name), order: 100 + i }));
  const words = column => Object.fromEntries(Object.entries(WORDS).map(([name, texts]) => [token(name), texts[column]]));
  return {
    // One genre from Wallpaper Engine's list and nothing else in tags: anything more there gets the account banned.
    form: { title: '此刻雪山 · The Mountain, Now', description: DESCRIPTION, tags: ['Landscape'], contentrating: 'Everyone', ratingsex: 'none', ratingviolence: 'none' },
    properties, localization: { 'en-us': words(0), 'zh-chs': words(1) }
  };
}
