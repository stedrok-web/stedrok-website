(function initStedrokGptReportLab() {
  const form = document.getElementById('tickerForm');
  const tickerInput = document.getElementById('tickerInput');
  const analyzeButton = document.getElementById('analyzeButton');
  const uiStatus = document.getElementById('uiStatus');
  const stageFast = document.getElementById('stageFast');
  const stageDeep = document.getElementById('stageDeep');
  const snapshotMeta = document.getElementById('snapshotMeta');
  const snapshotCards = document.getElementById('snapshotCards');
  const reportShell = document.getElementById('reportShell');
  const reportSummary = document.getElementById('reportSummary');
  const reportSections = document.getElementById('reportSections');
  const decisionMapArea = document.getElementById('decisionMapArea');
  const accessNotice = document.getElementById('accessNotice');

  if (!form || !tickerInput || !analyzeButton || !uiStatus || !stageFast || !stageDeep || !snapshotMeta || !snapshotCards || !reportShell || !reportSummary || !reportSections) {
    return;
  }

  const SYMBOL_RE = /^[A-Za-z0-9][A-Za-z0-9.-]{0,9}$/;
  let activeAccessToken = '';
  let hasPaidAccess = false;

  function setStatus(message, kind) {
    uiStatus.textContent = message || '';
    uiStatus.classList.toggle('error', kind === 'error');
  }

  function setStage(el, state) {
    el.classList.remove('loading', 'done', 'error');
    if (state) {
      el.classList.add(state);
    }
  }

  function setFormEnabled(enabled) {
    tickerInput.disabled = !enabled;
    analyzeButton.disabled = !enabled;
    if (enabled) {
      tickerInput.placeholder = 'Enter ticker (e.g., AAPL)';
      return;
    }
    tickerInput.placeholder = 'Pro access required';
  }

  function setAccessNotice(message, tone) {
    if (!accessNotice) return;
    accessNotice.classList.remove('success', 'warn', 'error');
    if (tone === 'success' || tone === 'warn' || tone === 'error') {
      accessNotice.classList.add(tone);
    }
    accessNotice.innerHTML = message || '';
  }

  function isActivePaidProfile(profile) {
    if (!profile) return false;
    if (String(profile.subscription_status || '').toLowerCase() !== 'active') return false;

    if (profile.is_lifetime === true) return true;
    if (String(profile.subscription_type || '').toLowerCase() === 'lifetime') return true;

    if (!profile.paid_until) return false;
    const expiry = new Date(profile.paid_until);
    if (Number.isNaN(expiry.getTime())) return false;
    return expiry.getTime() >= Date.now();
  }

  async function fetchSessionCompat(client) {
    try {
      if (client?.auth && typeof client.auth.getSession === 'function') {
        const res = await client.auth.getSession();
        return (res && res.data && res.data.session) ? res.data.session : res.session || null;
      }
      if (client?.auth && typeof client.auth.session === 'function') {
        const res = await client.auth.session();
        return (res && res.data && res.data.session) ? res.data.session : res.session || res || null;
      }
      if (client?.auth && typeof client.auth.getUser === 'function') {
        const res = await client.auth.getUser();
        return (res && res.data && res.data.user) ? { user: res.data.user } : null;
      }
    } catch (_error) {
      return null;
    }
    return null;
  }

  async function fetchProfileViaWorker(accessToken) {
    if (!accessToken) return null;
    const data = await fetchJson(buildApiUrl('/api/picks'), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    }, 18000);

    return data && data.user ? data.user : null;
  }

  async function fetchProfileDirect(client, userId) {
    if (!client || !userId) return { profile: null, error: null };

    let { data: profile, error } = await client
      .from('profiles')
      .select('subscription_status, paid_until, subscription_type, is_lifetime')
      .eq('id', userId)
      .single();

    const errorText = `${String(error?.message || '')} ${String(error?.details || '')}`.toLowerCase();
    if (error && (errorText.includes('subscription_type') || errorText.includes('is_lifetime'))) {
      ({ data: profile, error } = await client
        .from('profiles')
        .select('subscription_status, paid_until')
        .eq('id', userId)
        .single());
    }

    return { profile: profile || null, error: error || null };
  }

  async function enforcePaidAccess() {
    hasPaidAccess = false;
    setFormEnabled(false);
    setAccessNotice('Checking Pro access...', 'warn');
    setStatus('Checking account access...', 'info');

    const client = window.supabaseClient;
    if (!client || !client.auth) {
      setAccessNotice('Access check is unavailable right now. Please refresh, then sign in again.', 'error');
      setStatus('Unable to verify access.', 'error');
      return false;
    }

    const session = await fetchSessionCompat(client);
    if (!session || !session.user) {
      setAccessNotice('Sign in to continue. This page is available to Pro members only. <a href="login.html">Log in</a> or <a href="register.html">create a free account</a>.', 'warn');
      setStatus('Sign in required.', 'error');
      return false;
    }

    activeAccessToken = String(session.access_token || '');
    if (!activeAccessToken && client?.auth && typeof client.auth.getSession === 'function') {
      try {
        const latest = await client.auth.getSession();
        const recoveredToken = latest?.data?.session?.access_token || latest?.session?.access_token || '';
        activeAccessToken = String(recoveredToken || '');
      } catch (_tokenError) {
      }
    }

    let profile = null;
    let checkError = null;

    if (activeAccessToken) {
      try {
        profile = await fetchProfileViaWorker(activeAccessToken);
      } catch (workerError) {
        checkError = workerError;
      }
    }

    if (!profile) {
      const direct = await fetchProfileDirect(client, session.user.id);
      profile = direct.profile;
      if (direct.error) {
        checkError = direct.error;
      }
    }

    if (!profile) {
      setAccessNotice('We could not verify your subscription right now. Please refresh and try again.', 'error');
      setStatus('Subscription check failed.', 'error');
      if (checkError) {
        console.warn('[stedrokgpt access-check] subscription verification failed:', checkError);
      }
      return false;
    }

    if (!isActivePaidProfile(profile)) {
      setAccessNotice('Pro feature: StedrokGPT Research Lab is available on active Pro plans. <a href="pricing.html">Upgrade to Pro</a> to unlock this tool.', 'warn');
      setStatus('Upgrade to Pro to run research analysis.', 'error');
      return false;
    }

    hasPaidAccess = true;
    setFormEnabled(true);
    setAccessNotice('<strong>Pro access active.</strong> This lab can be stricter than Core/AI Hybrid because additional structural hard-stop checks are enforced before output is accepted.', 'success');
    setStatus('Ready. Enter a ticker to start analysis.', 'info');
    return true;
  }

  function resetUi() {
    setStage(stageFast, '');
    setStage(stageDeep, '');
    snapshotMeta.textContent = 'Awaiting ticker input.';
    snapshotCards.innerHTML = '';
    reportShell.classList.remove('visible');
    reportSummary.innerHTML = '';
    if (decisionMapArea) decisionMapArea.innerHTML = '';
    reportSections.innerHTML = '';
  }

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCurrency(value, currency) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 'N/A';
    const cur = String(currency || 'USD').toUpperCase();
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: cur,
        maximumFractionDigits: numeric >= 100 ? 2 : 3
      }).format(numeric);
    } catch {
      // Fallback for non-standard codes (e.g., GBX pence)
      return `${cur} ${numeric.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
    }
  }

  function formatMarketCap(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 'N/A';
    if (Math.abs(numeric) >= 1e12) return `${(numeric / 1e12).toFixed(2)}T`;
    if (Math.abs(numeric) >= 1e9) return `${(numeric / 1e9).toFixed(2)}B`;
    if (Math.abs(numeric) >= 1e6) return `${(numeric / 1e6).toFixed(2)}M`;
    return `${numeric.toLocaleString('en-US')}`;
  }

  function formatPercent(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 'N/A';
    const sign = numeric > 0 ? '+' : '';
    return `${sign}${numeric.toFixed(2)}%`;
  }

  function parseApiBase() {
    const pageUrl = new URL(window.location.href);
    const override = pageUrl.searchParams.get('api');
    if (override) {
      return override.replace(/\/$/, '');
    }

    if (typeof CONFIG !== 'undefined' && CONFIG && typeof CONFIG.API_BASE_URL === 'string' && CONFIG.API_BASE_URL) {
      return CONFIG.API_BASE_URL.replace(/\/$/, '');
    }

    return '';
  }

  function buildApiUrl(path) {
    const base = parseApiBase();
    if (base) return `${base}${path}`;
    return path;
  }

  function normalizeApiErrorMessage(error) {
    const status = Number(error && error.status);
    const raw = String((error && error.message) || '').trim();
    if (status === 401) return 'Session expired. Please log in again and retry.';
    if (status === 403) return 'Pro plan required for StedrokGPT Research Lab.';
    if (status === 409 && /account setup incomplete|log out and sign in/i.test(raw)) {
      return 'Account setup is still syncing. Please log out and sign in once, then retry.';
    }
    if (status === 404 && /account not found/i.test(raw)) {
      return 'Profile lookup failed for this account. Please log out/in once. If it persists, contact support.';
    }
    if (status === 404) return 'Resource not found. Please refresh and try again.';
    if (status === 429) return 'The analysis engine is busy. Please wait a minute and try again.';
    return raw || 'Analysis failed.';
  }

  async function fetchJson(url, init, timeoutMs) {
    const controller = new AbortController();
    const timeoutId = setTimeout(function onTimeout() {
      controller.abort();
    }, timeoutMs || 120000);

    try {
      const response = await fetch(url, { ...(init || {}), signal: controller.signal });
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      if (!response.ok) {
        const message = data && data.error ? data.error : `Request failed (HTTP ${response.status})`;
        const err = new Error(message);
        err.status = response.status;
        err.payload = data;
        throw err;
      }

      return data;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function renderSnapshot(snapshot) {
    const cards = [
      { label: 'Company', value: `${snapshot.name || 'N/A'} (${snapshot.symbol || 'N/A'})` },
      { label: 'Price', value: formatCurrency(snapshot.price, snapshot.currency) },
      { label: 'Change', value: formatPercent(snapshot.change_percent) },
      { label: '52W Range', value: `${formatCurrency(snapshot.week52_low, snapshot.currency)} - ${formatCurrency(snapshot.week52_high, snapshot.currency)}` },
      { label: 'Market Cap', value: formatMarketCap(snapshot.market_cap) },
      { label: 'P/E (TTM)', value: Number.isFinite(Number(snapshot.trailing_pe)) ? Number(snapshot.trailing_pe).toFixed(2) : 'N/A' },
      { label: 'Forward P/E', value: Number.isFinite(Number(snapshot.forward_pe)) ? Number(snapshot.forward_pe).toFixed(2) : 'N/A' },
      { label: 'Exchange', value: `${snapshot.exchange || 'N/A'} / ${snapshot.currency || 'USD'}` }
    ];

    snapshotCards.innerHTML = cards.map(function buildCard(item) {
      return `<article class="metric-card"><span class="metric-label">${escapeHtml(item.label)}</span><span class="metric-value">${escapeHtml(item.value)}</span></article>`;
    }).join('');

    snapshotMeta.textContent = `Live snapshot loaded for ${snapshot.symbol || 'N/A'} at ${snapshot.as_of_utc || 'N/A'}.`;
  }

  function parseVerdictSummary(text) {
    const lines = String(text || '').split(/\r?\n/);
    const verdictLine = lines.filter(function pick(line) {
      return line.indexOf('VERDICT=') !== -1;
    }).pop();

    if (!verdictLine) {
      return null;
    }

    const kv = {};
    verdictLine.split('|').forEach(function eachPart(part) {
      const chunk = String(part || '').trim();
      const eq = chunk.indexOf('=');
      if (eq <= 0) {
        return;
      }
      const key = chunk.slice(0, eq).trim().toUpperCase();
      const value = chunk.slice(eq + 1).trim();
      if (key) {
        kv[key] = value;
      }
    });

    if (!kv.VERDICT) {
      return null;
    }

    return {
      verdict: kv.VERDICT || 'N/A',
      buyBelow: (kv.BUY_BELOW || '').replace(/^Buy-below:\s*/i, '').trim() || 'N/A',
      fairValue: kv.FAIR_VALUE_BEAR_BASE_BULL || 'N/A',
      premiumOrMosLabel: kv.PREM_TO_FV ? 'Premium to FV' : (kv.MOS ? 'MOS (Margin of Safety)' : 'Premium/MOS'),
      premiumOrMosValue: kv.PREM_TO_FV || kv.MOS || 'N/A',
      confidence: kv.CONFIDENCE || 'N/A',
      date: kv.DATE || 'N/A',
      rawLine: verdictLine.trim()
    };
  }

  function isNoiseSeparator(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed) return false;
    return /^[-=]{5,}$/.test(trimmed) || /^[!#=_*\u2500\u2550]{6,}$/.test(trimmed);
  }

  function isStandaloneVerdictLabel(line) {
    const normalized = String(line || '').trim().toUpperCase();
    return /^(OVERVALUED|WATCH|BUY|STRONG BUY|AVOID|STRONG AVOID|HOLD)$/.test(normalized);
  }

  function isLikelyUppercaseHeading(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed || isStandaloneVerdictLabel(trimmed)) return false;
    if (trimmed.includes('|')) return false;
    if (!/^[A-Z][A-Z0-9\s&()\/+\-—:]{6,}$/.test(trimmed)) return false;
    const words = trimmed.split(/\s+/).filter(Boolean);
    return words.length >= 2 && words.length <= 14;
  }

  function normalizeHardStopReason(line) {
    let out = String(line || '').trim();
    out = out.replace(/^\s*(?:[!#=_*\-]{2,}\s*)+/, '').trim();
    out = out.replace(/^\s*⚠\s*/, '⚠ ').trim();
    out = out.replace(/^\s*Δ\s*/, 'Δ ').trim();
    return out;
  }

  function stripAnsi(text) {
    return String(text || '').replace(/\x1b\[[0-9;]*m/g, '');
  }

  function normalizeStructuralText(text) {
    let cleaned = stripAnsi(text).replace(/\r/g, '');

    cleaned = cleaned.replace(/^\s*[!#=_*\-]{8,}\s*$/gm, '');
    cleaned = cleaned.replace(/^\s*[!\-=_*]{3,}\s*/gm, '');
    cleaned = cleaned.replace(/^\s*([!#=_*]{3,})\s*(.+?)\s*\1\s*$/gm, '$2');
    cleaned = cleaned.replace(/^\s*!+\s*/gm, '');
    cleaned = cleaned.replace(/^\s*(?:[!#=_*\-]{2,}\s*)+([A-Za-z].*)$/gm, '$1');
    cleaned = cleaned.replace(/^\s*VERDICT:\s*[A-Z ]+\s*$/gim, '');

    cleaned = cleaned.replace(
      /^\s*(?:!+\s*)?ANALYSIS ABORTED\s*[—-]\s*STRUCTURAL HARD STOP TRIGGERED\s*$/gim,
      '### Structural Hard Stop Triggered'
    );
    cleaned = cleaned.replace(
      /(Forward projections SUPPRESSED\s*[—-]\s*structural halt)/gi,
      '### $1'
    );

    cleaned = cleaned.replace(
      /^\s*Hard Stops:\s*(.+)$/gim,
      function hardStopsToList(_m, reasons) {
        const items = String(reasons || '')
          .split(/\s*;\s*/)
          .map(function each(part) {
            return part.trim();
          })
          .filter(Boolean)
          .map(function asBullet(part) {
            return `- ${normalizeHardStopReason(part)}`;
          });
        return items.length ? `Hard Stops:\n${items.join('\n')}` : 'Hard Stops:';
      }
    );

    cleaned = cleaned.replace(
      /^\s*⚠\s+([^\n]+)$/gim,
      function warningBullet(_m, body) {
        return `- ⚠ ${normalizeHardStopReason(body)}`;
      }
    );
    cleaned = cleaned.replace(/^\s*⚠\s+/gm, '- ⚠ ');
    cleaned = cleaned.replace(/^\s*Δ\s+/gm, '- Δ ');
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
    return cleaned.trim();
  }

  function titleCaseLabel(token) {
    const map = {
      DATA: 'Data',
      VALUATION: 'Valuation',
      FORENSIC: 'Forensic',
      ACTION: 'Action'
    };
    const key = String(token || '').trim().toUpperCase();
    if (map[key]) return map[key];
    return key ? key.charAt(0) + key.slice(1).toLowerCase() : 'Metric';
  }

  function plainRating(value) {
    const v = String(value || '').trim().toUpperCase();
    if (v === 'BUY' || v === 'STRONG BUY') return 'Passed';
    if (v === 'WATCH' || v === 'HOLD') return 'Watch';
    if (v === 'AVOID' || v === 'STRONG AVOID') return 'Did not pass';
    return value;
  }

  function getVerdictTone(verdict) {
    const v = String(verdict || '').trim().toUpperCase();
    if (v.includes('AVOID')) return 'avoid';
    if (v.includes('BUY')) return 'buy';
    if (v.includes('OVERVALUED')) return 'overvalued';
    if (v.includes('WATCH')) return 'watch';
    if (v.includes('HOLD')) return 'hold';
    return 'neutral';
  }

  function cleanHeadingText(text) {
    return String(text || '')
      .replace(/^#{1,6}\s*/, '')
      .trim();
  }

  function parseConfidenceChips(confidenceText) {
    const chips = [];
    const source = String(confidenceText || '').trim();
    if (!source) return chips;

    source.split('/').forEach(function eachSegment(segment) {
      const part = String(segment || '').trim();
      if (!part) return;
      const idx = part.indexOf(':');
      if (idx <= 0) return;
      const rawLabel = part.slice(0, idx).trim();
      const rawValue = part.slice(idx + 1).trim();
      const level = rawValue.toUpperCase();
      chips.push({
        label: titleCaseLabel(rawLabel),
        value: rawValue,
        tone: level === 'HIGH' ? 'high' : (level === 'MEDIUM' ? 'medium' : (level === 'LOW' ? 'low' : 'neutral'))
      });
    });

    return chips;
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(Number(value), min), max);
  }

  function confidenceToneToScore(tone) {
    if (tone === 'high') return 84;
    if (tone === 'medium') return 63;
    if (tone === 'low') return 38;
    return 52;
  }

  function findConfidenceChip(chips, label) {
    const wanted = String(label || '').trim().toLowerCase();
    return (chips || []).find(function eachChip(chip) {
      return String(chip?.label || '').trim().toLowerCase() === wanted;
    }) || null;
  }

  function parsePercentNumber(text) {
    const match = String(text || '').match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : null;
  }

  function scoreToActionTone(score) {
    if (score >= 75) return 'high';
    if (score >= 58) return 'medium';
    return 'low';
  }

  function scoreToDescriptor(score, labels) {
    if (score >= 75) return labels.high;
    if (score >= 58) return labels.medium;
    return labels.low;
  }

  function getDecisionZoneLabel(rewardScore, convictionScore, tone) {
    if (tone === 'avoid') return 'Stand Aside';
    if (tone === 'overvalued' && rewardScore >= 60) return 'Quality, Price Rich';
    if (rewardScore >= 60 && convictionScore >= 65) return 'Strong on both';
    if (rewardScore < 60 && convictionScore >= 65) return 'Quality, Price Rich';
    if (rewardScore >= 60 && convictionScore < 65) return 'Interesting, Needs Proof';
    return 'Stand Aside';
  }

  function buildDecisionMapModel(verdict, confidenceChips) {
    const tone = getVerdictTone(verdict.verdict);
    const dataScore = confidenceToneToScore(findConfidenceChip(confidenceChips, 'Data')?.tone);
    const valuationScore = confidenceToneToScore(findConfidenceChip(confidenceChips, 'Valuation')?.tone);
    const forensicScore = confidenceToneToScore(findConfidenceChip(confidenceChips, 'Forensic')?.tone);
    const actionBaseScore = confidenceToneToScore(findConfidenceChip(confidenceChips, 'Action')?.tone);
    const percentValue = parsePercentNumber(verdict.premiumOrMosValue);

    let rewardScore = 55;
    if (Number.isFinite(percentValue)) {
      // Cap at 50% MOS input (was 30%) so high-MOS stocks are differentiated.
      // Scale factor 0.85 keeps 50% MOS → ~92 reward while spreading 0-50% range.
      // Backed by Damodaran DCF scenario ranges (bear/base/bull typically span ~50%).
      if (/premium/i.test(verdict.premiumOrMosLabel)) {
        rewardScore = 50 - (Math.sign(percentValue) * Math.min(Math.abs(percentValue), 50) * 0.85);
      } else {
        rewardScore = 50 + (Math.sign(percentValue) * Math.min(Math.abs(percentValue), 50) * 0.85);
      }
    } else if (tone === 'buy') {
      rewardScore = 72;
    } else if (tone === 'overvalued') {
      rewardScore = 38;
    } else if (tone === 'avoid') {
      rewardScore = 32;
    } else if (tone === 'hold') {
      rewardScore = 58;
    } else if (tone === 'watch') {
      rewardScore = 54;
    }

    rewardScore = clamp(Math.round(rewardScore), 10, 95);

    const hasAnyChip = confidenceChips.length > 0;

    // Conviction weights: Valuation promoted to 34% (was 18%) — core signal for value investing
    // per Piotroski F-Score and Graham-Dodd multi-factor frameworks. Data/Forensic each
    // reduced to 28% (were 34%) since data quality is already captured in uncertaintyScore.
    let convictionScore = clamp(Math.round(
      (valuationScore * 0.34) +
      (dataScore * 0.28) +
      (forensicScore * 0.28) +
      (actionBaseScore * 0.10)
    ), 18, 96);
    if (tone === 'avoid') convictionScore = Math.min(convictionScore, 55);

    let uncertaintyScore = clamp(Math.round(
      100 - (
        (dataScore * 0.4) +
        (forensicScore * 0.4) +
        (valuationScore * 0.2)
      )
    ), 12, 88);

    // Break the conviction/uncertainty lock that occurs when all confidence chips are HIGH.
    // All-HIGH chips produce conviction=84 and uncertainty=16 for every stock regardless of
    // how strong the actual buy case is. MOS/premium magnitude already drives rewardScore
    // (X axis). Apply the same signal to convictionScore (Y axis) and uncertaintyScore
    // (bubble size) so the map gives genuinely differentiated output per stock.
    if (Number.isFinite(percentValue)) {
      const absVal = Math.abs(percentValue);
      let cvAdj = 0;
      let ucAdj = 0;
      if (tone === 'buy') {
        // Higher MOS = more confident the stock is genuinely undervalued
        cvAdj = absVal >= 40 ? 7 : absVal >= 20 ? 3 : absVal >= 10 ? -2 : -7;
        ucAdj = absVal >= 40 ? -5 : absVal >= 20 ? -2 : absVal >= 10 ? 2 : 6;
      } else if (tone === 'overvalued') {
        // Higher premium = clearer the overvaluation signal
        cvAdj = absVal >= 30 ? 5 : absVal >= 10 ? 1 : -5;
        ucAdj = absVal >= 30 ? -4 : absVal >= 10 ? -1 : 5;
      } else if (tone === 'watch') {
        // WATCH near fair value → slight uncertainty nudge
        cvAdj = absVal >= 15 ? -3 : absVal >= 5 ? -1 : 1;
        ucAdj = absVal >= 15 ? 3 : 0;
      }
      if (cvAdj !== 0) convictionScore = clamp(convictionScore + cvAdj, 18, 96);
      if (ucAdj !== 0) uncertaintyScore = clamp(uncertaintyScore + ucAdj, 12, 88);
    }

    let actionScore = actionBaseScore;
    if (tone === 'avoid') actionScore = Math.min(actionScore, 42);
    if (tone === 'overvalued' || tone === 'watch') actionScore = Math.min(actionScore, 64);
    if (tone === 'buy') actionScore = Math.max(actionScore, 72);

    actionScore = clamp(Math.round(actionScore), 16, 94);

    const actionTone = scoreToActionTone(actionScore);
    const bubbleSize = clamp(Math.round(74 + (uncertaintyScore * 0.62)), 82, 128);
    const zoneLabel = getDecisionZoneLabel(rewardScore, convictionScore, tone);
    const zonePositionMap = {
      'Strong on both': 'zone-top-right',
      'Quality, Price Rich': 'zone-top-left',
      'Interesting, Needs Proof': 'zone-bottom-right',
      'Stand Aside': 'zone-bottom-left'
    };
    const zonePosition = zonePositionMap[zoneLabel] || 'zone-bottom-left';
    const dataIncomplete = !hasAnyChip;
    const rewardDescriptor = scoreToDescriptor(rewardScore, {
      high: 'meaningful valuation support',
      medium: 'workable upside support',
      low: 'thin valuation support'
    });
    const convictionDescriptor = scoreToDescriptor(convictionScore, {
      high: 'high business conviction',
      medium: 'mixed conviction',
      low: 'fragile conviction'
    });
    return {
      rewardScore,
      convictionScore,
      uncertaintyScore,
      actionScore,
      actionTone,
      bubbleSize,
      zoneLabel,
      zonePosition,
      dataIncomplete,
      summaryLine: `${rewardDescriptor} with ${convictionDescriptor}`,
      ariaLabel: `Decision Map for ${String(verdict?.verdict || 'this stock')}. Reward ${rewardScore}%, conviction ${convictionScore}%, uncertainty ${uncertaintyScore}%, action readiness ${actionScore}%, zone ${zoneLabel}.`,
      // Tighten clamp on narrow phones so the bubble can't reach the corner-label zone.
      // Calculation: with 44px bubble (22px radius) and zone labels at 18px inset + 44px max-width
      // (=62px), a clamp of 27% on a 375px-wide map puts the bubble left edge at ~79px > 62px.
      xPosition: `${clamp(rewardScore, window.innerWidth <= 480 ? 27 : 15, window.innerWidth <= 480 ? 73 : 85)}%`,
      yPosition: `${clamp(convictionScore, window.innerWidth <= 480 ? 27 : 15, window.innerWidth <= 480 ? 73 : 85)}%`
    };
  }

  function splitSections(text) {
    const sections = [];
    const lines = String(text || '').split(/\r?\n/);
    let currentTitle = '';
    let bucket = [];

    function pushCurrent() {
      const content = bucket.join('\n').trim();
      if (currentTitle && content) {
        sections.push({ title: currentTitle, body: content });
      }
      bucket = [];
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = String(lines[i] || '');
      const trimmed = line.trim();

      if (!trimmed || isNoiseSeparator(trimmed)) {
        if (currentTitle) {
          bucket.push('');
        }
        continue;
      }

      if (/^#{1,6}\s*/.test(trimmed)) {
        pushCurrent();
        const headingText = cleanHeadingText(trimmed);
        let inlineBody = '';

        const upperInline = headingText.match(/^([A-Z0-9+&()\/\-—:\s]{4,}?)(\s+)([A-Z][a-z][^\n]*\s+[a-z].*)$/);
        if (upperInline) {
          currentTitle = String(upperInline[1] || '').trim();
          inlineBody = String(upperInline[3] || '').trim();
        } else {
          const subsectionInline = headingText.match(/^(\([a-z]\)\s+[A-Za-z][A-Za-z\s]{2,60})(\s+)([A-Z][a-z][^\n]*\s+[a-z].*)$/i);
          if (subsectionInline) {
            currentTitle = String(subsectionInline[1] || '').trim();
            inlineBody = String(subsectionInline[3] || '').trim();
          } else {
            currentTitle = headingText;
          }
        }

        if (inlineBody) {
          bucket.push(inlineBody);
        }
        continue;
      }

      if (isLikelyUppercaseHeading(trimmed)) {
        pushCurrent();
        currentTitle = trimmed;
        continue;
      }

      if (!currentTitle) {
        continue;
      }

      if (/^VERDICT=/.test(trimmed) || /^VERDICT:/i.test(trimmed)) {
        continue;
      }

      bucket.push(trimmed);
    }

    pushCurrent();
    return sections;
  }

  function formatInlineMarkup(text) {
    let html = escapeHtml(text);
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\[(LIVE|CALC|DATA|EST|RISK|MISS)\]/g, function(m, tag) {
      return '<span class="inline-tag' + (tag === 'MISS' ? ' tag-miss' : '') + '">' + tag + '</span>';
    });
    return html;
  }

  function normalizeListSpacing(text) {
    let normalized = String(text || '').replace(/\r/g, '');
    normalized = normalized.replace(/([^\n])\s+(?=#{1,3}\s+)/g, '$1\n');
    normalized = normalized.replace(/^(##\s+[A-Z0-9+&()\/\-—:\s]{4,}?)(\s+)(?=[A-Z][a-z])/gm, '$1\n');

    normalized = normalized.replace(/:\s+(?=\d+\.\s+)/g, ':\n');
    normalized = normalized.replace(/:\s+(?=-\s+)/g, ':\n');
    normalized = normalized.replace(/([.?!])\s+(?=-\s+\*\*|-\s+[A-Za-z0-9]|\d+\.\s+)/g, '$1\n');

    normalized = normalized.replace(/(\d+\.\s+[^\n]+?)(?=\s+\d+\.\s+)/g, '$1\n');
    normalized = normalized.replace(/(-\s+[^\n]+?)(?=\s+-\s+)/g, '$1\n');

    normalized = normalized.replace(/(###\s+\([a-z]\)\s+[A-Za-z][A-Za-z\s]{2,45})(\s+)(?=[A-Z][a-z][^\n]*\s+[a-z])/gi, '$1\n');
    normalized = normalized.replace(/(\*\*[^*]{2,80}\*\*:)\s+(?=[^\n])/g, '$1\n');
    normalized = normalized.replace(/^\s*[!#=_*\u2500\u2550]{6,}\s*$/gm, '');
    normalized = normalized.replace(/^\s*!+\s*/gm, '');

    normalized = normalized.replace(/\n{3,}/g, '\n\n');
    return normalized.trim();
  }

  function renderBodyRich(body) {
    const lines = normalizeListSpacing(body).split(/\r?\n/);
    const html = [];
    let paragraphLines = [];
    let listType = '';
    let listItems = [];

    function flushParagraph() {
      if (!paragraphLines.length) return;
      const merged = paragraphLines.join(' ');
      html.push(`<p>${formatInlineMarkup(merged)}</p>`);
      paragraphLines = [];
    }

    function flushList() {
      if (!listItems.length || !listType) return;
      const tag = listType;
      html.push(`<${tag}>${listItems.map(function item(line) {
        return `<li>${formatInlineMarkup(line)}</li>`;
      }).join('')}</${tag}>`);
      listItems = [];
      listType = '';
    }

    function openList(type) {
      if (listType === type) return;
      flushList();
      listType = type;
    }

    for (let i = 0; i < lines.length; i += 1) {
      const rawLine = String(lines[i] || '');
      const line = rawLine.trim();
      if (!line) {
        flushParagraph();
        if (listType) {
          let j = i + 1;
          while (j < lines.length && !String(lines[j] || '').trim()) {
            j += 1;
          }
          const nextLine = j < lines.length ? String(lines[j] || '').trim() : '';
          const continuesOrdered = listType === 'ol' && /^\d+\.\s+/.test(nextLine);
          const continuesUnordered = listType === 'ul' && /^[-*]\s+/.test(nextLine);
          if (continuesOrdered || continuesUnordered) {
            continue;
          }
        }
        flushList();
        continue;
      }

      if (isNoiseSeparator(line)) {
        flushParagraph();
        flushList();
        continue;
      }

      if (/^#{1,6}\s*/.test(line)) {
        flushParagraph();
        flushList();
        html.push(`<h4>${formatInlineMarkup(cleanHeadingText(line))}</h4>`);
        continue;
      }

      if (/^\d+\.\s+/.test(line)) {
        flushParagraph();
        openList('ol');
        // Strip ALL leading numeric prefixes ("1. ", "1. 1.1 ", "2. 1.2 ") so browser ol counter is the only number shown
        listItems.push(line.replace(/^(\d+\.[\d.]*\s+)+/, '').trim());
        continue;
      }

      if (/^[-*]\s+/.test(line)) {
        flushParagraph();
        openList('ul');
        listItems.push(line.replace(/^[-*]\s+/, '').trim());
        continue;
      }

      if (listType && listItems.length) {
        const isIndentedContinuation = /^\s{2,}\S/.test(rawLine);
        if (isIndentedContinuation) {
          const last = listItems.length - 1;
          listItems[last] = `${listItems[last]} ${line}`.trim();
          continue;
        }
      }

      if (isLikelyUppercaseHeading(line)) {
        flushParagraph();
        flushList();
        html.push(`<h4>${formatInlineMarkup(line)}</h4>`);
        continue;
      }

      if (/hard stop|analysis aborted|suppressed/i.test(line)) {
        flushParagraph();
        flushList();
        html.push(`<h4>${formatInlineMarkup(line)}</h4>`);
        continue;
      }

      if (/^VERDICT:/i.test(line)) {
        continue;
      }

      // Non-indented continuation inside any list item (ol or ul): append to current <li>
      // instead of flushing the list, which restarted counters and split dash-bullet sections.
      if (listType && listItems.length) {
        const last = listItems.length - 1;
        listItems[last] = `${listItems[last]} ${line}`.trim();
        continue;
      }

      if (listType) {
        flushList();
      }
      paragraphLines.push(line.replace(/^#{1,6}\s*/, '').trim());
    }

    flushParagraph();
    flushList();
    return html.join('');
  }

  function renderAnalysis(text, meta) {
    const plainText = stripAnsi(text);
    const verdict = parseVerdictSummary(plainText);
    const normalizedText = normalizeListSpacing(normalizeStructuralText(plainText));
    const sections = splitSections(normalizedText);

    reportShell.classList.add('visible');

    if (verdict) {
      const tone = getVerdictTone(verdict.verdict);
      const confidenceChips = parseConfidenceChips(verdict.confidence);
      const decisionMap = buildDecisionMapModel(verdict, confidenceChips);
      const confidenceHtml = confidenceChips.length
        ? confidenceChips.map(function renderChip(chip) {
          return `<span class="confidence-chip level-${escapeHtml(chip.tone)}"><span>${escapeHtml(chip.label)}</span><strong>${escapeHtml(chip.value)}</strong></span>`;
        }).join('')
        : `<span class="confidence-chip">${escapeHtml(verdict.confidence)}</span>`;

      reportSummary.innerHTML = `
        <article class="decision-hub tone-${escapeHtml(tone)}">
          <div class="decision-top">
            <div>
              <p class="decision-kicker">Investment Verdict · ${escapeHtml(verdict.date)}</p>
              <h3 class="decision-symbol">${escapeHtml(meta.symbol || 'N/A')}</h3>
            </div>
            <span class="verdict-pill verdict-${escapeHtml(tone)}">${escapeHtml(plainRating(verdict.verdict))}</span>
          </div>
          <p class="decision-lede"><strong>${escapeHtml(meta.symbol || 'Stock')}</strong> shows ${escapeHtml(decisionMap.summaryLine)}.</p>
          <div class="decision-metric-grid decision-detail-grid">
            <article class="decision-metric"><span class="label">Price for Target Margin</span><span class="value">${escapeHtml(verdict.buyBelow)}</span></article>
            <article class="decision-metric"><span class="label">Fair Value (Bear/Base/Bull)</span><span class="value">${escapeHtml(verdict.fairValue)}</span></article>
            <article class="decision-metric"><span class="label">${escapeHtml(verdict.premiumOrMosLabel)}</span><span class="value">${escapeHtml(verdict.premiumOrMosValue)}</span></article>
            <article class="decision-metric"><span class="label">Map Zone</span><span class="value">${escapeHtml(decisionMap.zoneLabel)}</span></article>
          </div>
          <div class="confidence-wrap">
            <p class="title">Confidence Breakdown</p>
            <div class="confidence-grid">${confidenceHtml}</div>
          </div>
          <p class="decision-disclaimer">Algorithmic research signal — not investment advice. See <a href="research-trust-disclosures.html">disclosures</a>.</p>
        </article>
      `;

      if (decisionMapArea) {
        const incompleteClass = decisionMap.dataIncomplete ? ' data-incomplete' : '';
        const sym = escapeHtml(meta.symbol || 'N/A');
        decisionMapArea.innerHTML = `
          <p class="decision-map-heading">Decision Map</p>
          <figure class="decision-map action-${escapeHtml(decisionMap.actionTone)}${incompleteClass}" aria-label="${escapeHtml(decisionMap.ariaLabel)}">
            <div class="decision-map-surface">
              <span class="decision-map-zone zone-top-left${decisionMap.zonePosition === 'zone-top-left' ? ' zone-active' : ''}">Quality,<br>Price Rich</span>
              <span class="decision-map-zone zone-top-right${decisionMap.zonePosition === 'zone-top-right' ? ' zone-active' : ''}">Strong on both</span>
              <span class="decision-map-zone zone-bottom-left${decisionMap.zonePosition === 'zone-bottom-left' ? ' zone-active' : ''}">Stand Aside</span>
              <span class="decision-map-zone zone-bottom-right${decisionMap.zonePosition === 'zone-bottom-right' ? ' zone-active' : ''}">Interesting,<br>Needs Proof</span>
              <span class="dm-ax-y" aria-hidden="true">↑ Conviction</span>
              <div class="dm-ax-row" aria-hidden="true"><span>← Low Reward</span><span>·</span><span>High Reward →</span></div>
              <div class="decision-map-point-wrap" tabindex="0" role="button" aria-expanded="false" aria-controls="dmScores-${sym}" aria-label="Tap to see ${sym} scores" style="--map-x:${escapeHtml(decisionMap.xPosition)}; --map-y:${escapeHtml(decisionMap.yPosition)}; --point-size:${escapeHtml(`${decisionMap.bubbleSize}px`)};">
                <span class="decision-map-pulse" aria-hidden="true"></span>
                <span class="decision-map-point" aria-hidden="true">
                  <span class="decision-map-point-symbol">${sym}</span>
                </span>
              </div>
            </div>
            <div class="dm-scores" id="dmScores-${sym}" role="region" aria-label="Score breakdown" hidden>
              <span class="dm-score-item"><span class="dm-label">Reward</span><strong>${escapeHtml(String(decisionMap.rewardScore))}%</strong></span>
              <span class="dm-score-item"><span class="dm-label">Conviction</span><strong>${escapeHtml(String(decisionMap.convictionScore))}%</strong></span>
              <span class="dm-score-item"><span class="dm-label">Uncertainty</span><strong>${escapeHtml(String(decisionMap.uncertaintyScore))}%</strong></span>
              <span class="dm-score-item"><span class="dm-label">Action</span><strong>${escapeHtml(String(decisionMap.actionScore))}%</strong></span>
            </div>
            <figcaption class="decision-map-caption">
              <div class="dm-legend">
                <span><b>Reward</b> Price discount to fair value. Higher = more upside.</span>
                <span><b>Conviction</b> Strength of fundamental &amp; forensic signals. Higher = cleaner story.</span>
                <span><b>Uncertainty</b> Data quality gaps. Lower = more reliable analysis.</span>
                <span><b>Action</b> Overall readiness score. Green = strong · Amber = mixed · Red = weak.</span>
              </div>
              <span class="dm-disclaimer">Not investment advice.</span>
            </figcaption>
          </figure>
        `;
        const pointWrap = decisionMapArea.querySelector('.decision-map-point-wrap');
        const dmScoresEl = decisionMapArea.querySelector('.dm-scores');
        if (pointWrap && dmScoresEl) {
          function toggleDmScores() {
            const open = pointWrap.getAttribute('aria-expanded') === 'true';
            pointWrap.setAttribute('aria-expanded', String(!open));
            if (open) { dmScoresEl.setAttribute('hidden', ''); }
            else { dmScoresEl.removeAttribute('hidden'); }
          }
          pointWrap.addEventListener('click', toggleDmScores);
          pointWrap.addEventListener('keydown', function(e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleDmScores(); }
          });
        }
      }
    } else {
      reportSummary.innerHTML = `<article class="decision-hub tone-neutral"><div class="decision-top"><div><p class="decision-kicker">Investment Verdict</p><h3 class="decision-symbol">${escapeHtml(meta.symbol || 'N/A')}</h3></div><span class="verdict-pill verdict-neutral">Unavailable</span></div></article>`;
    }

    const renderedSections = sections.map(function section(entry) {
      const combined = `${entry.title}\n${entry.body}`.toLowerCase();
      const isHardStop = /hard stop|analysis aborted|structural halt/.test(combined);
      const cardClass = isHardStop ? 'section-card hard-stop' : 'section-card';
      return `<article class="${cardClass}"><h3>${escapeHtml(cleanHeadingText(entry.title))}</h3>${renderBodyRich(entry.body)}</article>`;
    }).join('');

    reportSections.innerHTML = renderedSections;

    if (!sections.length) {
      reportSections.innerHTML = '<article class="section-card"><h3>Analysis</h3><p>Structured sections were not detected. Use raw output for full details.</p></article>';
    }
  }

  async function loadSnapshot(symbol) {
    const url = `${buildApiUrl('/api/stedrokgpt-quote-snapshot')}?symbol=${encodeURIComponent(symbol)}`;
    const headers = {};
    if (activeAccessToken) {
      headers.Authorization = `Bearer ${activeAccessToken}`;
    }
    return fetchJson(url, { method: 'GET', headers }, 15000);
  }

  function sleep(ms) {
    return new Promise(function resolveSleep(resolve) {
      setTimeout(resolve, ms);
    });
  }

  async function loadDeepAnalysis(symbol) {
    const endpoint = buildApiUrl('/api/stedrokgpt-cli-stock');
    const payload = { symbol, force_refresh: false };

    for (let attempt = 1; attempt <= 6; attempt += 1) {
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (activeAccessToken) {
          headers.Authorization = `Bearer ${activeAccessToken}`;
        }
        return await fetchJson(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload)
        }, 220000);
      } catch (error) {
        if (error && error.status === 429 && attempt < 6) {
          const retryAfterMs = Number(error?.payload?.retry_after_ms || 0);
          const waitMs = Math.max(retryAfterMs, 2500 * attempt);
          setStatus('Another analysis is already running. Waiting for the engine to free up...', 'info');
          await sleep(waitMs);
          continue;
        }
        throw error;
      }
    }

    throw new Error('Deep analysis request failed after retries.');
  }

  function normalizeSymbol(rawValue) {
    const symbol = String(rawValue || '').trim().toUpperCase();
    if (!SYMBOL_RE.test(symbol)) {
      return null;
    }
    const suffixAliases = {
      ASX: 'AX',
      LON: 'L',
      LSE: 'L',
      HKG: 'HK',
      HKEX: 'HK',
      TYO: 'T',
      JPX: 'T',
      NSE: 'NS',
      BSE: 'BO',
      TSX: 'TO',
      TSXV: 'V',
      NZX: 'NZ',
      SGX: 'SI',
      SIX: 'SW',
      XETRA: 'DE',
      B3: 'SA',
      BMV: 'MX',
      TASE: 'TA'
    };
    const parts = symbol.split('.');
    const suffix = parts.length > 1 ? parts[parts.length - 1] : '';
    if (suffixAliases[suffix]) {
      parts[parts.length - 1] = suffixAliases[suffix];
      return parts.join('.');
    }
    return symbol;
  }

  form.addEventListener('submit', async function onSubmit(event) {
    event.preventDefault();
    if (!hasPaidAccess) {
      setStatus('Upgrade to Pro to run StedrokGPT Research Lab.', 'error');
      return;
    }
    const symbol = normalizeSymbol(tickerInput.value);

    if (!symbol) {
      setStatus('Invalid ticker format. Example: AAPL', 'error');
      return;
    }

    tickerInput.value = symbol;
    analyzeButton.disabled = true;
    analyzeButton.textContent = 'Running...';
    resetUi();

    try {
      setStage(stageFast, 'loading');
      setStatus(`Stage 1: loading live snapshot for ${symbol}...`, 'info');
      const snap = await loadSnapshot(symbol);
      renderSnapshot(snap.snapshot || {});
      setStage(stageFast, 'done');

      setStage(stageDeep, 'loading');
      setStatus('Stage 2: building deep report...', 'info');
      const deep = await loadDeepAnalysis(symbol);
      const output = String(deep.output || '').trim();
      if (!output) {
        throw new Error('No deep analysis output returned.');
      }

      renderAnalysis(output, {
        symbol,
        cached: Boolean(deep.cached)
      });

      setStage(stageDeep, 'done');
      const cacheNote = deep.cached ? ' (cached)' : '';
      setStatus(`Deep analysis ready for ${symbol}${cacheNote}.`, 'info');
    } catch (error) {
      setStage(stageDeep, 'error');
      if (!stageFast.classList.contains('done')) {
        setStage(stageFast, 'error');
      }
      setStatus(normalizeApiErrorMessage(error), 'error');
    } finally {
      analyzeButton.disabled = !hasPaidAccess;
      analyzeButton.textContent = 'Analyze';
    }
  });

  resetUi();
  setFormEnabled(false);
  enforcePaidAccess();
})();
