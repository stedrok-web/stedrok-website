/* Home page hero animation: scroll-driven funnel. Markup is in index.html, styles in css/hero-animation.css. */
(function () {
  'use strict';
  var root = document.getElementById('stedrok-hero');
  if (!root || !window.requestAnimationFrame || !window.Path2D) return;
  var canvas = root.querySelector('.sh-canvas');
  var ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;

  function $(s, el) { return (el || root).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || root).querySelectorAll(s)); }
  var story = $('.sh-story'), stage = $('.sh-stage');
  var s1 = $('.sh-s1'), s2 = $('.sh-s2'), s3 = $('.sh-s3'), cta = $('.sh-cta');
  var field = $('.sh-field'), captions = $('.sh-captions');
  var card2 = $('.sh-card', s2), card3 = $('.sh-card', s3);
  var pct = $('.sh-pct'), gap = $('.sh-gap'), fill = $('.sh-fill'), mP = $('.sh-mark.is-price'), mE = $('.sh-mark.is-est');
  var labels = $$('.sh-mlabel', gap);

  var price = +card2.getAttribute('data-price'), estimate = +card2.getAttribute('data-estimate');
  var discount = Math.round((1 - price / estimate) * 100);
  var START = 0.22, END = 0.78, MID = 0.5;       // two values side by side, not a scale
  pct.textContent = discount + '%';

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var tall = window.matchMedia('(min-height: 560px)');

  /* ---------- where things happen, as a share of the scroll (0 to 1) ---------- */
  var WAVES = [[0.035, 0.115], [0.115, 0.195], [0.195, 0.275], [0.275, 0.35]];
  var GAP_AT = 0.385, NOISE_AT = 0.615, FOLD = [0.69, 0.795], CARD_AT = 0.772, CTA_AT = 0.925;
  // stretches of the timeline that get extra scrolling: [from, to, extra screens] - the gap card, the figures, the result
  var HOLDS = [[0.108, 0.115, 0.22], [0.188, 0.195, 0.22], [0.268, 0.275, 0.22], [0.343, 0.35, 0.16], [0.5, 0.545, 0.8], [0.645, 0.69, 1.2], [0.86, 0.9, 0.7]];
  var KEEP = [5000, 1700, 560, 150, 7];          // dots left after each check
  var SHRINK = [1, 0.83, 0.66, 0.52, 0.4];       // each glass level is narrower
  var SIZE = [1.15, 1.55, 2.3, 3.4, 6];
  var TINT = ['184,212,200', '166,216,194', '146,220,188', '128,219,177', '114,211,166'];

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function seg(p, a, b) { return clamp((p - a) / (b - a)); }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function out(t) { return 1 - Math.pow(1 - t, 4); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

  /* ---------- actors: text and cards play on their own clock, one at a time in each slot,
     so two scenes are never on screen together, however slowly you scroll ---------- */
  function actor(slot, enter, leave, apply) {
    var a = { v: 0, leaving: false, want: false, enter: enter, leave: leave, apply: apply };
    slot.push(a); return a;
  }
  var titles = [], caps = [], bodies = [];

  function lineActor(slot, el, enter) {
    var spans = $$('.sh-line>span', el);
    return actor(slot, enter, 0.24, function (v, leaving) {
      spans.forEach(function (s, i) {
        var e = out(clamp(v * (1 + 0.22 * (spans.length - 1)) - 0.22 * i));
        s.style.transformOrigin = '50% 100%';
        s.style.transform = e >= 1 ? 'none' : 'perspective(700px) translate3d(0,' + ((leaving ? -1 : 1) * (1 - e) * 115).toFixed(2) + '%,0) rotateX(' + ((leaving ? 1 : -1) * (1 - e) * 68).toFixed(1) + 'deg)';
      });
    });
  }
  function riseActor(slot, box, inner, enter) {
    return actor(slot, enter, 0.09, function (v, leaving) {
      var q = 1 - out(v);
      inner.style.transform = q <= 0 ? 'none' : 'perspective(600px) translate3d(0,' + ((leaving ? -1 : 1) * q * 115).toFixed(2) + '%,0) rotateX(' + ((leaving ? 1 : -1) * q * 62).toFixed(1) + 'deg)';
      box.style.visibility = v > 0 ? 'visible' : 'hidden';
    });
  }
  /* a card opens from a single point, and closes back into it: no see-through fade */
  var boxes = {};
  function cardActor(card, key) {
    return actor(bodies, 0.42, 0.22, function (v) {
      var b = boxes[key]; if (!b) return;
      var e = ease(v), x = b.ax - b.x, y = b.ay - b.y;
      var full = Math.sqrt(Math.pow(Math.max(x, b.w - x), 2) + Math.pow(Math.max(y, b.h - y), 2)) + 130;
      var r = lerp(0, full, e);
      card.style.clipPath = v >= 1 ? 'none' : 'circle(' + r.toFixed(1) + 'px at ' + x.toFixed(1) + 'px ' + y.toFixed(1) + 'px)';
      var words = seg(v, 0.38, 0.62);
      for (var i = 0; i < card.children.length; i++) card.children[i].style.opacity = words.toFixed(3);
    });
  }

  var T1 = lineActor(titles, $('.sh-title', s1), 0.7);
  var T2 = lineActor(titles, $('.sh-title', s2), 0.65);
  var T3 = lineActor(titles, $('.sh-title', s3), 0.65);
  var T4 = lineActor(titles, $('.sh-title', cta), 0.8);
  var lede = riseActor(caps, $('.sh-intro', s1), $('.sh-intro>div', s1), 0.5);
  var checks = $$('.sh-checks li').map(function (li) { return riseActor(caps, li, li.firstElementChild, 0.22); });
  var rest = $('.sh-rest');
  var REST = actor([], 0.8, 0.2, function (v) {
    var e = out(clamp(v * 1.4 - 0.4));
    rest.style.clipPath = v >= 1 ? 'none' : 'inset(-10% -10% ' + ((1 - e) * 110 - 10 * e).toFixed(1) + '% -10%)';
    rest.style.transform = e >= 1 ? 'none' : 'perspective(900px) translate3d(0,' + ((1 - e) * 26).toFixed(2) + 'px,0) rotateX(' + ((1 - e) * -22).toFixed(1) + 'deg)';
  });
  /* the sky behind the ending: a short flight over the lake to the mountain, filmed in advance.
     It is only fetched near the end of the story; if it cannot play, the last picture is shown. */
  var sky = $('.sh-dawn'), film = $('.sh-film'), flare = $('.sh-flare'), filmShape = '', rolling = false;
  function still() { sky.classList.add('is-still'); }
  function loadFilm() {
    var shape = stage.clientWidth / stage.clientHeight < 0.9 ? 'port' : 'land';
    if (shape === filmShape) return;
    filmShape = shape; rolling = false; sky.classList.remove('is-still');
    if (navigator.connection && navigator.connection.saveData) { still(); return; }
    film.textContent = ''; film.muted = true;
    ['mp4', 'webm'].forEach(function (type) {
      var s = document.createElement('source');
      s.src = 'img/reveal-' + shape + '.' + type + '?v=20261231r1'; s.type = 'video/' + type;
      if (type === 'webm') s.addEventListener('error', still);
      film.appendChild(s);
    });
    film.load();
  }
  var DAWN = actor([], 0.7, 0.3, function (v) {
    sky.style.opacity = v.toFixed(3);
    sky.style.visibility = v > 0 ? 'visible' : 'hidden';
    if (v > 0 && DAWN.want && !rolling) {
      loadFilm(); rolling = true;
      var went = film.play();
      if (went && went.catch) went.catch(function (e) { if (!e || e.name !== 'AbortError') still(); });
    } else if (v === 0 && rolling) {
      rolling = false; film.pause();
      try { film.currentTime = 0; } catch (e) {}
    }
  });
  var logoBox = $('.sh-logo'), brand = null, tip = $('.sh-tip'), mountain = $('.sh-mountain'), trend = $('.sh-trend'), star = $('.sh-star'), word = $('.sh-word');
  var B = actor([], 0.6, 0.2, function (v) {
    if (brand) brand.style.clipPath = v >= 1 ? 'none' : 'inset(0 ' + ((1 - ease(v)) * 100).toFixed(1) + '% 0 0)';
  });
  var CLIMB = [[53, 236], [107, 201], [123, 209], [171, 155], [208, 182], [236, 138], [294, 47], [304, 36]];
  var LOGO = actor([], 3.2, 0.25, function (v) {
    var up = out(seg(v, 0, 0.3)), run = ease(seg(v, 0.18, 0.72)), pop = seg(v, 0.7, 0.86), name = out(seg(v, 0.7, 0.96));
    var lit = seg(v, 0.71, 0.9), flash = Math.sin(Math.PI * seg(v, 0.71, 0.93));
    flare.style.opacity = v >= 1 ? '' : lit.toFixed(3);
    flare.style.transform = v >= 1 ? 'none' : 'scale(' + (0.3 + 0.7 * out(lit) + 0.35 * flash).toFixed(3) + ')';
    logoBox.classList.toggle('is-lit', v >= 0.86);
    logoBox.style.transform = v >= 1 ? 'none' : 'perspective(700px) rotateY(' + ((1 - out(seg(v, 0, 0.45))) * -58).toFixed(1) + 'deg) rotateX(' + ((1 - out(seg(v, 0, 0.45))) * 16).toFixed(1) + 'deg)';
    mountain.style.clipPath = v >= 1 ? 'none' : 'inset(' + ((1 - up) * 100).toFixed(1) + '% 0 0 0)';
    trend.style.clipPath = v >= 1 || run >= 1 ? 'none' : 'inset(-10% ' + (100 - (53 + 251 * run) / 4.2).toFixed(1) + '% -10% 0)';
    trend.style.visibility = v > 0.12 ? '' : 'hidden';          // no stray line end before the climb starts
    var back = pop <= 0 ? 0 : 1 + 2.7 * Math.pow(pop - 1, 3) + 1.7 * Math.pow(pop - 1, 2);
    star.style.transform = v >= 1 ? 'none' : 'scale(' + back.toFixed(3) + ')';
    word.style.clipPath = v >= 1 ? 'none' : 'inset(0 ' + ((1 - name) * 100).toFixed(1) + '% 0 0)';
    var x = 53 + 251 * run, i = 1;
    while (i < CLIMB.length - 1 && CLIMB[i][0] < x) i++;
    var p0 = CLIMB[i - 1], p1 = CLIMB[i];
    tip.setAttribute('cx', x.toFixed(1));
    tip.setAttribute('cy', lerp(p0[1], p1[1], clamp((x - p0[0]) / (p1[0] - p0[0]))).toFixed(1));
    tip.setAttribute('r', (17 * seg(v, 0.14, 0.24) * (1 - seg(v, 0.72, 0.8))).toFixed(1));
  });
  var F = actor(bodies, 0.5, 0.24, function () {});   // the funnel (drawn on canvas)
  var C2 = cardActor(card2, 'two');
  var N = actor(bodies, 0.45, 0.25, function () {});  // the wall of figures
  var C3 = cardActor(card3, 'three');
  var everyone = titles.concat(caps, bodies, [REST, B, LOGO, DAWN]);

  var open = 0;                                        // the gap opening, 0 to 1
  function cast(p) {
    var t = p < GAP_AT ? T1 : p < NOISE_AT ? T2 : p < CTA_AT ? T3 : T4;
    var c = p < WAVES[0][0] ? lede : p < WAVES[1][0] ? checks[0] : p < WAVES[2][0] ? checks[1] : p < WAVES[3][0] ? checks[2] : p < GAP_AT ? checks[3] : null;
    var b = p < GAP_AT ? F : p < NOISE_AT ? C2 : p < CARD_AT ? N : p < CTA_AT ? C3 : null;
    titles.forEach(function (a) { a.want = a === t; });
    caps.forEach(function (a) { a.want = a === c; });
    bodies.forEach(function (a) { a.want = a === b; });
    REST.want = LOGO.want = p >= CTA_AT && C3.v === 0;   // never on top of the card
    B.want = p < CTA_AT;
    DAWN.want = p >= CTA_AT - 0.012;
    if (p > NOISE_AT) loadFilm();
  }
  function direct(p, dt, instant) {
    cast(p);
    var busy = false;
    [titles, caps, bodies, [REST], [B], [LOGO], [DAWN]].forEach(function (slot) {
      var free = slot.every(function (a) { return a.want || a.v === 0; });
      slot.forEach(function (a) {
        var to = a.want ? 1 : 0;
        if (instant) a.v = to;
        else if (a.want) { if ((free || (a === C3 && p > 0.772 && C2.v === 0)) && !(a === C3 && LOGO.v > 0)) { a.leaving = false; a.v = Math.min(1, a.v + dt / a.enter); } }
        else if (a.v > 0) { a.leaving = true; a.v = Math.max(0, a.v - dt / a.leave); }
        if (a.v !== to) busy = true;
      });
    });
    var to = p >= GAP_AT + 0.02 && p < NOISE_AT && C2.v > 0.35 ? 1 : p >= NOISE_AT && C2.v > 0 ? 1 : 0;
    if (instant) open = p >= GAP_AT + 0.02 && p < NOISE_AT ? 1 : 0;
    else if (open < to) open = p >= NOISE_AT ? 1 : Math.min(to, open + dt / 0.75);   // never leaves showing a half-counted figure
    else if (open > to) open = Math.max(to, open - dt / 0.4);
    if (C2.want && open !== 1) busy = true;
    everyone.forEach(function (a) { a.apply(a.v, a.leaving); });
    return busy;
  }

  /* ---------- the funnel: 5,000 dots in a sunflower spiral over four panes of glass ---------- */
  var W = 0, H = 0, dpr = 1, geo = null, dots = [], noise = [], mid = { x: 0, y: 0 };

  /* position inside the stage, ignoring transforms */
  function offset(el) {
    var x = 0, y = 0, n = el;
    while (n && n !== stage) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return { x: x, y: y, w: el.offsetWidth, h: el.offsetHeight };
  }

  function buildDots() {
    var R = rng(20261), i, k, GOLD = Math.PI * (3 - Math.sqrt(5));
    function spiral(n) {
      var a = [];
      for (var j = 0; j < n; j++) a.push({ u: Math.sqrt((j + 0.5) / n), a: j * GOLD });
      return a;
    }
    var seven = [{ u: 0, a: 0 }];
    for (i = 0; i < 6; i++) seven.push({ u: 0.66, a: i * Math.PI / 3 });
    dots = spiral(KEEP[0]).map(function (s) { return { at: [s], last: 0, j: R() }; });
    var alive = dots.slice();
    for (k = 1; k < 5; k++) {
      var pool = alive.slice();
      for (i = pool.length - 1; i > 0; i--) { var j = (R() * (i + 1)) | 0, t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
      pool.length = KEEP[k];
      pool.sort(function (a, b) { return a.at[k - 1].u - b.at[k - 1].u; });
      var seats = k === 4 ? seven : spiral(KEEP[k]);
      pool.forEach(function (d, n) { d.at[k] = seats[n]; d.last = k; });
      alive = pool;
    }
    dots.forEach(function (d) {
      d.at.forEach(function (s) { s.c = Math.cos(s.a); s.s = Math.sin(s.a); });
    });
  }

  /* the figures of scene 3 sit on three depths; each is drawn once, then only moved */
  function buildNoise() {
    var R = rng(90125), head = offset($('.sh-title', s3)), font = getComputedStyle(root).fontFamily;
    var body = { y: head.y + head.h + 8 }; body.h = H - body.y - 16;   // everything under the headline
    var small = W < 600 ? 0.78 : 1;
    var lead = ['ROIC ', 'ROE ', 'P/E ', 'EV/EBITDA ', 'D/E ', 'FCF ', 'P/B ', 'PEG ', 'RSI ', 'Z '], n0 = 0;   // the big ones: each metric once before any repeats
    var kinds = ['P/E ', 'P/B ', 'ROE ', 'ROIC ', 'D/E ', 'PEG ', 'RSI ', 'FCF ', 'Z ', 'EV/EBITDA '];
    var area = Math.min(1.25, W * body.h / 600000);
    var layers = [{ n: 12, size: 30, alpha: 1, soft: 1, pace: 80 }, { n: 36, size: 19, alpha: 0.78, soft: 1, pace: 66 }, { n: 70, size: 13.5, alpha: 0.52, soft: 1, pace: 52 }];   // nearest first, so it gets room
    var placed = [];
    noise = [];
    var card3At = offset(card3); mid = { x: W / 2, y: card3At.y + card3At.h / 2 };
    var big = W >= 1900 && H >= 900 ? 1.35 : 1;
    layers.forEach(function (L) {
      L.size *= small * big;
      var want = Math.round(L.n * Math.max(W < 600 ? 0.8 : 0.6, area)), made = 0, tries = 0;
      while (made < want && tries++ < 3000) {
        var turn = R() * 6.2832, far = Math.pow(R(), 0.62);      // denser in the middle, thinning out
        var top = body.y + 44 + L.size + L.pace * 0.44, foot = body.y + body.h - L.size;
        var x = W / 2 + Math.cos(turn) * far * Math.min(W * 0.5 - L.size * 3.3, big > 1 ? Math.min(W * 0.36, 1000) : 660), y = (top + foot) / 2 + Math.sin(turn) * far * (foot - top) * 0.52, near = L.size * 3.1;
        var kind = kinds[R() * kinds.length | 0], text;
        if (L.alpha === 1) kind = lead[n0 % lead.length];
        if (L.alpha < 1 && R() < 0.1) text = null;
        else text = kind + (kind === 'RSI ' ? (20 + R() * 60).toFixed(0) : kind === 'ROE ' || kind === 'ROIC ' || kind === 'FCF ' ? (R() * 30).toFixed(1) + '%' : (R() * (kind === 'P/E ' ? 40 : 6)).toFixed(2));
        ctx.font = L.size + 'px ' + font;
        var half = (text ? ctx.measureText(text).width : L.size * 5) / 2;
        var side = Math.max(30, W * 0.06); x = Math.max(side + half, Math.min(W - side - half, x));
        var z = (L.alpha === 1 ? 80 : L.alpha > 0.6 ? 0 : -100) + (R() - 0.5) * 30;
        var seen = [[-0.14, 0], [-0.07, 0.11], [0.02, 0.21]].map(function (view) {   // as the camera will show it: [swing, drift]
          var lens = 1100, X = (x - W / 2) * (lens - z) / lens, cs = Math.cos(view[0]), sn = Math.sin(view[0]), k = lens / (lens - (-X * sn + z * cs));
          var mY = mid.y, dy = y - view[1] * L.pace * 2 - mY;
          return { x: W / 2 + (X * cs + z * sn) * k, y: mY + dy * k * (lens - z) / lens, half: half * k, size: L.size * k };
        });
        if (seen.some(function (a) { return a.x - a.half < 10 || a.x + a.half > W - 10; })) continue;
        if (placed.some(function (q) { return seen.some(function (a, i) { var b = q[i]; return Math.abs(a.x - b.x) < a.half + b.half + 8 && Math.abs(a.y - b.y) < (a.size + b.size) * 0.7; }); })) continue;
        if (L.alpha === 1) n0++;
        var w = L.size * 9, h = L.size * 1.8;
        var sharp = document.createElement('canvas'); sharp.width = w * dpr; sharp.height = h * dpr;
        var g = sharp.getContext('2d'); g.scale(dpr, dpr);
        g.fillStyle = g.strokeStyle = 'rgb(206,232,219)'; g.textAlign = 'center'; g.textBaseline = 'middle';
        if (text) { g.font = L.size + 'px ' + font; g.fillText(text, w / 2, h / 2); }
        else {
          g.beginPath(); g.lineWidth = L.size / 12; var yy = h / 2;
          for (var i = 0; i < 14; i++) { yy += (R() - 0.5) * L.size * 0.5; var xx = w * 0.22 + i * w * 0.043; i ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
          g.stroke();
        }
        var img = sharp;
        if (L.soft > 1) {   // depth of field: shrink, then let the browser smooth it back up
          img = document.createElement('canvas'); img.width = Math.ceil(sharp.width / L.soft); img.height = Math.ceil(sharp.height / L.soft);
          var s = img.getContext('2d'); s.imageSmoothingQuality = 'high'; s.drawImage(sharp, 0, 0, img.width, img.height);
        }
        placed.push(seen); made++;
        noise.push({ img: img, x: x, y: y, z: z, w: w, h: h, alpha: L.alpha, pace: L.pace });
      }
    });
    noise.reverse();                                             // paint the far ones first
    var cardAt = offset(card3);
    mid = { x: W / 2, y: cardAt.y + cardAt.h / 2 };
    boxes.noiseTop = body.y;
  }

  function measure() {
    var f = offset(field), c = offset(captions), title = offset($('.sh-title', s1));
    var room = c.y + c.h - f.y - (W < 600 ? 96 : 104);          // height left for the funnel above its caption
    var R = Math.min(W * 0.465, W >= 1900 ? 680 : 500, room * 1.2);
    var tilt = Math.max(0.36, Math.min(0.8, room * 0.82 / (2 * R)));
    var introY = offset($('.sh-intro', s1)).y, above = introY - f.y - 8;           // space over the paragraph and buttons
    geo = { introY: introY, cx: W / 2, cy: f.y + room / 2 + 6, cy0: f.y + Math.max(40, above) / 2, s0: Math.max(0.3, Math.min(1, above / (2 * R * tilt * 1.2))), R: R, tilt: tilt, gap: Math.max(R * tilt * 1.2, 150), top: title.y + title.h, capY: c.y };
    var two = offset(card2), three = offset(card3);
    boxes.two = { x: two.x, y: two.y, w: two.w, h: two.h, ax: geo.cx, ay: Math.min(two.y + two.h - 40, Math.max(two.y + 40, geo.cy)) };
    boxes.three = { x: three.x, y: three.y, w: three.w, h: three.h, ax: W / 2, ay: three.y + three.h / 2 };
  }

  function pane(y, rx, alpha, flash) {
    var ry = rx * geo.tilt, cx = geo.cx, g;
    ctx.globalAlpha = alpha;
    g = ctx.createLinearGradient(0, y, 0, y + ry + 10);                      // the edge of the glass
    g.addColorStop(0, 'rgba(150,220,190,0)'); g.addColorStop(1, 'rgba(150,220,190,.16)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, y + 9, rx, ry, 0, 0, Math.PI); ctx.ellipse(cx, y, rx, ry, 0, Math.PI, 0, true); ctx.fill();
    g = ctx.createLinearGradient(cx - rx, y - ry, cx + rx * 0.6, y + ry);    // the face, lit from the upper left
    g.addColorStop(0, 'rgba(205,246,228,.11)'); g.addColorStop(0.5, 'rgba(160,226,198,.035)'); g.addColorStop(1, 'rgba(160,226,198,.09)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, y, rx, ry, 0, 0, 6.2832); ctx.fill();
    g = ctx.createLinearGradient(0, y - ry, 0, y + ry);                      // the rim
    g.addColorStop(0, 'rgba(200,240,222,.14)'); g.addColorStop(1, 'rgba(220,255,240,' + (0.55 + flash * 0.4).toFixed(2) + ')');
    ctx.strokeStyle = g; ctx.lineWidth = 1.2 + flash; ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawFunnel(p, time) {
    var v = F.v; if (v <= 0 || !geo) return;
    var gone = ease(1 - v), w = [], e = [], k, i, cam = 0;
    for (k = 0; k < 4; k++) { w[k] = seg(p, WAVES[k][0], WAVES[k][1]); e[k] = ease(seg(w[k], 0.12, 0.95)); cam += e[k]; }
    var still = clamp(time / 5), turn = 0.55 * (1 - Math.pow(1 - still, 3)) + p * 2.4;   // drifts, then rests
    var swell = 1 + 0.012 * Math.sin(time * 2.1) * (1 - still);
    var ct = Math.cos(turn), st = Math.sin(turn);
    var settle = ease(seg(p, 0.028, 0.095)), size0 = lerp(geo.s0, 1, settle), mid0 = lerp(geo.cy0, geo.cy, settle);
    var R = geo.R * swell * size0, unit = Math.max(0.82, Math.min(1.12, geo.R / 430));
    var levelY = []; for (k = 0; k < 5; k++) levelY[k] = mid0 + (k - cam) * geo.gap;
    function levelAlpha(k) { var d = k - cam; return d >= 0 ? clamp(1 - d * 1.15) : clamp(1 + d * 0.82); }

    ctx.save();
    if (gone) { ctx.translate(geo.cx, geo.cy); ctx.scale(1 - gone * 0.92, 1 - gone * 0.92); ctx.translate(-geo.cx, -geo.cy); }
    for (k = 1; k < 5; k++) {
      var appear = out(seg(w[k - 1], 0, 0.45)); if (appear <= 0) continue;
      pane(levelY[k], R * SHRINK[k] * 1.1 * (0.9 + 0.1 * appear), Math.max(levelAlpha(k), appear * 0.55 * clamp(1 - (k - cam))) * appear * v, Math.sin(Math.PI * seg(w[k - 1], 0.55, 1)));
    }

    /* dots are grouped by size, shade and colour, so 5,000 of them cost a few dozen strokes */
    var groups = {}, hero = null;
    function put(x, y, r, a, tint, j) {
      var rq = Math.floor(r * 2 + j), aq = Math.floor(a * 6 + (j * 7.31) % 1); if (aq <= 0 || rq <= 0) return;
      var key = tint * 100000 + rq * 100 + aq, g = groups[key];
      if (!g) g = groups[key] = { path: new Path2D(), w: rq, a: aq / 6, tint: tint };
      g.path.moveTo(x, y); g.path.lineTo(x + 0.01, y);
    }
    for (i = 0; i < dots.length; i++) {
      var d = dots[i], L = 0, t = 0;
      while (L < 4) {                                   // how far down this dot has got
        var next = w[L]; if (next <= 0) break;
        var turnT = clamp(next * 1.55 - d.at[L].u * 0.55);   // waves spread outwards from the middle
        if (d.last > L) { if (turnT >= 1) { L++; continue; } t = turnT; }
        else t = turnT;
        break;
      }
      var s = d.at[L], c = s.c * ct - s.s * st, sn = s.s * ct + s.c * st;
      var rad = R * SHRINK[L] * s.u, x3 = rad * c, z3 = rad * sn, y = levelY[L], size = SIZE[L], alpha = levelAlpha(L), tint = L;
      var front = 0.5 + 0.5 * sn * s.u;
      if (t > 0 && d.last > L) {                        // falling through to the next pane
        var f = ease(t), q = d.at[L + 1], c2 = q.c * ct - q.s * st, s2n = q.s * ct + q.c * st, r2 = R * SHRINK[L + 1] * q.u;
        x3 = lerp(x3, r2 * c2, f); z3 = lerp(z3, r2 * s2n, f);
        y = lerp(levelY[L], levelY[L + 1], t * t * (3 - 2 * t));
        size = lerp(size, SIZE[L + 1], f); alpha = lerp(alpha, Math.max(levelAlpha(L + 1), 0.85), f);
        front = lerp(front, 0.5 + 0.5 * s2n * q.u, f); tint = L + 1;
      } else if (t > 0) { alpha *= 1 - t; size *= 1 - 0.6 * t; }   // held back: it dims and stays behind
      if (alpha <= 0.02) continue;
      var near = 1 + z3 / (geo.R * size0) * 0.16;
      var px = geo.cx + x3 * near, py = y + z3 * geo.tilt * near - 2;
      if (L === 4 && s.u === 0) { hero = { x: px, y: py, r: size * unit }; continue; }
      var shine = alpha * (0.42 + 0.58 * front);
      if (L === 0 && t === 0 && time < 4) {
        var born0 = out(clamp((time * 1.5 + 0.5 - s.u) / 0.5));
        shine = shine * born0 * 0.85 + born0 * Math.max(0, 1 - Math.abs(s.u * c - (time * 1.25 - 2.6)) * 3.2) * 0.55;
        size *= 0.4 + 0.6 * born0;
      } else if (L === 0 && t === 0) shine *= 0.85;
      put(px, py, size * unit * near, Math.min(1, shine), tint, d.j);
    }
    ctx.lineCap = 'round';
    for (var key in groups) {
      var g = groups[key];
      ctx.strokeStyle = 'rgb(' + TINT[g.tint] + ')'; ctx.lineWidth = g.w; ctx.globalAlpha = g.a * v; ctx.stroke(g.path);
    }
    ctx.restore();
    if (hero) {                                         // one survivor carries the story on
      var hx = lerp(hero.x, boxes.two.ax, gone), hy = lerp(hero.y, boxes.two.ay, gone);
      ctx.globalAlpha = 1; ctx.fillStyle = '#8fe6bd'; ctx.beginPath(); ctx.arc(hx, hy, hero.r * (1 + gone * 0.5), 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawNoise(p) {
    var v = N.v; if (v <= 0) return;
    var c = seg(p, FOLD[0], FOLD[1]), drift = -((p - NOISE_AT) + 0.14 * seg(p, 0.645, 0.69));   // keeps moving while it is held
    var reach = Math.sqrt(mid.x * mid.x + 90000);
    var swing = lerp(-0.14, 0.1, seg((p - NOISE_AT) + 0.14 * seg(p, 0.645, 0.69), 0, 0.3)), cs = Math.cos(swing), sn = Math.sin(swing), lens = 1100, dolly = (1 - out(v)) * 700;
    for (var i = 0; i < noise.length; i++) {
      var n = noise[i], dx = n.x - mid.x, y0 = n.y + drift * n.pace * 2, dy = y0 - mid.y;
      var far = clamp(Math.sqrt(dx * dx + dy * dy) / reach);
      var t = ease(clamp(c * 1.45 - far * 0.45));
      var a = n.alpha * out(v) * (1 - t * t * t); if (a <= 0.01) continue;
      var X = dx * (lens - n.z) / lens, depth = -X * sn + n.z * cs - dolly - t * 500, s = lens / (lens - depth);   // perspective
      var px = (X * cs + n.z * sn) * s, py = dy * s * (lens - n.z) / lens, spin = t * t * 1.6, c1 = Math.cos(spin), s1n = Math.sin(spin);
      var k = lerp(1, 0.08, t) * s, x = mid.x + (px * c1 - py * s1n) * (1 - t), y = mid.y + (px * s1n + py * c1) * (1 - t);
      ctx.globalAlpha = a; ctx.drawImage(n.img, x - n.w * k / 2, y - n.h * k / 2, n.w * k, n.h * k);
    }
    ctx.globalAlpha = 1;
  }

  /* a card floats in space: it swings in from a tilt, keeps turning slowly as you scroll,
     and what is printed on it sits at slightly different depths */
  function float(actorOf, card, p, from, to, hold) {
    var v = actorOf.v; if (v <= 0) return;
    var q = 1 - out(v), t = 0.25 * seg(p, from, to) + 0.75 * seg(p, hold[0] - 0.02, hold[1] + 0.01), m = W < 900 ? 0.5 : 1, ry = (lerp(-11, 11, t) - q * 24) * m, rx = lerp(6, -4, t) + q * 30;
    card.style.transform = 'perspective(1100px) translate3d(0,' + (q * 34).toFixed(1) + 'px,0) rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg) scale(' + (0.94 + 0.06 * out(v)).toFixed(4) + ')';
    var key = Math.round(rx) + ',' + Math.round(ry);
    if (card.getAttribute('data-tilt') === key && card.style.boxShadow) return;
    card.setAttribute('data-tilt', key); rx = Math.round(rx); ry = Math.round(ry); t = Math.round(t * 24) / 24;
    card.style.boxShadow = (-ry * 2.2).toFixed(1) + 'px ' + (30 + rx * 1.6).toFixed(1) + 'px 70px rgba(0,0,0,.55), ' + (-ry * 0.45).toFixed(1) + 'px ' + (rx * 0.5 + 3).toFixed(1) + 'px 0 rgba(118,190,160,.16)';   // the lit edge gives it thickness
    card.style.setProperty('--gx', (15 + 70 * t).toFixed(1) + '%');          // a reflection that travels across the glass
    for (var i = 0; i < card.children.length; i++) {
      var depth = [0.35, 1, 0.75, 0.5, 0.3][Math.min(i, 4)];
      card.children[i].style.transform = 'translate3d(' + (ry * depth * 0.7).toFixed(2) + 'px,' + (-rx * depth * 0.6).toFixed(2) + 'px,0)';
    }
  }

  /* the bright edge of a card as it opens or closes */
  function drawRing(a, b) {
    if (a.v <= 0 || !b || ease(a.v) >= 0.5) return;
    var e = ease(a.v), full = Math.sqrt(b.w * b.w + b.h * b.h) / 2 + 130;
    ctx.strokeStyle = 'rgb(143,230,189)'; ctx.lineWidth = 2; ctx.globalAlpha = (1 - e * 2) * 0.9;
    ctx.beginPath(); ctx.arc(b.ax, b.ay, 6 + full * e, 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1;
  }

  /* wipe the canvas beyond "solid", fading in to nothing at "clear" */
  function erase(solid, clear) {
    var g = ctx.createLinearGradient(0, solid, 0, clear);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = g;
    if (clear > solid) ctx.fillRect(0, 0, W, clear); else ctx.fillRect(0, clear, W, H - clear);
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ---------- drawing one frame ---------- */
  function render(p, time) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawFunnel(p, time);
    if (F.v > 0) {
      var cam = 0; for (var k = 0; k < 4; k++) cam += ease(seg(seg(p, WAVES[k][0], WAVES[k][1]), 0.12, 0.95));
      var lo = Math.floor(cam), width = lerp(SHRINK[lo], SHRINK[Math.min(4, lo + 1)], cam - lo);
      var y = Math.min(geo.capY, geo.cy + geo.R * width * 1.1 * geo.tilt + 30);
      captions.style.transform = 'translate3d(0,' + (y - geo.capY).toFixed(1) + 'px,0)';   // caption stays with the action
      if (p < GAP_AT) erase(y + 4, y - 26);              // panes rising from below never cross the words
      erase(geo.top + 2, geo.top + 62);                  // nor slide under the headline
      if (lede.v > 0.5 && p > 0.02) erase(geo.introY + 2, geo.introY - 16);   // nor over the opening paragraph
    }
    float(C2, card2, p, GAP_AT, NOISE_AT, HOLDS[4]); float(C3, card3, p, CARD_AT, CTA_AT, HOLDS[6]);
    drawNoise(p);
    if (N.v > 0) erase(boxes.noiseTop - 6, boxes.noiseTop + 56);
    drawRing(C2, boxes.two); drawRing(C3, boxes.three);

    var a1 = lerp(MID, START, out(open)), b1 = lerp(MID, END, out(open));
    mP.style.transform = 'translate3d(' + ((a1 - START) * gw).toFixed(2) + 'px,0,0)';
    mE.style.transform = 'translate3d(' + ((b1 - END) * gw).toFixed(2) + 'px,0,0)';
    fill.style.transform = 'scaleX(' + out(open).toFixed(4) + ')';
    labels[0].style.opacity = labels[1].style.opacity = seg(open, 0.3, 0.6).toFixed(3);
    var shown = Math.round(discount * out(open)) + '%';
    if (pct.textContent !== shown) pct.textContent = shown;
  }

  /* ---------- wiring ---------- */
  var gw = 0, live = false, current = 0, raf = 0, last = 0, lastClock = 0, born = 0;
  function clock() {
    var t = root.getAttribute('data-time');          // lets a recorder step time by hand
    return t !== null ? +t : (performance.now() - born) / 1000;
  }
  function progress() {
    var r = story.getBoundingClientRect(), top = parseFloat(getComputedStyle(stage).top) || 0;
    var all = Math.max(1, r.height - stage.offsetHeight), h = stage.offsetHeight, extra = 0, i;
    for (i = 0; i < HOLDS.length; i++) extra += HOLDS[i][2] * h;
    var rest = Math.max(1, all - extra), u = clamp((top - r.top) / all) * all;    // rest = the timeline without the extras
    var p0 = 0, u0 = 0;
    for (i = 0; i < HOLDS.length; i++) {
      var from = HOLDS[i][0], to = HOLDS[i][1], lead = (from - p0) * rest, len = (to - from) * rest + HOLDS[i][2] * h;
      if (u < u0 + lead) break;
      u0 += lead; p0 = from;
      if (u < u0 + len) return from + (u - u0) / len * (to - from);
      u0 += len; p0 = to;
    }
    return clamp(p0 + (u - u0) / rest);
  }
  function frame(now) {
    if (!live) { raf = 0; last = 0; return; }       // a frame queued before the layout changed must not hide things again
    var stepped = root.getAttribute('data-time') !== null;
    var dtReal = Math.min(50, now - (last || now - 16)); last = now;
    var time = clock(), dt = Math.max(0, Math.min(0.1, time - lastClock)); lastClock = time;
    var target = progress();
    var k = root.getAttribute('data-smooth') === '0' ? 1 : 1 - Math.exp(-dtReal / 110);
    current += (target - current) * k;
    if (Math.abs(target - current) < 0.0002) current = target;
    var busy = direct(current, dt, false);
    render(current, time);
    var drifting = F.v > 0 && current < WAVES[0][0] && time < 5;
    if (!stepped && (current !== target || busy || drifting)) raf = requestAnimationFrame(frame);
    else { raf = 0; last = 0; }
  }
  function wake() {
    if (!live || raf) return;
    if (root.getAttribute('data-time') === null) lastClock = clock() - 0.016;
    raf = requestAnimationFrame(frame);
  }

  function reset() {
    $$('[style]').forEach(function (el) {
      ['transform', 'clipPath', 'visibility', 'opacity', 'boxShadow', 'transformOrigin'].forEach(function (p) { el.style[p] = ''; });
    });
    pct.textContent = discount + '%';
  }
  var allowed, allowedAt = -1;
  function tallEnough() {
    if (window.innerWidth !== allowedAt || !window.matchMedia('(pointer: coarse)').matches) { allowedAt = window.innerWidth; allowed = tall.matches; }
    return allowed;
  }
  function layout() {
    var was = live;
    live = !reduce.matches && tallEnough();
    root.classList.toggle('is-live', live);
    if (!live) { if (was) reset(); return; }
    if (was) reset();
    // the site header is not sticky: keep the first screen clear of whatever height it has here
    root.style.setProperty('--fold', Math.max(0, Math.round(root.getBoundingClientRect().top + window.scrollY)) + 'px');
    W = stage.clientWidth; H = stage.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    gap.style.setProperty('--a', START); gap.style.setProperty('--b', END);
    gw = gap.offsetWidth;
    fill.style.transformOrigin = '50% 50%';
    measure(); buildDots(); buildNoise();
    if (filmShape) loadFilm();
    if (!born) born = performance.now();
    current = progress(); lastClock = clock();
    direct(current, 0, true);
    render(current, lastClock);
    wake();
  }

  var timer;
  function resized() {
    if (live && stage.clientWidth === W && stage.clientHeight === H) return;       // mobile toolbars don't change the stage
    clearTimeout(timer); timer = setTimeout(layout, 120);
  }
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('resize', resized);
  if (reduce.addEventListener) { reduce.addEventListener('change', layout); tall.addEventListener('change', layout); }
  window.addEventListener('pageshow', wake);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) wake(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout); else layout();
})();
