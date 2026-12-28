/* Stedrok free calculators: pure maths plus small DOM wiring. No network calls, no data leaves the page. */
(function (root) {
  'use strict';

  function num(v) {
    if (v === null || v === undefined) return NaN;
    var s = String(v).replace(/[,\s$]/g, '');
    if (s === '') return NaN;
    return Number(s);
  }

  // Two-stage discounted cash flow, per share.
  // fcf: current free cash flow per share; g1: growth years 1-5; g2: growth years 6-10;
  // tg: terminal growth; r: discount rate; netCash: net cash per share (negative for net debt). Rates as decimals.
  function dcf(fcf, g1, g2, tg, r, netCash) {
    netCash = isFinite(netCash) ? netCash : 0;
    if (![fcf, g1, g2, tg, r].every(isFinite)) return { error: 'Fill in every field with a number.' };
    if (fcf <= 0) return { error: 'A DCF needs positive free cash flow. For loss-making companies the result would be meaningless.' };
    if (r <= tg) return { error: 'The discount rate must be higher than the terminal growth rate.' };
    if (r < 0.01 || r > 0.5) return { error: 'Use a discount rate between 1% and 50%.' };
    if (g1 < -0.5 || g1 > 0.5 || g2 < -0.5 || g2 > 0.5) return { error: 'Use growth rates between -50% and 50% a year. Few companies grow faster than that for five years.' };
    if (tg < -0.05 || tg > 0.05) return { error: 'Use a terminal growth rate between -5% and 5%. No company can outgrow the whole economy forever.' };
    var rows = [], pv = 0, cf = fcf;
    for (var y = 1; y <= 10; y++) {
      cf = cf * (1 + (y <= 5 ? g1 : g2));
      var disc = cf / Math.pow(1 + r, y);
      pv += disc;
      rows.push({ year: y, cashFlow: cf, presentValue: disc });
    }
    var terminal = cf * (1 + tg) / (r - tg);
    var terminalPv = terminal / Math.pow(1 + r, 10);
    var value = pv + terminalPv + netCash;
    if (value <= 0) return { error: 'With these figures the debt is larger than the value of the cash flows, so there is no positive value per share.' };
    return { value: value, pvCashFlows: pv, terminalValue: terminal, terminalPv: terminalPv,
             terminalShare: terminalPv / (pv + terminalPv), rows: rows };
  }

  // Graham number = sqrt(22.5 x EPS x book value per share). Only defined for positive EPS and book value.
  function grahamNumber(eps, bvps) {
    if (![eps, bvps].every(isFinite)) return { error: 'Fill in both fields with a number.' };
    if (eps <= 0) return { error: 'The Graham number is not defined for zero or negative earnings.' };
    if (bvps <= 0) return { error: 'The Graham number is not defined for zero or negative book value.' };
    return { value: Math.sqrt(22.5 * eps * bvps) };
  }

  // Return on invested capital = EBIT x (1 - tax) / (debt + equity - cash).
  function roic(ebit, taxRate, debt, equity, cash) {
    cash = isFinite(cash) ? cash : 0;
    if (![ebit, taxRate, debt, equity].every(isFinite)) return { error: 'Fill in every field with a number.' };
    if (taxRate < 0 || taxRate >= 1) return { error: 'Use a tax rate between 0% and 99%.' };
    if (debt < 0 || cash < 0) return { error: 'Enter debt and cash as zero or a positive number.' };
    var invested = debt + equity - cash;
    if (invested <= 0) return { error: 'Invested capital (debt + equity - cash) must be positive.' };
    var nopat = ebit * (1 - taxRate);
    return { value: nopat / invested, nopat: nopat, invested: invested };
  }

  // Margin of safety = (intrinsic value - price) / intrinsic value.
  function marginOfSafety(value, price, target) {
    if (![value, price].every(isFinite)) return { error: 'Fill in the value estimate and the price.' };
    if (value <= 0) return { error: 'The value estimate must be positive.' };
    if (price <= 0) return { error: 'The price must be positive.' };
    var out = { value: (value - price) / value };
    if (isFinite(target) && (target < 0 || target >= 1)) return { error: 'Use a target margin between 0% and 99%.' };
    if (isFinite(target)) out.buyBelow = value * (1 - target);
    return out;
  }

  // Altman Z-score. model 'original' (public manufacturers, 1968) or 'zpp' (Z'' for non-manufacturers, 1995).
  // equityValue: market value of equity for 'original', book equity for 'zpp'.
  function altmanZ(model, workingCapital, retainedEarnings, ebit, equityValue, totalLiabilities, sales, totalAssets) {
    var need = [workingCapital, retainedEarnings, ebit, equityValue, totalLiabilities, totalAssets];
    if (model === 'original') need.push(sales);
    if (!need.every(isFinite)) return { error: 'Fill in every field with a number.' };
    if (totalAssets <= 0) return { error: 'Total assets must be positive.' };
    if (totalLiabilities <= 0) return { error: 'Total liabilities must be positive.' };
    if (model === 'original' && sales < 0) return { error: 'Sales cannot be negative.' };
    var A = workingCapital / totalAssets, B = retainedEarnings / totalAssets, C = ebit / totalAssets,
        D = equityValue / totalLiabilities, z, safe, distress;
    if (model === 'zpp') {
      z = 6.56 * A + 3.26 * B + 6.72 * C + 1.05 * D; safe = 2.6; distress = 1.1;
    } else {
      z = 1.2 * A + 1.4 * B + 3.3 * C + 0.6 * D + 1.0 * (sales / totalAssets); safe = 2.99; distress = 1.81;
    }
    return { value: z, zone: z > safe ? 'safe' : (z < distress ? 'distress' : 'grey'), safe: safe, distress: distress };
  }

  var api = { num: num, dcf: dcf, grahamNumber: grahamNumber, roic: roic, marginOfSafety: marginOfSafety, altmanZ: altmanZ };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StedrokCalc = api;

  // ---------------- DOM wiring (browser only) ----------------
  if (typeof document === 'undefined') return;

  function fmtMoney(v) { return isFinite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'; }
  function fmtPct(v) { return isFinite(v) ? (v * 100).toFixed(1) + '%' : '-'; }
  function val(form, name) { var el = form.elements[name]; return el ? num(el.value) : NaN; }
  function pct(form, name) { return val(form, name) / 100; }

  var handlers = {
    dcf: function (f) {
      var r = dcf(val(f, 'fcf'), pct(f, 'g1'), pct(f, 'g2'), pct(f, 'tg'), pct(f, 'r'), val(f, 'netcash'));
      if (r.error) return r;
      var price = val(f, 'price'), extra = '';
      if (isFinite(price) && price > 0) {
        var m = marginOfSafety(r.value, price);
        extra = '<p>At a price of ' + fmtMoney(price) + ' the margin of safety is <strong>' + fmtPct(m.value) + '</strong>' +
          (m.value < 0 ? ' (the price is above this estimate).' : '.') + '</p>';
      }
      var table = '<table class="calc-table"><thead><tr><th>Year</th><th>Free cash flow</th><th>Present value</th></tr></thead><tbody>' +
        r.rows.map(function (x) { return '<tr><td>' + x.year + '</td><td>' + fmtMoney(x.cashFlow) + '</td><td>' + fmtMoney(x.presentValue) + '</td></tr>'; }).join('') +
        '</tbody></table>';
      return { html: '<p class="calc-big">Estimated intrinsic value: <strong>' + fmtMoney(r.value) + '</strong> per share</p>' +
        '<p>Present value of 10 years of cash flow: ' + fmtMoney(r.pvCashFlows) + '. Present value of the terminal value: ' + fmtMoney(r.terminalPv) +
        ' (' + fmtPct(r.terminalShare) + ' of the total' + (r.terminalShare > 0.85 ? '. <strong>Treat this result with caution:</strong> almost all of it comes from the years after year 10, usually because the discount rate is close to the terminal growth rate' : r.terminalShare > 0.5 ? ', so the result leans heavily on the long-run assumptions' : '') + ').</p>' + extra + table };
    },
    graham: function (f) {
      var r = grahamNumber(val(f, 'eps'), val(f, 'bvps'));
      if (r.error) return r;
      var price = val(f, 'price'), extra = '';
      if (isFinite(price) && price > 0) {
        var m = marginOfSafety(r.value, price);
        extra = '<p>The price of ' + fmtMoney(price) + ' is ' + (m.value >= 0 ? fmtPct(m.value) + ' below' : fmtPct(-m.value) + ' above') + ' the Graham number.</p>';
      }
      return { html: '<p class="calc-big">Graham number: <strong>' + fmtMoney(r.value) + '</strong></p>' + extra };
    },
    roic: function (f) {
      var r = roic(val(f, 'ebit'), pct(f, 'tax'), val(f, 'debt'), val(f, 'equity'), val(f, 'cash'));
      if (r.error) return r;
      return { html: '<p class="calc-big">ROIC: <strong>' + fmtPct(r.value) + '</strong></p>' +
        '<p>After-tax operating profit (NOPAT): ' + fmtMoney(r.nopat) + '. Invested capital: ' + fmtMoney(r.invested) + '.</p>' };
    },
    altman: function (f) {
      var model = f.elements.model ? f.elements.model.value : 'original';
      var r = altmanZ(model, val(f, 'wc'), val(f, 're'), val(f, 'ebit'), val(f, 'equity'), val(f, 'tl'), val(f, 'sales'), val(f, 'ta'));
      if (r.error) return r;
      var label = { safe: 'Safe zone', grey: 'Grey zone', distress: 'Distress zone' }[r.zone];
      return { html: '<p class="calc-big">Altman Z-score: <strong>' + r.value.toFixed(2) + '</strong> (' + label + ')</p>' +
        '<p>For this model, above ' + r.safe + ' is the safe zone and below ' + r.distress + ' is the distress zone. ' +
        'A low score is a warning to look harder at the balance sheet, not a prediction that the company will fail.</p>' };
    },
    mos: function (f) {
      var r = marginOfSafety(val(f, 'value'), val(f, 'price'), pct(f, 'target'));
      if (r.error) return r;
      var html = '<p class="calc-big">Margin of safety: <strong>' + fmtPct(r.value) + '</strong></p>';
      if (r.value < 0) html += '<p>The price is above your value estimate, so there is no margin of safety.</p>';
      if (isFinite(r.buyBelow)) html += '<p>To get your target margin of safety, the price would need to be at or below <strong>' + fmtMoney(r.buyBelow) + '</strong>.</p>';
      return { html: html };
    }
  };

  function run(form) {
    var out = document.getElementById(form.getAttribute('data-output'));
    var res = handlers[form.getAttribute('data-calc')](form);
    out.innerHTML = res.error ? '<p class="calc-error">' + res.error + '</p>' : res.html;
  }

  document.addEventListener('DOMContentLoaded', function () {
    var forms = document.querySelectorAll('form[data-calc]');
    Array.prototype.forEach.call(forms, function (form) {
      form.addEventListener('submit', function (e) { e.preventDefault(); run(form); });
      run(form); // show the worked example on load
    });
  });
})(typeof window !== 'undefined' ? window : this);

// Copy button for the embed code
(() => {
  const code = document.getElementById('embed-code');
  if (!code || !navigator.clipboard) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-secondary';
  button.textContent = 'Copy code';
  button.style.marginTop = '12px';
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.value);
      button.textContent = 'Copied';
    } catch {
      code.select();
      button.textContent = 'Press Ctrl+C or Cmd+C';
    }
    setTimeout(() => { button.textContent = 'Copy code'; }, 2500);
  });
  code.insertAdjacentElement('afterend', button);
})();
