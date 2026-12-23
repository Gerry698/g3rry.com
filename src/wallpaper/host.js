// The mountain as a desktop wallpaper: what Wallpaper Engine's settings say, handed to the page (src/mountain/main.js,
// `host`). A classic script in the <head>, so the listener is there when Wallpaper Engine looks for it and the settings
// are in before the mountain is built. scripts/wallpaper.mjs puts the two together; the settings themselves, with their
// words, are in project.mjs.
(() => {
  const root = document.documentElement;
  // js: the mark the styles wait for (the site's veil.js sets it there).
  root.classList.add('js', 'wallpaper');

  const settings = { camera: 'stay', stage: 'overview', turning: 20, dwell: 3, offtrail: true, time: 'live', hour: 12, weather: 'live', strength: 70, readout: true, route: true, sound: 'off', musicvolume: 60, clock: 'sky', clock24: true, textsize: 100, lines: '1440' };
  let lens = null;     // the page's side, once the mountain is built
  let rest = 0;        // seconds at rest at this stop
  let sent = false;    // a setting has just asked for another view: go at once, not when the rest is over
  let parted = 0;      // seconds since the clock was told to go out for the next flight
  const PARTING = .8;  // seconds it takes to go out then
  const NAMING = 14e3; // milliseconds the stops and the readout say what they are, at the start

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
    const wide = innerWidth * dots, high = innerHeight * dots, fit = Math.min(wide / 1920, high / 1080);
    // In a small window (a preview) all of it shrinks rather than run into itself; enlarged by the setting, it stops
    // where the line of stops would no longer fit.
    const own = fit < 1 ? Math.max(.4, Math.min(1, high / 700, wide / 1100)) : fit;
    const ui = Math.min(own * settings.textsize / 100, Math.max(own, Math.min(high / 700, wide / 1100))) / dots;
    root.style.setProperty('--ui', ui.toFixed(3));
    // Under 1080 lines the stops come down to where the clock in the corner stands: it moves aside (host.css).
    root.classList.toggle('is-short', settings.route && innerHeight / ui < 1070);
  };
  addEventListener('resize', show);
  show();

  // A drag whose end never arrives (let go over another window) would hold on for ever: it ends when the mouse moves
  // with no button down, if this mouse has ever said that one was, or else after eight seconds.
  let held = null;
  const letGo = () => {
    const { target, pointerId, timer } = held;
    clearTimeout(timer);
    held = null;
    target.dispatchEvent(new PointerEvent('pointercancel', { pointerId, bubbles: true }));
  };
  addEventListener('pointerdown', event => {
    if (held) letGo();
    held = { target: event.target, pointerId: event.pointerId, pressed: false, timer: setTimeout(letGo, 8e3) };
  }, true);
  let still = { x: 0, y: 0, since: 0 }, carrying = false;
  addEventListener('pointermove', event => {
    if (Math.hypot(event.clientX - still.x, event.clientY - still.y) > 6) still = { x: event.clientX, y: event.clientY, since: performance.now() };
    carrying = !held && event.buttons !== 0;
    if (!held) return;
    if (event.buttons) held.pressed = true;
    else if (held.pressed) letGo();
  }, true);
  const done = () => { clearTimeout(held?.timer); held = null; };
  addEventListener('pointercancel', done, true);
  // In the editor's preview a click arrives as its end alone, with no press before it, and the browser makes no click of
  // that (measured with a real mouse, 2026-12-22). The press and the click are put back; but not for the end of
  // something dragged here from elsewhere, where the mouse was on its way until just now.
  addEventListener('pointerup', event => {
    const { target, clientX, clientY, pointerId } = event;
    const whole = held || event.button !== 0 || !event.isTrusted || carrying || performance.now() - still.since < 60;
    if (whole) { done(); return; }
    const at = { clientX, clientY, button: 0, bubbles: true, cancelable: true, view: window };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerId, pointerType: 'mouse', isPrimary: true, buttons: 1 }));
    done();
    setTimeout(() => {
      if (target.matches('input[type="range"]')) {
        const box = target.getBoundingClientRect(), low = Number(target.min), high = Number(target.max);
        target.value = low + (high - low) * (clientX - box.left) / box.width;
        target.dispatchEvent(new Event('input', { bubbles: true }));
      }
      target.dispatchEvent(new MouseEvent('click', { ...at, detail: 1 }));
    });
  }, true);

  // A second click on the same spot straight after the first is not a second wish (a double click out of habit on a
  // desktop, or one click that Wallpaper Engine hands over twice): a stop would be left again as soon as it was chosen,
  // the sky menu closed as it opened. The buttons that step are for pressing fast. A label's click goes on to its input,
  // which is another target.
  let clicked = null;
  addEventListener('click', event => {
    const { target, clientX: x, clientY: y } = event, now = performance.now(), before = clicked;
    const spot = target.closest?.('button, a') || target;
    clicked = { spot, x, y, now };
    if (before?.spot !== spot || Math.hypot(x - before.x, y - before.y) > 8 || now - before.now > (spot.matches('[data-step], [data-orbit]') ? 60 : 500)) return;
    event.stopImmediatePropagation();
    event.preventDefault();
  }, true);
  addEventListener('click', event => {
    const button = event.target.closest?.('[data-step], [data-orbit], .beyond-whole a');
    if (!button) return;
    event.preventDefault();
    if (!lens) return;
    if (button.matches('a')) lens.go(lens.overview);
    else if (button.dataset.step) lens.step(Number(button.dataset.step));
    else lens.orbit(...button.dataset.orbit.split(' ').map(Number));
  });

  // Nobody closes what they opened on a desktop: left alone, the free camera's panel fades out of the picture (the view
  // stays; the mouse over its place or a click brings it back) and the sky menu closes, so the tour goes on.
  const FADE = 12, CLOSE = 150;  // seconds
  let idle = 0;
  const wake = () => { idle = 0; };
  for (const type of ['pointerdown', 'click', 'input']) addEventListener(type, wake, true);
  addEventListener('pointermove', event => { if (event.target.closest?.('.mountain-almanac, .mountain-freecam')) wake(); }, { capture: true, passive: true });
  function attend(delta) {
    idle += delta;
    root.classList.toggle('is-idle', idle > FADE);
    if (lens.menu && idle > CLOSE) lens.closeMenu();
  }

  // The names beside the stops and the words under the readout show for a while at the start, and then whenever the
  // mouse is near (host.css): what is there to click is learnt once and out of the way after.
  let naming = 0;
  function tell() {
    clearTimeout(naming);
    root.classList.add('is-naming');
    naming = setTimeout(() => root.classList.remove('is-naming'), NAMING);
  }

  const host = window.g3host = {
    // ?debug and the page's other parameters still work when it is opened in a browser. inline: the scene is built on
    // the page's own thread, as a file has no address a module worker could be loaded from.
    query: location.search + (location.search ? '&' : '?') + 'inline',
    site: 'https://g3rry.com',
    // Until Wallpaper Engine says how many.
    fps: 30,
    get lines() { return Number(settings.lines) || 0; },
    get whole() { return settings.clock24; },
    // How fast the lens walks round the mountain and the Heart, against the site's own speed.
    get pace() { return settings.turning / 100; },
    // The whole mountain's own mark on the line of stops (scripts/wallpaper.mjs): lit when the lens is there or on its way.
    mark(whole) {
      const link = document.querySelector('.beyond-whole a');
      if (whole) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    },
    // The stop to open at, or null for the opening view.
    first() { const index = settings.camera === 'tour' ? lens.overview : chosen(); return index === lens.overview ? null : index; },
    ready(page) {
      lens = page;
      host.mark(lens.at === lens.overview);
      apply.time();
      apply.weather();
      apply.sound();
      apply.clock();
      tell();
    },
    // The clock (clock.js): where it is to be, with the hours to 24 or to 12, at which stop the lens is or is going to,
    // whether it rests there, and in how many seconds the clock goes out: quickly when a click has sent the lens off
    // already. trial: what a test puts in their place.
    get clock() {
      const away = !lens || lens.busy, at = lens?.stops.find(stop => stop.index === lens.at)?.id;
      // No room for it in the sky of an upright screen, and no sky at all in the Heart: there it stands in the corner.
      const style = settings.clock === 'sky' && (at === 'heart' || innerWidth < innerHeight) ? 'corner' : settings.clock;
      return { style, whole: settings.clock24, at, rest: !away && !parted, out: away ? .25 : PARTING, ...host.trial };
    },
    // After every frame, with the seconds since the last.
    tick(delta) {
      host.corner(delta);
      attend(delta);
      // The free camera and the sky menu are left as the visitor has them until a setting asks for a view.
      if ((lens.free || lens.menu) && sent) { sent = false; lens.go(next()); return; }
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
      if (lens && (changed.includes('route') || changed.includes('readout'))) tell();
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
      if (!paused) lens.resume();
    }
  };
})();
