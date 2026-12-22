// The mountain as a desktop wallpaper: what Wallpaper Engine's settings say, handed to the page (src/mountain/main.js,
// `host`). A classic script in the <head>, so the listener is there when Wallpaper Engine looks for it and the settings
// are in before the mountain is built. scripts/wallpaper.mjs puts the two together; the settings themselves, with their
// words, are in project.mjs.
(() => {
  const root = document.documentElement;
  // js: the mark the styles wait for (the site's veil.js sets it there).
  root.classList.add('js', 'wallpaper');

  const settings = { camera: 'tour', stage: 'overview', dwell: 3, offtrail: true, time: 'live', hour: 12, weather: 'live', strength: 70, readout: true, route: true, sound: 'off', musicvolume: 60, clock: 'sky', clock24: true, lines: '1440' };
  let lens = null;     // the page's side, once the mountain is built
  let rest = 0;        // seconds at rest at this stop
  let sent = false;    // a setting has just asked for another view: go at once, not when the rest is over
  let parted = 0;      // seconds since the clock was told to go out for the next flight
  const PARTING = .8;  // seconds it takes to go out then

  // The tour's stops: the whole mountain, the camps from the foot to the summit, then the places off the trail (the
  // moon, straight on from the summit; the Heart; the Valley down the river).
  const last = index => index < 0 ? 100 - index : index;
  function stops() {
    const list = lens.stops.filter(stop => stop.camp || settings.offtrail).map(stop => stop.index).sort((a, b) => last(a) - last(b));
    return [lens.overview, ...list];
  }
  const chosen = () => lens.stops.find(stop => stop.id === settings.stage)?.index ?? lens.overview;
  function next() {
    if (settings.camera !== 'tour') return chosen();
    const list = stops();
    return list[(list.indexOf(lens.at) + 1) % list.length];
  }

  const apply = {
    camera() { sent = true; },
    stage() { if (settings.camera !== 'tour') sent = true; },
    time() { lens.hour(settings.time === 'live' ? null : settings.hour); },
    weather() { lens.weather(settings.weather === 'live' ? null : settings.weather, settings.weather === 'live' ? NaN : settings.strength / 100); },
    sound() {
      lens.sound.setVolume(settings.musicvolume / 100);
      if (settings.sound !== 'off') lens.sound.setTheme(settings.sound);
      if (lens.sound.enabled !== (settings.sound !== 'off') || !lens.sound.running) lens.setSound(settings.sound !== 'off');
    },
    // The date in the sky is drawn from the font, which the page itself may have no other use for.
    clock() { if (settings.clock === 'sky') document.fonts.load('500 40px "JetBrains Mono"'); },
    lines() { lens.resize(); }
  };
  Object.assign(apply, { hour: apply.time, strength: apply.weather, musicvolume: apply.sound });

  const show = () => {
    root.classList.toggle('no-readout', !settings.readout);
    root.classList.toggle('no-route', !settings.route);
    // Wallpaper Engine draws a page at one pixel to the pixel whatever the screen's scale (at two under its High
    // Performance setting, on a page half as wide): the words are sized to the screen.
    const dots = devicePixelRatio || 1;
    root.style.setProperty('--ui', (Math.max(1, Math.min(innerWidth * dots / 1920, innerHeight * dots / 1080)) / dots).toFixed(3));
  };
  addEventListener('resize', show);
  show();

  const host = window.g3host = {
    // ?debug and the page's other parameters still work when it is opened in a browser. inline: the scene is built on
    // the page's own thread, as a file has no address a module worker could be loaded from.
    query: location.search + (location.search ? '&' : '?') + 'inline',
    site: 'https://g3rry.com',
    // Until Wallpaper Engine says how many.
    fps: 30,
    get lines() { return Number(settings.lines) || 0; },
    // The stop to open at, or null for the opening view.
    first() { const index = settings.camera === 'tour' ? lens.overview : chosen(); return index === lens.overview ? null : index; },
    ready(page) {
      lens = page;
      apply.time();
      apply.weather();
      apply.sound();
      apply.clock();
    },
    // The clock (clock.js): where it is to be, with the hours to 24 or to 12, at which stop the lens is or is going to,
    // whether it rests there, and in how many seconds the clock goes out: quickly when a click has sent the lens off
    // already. trial: what a test puts in their place.
    get clock() {
      const away = !lens || lens.busy;
      return { style: settings.clock, whole: settings.clock24, at: lens?.stops.find(stop => stop.index === lens.at)?.id, rest: !away && !parted, out: away ? .25 : PARTING, ...host.trial };
    },
    // After every frame, with the seconds since the last.
    tick(delta) {
      host.corner(delta);
      if (lens.busy) { rest = parted = 0; return; }
      rest += delta;
      if (!sent && rest < Math.max(.1, settings.dwell) * 60) return;
      const to = next();
      // The clock goes out first, then the lens sets off.
      if (to !== lens.at && settings.clock !== 'off' && (parted += delta) < PARTING + .1) return;
      sent = false;
      rest = parted = 0;
      if (to !== lens.at) lens.go(to);
    }
  };

  window.wallpaperPropertyListener = {
    applyUserProperties(properties) {
      const changed = Object.keys(settings).filter(name => properties[name] !== undefined && properties[name].value !== settings[name]);
      for (const name of changed) settings[name] = properties[name].value;
      show();
      if (lens) for (const run of new Set(changed.map(name => apply[name]).filter(Boolean))) run();
    },
    applyGeneralProperties(properties) {
      const fps = Number(properties.fps?.value ?? properties.fps);
      if (fps > 0) host.fps = fps;
    },
    setPaused(paused) {
      if (!lens) return;
      lens.sound.hush(paused);
      // Back from behind a game, the sky may have changed.
      if (!paused) lens.refreshSky();
    }
  };
})();
