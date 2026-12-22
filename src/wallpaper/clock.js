// The clock, in one of two places. In the sky it stands behind the mountain: hours on one side of the peak, minutes on
// the other, so the peak is the colon. It is drawn after the sky and the ground and before the clouds (renderer.js,
// `backdrop`), as far off as the sky itself: the ridges cut into it and the clouds pass in front. In the corner it is a
// line of the page's own over the picture. Either is there only while the lens rests: it goes out before a flight and
// comes up when the flight is over.
(() => {
  const host = window.g3host;
  const IN = 1.8;  // seconds to come up

  const two = n => String(n).padStart(2, '0');
  const rise = (level, up, step, out) => Math.min(1, Math.max(0, level + (up ? step / IN : -step / out)));
  const soft = level => level * level * (3 - 2 * level);

  // The computer's own time, whatever hour the mountain is kept at; put into words once a minute.
  let words = null;
  function read(clock) {
    const now = clock.now ? new Date(clock.now) : new Date(), hours = now.getHours(), minute = Math.floor(now / 60e3) + '/' + clock.whole;
    if (words?.minute !== minute) words = {
      minute,
      pairs: [clock.whole ? two(hours) : String(hours % 12 || 12), two(now.getMinutes())],
      date: now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' }).replace(',', '').toUpperCase()
    };
    return words;
  }
  // The old figures go out before the new ones come in (at once: nobody sees it). set() puts the new ones up.
  function turn(part, text, step, once, set) {
    part.power = once ? 1 : Math.min(1, Math.max(0, part.power + (part.shown === text ? step : -step) * 1.4));
    if (part.shown === text || part.shown && part.power > 0 && !once) return;
    set(text);
    part.shown = text;
  }

  // Where it stands at each stop, in screen heights from the middle of the screen: how tall the digits are, how high
  // their middle is, how far apart the two pairs stand and how far the whole is moved aside to keep the peak between
  // them (at the moon, home).
  const PLACES = {
    overview: { tall: .19, high: .265, apart: .11, aside: 0 },
    trailhead: { tall: .19, high: .325, apart: .6, aside: -.11 },
    photography: { tall: .19, high: .325, apart: .5, aside: -.115 },
    phantom: { tall: .19, high: .25, apart: .08, aside: -.2 },
    tools: { tall: .18, high: .335, apart: .34, aside: -.018 },
    notes: { tall: .19, high: .325, apart: .28, aside: .225 },
    mail: { tall: .19, high: .32, apart: .29, aside: .025 },
    summit: { tall: .19, high: .11, apart: .13, aside: .214 },
    moonward: { tall: .19, high: .085, apart: .17, aside: .203 },
    valley: { tall: .19, high: .235, apart: .1, aside: 0 }
  };

  // Cormorant Garamond's lining figures (weight 500; OFL, LICENSES.txt), as outlines: a canvas cannot ask a font for
  // them. The advance, the left and right edges, the outline, on a grid where a figure is TOP high.
  const TOP = 636, FIGURES = {
    0: [501, 44, 456, 'M251 -13Q188 -13 142 28Q95 68 70 141Q44 214 44 313Q44 411 70 484Q95 557 142 597Q189 637 253 637Q315 637 360 596Q406 556 431 482Q456 409 456 310Q456 212 431 140Q406 67 360 27Q314 -13 251 -13ZM263 3Q301 3 324 37Q348 71 360 137Q371 203 371 298Q371 410 354 482Q338 554 310 588Q281 621 242 621Q204 621 179 586Q154 551 142 484Q129 416 129 320Q129 219 144 148Q160 77 190 40Q220 3 263 3Z'],
    1: [391, 52, 357, 'M62 0Q60 0 60 6Q60 12 62 12Q106 12 130 17Q153 22 163 37Q173 52 173 81V474Q173 534 144 534Q131 534 110 524Q90 513 60 491Q56 489 53 494Q50 499 53 501L232 632Q237 635 239 635Q245 635 245 628V81Q245 52 253 37Q261 22 286 17Q310 12 355 12Q357 12 357 6Q357 0 355 0Q326 0 288 1Q250 2 209 2Q169 2 130 1Q92 0 62 0Z'],
    2: [446, 28, 392, 'M40 0Q36 0 31 8Q26 15 30 18Q82 84 130 143Q177 202 214 256Q250 310 271 361Q292 412 292 462Q292 524 262 556Q231 587 179 587Q129 587 96 560Q62 533 48 484Q47 482 42 483Q37 484 37 486Q37 486 37 487Q51 558 98 597Q146 636 216 636Q291 636 332 594Q372 551 372 486Q372 437 351 389Q330 341 298 296Q265 251 228 210Q191 170 158 135Q126 100 106 73Q104 70 104 68Q105 66 110 66Q194 66 246 68Q299 70 328 76Q358 83 369 97Q380 111 380 135Q380 138 386 138Q392 138 392 135L391 11Q391 7 389 4Q387 0 382 0Z'],
    3: [435, 36, 391, 'M200 -12Q106 -12 37 63Q35 67 40 71Q42 73 44 73Q46 73 47 71Q73 44 108 32Q143 20 175 20Q223 20 252 40Q282 60 295 94Q308 127 308 167Q308 210 293 244Q278 279 240 300Q202 321 134 321Q130 321 130 328Q129 333 131 334Q132 335 134 335Q194 335 228 352Q261 370 274 400Q288 431 288 469Q288 532 258 562Q229 593 180 593Q142 593 104 574Q66 555 48 514Q47 512 42 514Q36 516 37 519Q59 573 106 604Q152 636 213 636Q261 636 295 618Q329 599 348 568Q366 536 366 497Q366 459 348 423Q330 387 296 361Q274 344 246 334Q284 332 313 317Q351 295 371 257Q391 219 391 175Q391 120 366 78Q342 35 299 12Q256 -12 200 -12Z'],
    4: [471, 14, 422, 'M342 81Q342 52 347 37Q352 22 367 17Q382 12 411 12Q413 12 413 6Q413 0 411 0Q390 0 363 1Q336 2 304 2Q266 2 234 1Q201 0 174 0Q171 0 171 6Q171 12 174 12Q216 12 236 16Q256 20 262 35Q268 50 268 81V182Q229 183 185 184Q116 184 22 184Q18 184 15 188Q12 191 15 195L327 630Q329 633 336 632Q342 631 342 626V216Q379 218 418 219Q421 219 422 208Q422 198 422 188Q421 177 418 177Q381 179 342 181ZM268 214V507L68 220Q66 217 67 215Q68 213 73 213Q149 213 206 214Q238 214 268 214Z'],
    5: [447, 48, 400, 'M80 333Q80 333 80 333Q79 333 79 333Q74 333 72 336Q69 339 70 345L102 613Q103 620 105 622Q107 625 115 625Q206 625 256 626Q307 626 330 628Q354 631 362 637Q370 643 375 654Q376 656 381 656Q384 655 385 654Q385 653 385 651L371 571Q369 559 364 556Q358 552 345 552L138 557Q125 557 122 543L100 360Q113 364 132 369Q166 377 208 377Q297 377 348 328Q400 280 400 188Q400 123 374 78Q348 33 303 10Q258 -12 202 -12Q155 -12 118 7Q81 26 49 63Q47 67 52 71Q54 73 56 73Q57 73 58 71Q81 44 114 32Q146 20 181 20Q253 20 286 65Q318 110 318 177Q318 251 282 298Q245 346 166 346Q142 346 118 342Q93 337 80 333Z'],
    6: [492, 58, 448, 'M297 340Q344 340 378 318Q412 295 430 258Q448 221 448 175Q448 121 422 78Q397 36 353 12Q309 -13 252 -13Q188 -13 144 18Q101 48 80 102Q58 157 58 227Q58 299 80 370Q101 440 142 499Q184 558 244 595Q303 632 379 636Q383 636 384 632Q385 627 382 626Q321 611 276 574Q230 536 200 482Q169 429 154 366Q139 304 139 240Q139 194 148 152Q156 110 172 77Q189 44 214 26Q240 7 276 7Q324 7 346 46Q367 84 367 148Q367 223 340 266Q314 308 265 308Q248 308 228 302Q209 296 190 278Q186 276 182 280Q178 283 179 285Q202 313 232 326Q262 340 297 340Z'],
    7: [429, 23, 394, 'M191 22Q186 9 182 4Q178 0 169 0H112Q107 0 104 4Q100 7 102 12L343 550Q345 554 344 555Q343 557 339 557Q254 557 200 556Q145 555 114 551Q83 547 68 540Q53 532 46 520Q40 508 35 489Q34 486 28 487Q24 488 23 490Q23 491 23 492L61 651Q62 654 68 654Q72 653 73 651Q73 651 73 650Q69 634 78 630Q86 625 120 625H385Q390 625 392 620Q395 615 393 612Z'],
    8: [492, 44, 454, 'M316 358Q346 338 375 317Q410 290 432 254Q454 217 454 162Q454 109 426 70Q399 30 352 8Q304 -13 246 -13Q182 -13 136 10Q91 34 68 74Q44 113 44 160Q44 213 70 256Q97 298 138 328Q160 344 181 355Q175 360 168 365Q137 388 118 419Q99 450 99 494Q99 542 123 574Q147 605 184 620Q221 636 259 636Q303 636 336 619Q370 602 388 574Q407 545 407 510Q407 455 370 409Q346 380 316 358ZM152 292Q126 247 126 183Q126 132 144 92Q161 52 194 29Q226 6 270 6Q324 6 354 40Q384 74 384 131Q384 181 362 215Q340 249 306 274Q271 298 234 320Q215 332 197 345Q169 322 152 292ZM298 369Q312 388 321 411Q336 452 336 498Q336 559 309 588Q282 618 241 618Q203 618 183 594Q163 570 163 534Q163 492 182 462Q202 433 234 411Q264 389 298 369Z'],
    9: [489, 44, 433, 'M200 286Q150 286 115 310Q80 333 62 372Q44 411 44 457Q44 511 70 551Q95 591 139 614Q183 636 240 636Q304 636 347 606Q390 576 412 522Q433 468 433 396Q433 325 412 254Q390 184 348 125Q306 66 246 30Q185 -7 107 -12Q106 -12 106 -12Q104 -12 103 -7Q102 -4 103 -2Q104 -1 105 -1Q167 13 214 50Q260 88 291 141Q322 194 337 256Q352 319 352 383Q352 430 344 472Q336 514 320 546Q303 579 277 598Q251 617 216 617Q167 617 146 580Q125 543 125 481Q125 403 154 359Q183 315 234 315Q249 315 266 321Q283 327 302 343Q305 345 309 341Q313 337 311 334Q270 286 200 286Z']
  };

  const W = 704, H = 512, TALL = 400;  // a pair of digits as a picture, and the digits' height in it
  const WIDEST = 1.45;                  // the widest pair, in its own height

  function drawPair(text) {
    const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), ink = canvas.getContext('2d');
    const figures = [...text].map(c => FIGURES[c]), k = TALL / TOP, from = figures[0][1];
    const wide = figures.slice(0, -1).reduce((sum, figure) => sum + figure[0], 0) + figures.at(-1)[2] - from;
    ink.fillStyle = '#fff';
    ink.setTransform(k, 0, 0, -k, (W - wide * k) / 2 - from * k, (H + TALL) / 2);
    for (const [advance, , , outline] of figures) { ink.fill(new Path2D(outline)); ink.translate(advance, 0); }
    return { canvas, wide: wide / TOP };
  }

  function drawDate(text) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 64 }), ink = canvas.getContext('2d');
    ink.font = '500 40px "JetBrains Mono"';
    ink.letterSpacing = '7px';
    ink.fillStyle = '#fff';
    ink.textBaseline = 'middle';
    ink.fillText(text, 2, 34);
    return { canvas, wide: (ink.measureText(text).width - 5) / 64 };  // in the line's own height
  }

  const VERTEX = `#version 300 es
uniform vec4 uRect;  // middle and half size, in the frame's own halves
out vec2 vUv;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUv = vec2(p.x, 1. - p.y);
  // As far off as anything is drawn.
  gl_Position = vec4(uRect.xy + (p * 2. - 1.) * uRect.zw, .999999, 1.);
}`;
  const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uPicture;
