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
    if (isFinite(target) && target >= 0 && target < 1) out.buyBelow = value * (1 - target);
    return out;
  }

  var api = { num: num, dcf: dcf, grahamNumber: grahamNumber, roic: roic, marginOfSafety: marginOfSafety };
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
        ' (' + fmtPct(r.terminalShare) + ' of the total' + (r.terminalShare > 0.5 ? ', so the result leans heavily on the long-run assumptions' : '') + ').</p>' + extra + table };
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
