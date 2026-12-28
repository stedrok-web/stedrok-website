// Checks one dashboard row before it is shown. No page access, so it can be tested on its own.
// Rule: discount = 1 - price / estimated value, always worked out from the two numbers on screen.
(function (root) {
  'use strict';

  const num = v => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const first = (row, keys) => {
    for (const k of keys) { const n = num(row[k]); if (n !== null) return n; }
    return null;
  };

  // Three significant figures: an estimate is not exact to the cent.
  function roundEstimate(value) {
    if (!(value > 0)) return null;
    return Number(value.toPrecision(3));
  }

  // discount_pct is stored as 0 to 100, discountPct as a fraction. The field name decides, never the size.
  function feedDiscount(row) {
    const pct = num(row.discount_pct);
    if (pct !== null) return pct;
    const fraction = num(row.discountPct);
    return fraction === null ? null : fraction * 100;
  }

  const discountOf = (price, estimate) => (1 - price / estimate) * 100;

  // status: ok | above (price at or above the estimate) | missing | locked (free plan, no figures sent)
  function checkRow(row, lane) {
    const price = first(row, ['current_price', 'price']);
    const direct = first(row, ['estimatedValue', 'estimated_value']);
    const supplied = first(row, ['fair_value']);
    const feed = feedDiscount(row);
    const out = { price: null, estimate: null, low: null, high: null, discount: null, status: 'missing', issues: [] };

    if (price === null && direct === null && supplied === null && feed === null) { out.status = 'locked'; return out; }
    if (!(price > 0)) { out.issues.push('the price is missing'); return out; }
    out.price = price;

    let estimate = direct !== null ? direct : supplied;
    const agrees = estimate > 0 && feed !== null && Math.abs(discountOf(price, estimate) - feed) <= 0.5;
    if (!agrees) {
      if (direct === null && lane !== 'hybrid') {
        // The Core feed can carry a second valuation (the Graham number) in fair_value.
        // The model's own estimate is the one its discount was worked out from.
        if (feed === null || feed === 0 || feed <= -300 || feed >= 90) {
          out.issues.push('no usable estimated value was supplied');
          return out;
        }
        estimate = price / (1 - feed / 100);
      } else if (estimate > 0 && feed !== null) {
        out.issues.push('the supplied discount did not match, so it was worked out again');
      }
    }
    if (!(estimate > 0)) { out.issues.push('the estimated value is missing'); return out; }

    const low = first(row, ['estimate_low', 'estimateLow']);
    const high = first(row, ['estimate_high', 'estimateHigh']);
    if (low !== null || high !== null) {
      if (low > 0 && high >= low && estimate >= low * 0.995 && estimate <= high * 1.005) {
        out.low = roundEstimate(low);
        out.high = roundEstimate(high);
      } else {
        out.issues.push('the estimate range does not add up');
      }
    }

    // The headline discount uses the low end of the range when there is one.
    out.estimate = roundEstimate(estimate);
    out.discount = discountOf(price, out.low !== null ? out.low : out.estimate);
    out.status = out.discount > 0 ? 'ok' : 'above';
    if (out.status === 'above') out.issues.push('the price is not below the estimated value');
    if (out.discount > 75) out.issues.push('the discount is unusually large');
    return out;
  }

  // One list, one run: keep only rows from the newest run.
  function keepOneRun(rows, dateOf) {
    const get = dateOf || (r => r.data_date);
    const time = r => { const t = Date.parse(get(r) || ''); return Number.isNaN(t) ? null : t; };
    const known = rows.map(time).filter(t => t !== null);
    if (!known.length) return { rows, removed: 0 };
    const newest = Math.max(...known);
    const kept = rows.filter(r => { const t = time(r); return t === newest; });
    return { rows: kept, removed: rows.length - kept.length };
  }

  const api = { checkRow, keepOneRun, roundEstimate, discountOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StedrokValuation = api;
})(typeof window !== 'undefined' ? window : globalThis);
