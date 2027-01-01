/* How It Works: the logo mountain opens into the four pillars as you scroll. Frames are pre-rendered pictures; nothing here touches any data. */
(function () {
  'use strict';
  var fig = document.getElementById('how-mountain');
  if (!fig || !window.requestAnimationFrame || !window.Path2D || !window.IntersectionObserver) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var stage = fig.querySelector('.how-mtn-stage'), cv = document.createElement('canvas'), ctx = cv.getContext('2d');
  if (!ctx) return;
  cv.setAttribute('aria-hidden', 'true');
  var narrow = window.matchMedia('(max-width: 700px)');
  var SETS = {
    p: { w: 720, h: 1200, corners: [[98.8, 441.5], [625.1, 441.8], [82.3, 791.9], [641.7, 791.9]], head: [['Four Checks.', 100], ['One Mountain.', 168]], end: ['One Shortlist.', 120], size: 58, name: 32, q: 24, note: 24, padW: 24, padH: 16, round: 12,
      labels: [[['Value'], ['Is it cheap?'], 108, 430, 283, 447], [['Quality'], ['Is it good?'], 612, 540, 498, 556],
        [['Resilience'], ['Can it cope?'], 93, 650, 196, 668], [['Price', 'Context'], ['Where is', 'the price?'], 642, 735, 546, 780]] },
    l: { w: 1280, h: 720, corners: [[380.7, 254.9], [903.1, 255.2], [360.7, 605.6], [923.4, 605.6]], head: [['Four Checks. One Mountain.', 70]], end: ['One Shortlist.', 90], size: 52, name: 32, q: 24, note: 21, padW: 28, padH: 18, round: 14,
      labels: [[['Value'], ['Is it cheap?'], 420, 215, 578, 222], [['Quality'], ['Is it good?'], 884, 322, 768, 334],
        [['Resilience'], ['Can it cope?'], 318, 440, 458, 448], [['Price Context'], ['Where is the price?'], 1024, 556, 876, 566]] }
  };
  var LINE = [[53, 236], [107, 201], [123, 209], [171, 155], [208, 182], [236, 138], [294, 47], [304, 36]];
  var STAR = [[304, 4.76], [312.4, 24.92], [334.24, 28.28], [317.44, 41.72], [322.48, 63.56], [304, 51.8], [283.84, 63.56], [288.88, 41.72], [272.08, 28.28], [293.92, 24.92]];
  var FRAMES = 73, VER = '20261231b', key, set, imgs, near = false, queued = false, top = 0, fontReady = false;
  var cur = -1, last = 0, seenW = 0, seenH = 0, sprites = {};

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function seg(p, a, b) { return clamp((p - a) / (b - a)); }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function url(k, i) { return 'img/how/' + k + (i < 10 ? '0' : '') + i + '.webp?v=' + VER; }
  function pick() {
    var k = narrow.matches ? 'p' : 'l';
    if (k === key) return;
    key = k; set = SETS[k]; cv.width = set.w; cv.height = set.h; imgs = []; sprites = {};
    stage.style.background = '#94738f url("' + url(k, 0) + '") center / cover no-repeat';
    if (near) load();
  }
  function load() {
    var mine = imgs, k = key, order = [], seen = {}, step, i;
    if (mine.length) return;
    mine.length = FRAMES;
    for (step = 8; step >= 1; step = step >> 1) {          // a rough set first, then fill the gaps
      for (i = 0; i < FRAMES; i += step) if (!seen[i]) { seen[i] = 1; order.push(i); }
    }
    order.forEach(function (n) {
      var im = new Image();
      im.onload = function () {
        var done = function () { im.ok = true; schedule(); };
        if (im.decode) im.decode().then(done, done); else done();   // decode before it is needed, not mid-scroll
      };
      im.src = url(k, n);
      mine[n] = im;
    });
  }
  function ready(im) { return im && im.ok; }
  function nearest(i) {
    for (var d = 0; d < FRAMES; d++) {
      if (ready(imgs[i - d])) return imgs[i - d];
      if (ready(imgs[i + d])) return imgs[i + d];
    }
    return null;
  }
  function measure() {
    pick();
    var h = stage.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    // phone toolbars slide in and out while scrolling; re-laying out then makes the picture jump
    if (vw === seenW && Math.abs(vh - seenH) < seenH * 0.2) return;
    seenW = vw; seenH = vh;
    top = Math.max(0, Math.round((vh - h) / 2));
    fig.style.setProperty('--hm-top', top + 'px');
    fig.style.height = Math.round(h + vh * 2) + 'px';
    cur = -1;
    schedule();
  }
  function font(weight, size) { ctx.font = weight + ' ' + size + 'px "Instrument Sans", system-ui, sans-serif'; }
  function sprite(name, w, h, paint) {
    var c = sprites[name];
    if (!c) {
      c = document.createElement('canvas'); c.width = w; c.height = h;
      var g = c.getContext('2d'), keep = ctx;
      ctx = g; g.textAlign = 'center'; g.textBaseline = 'middle'; paint(); ctx = keep;
      sprites[name] = c;
    }
    return c;
  }
  function headline(name, lines, alpha) {
    if (alpha <= 0.001) return;
    var c = sprite(name, set.w, lines[lines.length - 1][1] + set.size, function () {
      font(700, set.size); ctx.shadowColor = 'rgba(30,18,50,.8)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 3; ctx.fillStyle = '#f8faf9';
      lines.forEach(function (l) { ctx.fillText(l[0], set.w / 2, l[1]); });
    });
    ctx.globalAlpha = alpha; ctx.drawImage(c, 0, 0); ctx.globalAlpha = 1;
  }
  function note() {
    var c = sprite('note', set.w, 60, function () {
      font(500, set.note); ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.shadowColor = 'rgba(20,12,30,.9)'; ctx.shadowBlur = 8;
      ctx.fillText('Illustration only. Layer size is not weight.', set.w / 2, 30);
    });
    ctx.drawImage(c, 0, set.h - 60);
  }
  function label(i, a) {
    if (a <= 0.001) return;
    var c = sprite('label' + i, set.w, set.h, function () { paintLabel(set.labels[i]); });
    ctx.globalAlpha = a; ctx.drawImage(c, 0, Math.round((1 - a) * 16)); ctx.globalAlpha = 1;
  }
  function paintLabel(l) {
    var names = l[0], qs = l[1], x = l[2], y = l[3], ex = l[4], ey = l[5];
    var nh = set.name * 1.15, qh = set.q * 1.2, w = 0, i;
    font(700, set.name); for (i = 0; i < names.length; i++) w = Math.max(w, ctx.measureText(names[i]).width);
    font(500, set.q); for (i = 0; i < qs.length; i++) w = Math.max(w, ctx.measureText(qs[i]).width);
    w += set.padW;
    var h = names.length * nh + qs.length * qh + set.padH, bx = Math.max(6, Math.min(set.w - w - 6, x - w / 2)), by = y - h / 2;
    var sx = ex > x ? bx + w : bx, sy = y;
    if (names.length > 1) { sx = bx; sy = y + 20; }
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.fillStyle = '#7de0b6'; ctx.beginPath(); ctx.arc(ex, ey, 5, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(17,14,34,.86)'; ctx.strokeStyle = 'rgba(125,224,182,.6)';
    ctx.beginPath();
    var r = set.round;
    ctx.moveTo(bx + r, by); ctx.arcTo(bx + w, by, bx + w, by + h, r); ctx.arcTo(bx + w, by + h, bx, by + h, r);
    ctx.arcTo(bx, by + h, bx, by, r); ctx.arcTo(bx, by, bx + w, by, r); ctx.closePath(); ctx.fill(); ctx.stroke();
    var cx = bx + w / 2, cy = by + set.padH / 2;
    ctx.fillStyle = '#f8faf9'; font(700, set.name);
    for (i = 0; i < names.length; i++) { ctx.fillText(names[i], cx, cy + nh / 2); cy += nh; }
    ctx.fillStyle = '#7de0b6'; font(500, set.q);
    for (i = 0; i < qs.length; i++) { ctx.fillText(qs[i], cx, cy + qh / 2); cy += qh; }
  }
  function logo(prog, star) {
    if (prog <= 0 && star <= 0) return;
    var c = set.corners, k = (c[1][0] - c[0][0]) / 420, sy = (c[2][1] - c[0][1]) / 276;
    function X(x) { return c[0][0] + x * k; }
    function Y(y) { return c[0][1] + y * sy; }
    var i, xmax = 53 + (304 - 53) * prog;
    ctx.save();
    if (star > 0) {
      var g = ctx.createRadialGradient(X(304), Y(36), 0, X(304), Y(36), 95 * k);
      g.addColorStop(0, 'rgba(255,214,120,' + (0.9 * star) + ')'); g.addColorStop(1, 'rgba(255,214,120,0)');
      ctx.fillStyle = g; ctx.fillRect(X(304) - 95 * k, Y(36) - 95 * k, 190 * k, 190 * k);
      ctx.fillStyle = 'rgba(255,239,184,' + (0.8 * star) + ')';
      [[[304, -92], [307, 36], [304, 164], [301, 36]], [[176, 36], [304, 33], [432, 36], [304, 39]]].forEach(function (poly) {
        ctx.beginPath();
        poly.forEach(function (q) { ctx.lineTo(X(304 + (q[0] - 304) * star), Y(36 + (q[1] - 36) * star)); });
        ctx.closePath(); ctx.fill();
      });
    }
    ctx.lineCap = 'round'; ctx.lineWidth = 19 * k;
    for (i = 0; i < LINE.length - 1 && prog > 0; i++) {
      var a = LINE[i], b = LINE[i + 1];
      if (xmax <= a[0]) break;
      var f = Math.min(1, (xmax - a[0]) / (b[0] - a[0]));
      ctx.strokeStyle = (i === 1 || i === 3) ? '#d62828' : '#18a64b';
      ctx.beginPath(); ctx.moveTo(X(a[0]), Y(a[1])); ctx.lineTo(X(a[0] + (b[0] - a[0]) * f), Y(a[1] + (b[1] - a[1]) * f)); ctx.stroke();
    }
    if (star > 0) {
      var s = 0.4 + 0.6 * star;
      ctx.globalAlpha = Math.min(1, star * 2); ctx.fillStyle = '#e2b83a'; ctx.beginPath();
      STAR.forEach(function (q) { ctx.lineTo(X(304 + (q[0] - 304) * s), Y(36 + (q[1] - 36) * s)); });
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  function draw(now) {
    queued = false;
    if (!near) { cur = -1; return; }
    var r = fig.getBoundingClientRect();
    var want = clamp((top - r.top) / Math.max(1, r.height - stage.offsetHeight));
    var dt = Math.min(64, last ? now - last : 16);
    last = now;
    cur = cur < 0 ? want : cur + (want - cur) * (1 - Math.exp(-dt / 110));   // glide instead of stepping
    if (Math.abs(want - cur) < 0.0008) { cur = want; last = 0; } else schedule();
    var p = cur;
    var open = seg(p, 0.08, 0.34) - seg(p, 0.66, 0.78);
    var im = nearest(Math.round(clamp(open) * (FRAMES - 1)));
    if (!im) return;
    ctx.drawImage(im, 0, 0, set.w, set.h);
    fig.classList.add('is-drawn');
    var lines = set.head.slice(), i;
    headline('head', lines, 1 - seg(p, 0.83, 0.88));       // the first headline is gone ...
    headline('end', [set.end], seg(p, 0.89, 0.94));        // ... before the second appears
    var fade = 1 - seg(p, 0.60, 0.65);                     // names leave before the layers move again
    for (i = 0; i < 4; i++) label(i, seg(p, 0.345 + 0.045 * i, 0.39 + 0.045 * i) * fade);
    logo(ease(seg(p, 0.79, 0.89)), ease(seg(p, 0.88, 0.94)));
    note();
  }
  function schedule() { if (!queued) { queued = true; window.requestAnimationFrame(draw); } }

  stage.appendChild(cv);
  fig.classList.add('is-live');
  measure();
  new IntersectionObserver(function (entries) {
    near = entries[0].isIntersecting;
    if (near) { load(); if (!fontReady && document.fonts) { fontReady = true; var redraw = function () { sprites = {}; schedule(); }; Promise.all([document.fonts.load('700 40px "Instrument Sans"'), document.fonts.load('500 24px "Instrument Sans"')]).then(redraw, redraw); } schedule(); }
  }, { rootMargin: '1200px 0px' }).observe(fig);
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure);
})();
