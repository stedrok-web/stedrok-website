// Sample screener, five-estimates example and quick Graham calculator. Display only; no network calls.
(function () {
  const $ = (id) => document.getElementById(id);
  const list = $('scrList');
  if (list) {
    const items = Array.from(list.children);
    const panel = $('scrDetail');
    const home = panel.parentNode;
    const narrow = window.matchMedia('(max-width: 1000px)');
    let current = items[0];
    const num = (li, k) => Number(li.dataset[k]);
    const names = { value: 'value', quality: 'quality', resilience: 'resilience', context: 'price context' };

    function place() {
      if (narrow.matches && current) current.appendChild(panel);
      else home.appendChild(panel);
    }
    function show(li, open) {
      items.forEach((x) => x.firstElementChild.setAttribute('aria-expanded', 'false'));
      current = open ? li : null;
      panel.hidden = !current;
      if (!current) return;
      li.firstElementChild.setAttribute('aria-expanded', 'true');
      const d = li.dataset;
      const share = 100 - num(li, 'gap');
      $('dName').textContent = d.name;
      $('dMeta').textContent = `${d.ticker}, ${d.sector}, ${d.country}`;
      $('dPrice').textContent = d.price;
      $('dEst').textContent = d.est;
      $('dBar').style.width = `${share}%`;
      $('dGap').style.width = `${d.gap}%`;
      const keys = Object.keys(names).sort((a, b) => num(li, b) - num(li, a));
      const top = keys[0];
      const low = keys.filter((k) => num(li, k) === num(li, keys[3])).map((k) => names[k]);
      const weakest = low.length === 1 ? `its weakest is ${low[0]}` : `its weakest are ${low.join(' and ')}`;
      $('dSay').textContent = `The price was ${d.gap}% below the estimated value. Its strongest score is ${names[top]} and ${weakest}.`;
      Object.keys(names).forEach((k) => {
        $(`d_${k}`).textContent = d[k];
        $(`b_${k}`).style.width = `${d[k]}%`;
      });
      place();
    }
    function apply() {
      const gap = Number($('fGap').value);
      const quality = Number($('fQuality').value);
      $('oGap').textContent = `${gap}%`;
      $('oQuality').textContent = quality;
      const key = $('fSort').value;
      // US-listed companies stay on top; other listings carry a suffix such as .TO
      const us = (li) => Number(!li.dataset.ticker.includes('.'));
      items.sort((a, b) => us(b) - us(a) || num(b, key) - num(a, key)).forEach((li) => list.appendChild(li));
      const shown = items.filter((li) => {
        const ok = num(li, 'gap') >= gap && num(li, 'quality') >= quality;
        li.hidden = !ok;
        return ok;
      });
      $('scrCount').textContent = `${shown.length} of ${items.length} shown`;
      $('scrNone').hidden = shown.length > 0;
      if (!shown.length) show(null, false);
      else if (!narrow.matches && !shown.includes(current)) show(shown[0], true);
      else if (current && !shown.includes(current)) show(null, false);
    }
    list.addEventListener('click', (event) => {
      const button = event.target.closest('li > button');
      if (!button) return;
      const li = button.parentNode;
      show(li, !(narrow.matches && li === current));
    });
    ['fGap', 'fQuality', 'fSort'].forEach((id) => $(id).addEventListener('input', apply));
    narrow.addEventListener('change', () => { if (current) place(); else if (!narrow.matches) apply(); });
    show(items[0], true);
    apply();
  }

  const analyst = $('estInput');
  if (analyst) {
    const rows = Array.from(document.querySelectorAll('.est-x'));
    const max = 200;
    const draw = () => {
      const row = analyst.dataset.row;
      const target = rows[row];
      target.dataset.v = analyst.value;
      const values = rows.map((r) => Number(r.dataset.v));
      const mid = [...values].sort((a, b) => a - b)[2];
      let marked = false;
      rows.forEach((r, i) => {
        const x = `${(values[i] / max) * 100}%`;
        r.children[0].style.left = x;
        r.children[1].style.left = x;
        r.children[1].textContent = `$${values[i]}`;
        const isMid = !marked && values[i] === mid;
        if (isMid) marked = true;
        r.classList.toggle('mid', isMid);
        r.children[1].classList.toggle('lo', values[i] < mid);
      });
      $('estLine').style.left = `${(mid / max) * 100}%`;
      $('estLabel').style.left = `${(mid / max) * 100}%`;
      $('estLabel').textContent = `Estimate $${mid}`;
      $('estOut').textContent = `$${analyst.value}`;
      $('estSay').textContent = `The middle of the five is $${mid}. At a price of $64 that is a gap of ${Math.round((1 - 64 / mid) * 100)}%.`;
    };
    analyst.addEventListener('input', draw);
    draw();
  }

  const eps = $('qEps');
  if (eps) {
    const book = $('qBook');
    const run = () => {
      const product = 22.5 * Number(eps.value) * Number(book.value);
      const valid = Number(eps.value) > 0 && Number(book.value) > 0;
      $('qOut').textContent = valid ? `$${Math.sqrt(product).toFixed(2)}` : 'Not available';
      $('qSay').textContent = valid
        ? 'The square root of 22.5 × earnings per share × book value per share.'
        : 'The formula needs earnings and book value above zero.';
    };
    eps.addEventListener('input', run);
    book.addEventListener('input', run);
  }

  const links = Array.from(document.querySelectorAll('.toc a'));
  if (links.length && 'IntersectionObserver' in window) {
    const byId = new Map(links.map((a) => [a.hash.slice(1), a]));
    const watch = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((a) => a.classList.remove('on'));
        byId.get(entry.target.id)?.classList.add('on');
      });
    }, { rootMargin: '0px 0px -70% 0px' });
    byId.forEach((_a, id) => { const el = document.getElementById(id); if (el) watch.observe(el); });
  }
  const toc = document.querySelector('.toc details');
  if (toc && window.matchMedia('(max-width: 768px)').matches) toc.open = false;
})();