uniform vec3 uInk;
uniform vec2 uPower;  // at the head and at the foot
void main() {
  // It stands in the air of the horizon: fainter towards its foot, as the far ranges are.
  float a = texture(uPicture, vUv).a * mix(uPower.x, uPower.y, smoothstep(.12, .88, vUv.y));
  outColor = vec4(uInk * a, a);
}`;

  // A renderer's own copy (renderer.js makes a new one after a lost context).
  host.backdrop = gl => {
    const shader = (type, source) => { const it = gl.createShader(type); gl.shaderSource(it, source); gl.compileShader(it); return it; };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('clock: ' + gl.getProgramInfoLog(program));
    const at = Object.fromEntries(['uRect', 'uPicture', 'uInk', 'uPower'].map(name => [name, gl.getUniformLocation(program, name)]));
    const empty = gl.createVertexArray();
    const picture = () => {
      const handle = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, handle);
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
      return handle;
    };
    const load = (handle, canvas) => {
      gl.bindTexture(gl.TEXTURE_2D, handle);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.generateMipmap(gl.TEXTURE_2D);
    };
    const pairs = [0, 1].map(() => ({ handle: picture(), shown: '', wide: 1, power: 0 })), date = { handle: picture(), shown: '', wide: 1, power: 0 };
    let place = null, last = 0, level = 0, inked = false;

    return common => {
      const clock = host.clock, step = Math.min(.2, Math.max(0, common.uTime - last));
      last = common.uTime;
      // Out of sight it changes places, to where the next view has room for it.
      const unseen = clock.still || !level, goal = PLACES[clock.at] || PLACES.overview;
      if (unseen) place = goal;
      inked ||= document.fonts.check('500 40px "JetBrains Mono"');
      const here = clock.style === 'sky' && inked;
      level = clock.still ? Number(here) : rise(level, here && clock.rest && place === goal, step, clock.out);
      if (!level) return;
      const time = read(clock), seen = soft(level);
      gl.activeTexture(gl.TEXTURE0);
      const put = (part, { canvas, wide }) => { load(part.handle, canvas); part.wide = wide; };
      time.pairs.forEach((text, i) => turn(pairs[i], text, step, unseen, () => put(pairs[i], drawPair(text))));
      turn(date, time.date, step, unseen, () => put(date, drawDate(time.date)));

      const [width, height] = common.uResolution, aspect = width / height;
      // Clear of the camps down the right side, and on a screen too narrow for it, smaller: the gap stays at the peak.
      const { apart, aside, high } = place, tall = Math.min(place.tall, Math.max(.04, (aspect / 2 - Math.min(.12, aspect * .07) - Math.abs(aside) - apart / 2) / WIDEST));
      // White with something of the horizon in it, and fainter the darker the sky: a ghost by night, not a lamp.
      const horizon = common.uHorizon, most = Math.max(...horizon, 1e-4), light = horizon[0] * .3 + horizon[1] * .6 + horizon[2] * .1;
      const day = Math.min(1, light / .45) ** .6 * (1 - common.uSpace), tone = (.55 - .4 * day) * (1 - common.uSpace), white = .8 + .3 * day;
      const power = (.32 + .26 * day) * seen;
      gl.useProgram(program);
      gl.bindVertexArray(empty);
      gl.uniform1i(at.uPicture, 0);
      gl.uniform3fv(at.uInk, horizon.map(c => white * (1 - tone + tone * c / most)));
      const draw = (handle, x, y, halfWide, halfTall, head, foot) => {
        gl.bindTexture(gl.TEXTURE_2D, handle);
        gl.uniform2f(at.uPower, head, foot);
        gl.uniform4f(at.uRect, x / aspect * 2, y * 2, halfWide / aspect * 2, halfTall * 2);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      // A pair's picture is wider than its digits: its place is the digits' own.
      const sides = [aside - apart / 2 - pairs[0].wide * tall / 2, aside + apart / 2 + pairs[1].wide * tall / 2];
      sides.forEach((x, i) => draw(pairs[i].handle, x, high, W / TALL * tall / 2, H / TALL * tall / 2, power * pairs[i].power, power * pairs[i].power * .6));
      // The date over the hours, from their left edge; over a single figure up to its right edge, clear of the peak.
      const small = Math.min(.026, tall * .14), dated = power * 1.35 * date.power, half = pairs[0].wide * tall / 2;
      const left = pairs[0].shown.length > 1 ? sides[0] - half : sides[0] + half - date.wide * small;
      draw(date.handle, left + small * 8, high + tall / 2 + small * 1.15, small * 8, small / 2, dated, dated);
    };
  };

  // In the corner (host.css), after every frame.
  let corner = null, level = 0;
  host.corner = delta => {
    const clock = host.clock, step = Math.min(.2, delta), here = clock.style === 'corner';
    if (!here && !level) return;
    if (!corner) {
      const line = document.createElement('div');
      line.className = 'corner-clock';
      line.innerHTML = '<p><span></span><i>:</i><span></span></p><small></small>';
      document.querySelector('.mountain-stage').after(line);
      corner = { line, parts: [...line.querySelectorAll('span, small')].map(place => ({ place, shown: '', power: 0 })) };
    }
    const unseen = clock.still || !level;
    level = clock.still ? Number(here) : rise(level, here && clock.rest, step, clock.out);
    corner.line.style.opacity = soft(level).toFixed(3);
    if (!level) return;
    const time = read(clock);
    corner.parts.forEach((part, i) => {
      turn(part, [...time.pairs, time.date][i], step, unseen, text => { part.place.textContent = text; });
      part.place.style.opacity = part.power.toFixed(3);
    });
  };
})();
