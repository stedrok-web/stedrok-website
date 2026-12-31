// Dashboard - Updated for Option 1 Architecture
// Loads picks from Cloudflare Worker API instead of static JSON
// Updated: 2026-02-14

let currentUser = null;
let userProfile = null;
let allStocks = [];
let currentSortColumn = 'market_cap';
let currentSortDirection = 'desc';
let selectedExchange = '';
const PAGE_SIZE = 50;
let currentPage = 0;
let _pagedStocks = [];
let exchangePoints = [];
let listDataDate = '';
const US_EXCHANGE = 'USA (NYSE/NASDAQ)';
let globeView = null;
let globeResizeBound = false;
let globeResizeObserver = null;
let tickerSummaryCache = new Map();
let tickerSummaryInFlight = new Map();
let tickerInsightUiBound = false;
let activeInsightTicker = '';
let currentAccessToken = '';
let lastInsightTriggerEl = null;
let currentLaneMode = 'core';

// No hidden dashboard score filters or guardrails — all BUYs show for all lanes.
const DEFAULT_MIN_SCORE_THRESHOLD_BY_LANE = Object.freeze({
  core: Number.NaN,
  hybrid: Number.NaN,
});

const DEFAULT_LANE_GUARDRAILS = Object.freeze({
  core: Object.freeze({}),
  hybrid: Object.freeze({}),
});

const EUROPE_REGION_COUNTRIES = new Set([
  'GERMANY',
  'FRANCE',
  'ITALY',
  'SPAIN',
  'NETHERLANDS',
  'BELGIUM',
  'PORTUGAL',
  'AUSTRIA',
  'FINLAND',
  'SWEDEN',
  'DENMARK',
  'NORWAY',
  'SWITZERLAND',
  'LUXEMBOURG',
  'GREECE',
  'POLAND',
  'CZECH REPUBLIC',
  'IRELAND'
]);

const DEVELOPED_REGION_COUNTRIES = new Set([
  'CANADA',
  'NEW ZEALAND',
  'SINGAPORE',
  'HONG KONG',
  'SOUTH KOREA',
  'TAIWAN',
  'ISRAEL'
]);

// ============================================================
// Score cell helper - color graduation + mini bar
// ============================================================
function truncate(s,n){if(!s||s.length<=n)return s;return s.slice(0,n-1)+"…";}
function scoreCell(val, label) {
  if (val == null || val === '' || val === undefined) return `<td class="score-val" data-l="${label}">—</td>`;
  const n = Math.round(parseFloat(val));
  const tier = n >= 70 ? 'high' : n >= 40 ? 'mid' : 'low';
  const cls  = n >= 70 ? 'score-high' : n >= 40 ? 'score-mid' : 'score-low';
  return '<td class="score-val ' + cls + '" data-l="' + label + '" data-value="' + n + '"><div class="score-bar-wrap"><span>' + n + '</span><div class="score-bar"><div class="score-bar-fill ' + tier + '" style="width:' + n + '%"></div></div></div></td>';
}

// ============================================================
// Skeleton loading rows
// ============================================================
function showTableSkeleton() {
  const tbody = document.getElementById('stocksTableBody');
  if (!tbody) return;
  let html = '';
  for (let i = 0; i < 6; i++) {
    html += '<tr class="skeleton-row">' + '<td>&nbsp;</td>'.repeat(14) + '</tr>';
  }
  tbody.innerHTML = html;
}

// ============================================================
// Dashboard stat bar (BUY / WATCH / AVOID counts)
// ============================================================
function updateStatBar(stocks) {
  const bar = document.getElementById('dashStatBar');
  if (!bar) return;
  const buy   = stocks.filter(s => s.decision === 'BUY').length;
  const watch = stocks.filter(s => s.decision === 'WATCH').length;
  const avoid = stocks.filter(s => s.decision === 'AVOID').length;
  const check = stocks.filter(s => s.decision === 'CHECK').length;
  if (buy + watch + avoid + check === 0) { bar.style.display = 'none'; return; }
  let html =
    (buy   ? '<span class="dash-stat buy">' + buy + (userProfile && userProfile.subscription_status === 'free' ? ' shown' : ' passed') + '</span>' : '') +
    (watch ? '<span class="dash-stat watch">' + watch + ' on watch</span>' : '') +
    (avoid ? '<span class="dash-stat avoid">' + avoid + ' did not pass</span>' : '') +
    (check ? '<span class="dash-stat watch">' + check + ' need checking</span>' : '');

  bar.innerHTML = html;
  bar.style.display = 'flex';
}

// ============================================================
// Pillar bars in ticker insight panel
// ============================================================
function populatePillarBars(stock) {
  const wrap = document.getElementById('tickerPillarBars');
  if (!wrap) return;
  const pillars = [
    { fill: 'pillarFillValue',   val: 'pillarValValue',   v: stock ? stock.value_score   : null },
    { fill: 'pillarFillQuality', val: 'pillarValQuality', v: stock ? stock.quality_score : null },
    { fill: 'pillarFillRisk',    val: 'pillarValRisk',    v: stock ? stock.risk_score    : null },
    { fill: 'pillarFillDip',     val: 'pillarValDip',     v: stock ? stock.dip_score     : null }
  ];
  let hasData = false;
  pillars.forEach(function(p) {
    const el = document.getElementById(p.fill);
    const vl = document.getElementById(p.val);
    if (p.v != null && p.v !== '') {
      const n = Math.round(parseFloat(p.v));
      const tier = n >= 70 ? 'tier-high' : n >= 40 ? 'tier-mid' : 'tier-low';
      if (el) {
        el.style.width = n + '%';
        el.className = el.className.replace(/\btier-(high|mid|low)\b/g, '').trim() + ' ' + tier;
      }
      if (vl) vl.textContent = n;
      hasData = true;
    } else {
      if (el) el.style.width = '0%';
      if (vl) vl.textContent = '—';
    }
  });
  wrap.style.display = hasData ? 'grid' : 'none';
}


// API URL from central config (js/config.js must be loaded before this file)
const API_URL = CONFIG.API_BASE_URL;

const DASHBOARD_LANE_LABELS = {
  core: 'Core',
  hybrid: 'AI Hybrid',
};

const DASHBOARD_LANE_DESCRIPTIONS = {
  core: 'The same fixed rules for every company, using published accounts, share prices and analyst targets.',
  hybrid: 'Beta. A separate list of companies that are not on the Core list, checked by AI against current data and news. On this list, the estimated value is the average price target set by analysts.'
};


const EXCHANGE_COORDINATES = {
  'USA (NYSE/NASDAQ)': { lat: 40.757, lng: -73.985 }, // Nasdaq MarketSite (NYC)
  'Canada (TSX)': { lat: 43.653, lng: -79.383 }, // TSX alt label
  'Hong Kong': { lat: 22.285, lng: 114.158 }, // HKEX
  'China': { lat: 31.230, lng: 121.474 }, // Shanghai exchange cluster
  'Shanghai (China)': { lat: 31.230, lng: 121.474 }, // SSE
  'Shenzhen (China)': { lat: 22.543, lng: 114.058 }, // SZSE
  'London (UK)': { lat: 51.514, lng: -0.088 }, // London Stock Exchange
  'Australia (ASX)': { lat: -33.866, lng: 151.209 }, // ASX Sydney
  'New Zealand (NZX)': { lat: -36.849, lng: 174.763 }, // NZX Auckland
  'Paris (France)': { lat: 48.868, lng: 2.347 }, // Euronext Paris
  'Amsterdam (Netherlands)': { lat: 52.372, lng: 4.893 }, // Euronext Amsterdam
  'Frankfurt (Germany)': { lat: 50.114, lng: 8.678 }, // Frankfurt Stock Exchange
  'Madrid (Spain)': { lat: 40.415, lng: -3.694 }, // Bolsa de Madrid
  'Mexico': { lat: 19.433, lng: -99.133 }, // Bolsa Mexicana de Valores
  'Brazil (B3)': { lat: -23.548, lng: -46.638 }, // B3 Sao Paulo
  'India': { lat: 19.076, lng: 72.878 }, // NSE/BSE Mumbai
  'South Korea': { lat: 37.567, lng: 126.978 }, // KRX Seoul
  'Taiwan': { lat: 25.033, lng: 121.565 }, // TWSE Taipei
  'Tel Aviv (Israel)': { lat: 32.085, lng: 34.782 }, // TASE
  'Johannesburg (South Africa)': { lat: -26.205, lng: 28.047 }, // JSE
  'Copenhagen (Denmark)': { lat: 55.676, lng: 12.568 }, // Nasdaq Copenhagen
  'Oslo (Norway)': { lat: 59.913, lng: 10.739 }, // Oslo Bors
  'Milan (Italy)': { lat: 45.464, lng: 9.191 }, // Borsa Italiana
  'Stockholm (Sweden)': { lat: 59.334, lng: 18.066 }, // Nasdaq Stockholm
  'Brussels (Belgium)': { lat: 50.850, lng: 4.352 }, // Euronext Brussels
  'Helsinki (Finland)': { lat: 60.170, lng: 24.941 }, // Nasdaq Helsinki
  'SIX (Switzerland)': { lat: 47.376, lng: 8.541 }, // SIX Swiss Exchange
  'Zurich (Switzerland)': { lat: 47.376, lng: 8.541 }, // SIX alt label
  'Lisbon (Portugal)': { lat: 38.722, lng: -9.139 }, // Euronext Lisbon
  'Vienna (Austria)': { lat: 48.208, lng: 16.373 }, // Wiener Borse
  'Warsaw (Poland)': { lat: 52.229, lng: 21.012 }, // Warsaw Stock Exchange
  'Athens (Greece)': { lat: 37.983, lng: 23.727 }, // Athens Exchange
  'Abu Dhabi (UAE)': { lat: 24.453, lng: 54.377 }, // ADX
  'Singapore': { lat: 1.290, lng: 103.851 }, // SGX
  'Toronto (Canada)': { lat: 43.653, lng: -79.383 }, // TSX
  'Tokyo (Japan)': { lat: 35.676, lng: 139.650 }, // JPX
  'Prague (Czech Republic)': { lat: 50.076, lng: 14.427 } // Prague Stock Exchange
};

const COUNTRY_COORDINATES = {
  'United States': { lat: 39.828, lng: -98.579 },
  'China': { lat: 35.861, lng: 104.195 },
  'Hong Kong': { lat: 22.319, lng: 114.169 },
  'United Kingdom': { lat: 55.378, lng: -3.436 },
  'Canada': { lat: 56.130, lng: -106.346 },
  'France': { lat: 46.227, lng: 2.213 },
  'Singapore': { lat: 1.352, lng: 103.820 },
  'Australia': { lat: -25.274, lng: 133.775 },
  'New Zealand': { lat: -40.901, lng: 174.886 },
  'Germany': { lat: 51.165, lng: 10.451 },
  'Ireland': { lat: 53.412, lng: -8.243 },
  'Denmark': { lat: 56.263, lng: 9.502 },
  'Sweden': { lat: 60.128, lng: 18.643 },
  'Finland': { lat: 61.924, lng: 25.748 },
  'Belgium': { lat: 50.503, lng: 4.469 },
  'Poland': { lat: 51.919, lng: 19.145 },
  'Spain': { lat: 40.464, lng: -3.749 },
  'Portugal': { lat: 39.399, lng: -8.224 },
  'Greece': { lat: 39.074, lng: 21.824 },
  'Norway': { lat: 60.472, lng: 8.468 },
  'Netherlands': { lat: 52.132, lng: 5.291 },
  'Switzerland': { lat: 46.818, lng: 8.227 },
  'Austria': { lat: 47.517, lng: 14.550 },
  'Italy': { lat: 41.871, lng: 12.567 },
  'Japan': { lat: 36.205, lng: 138.252 },
  'India': { lat: 20.594, lng: 78.963 },
  'South Korea': { lat: 35.908, lng: 127.767 },
  'Taiwan': { lat: 23.697, lng: 120.961 },
  'Israel': { lat: 31.047, lng: 34.852 },
  'United Arab Emirates': { lat: 23.425, lng: 53.848 },
  'Brazil': { lat: -14.236, lng: -51.925 },
  'Mexico': { lat: 23.634, lng: -102.553 },
  'South Africa': { lat: -30.559, lng: 22.938 },
  'Luxembourg': { lat: 49.815, lng: 6.129 },
  'Chile': { lat: -35.675, lng: -71.543 }
};

const EXCHANGE_COORDINATE_RULES = [
  { regex: /(nyse|nasdaq|usa)/i, key: 'USA (NYSE/NASDAQ)' },
  { regex: /(toronto|tsx|canada)/i, key: 'Toronto (Canada)' },
  { regex: /hong\s*kong/i, key: 'Hong Kong' },
  { regex: /(shanghai|sse|china)/i, key: 'Shanghai (China)' },
  { regex: /(shenzhen|szse)/i, key: 'Shenzhen (China)' },
  { regex: /(india|nse|bse)/i, key: 'India' },
  { regex: /(brazil|b3|sao\s*paulo)/i, key: 'Brazil (B3)' },
  { regex: /(mexico|bmv)/i, key: 'Mexico' },
  { regex: /(south\s*korea|krx|kospi|kosdaq)/i, key: 'South Korea' },
  { regex: /(taiwan|twse|tpex)/i, key: 'Taiwan' },
  { regex: /(tel\s*aviv|tase)/i, key: 'Tel Aviv (Israel)' },
  { regex: /(johannesburg|jse)/i, key: 'Johannesburg (South Africa)' },
  { regex: /(new\s*zealand|nzx|auckland)/i, key: 'New Zealand (NZX)' },
  { regex: /(frankfurt|xetra)/i, key: 'Frankfurt (Germany)' },
  { regex: /(copenhagen|nasdaq\s*copenhagen)/i, key: 'Copenhagen (Denmark)' },
  { regex: /(stockholm|nasdaq\s*stockholm)/i, key: 'Stockholm (Sweden)' },
  { regex: /(amsterdam|euronext\s*amsterdam)/i, key: 'Amsterdam (Netherlands)' },
  { regex: /(paris|euronext\s*paris)/i, key: 'Paris (France)' },
  { regex: /(madrid|bolsa\s*de\s*madrid)/i, key: 'Madrid (Spain)' },
  { regex: /(oslo|bors)/i, key: 'Oslo (Norway)' },
  { regex: /(london|lse)/i, key: 'London (UK)' },
  { regex: /(zurich|switzerland|six)/i, key: 'SIX (Switzerland)' }
];

// Derived from the 2026-02-21 scored CSV universe where exchange can be blank.
const EXCHANGE_FROM_SUFFIX = {
  AX: 'Australia (ASX)',
  L: 'London (UK)',
  HK: 'Hong Kong',
  TW: 'Taiwan (TWSE)',
  SS: 'Shanghai (China)',
  SZ: 'Shenzhen (China)',
  OL: 'Oslo (Norway)',
  DE: 'Frankfurt (Germany)',
  PA: 'Paris (France)',
  MI: 'Milan (Italy)',
  ST: 'Stockholm (Sweden)',
  MC: 'Madrid (Spain)',
  AE: 'Abu Dhabi (UAE)',
  BR: 'Brussels (Belgium)',
  HE: 'Helsinki (Finland)',
  CO: 'Copenhagen (Denmark)',
  AS: 'Amsterdam (Netherlands)',
  SW: 'SIX (Switzerland)',
  LS: 'Lisbon (Portugal)',
  VI: 'Vienna (Austria)',
  WA: 'Warsaw (Poland)',
  AT: 'Athens (Greece)',
  TO: 'Toronto (Canada)',
  V: 'Toronto (Canada)',
  T: 'Tokyo (Japan)',
  PR: 'Prague (Czech Republic)',
  NS: 'India',
  BO: 'India',
  KS: 'South Korea',
  KQ: 'South Korea',
  SI: 'Singapore',
  SA: 'Brazil (B3)',
  MX: 'Mexico',
  TA: 'Tel Aviv (Israel)',
  JO: 'Johannesburg (South Africa)',
  NZ: 'New Zealand (NZX)'
};

const COUNTRY_FROM_SUFFIX = {
  AX: 'Australia',
  L: 'United Kingdom',
  HK: 'Hong Kong',
  TW: 'Taiwan',
  SS: 'China',
  SZ: 'China',
  OL: 'Norway',
  DE: 'Germany',
  PA: 'France',
  MI: 'Italy',
  ST: 'Sweden',
  MC: 'Spain',
  AE: 'United Arab Emirates',
  BR: 'Belgium',
  HE: 'Finland',
  CO: 'Denmark',
  AS: 'Netherlands',
  SW: 'Switzerland',
  LS: 'Portugal',
  VI: 'Austria',
  WA: 'Poland',
  AT: 'Greece',
  TO: 'Canada',
  V: 'Canada',
  T: 'Japan',
  PR: 'Czech Republic',
  NS: 'India',
  BO: 'India',
  KS: 'South Korea',
  KQ: 'South Korea',
  SI: 'Singapore',
  SA: 'Brazil',
  MX: 'Mexico',
  TA: 'Israel',
  JO: 'South Africa',
  NZ: 'New Zealand'
};

const EXCHANGE_DEFAULT_BY_COUNTRY = {
  'United States': 'USA (NYSE/NASDAQ)',
  'Australia': 'Australia (ASX)',
  'United Kingdom': 'London (UK)',
  'China': 'Hong Kong',
  'Canada': 'Toronto (Canada)',
  'Germany': 'Frankfurt (Germany)',
  'France': 'Paris (France)',
  'Norway': 'Oslo (Norway)',
  'Italy': 'Milan (Italy)',
  'Netherlands': 'Amsterdam (Netherlands)',
  'Switzerland': 'SIX (Switzerland)',
  'Spain': 'Madrid (Spain)',
  'Israel': 'USA (NYSE/NASDAQ)',
  'Sweden': 'Stockholm (Sweden)',
  'Ireland': 'London (UK)',
  'United Arab Emirates': 'Abu Dhabi (UAE)',
  'Hong Kong': 'Hong Kong',
  'Denmark': 'Copenhagen (Denmark)',
  'Belgium': 'Brussels (Belgium)',
  'Finland': 'Helsinki (Finland)',
  'Brazil': 'Brazil (B3)',
  'Luxembourg': 'Paris (France)',
  'Singapore': 'Singapore',
  'New Zealand': 'New Zealand (NZX)',
  'Greece': 'Athens (Greece)',
  'Japan': 'Tokyo (Japan)',
  'Mexico': 'Mexico',
  'Argentina': 'USA (NYSE/NASDAQ)',
  'Portugal': 'Lisbon (Portugal)',
  'South Africa': 'Johannesburg (South Africa)',
  'Austria': 'Vienna (Austria)',
  'India': 'India',
  'Taiwan': 'Taiwan',
  'Poland': 'Warsaw (Poland)',
  'South Korea': 'South Korea',
  'Chile': 'USA (NYSE/NASDAQ)',
  'Jersey': 'London (UK)',
  'Bermuda': 'USA (NYSE/NASDAQ)',
  'Cayman Islands': 'USA (NYSE/NASDAQ)',
  'Peru': 'Mexico',
  'Colombia': 'Mexico',
  'Uruguay': 'Brazil (B3)',
  'Indonesia': 'Singapore',
  'Czech Republic': 'Prague (Czech Republic)',
  'Macau': 'Hong Kong',
  'Cyprus': 'Athens (Greece)',
  'British Virgin Islands': 'USA (NYSE/NASDAQ)',
  'Turkey': 'London (UK)',
  'Monaco': 'Paris (France)',
  'Thailand': 'Singapore',
  'Panama': 'USA (NYSE/NASDAQ)',
  'Guernsey': 'London (UK)',
  'Kazakhstan': 'London (UK)',
  'Vietnam': 'Singapore',
  'Costa Rica': 'USA (NYSE/NASDAQ)',
  'Bahamas': 'USA (NYSE/NASDAQ)',
  'Iceland': 'London (UK)',
  'Bahrain': 'Abu Dhabi (UAE)',
  'Malaysia': 'Singapore',
  'Dominican Republic': 'USA (NYSE/NASDAQ)',
  'Isle of Man': 'London (UK)',
  'Philippines': 'Singapore',
  'Mongolia': 'Hong Kong'
};

// Normalize country labels from API payloads so exchange/currency/globe lookups
// stay stable across case and naming variations.
const COUNTRY_ALIASES = {
  'UNITED STATES OF AMERICA': 'United States',
  'U.S.A.': 'United States',
  'US': 'United States',
  'UK': 'United Kingdom',
  'ENGLAND': 'United Kingdom',
  'GREAT BRITAIN': 'United Kingdom',
  'UAE': 'United Arab Emirates',
  'KOREA, REPUBLIC OF': 'South Korea',
  'REPUBLIC OF KOREA': 'South Korea',
  'KOREA SOUTH': 'South Korea',
  'VIET NAM': 'Vietnam',
  'CZECHIA': 'Czech Republic',
  "PEOPLES REPUBLIC OF CHINA": "China",
  'MAINLAND CHINA': 'China',
  'HONG KONG SAR': 'Hong Kong'
};

const COUNTRY_NAME_BY_UPPER = {
  ...Object.fromEntries(Object.keys(COUNTRY_COORDINATES).map(name => [name.toUpperCase(), name])),
  ...Object.fromEntries(Object.keys(EXCHANGE_DEFAULT_BY_COUNTRY).map(name => [name.toUpperCase(), name]))
};

const EXCHANGE_DEFAULT_BY_COUNTRY_UPPER = Object.fromEntries(
  Object.entries(EXCHANGE_DEFAULT_BY_COUNTRY).map(([country, exchange]) => [country.toUpperCase(), exchange])
);

const COUNTRY_ALIAS_LOOKUP = Object.fromEntries(
  Object.entries(COUNTRY_ALIASES).map(([alias, canonical]) => [alias.toUpperCase(), canonical])
);

const PRIORITY_MARKET_COUNTRIES = new Set([
  'UNITED STATES',
  'UNITED KINGDOM',
  'AUSTRALIA',
  'CANADA',
  'NEW ZEALAND',
  'IRELAND',
  'GERMANY',
  'FRANCE',
  'ITALY',
  'SPAIN',
  'NETHERLANDS',
  'BELGIUM',
  'PORTUGAL',
  'AUSTRIA',
  'FINLAND',
  'SWEDEN',
  'DENMARK',
  'NORWAY',
  'SWITZERLAND',
  'LUXEMBOURG',
  'GREECE',
  'POLAND',
  'CZECH REPUBLIC'
]);

const PRIORITY_MARKET_EXCHANGES = new Set([
  'USA (NYSE/NASDAQ)',
  'LONDON (UK)',
  'AUSTRALIA (ASX)',
  'TORONTO (CANADA)',
  'NEW ZEALAND (NZX)',
  'FRANKFURT (GERMANY)',
  'PARIS (FRANCE)',
  'AMSTERDAM (NETHERLANDS)',
  'MADRID (SPAIN)',
  'MILAN (ITALY)',
  'STOCKHOLM (SWEDEN)',
  'HELSINKI (FINLAND)',
  'COPENHAGEN (DENMARK)',
  'OSLO (NORWAY)',
  'BRUSSELS (BELGIUM)',
  'SIX (SWITZERLAND)',
  'ZURICH (SWITZERLAND)',
  'LISBON (PORTUGAL)',
  'VIENNA (AUSTRIA)',
  'WARSAW (POLAND)',
  'ATHENS (GREECE)',
  'PRAGUE (CZECH REPUBLIC)'
]);

const PRIORITY_MARKET_SUFFIXES = new Set([
  'AX', 'L', 'TO', 'V', 'NZ',
  'DE', 'PA', 'AS', 'MC', 'MI', 'ST',
  'HE', 'CO', 'OL', 'BR', 'SW', 'LS', 'VI', 'WA', 'AT', 'PR'
]);

function canonicalCountryName(country) {
  const normalized = normalizeCountryName(country);
  if (!normalized) return '';

  const upper = normalized.toUpperCase();
  const alias = COUNTRY_ALIAS_LOOKUP[upper];
  if (alias) return alias;

  return COUNTRY_NAME_BY_UPPER[upper] || normalized;
}

function canonicalCountryLookupKey(country) {
  const canonical = canonicalCountryName(country);
  return canonical ? canonical.toUpperCase() : '';
}


// Currency inference helpers for global display formatting.
// Priority in resolveCurrencyCode():
// explicit row currency -> exchange label -> ticker suffix -> country -> USD fallback.
const CURRENCY_FROM_SUFFIX = {
  AX: 'AUD',
  HK: 'HKD',
  L: 'GBP',
  PA: 'EUR',
  DE: 'EUR',
  AS: 'EUR',
  MC: 'EUR',
  MI: 'EUR',
  SW: 'CHF',
  VX: 'CHF',
  OL: 'NOK',
  ST: 'SEK',
  STO: 'SEK',
  CO: 'DKK',
  HE: 'EUR',
  WA: 'PLN',
  PR: 'CZK',
  AT: 'EUR',
  LS: 'EUR',
  BR: 'EUR',
  AE: 'AED',
  NZ: 'NZD',
  T: 'JPY',
  TYO: 'JPY',
  SI: 'SGD',
  KS: 'KRW',
  KQ: 'KRW',
  SS: 'CNY',
  SZ: 'CNY',
  BSE: 'INR',
  NSE: 'INR',
  BO: 'INR',
  NS: 'INR',
  TO: 'CAD',
  V: 'CAD',
  SA: 'BRL',
  MX: 'MXN',
  TA: 'ILS',
  JO: 'ZAR'
};

const CURRENCY_BY_COUNTRY = {
  'UNITED STATES': 'USD',
  'USA': 'USD',
  'US': 'USD',
  'UNITED KINGDOM': 'GBP',
  'AUSTRALIA': 'AUD',
  'NEW ZEALAND': 'NZD',
  'CANADA': 'CAD',
  'HONG KONG': 'HKD',
  'CHINA': 'CNY',
  'TAIWAN': 'TWD',
  'JAPAN': 'JPY',
  'SOUTH KOREA': 'KRW',
  'INDIA': 'INR',
  'SINGAPORE': 'SGD',
  'ISRAEL': 'ILS',
  'UNITED ARAB EMIRATES': 'AED',
  'SAUDI ARABIA': 'SAR',
  'QATAR': 'QAR',
  'BAHRAIN': 'BHD',
  'TURKEY': 'TRY',
  'THAILAND': 'THB',
  'MALAYSIA': 'MYR',
  'INDONESIA': 'IDR',
  'PHILIPPINES': 'PHP',
  'VIETNAM': 'VND',
  'GERMANY': 'EUR',
  'FRANCE': 'EUR',
  'ITALY': 'EUR',
  'SPAIN': 'EUR',
  'NETHERLANDS': 'EUR',
  'BELGIUM': 'EUR',
  'PORTUGAL': 'EUR',
  'IRELAND': 'EUR',
  'AUSTRIA': 'EUR',
  'FINLAND': 'EUR',
  'GREECE': 'EUR',
  'LUXEMBOURG': 'EUR',
  'CYPRUS': 'EUR',
  'MONACO': 'EUR',
  'SLOVAKIA': 'EUR',
  'SLOVENIA': 'EUR',
  'ESTONIA': 'EUR',
  'LATVIA': 'EUR',
  'LITHUANIA': 'EUR',
  'SWITZERLAND': 'CHF',
  'DENMARK': 'DKK',
  'SWEDEN': 'SEK',
  'NORWAY': 'NOK',
  'CZECH REPUBLIC': 'CZK',
  'POLAND': 'PLN',
  'MEXICO': 'MXN',
  'BRAZIL': 'BRL',
  'CHILE': 'CLP',
  'COLOMBIA': 'COP',
  'PERU': 'PEN',
  'ARGENTINA': 'ARS',
  'URUGUAY': 'UYU',
  'SOUTH AFRICA': 'ZAR',
  'KAZAKHSTAN': 'KZT',
  'ICELAND': 'ISK',
  'BERMUDA': 'BMD',
  'CAYMAN ISLANDS': 'KYD',
  'BRITISH VIRGIN ISLANDS': 'USD',
  'JERSEY': 'GBP',
  'GUERNSEY': 'GBP',
  'BAHAMAS': 'BSD',
  'PANAMA': 'USD',
  'COSTA RICA': 'CRC',
  'MACAU': 'MOP',
  'DOMINICAN REPUBLIC': 'DOP',
  'ISLE OF MAN': 'GBP',
  'MONGOLIA': 'MNT'
};

const CURRENCY_SYMBOLS = {
  USD: '$',
  GBP: 'GBP ',
  EUR: 'EUR ',
  JPY: 'JPY ',
  CNY: 'CNY ',
  HKD: 'HK$',
  KRW: 'KRW ',
  INR: 'INR ',
  CHF: 'CHF ',
  CAD: 'C$',
  AUD: 'A$',
  SEK: 'SEK ',
  NOK: 'NOK ',
  DKK: 'DKK ',
  SGD: 'S$',
  TWD: 'NT$',
  BRL: 'R$',
  ZAR: 'ZAR ',
  MXN: 'MX$',
  ILS: 'ILS ',
  PLN: 'PLN ',
  THB: 'THB ',
  MYR: 'RM',
  IDR: 'Rp',
  PHP: 'PHP ',
  TRY: 'TRY ',
  RUB: 'RUB ',
  SAR: 'SAR ',
  AED: 'AED ',
  NZD: 'NZ$',
  CLP: 'CL$',
  COP: 'COL$',
  PEN: 'S/',
  CZK: 'CZK ',
  ARS: 'AR$',
  UYU: 'UY$',
  KZT: 'KZT ',
  ISK: 'ISK ',
  BMD: 'BD$',
  KYD: 'CI$',
  BSD: 'B$',
  CRC: 'CRC ',
  MOP: 'MOP ',
  VND: 'VND ',
  BHD: 'BHD ',
  QAR: 'QAR ',
  DOP: 'RD$',
  MNT: 'MNT '
};

function normalizeCurrencyCode(value) {
  return String(value || '').trim().toUpperCase();
}

function extractTickerSuffixFromStock(stock) {
  const rawTicker = String(stock?.ticker || stock?.symbol || '').trim().toUpperCase();
  if (!rawTicker.includes('.')) return '';
  const parts = rawTicker.split('.');
  return parts[parts.length - 1] || '';
}

function currencyFromExchangeLabel(exchange) {
  const ex = normalizeExchangeLabel(exchange).toUpperCase();
  if (!ex) return '';
  if (ex.includes('NYSE') || ex.includes('NASDAQ') || ex.includes('USA')) return 'USD';
  if (ex.includes('TORONTO') || ex.includes('TSX') || ex.includes('CANADA')) return 'CAD';
  if (ex.includes('HONG KONG')) return 'HKD';
  if (ex.includes('SHANGHAI') || ex.includes('SHENZHEN') || ex === 'CHINA') return 'CNY';
  if (ex.includes('LONDON') || ex.includes('LSE')) return 'GBP';
  if (ex.includes('AUSTRALIA') || ex.includes('ASX')) return 'AUD';
  if (ex.includes('NEW ZEALAND') || ex.includes('NZX')) return 'NZD';
  if (ex.includes('TOKYO') || ex.includes('JPX')) return 'JPY';
  if (ex.includes('SINGAPORE') || ex.includes('SGX')) return 'SGD';
  if (ex.includes('INDIA') || ex.includes('NSE') || ex.includes('BSE')) return 'INR';
  if (ex.includes('BRAZIL') || ex.includes('B3') || ex.includes('SAO PAULO')) return 'BRL';
  if (ex.includes('MEXICO') || ex.includes('BMV')) return 'MXN';
  if (ex.includes('SOUTH KOREA') || ex.includes('KOREA') || ex.includes('KRX') || ex.includes('KOSPI') || ex.includes('KOSDAQ')) return 'KRW';
  if (ex.includes('TAIWAN') || ex.includes('TWSE') || ex.includes('TPEX')) return 'TWD';
  if (ex.includes('TEL AVIV') || ex.includes('TASE')) return 'ILS';
  if (ex.includes('JOHANNESBURG') || ex.includes('JSE')) return 'ZAR';
  if (
    ex.includes('FRANKFURT') ||
    ex.includes('PARIS') ||
    ex.includes('MADRID') ||
    ex.includes('MILAN') ||
    ex.includes('AMSTERDAM') ||
    ex.includes('BRUSSELS') ||
    ex.includes('HELSINKI') ||
    ex.includes('LISBON') ||
    ex.includes('ATHENS') ||
    ex.includes('VIENNA') ||
    ex.includes('EURONEXT')
  ) return 'EUR';
  if (ex.includes('COPENHAGEN')) return 'DKK';
  if (ex.includes('STOCKHOLM')) return 'SEK';
  if (ex.includes('OSLO')) return 'NOK';
  if (ex.includes('SWITZERLAND') || ex.includes('SIX') || ex.includes('ZURICH')) return 'CHF';
  if (ex.includes('WARSAW')) return 'PLN';
  if (ex.includes('PRAGUE')) return 'CZK';
  if (ex.includes('ABU DHABI') || ex.includes('DUBAI') || ex.includes('UAE')) return 'AED';
  return '';
}

function resolveCurrencyCode(stock) {
  const direct = normalizeCurrencyCode(
    stock?.currency ||
    stock?.trading_currency ||
    stock?.currency_code ||
    stock?.market_cap_currency
  );
  if (direct) return direct;

  const fromExchange = currencyFromExchangeLabel(stock?.exchange || deriveExchangeLabel(stock));
  if (fromExchange) return fromExchange;

  const suffix = extractTickerSuffixFromStock(stock);
  if (suffix && CURRENCY_FROM_SUFFIX[suffix]) return CURRENCY_FROM_SUFFIX[suffix];

  const countryKey = canonicalCountryLookupKey(stock?.country);
  if (countryKey && CURRENCY_BY_COUNTRY[countryKey]) return CURRENCY_BY_COUNTRY[countryKey];

  return 'USD';
}

function currencySymbolForStock(stock) {
  const code = resolveCurrencyCode(stock);
  return CURRENCY_SYMBOLS[code] || `${code} `;
}


function normalizeDashboardLane(value) {
  const mode = String(value || '').trim().toLowerCase();
  if (mode === 'hybrid') return 'hybrid';
  return 'core';
}
function updateColumnHeadersForLane(mode) {
  const thMap = {
    value_score: document.querySelector('#stocksTable th[data-sort="value_score"]'),
    quality_score: document.querySelector('#stocksTable th[data-sort="quality_score"]'),
    risk_score: document.querySelector('#stocksTable th[data-sort="risk_score"]'),
    dip_score: document.querySelector('#stocksTable th[data-sort="dip_score"]'),
    confidence: document.querySelector('#stocksTable th[data-sort="confidence"]'),
  };
  if (!thMap.value_score) return;
  if (thMap.value_score) thMap.value_score.textContent = 'Value';
  if (thMap.quality_score) thMap.quality_score.textContent = 'Quality';
  if (thMap.risk_score) thMap.risk_score.textContent = 'Resilience';
  if (thMap.dip_score) thMap.dip_score.textContent = 'Dip';
  if (thMap.confidence) thMap.confidence.textContent = 'Confidence';
}


function laneEndpoint(mode) {
  if (mode === 'hybrid') return `${API_URL}/api/hybrid-picks`;
  return `${API_URL}/api/picks`;
}

function laneEndpointFallbacks(mode) {

  return [laneEndpoint(mode)];
}

function _escHtml(s) {
  if (s == null) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function toNumberOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeBooleanFlag(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value !== 0;
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return false;
  if (['true', '1', 'yes', 'y'].includes(normalized)) return true;
  if (['false', '0', 'no', 'n'].includes(normalized)) return false;
  return false;
}

function decisionPriorityScore(decision) {
  const normalized = String(decision || '').trim().toUpperCase();
  if (normalized === 'BUY') return 0;
  if (normalized === 'WATCH') return 1;
  if (normalized === 'CHECK') return 2;
  if (normalized === 'AVOID') return 3;
  return 4;
}

function isBuyDecision(decision) {
  return decisionPriorityScore(decision) === 0;
}

function normalizePickRowShape(stock) {
  const row = stock || {};
  const ticker = String(row.ticker || row.symbol || '').trim().replace(/\s*\([^)]+\)\s*$/, '').trim().toUpperCase();
  const decision = String(row.decision || row.dominant_verdict || row.dominantVerdict || '').trim().toUpperCase();
  const resolvedCountry = resolveStockCountry({ ...row, ticker });
  const resolvedExchange = deriveExchangeLabel({ ...row, ticker, country: resolvedCountry });
  // Every figure on a row comes from one check: discount = 1 - price / estimated value.
  const valuation = window.StedrokValuation.checkRow(row, normalizeDashboardLane(row.selection_lane));

  return {
    ...row,
    ticker,
    country: resolvedCountry,
    exchange: resolvedExchange,
    company_name: row.company_name || row.companyName || '',
    market_cap: toNumberOrNull(row.market_cap ?? row.marketCap ?? row.market_cap_usd),
    market_cap_usd: toNumberOrNull(row.market_cap_usd ?? row.marketCapUsd ?? row.marketCapUSD ?? row.csv_market_cap_usd),
    current_price: toNumberOrNull(row.current_price ?? row.price),
    fair_value: valuation.estimate,
    estimate_low: valuation.low,
    estimate_high: valuation.high,
    valuation_status: valuation.status,
    valuation_issues: valuation.issues,
    discount_pct: valuation.discount,
    value_score: toNumberOrNull(row.value_score ?? row.valueScore),
    quality_score: toNumberOrNull(row.quality_score ?? row.qualityScore),
    risk_score: toNumberOrNull(row.risk_score ?? row.riskScore),
    dip_score: toNumberOrNull(row.dip_score ?? row.dipScore),
    total_score: toNumberOrNull(row.total_score ?? row.totalScore),
    confidence: (() => { const _c = toNumberOrNull(row.confidence); return (_c != null && _c <= 1.5) ? _c * 100 : _c; })(),
    // Never show Passed when the price is at or above the estimate, or a figure is missing.
    decision: decision === 'BUY' && (valuation.status === 'above' || valuation.status === 'missing') ? 'CHECK' : (decision || (row.decision || '')),
    is_new: normalizeBooleanFlag(row.is_new),
    internet_verdict: String(row.internet_verdict || row.internetVerdict || ''),
    internet_catalyst_strength: String(row.internet_catalyst_strength || row.internetCatalystStrength || ''),
    internet_valuation_context: String(row.internet_valuation_context || row.internetValuationContext || ''),
    internet_evidence_score: toNumberOrNull(row.internet_evidence_score ?? row.internetEvidenceScore),
    net_bull: toNumberOrNull(row.net_bull ?? row.netBull),
    net_bear: toNumberOrNull(row.net_bear ?? row.netBear),
    convergence_score: toNumberOrNull(row.convergence_score ?? row.convergenceScore),
    dominant_verdict: String(row.dominant_verdict || row.dominantVerdict || ''),
    macro_regime: String(row.macro_regime || row.macroRegime || ''),
    market_impact_bps: toNumberOrNull(row.market_impact_bps ?? row.marketImpactBps),
    selection_reason: String(row.selection_reason || row.selectionReason || ''),
    scenario_breakdown: row.scenario_breakdown || row.scenarioBreakdown || null,
    archetype_breakdown: row.archetype_breakdown || row.archetypeBreakdown || null,
    external_headline: String(row.external_headline || row.externalHeadlineSample || ''),
    gemini_selected: normalizeBooleanFlag(row.gemini_selected),
    gemini_rank: toNumberOrNull(row.gemini_rank)
  };
}

function setDashboardLaneToggle(mode) {
  const normalized = normalizeDashboardLane(mode);
  // Update free-user upgrade prompt colspan
  document.querySelectorAll('[data-free-colspan]').forEach(function(td) {
    td.setAttribute('colspan', '14');
  });

  document.querySelectorAll('[data-dashboard-lane]').forEach(btn => {
    const lane = normalizeDashboardLane(btn.getAttribute('data-dashboard-lane'));
    const active = lane === normalized;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');

    if (active) {
      btn.style.borderColor = 'rgba(16,185,129,0.75)';
      btn.style.background = 'rgba(16,185,129,0.18)';
      btn.style.color = 'var(--text-primary)';
    } else {
      btn.style.borderColor = '';
      btn.style.background = '';
      btn.style.color = '';
    }
  });
}

function updateDashboardLaneDescription(mode) {
  const el = document.getElementById('dashboardLaneDescription');
  if (!el) return;
  const normalized = normalizeDashboardLane(mode);
  el.textContent = DASHBOARD_LANE_DESCRIPTIONS[normalized] || DASHBOARD_LANE_DESCRIPTIONS.core;
}

function bindDashboardLaneToggle(onSelect) {
  const buttons = Array.from(document.querySelectorAll('[data-dashboard-lane]'));
  buttons.forEach(btn => {
    btn.addEventListener('click', async () => {
      const target = normalizeDashboardLane(btn.getAttribute('data-dashboard-lane'));
      if (typeof onSelect === 'function') {
        await onSelect(target);
      }
    });
  });
}

function updateDashboardLaneQuery(mode) {
  try {
    const url = new URL(window.location.href);
    const normalized = normalizeDashboardLane(mode);
    if (normalized === 'core') {
      url.searchParams.delete('lane');
    } else {
      url.searchParams.set('lane', normalized);
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch (e) {
    console.warn('Could not update lane query param:', e);
  }
}


function toIsoTimestampOrEmpty(value) {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toISOString();
}

function formatNumericDataValue(value) {
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : '';
}

function updateDashboardMachineReadableMetadata(meta, laneMode, count) {
  const normalized = normalizeDashboardLane(laneMode);
  const isoUpdated = toIsoTimestampOrEmpty(meta?.last_updated || '');

  const lastUpdatedMeta = document.getElementById('dashboardDataLastUpdatedMeta');
  if (lastUpdatedMeta) {
    lastUpdatedMeta.setAttribute('content', isoUpdated);
  }

  const laneMeta = document.getElementById('dashboardLaneMeta');
  if (laneMeta) {
    laneMeta.setAttribute('content', normalized);
  }

  if (document.body) {
    document.body.setAttribute('data-dashboard-lane', normalized);
    if (isoUpdated) {
      document.body.setAttribute('data-dashboard-last-updated-utc', isoUpdated);
    } else {
      document.body.removeAttribute('data-dashboard-last-updated-utc');
    }
  }

  const datasetScript = document.getElementById('dashboardDatasetJsonLd');
  if (!datasetScript) return;

  try {
    const payload = JSON.parse(datasetScript.textContent || '{}');
    if (isoUpdated) {
      payload.dateModified = isoUpdated;
    } else {
      delete payload.dateModified;
    }

    payload.additionalProperty = [
      {
        '@type': 'PropertyValue',
        name: 'lane',
        value: normalized
      },
      {
        '@type': 'PropertyValue',
        name: 'row_count',
        value: Number.isFinite(Number(count)) ? Number(count) : 0
      },
      {
        '@type': 'PropertyValue',
        name: 'refresh_cadence',
        value: 'Each weekday.'
      }
    ];

    datasetScript.textContent = JSON.stringify(payload, null, 2);
  } catch (error) {
    console.warn('Could not update dashboard dataset JSON-LD metadata:', error);
  }
}

async function fetchLanePayload(userToken, mode, signal) {
  const headers = {
    'Authorization': `Bearer ${userToken}`,
    'Content-Type': 'application/json'
  };

  const normalized = normalizeDashboardLane(mode);
  const response = await fetch(laneEndpoint(normalized), {
    method: 'GET',
    headers,
    signal
  });

  if (!response.ok) {
    throw new Error(`API returned ${response.status}`);
  }

  return response.json();
}

async function loadDashboardLane(userToken, laneMode) {
  const normalized = normalizeDashboardLane(laneMode);
  const lastUpdatedEl = document.getElementById('lastUpdated');

  showLoading(true);
  setDashboardLaneToggle(normalized);
  updateColumnHeadersForLane(normalized);
  updateDashboardLaneDescription(normalized);
  updateDashboardLaneQuery(normalized);

  if (lastUpdatedEl) {
    lastUpdatedEl.textContent = 'Refreshing...';
  }

  // Abort any prior in-flight lane request (prevents race condition on rapid clicks)
  if (window._activeLaneController) { try { window._activeLaneController.abort(); } catch(e){} }
  window._activeLaneController = new AbortController();
  const requestController = window._activeLaneController;
  const requestTimeoutId = setTimeout(() => requestController.abort(), 12000);

  try {
    const data = await fetchLanePayload(userToken, normalized, requestController.signal);
    clearTimeout(requestTimeoutId);

    const oneRun = window.StedrokValuation.keepOneRun(data?.picks || []);
    allStocks = oneRun.rows.map(row => normalizePickRowShape({ ...row, selection_lane: row?.selection_lane || normalized }));
    allStocks = allStocks.filter(row => passesLaneGuardrails(row, normalized));
    const laneDefaultThreshold = defaultMinScoreThresholdForLane(normalized);
    allStocks = allStocks.filter(row => passesMinScoreThreshold(row, laneDefaultThreshold, normalized));
    userProfile = data?.user || {};
    const meta = data?.meta || {};

    const isFreeUser = userProfile.subscription_status === 'free';
    setTickerInsightAvailability(!isFreeUser);
    updateDashboardHeading(meta?.count, isFreeUser, normalized);
    updateDashboardMachineReadableMetadata(meta, normalized, allStocks.length);

    if (isFreeUser) {
      showFreeUserBanner(allStocks.length);
    } else {
      showPaidUserStatus(userProfile.paid_until, allStocks.length);
    }

    listDataDate = allStocks.find(row => row.data_date)?.data_date || meta.last_updated || '';
    // The globe is an extra. A browser that cannot draw 3D graphics must still get the list.
    try {
      setupExchangeGlobe(allStocks);
    } catch (error) {
      console.warn('Exchange globe could not be drawn:', error);
      globeView = null;
      const globeEl = document.getElementById('exchangeGlobe');
      if (globeEl) globeEl.innerHTML = '<p style="padding:16px;color:var(--text-secondary);">Globe unavailable. Use exchange chips to filter.</p>';
    }
    applyFilters();
    // Stat bar is updated inside applyFilters() to stay aligned with visible rows.

    const updatedText = (formatAsOf(listDataDate) || 'date unavailable')
      + (oneRun.removed ? `. ${oneRun.removed} older ${oneRun.removed === 1 ? 'row' : 'rows'} left out` : '');
    if (lastUpdatedEl) {
      lastUpdatedEl.textContent = updatedText;
    }
  } catch (error) {
    clearTimeout(requestTimeoutId);
    if (window._activeLaneController !== requestController) return; // a newer choice is already loading
    console.error(`Failed to load ${normalized} picks:`, error);
    setTickerInsightAvailability(false);
    if (lastUpdatedEl) {
      lastUpdatedEl.textContent = 'not available right now';
    }
    updateDashboardMachineReadableMetadata({ last_updated: '' }, normalized, 0);
    // Never leave the other list on screen under this list's name.
    allStocks = [];
    _pagedStocks = [];
    updateDashboardHeading(null, false, normalized);
    updateStatBar([]);
    renderPaginationControls(0);
    const tbody = document.getElementById('stocksTableBody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="14" class="d-empty">This list could not be loaded. Please refresh the page.</td></tr>';
    showError(`Unable to load the ${DASHBOARD_LANE_LABELS[normalized] || 'selected'} research view. Please refresh the page.`);
  } finally {
    showLoading(false);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // Ensure heading never shows stale fixed-count wording from old cached HTML.
  updateDashboardHeading(null, false);

  // Use the shared Supabase client initialized in js/config.js
  const client = window.supabaseClient;
  if (!client || !client.auth) {
    console.error('Supabase client not initialized or auth unavailable.');
    window.location.href = 'login.html';
    return;
  }

  // Compatibility helper: supabase-js has changed APIs across versions.
  // Try multiple methods to obtain the current session.
  async function fetchSessionCompat() {
    try {
      if (client.auth && typeof client.auth.getSession === 'function') {
        const res = await client.auth.getSession();
        return (res && res.data && res.data.session) ? res.data.session : res.session || null;
      }
      if (client.auth && typeof client.auth.session === 'function') {
        // older builds may return a session object directly
        const res = await client.auth.session();
        return (res && res.data && res.data.session) ? res.data.session : res.session || res || null;
      }
      if (client.auth && typeof client.auth.getUser === 'function') {
        const res = await client.auth.getUser();
        return (res && res.data && res.data.user) ? { user: res.data.user } : null;
      }
    } catch (e) {
      console.warn('fetchSessionCompat error:', e);
    }
    return null;
  }

  // Check authentication
  const session = await fetchSessionCompat();

  if (!session) {
    window.location.href = 'login.html';
    return;
  }

  currentUser = session.user;
  const userToken = session.access_token;
  setupTickerInsightUI(userToken);
  document.documentElement.dataset.dashboardTooltipsReady = 'true';
  document.dispatchEvent(new CustomEvent('stedrok:dashboard-ready'));

  const initialLane = normalizeDashboardLane(new URL(window.location.href).searchParams.get('lane'));
  currentLaneMode = initialLane;
  setDashboardLaneToggle(currentLaneMode);
  updateDashboardLaneDescription(currentLaneMode);

  bindDashboardLaneToggle(async (nextLane) => {
    const normalized = normalizeDashboardLane(nextLane);
    if (normalized === currentLaneMode) {
      return;
    }
    currentLaneMode = normalized;
    await loadDashboardLane(userToken, currentLaneMode);
  });

  await loadDashboardLane(userToken, currentLaneMode);

  // Setup event listeners
  document.getElementById('logoutBtn').addEventListener('click', async () => {
    try {
      if (!client || !client.auth || typeof client.auth.signOut !== 'function') {
        throw new Error('Supabase client not initialized or signOut unavailable');
      }
      await client.auth.signOut();
    } catch (e) {
      console.error('Logout failed:', e);
    }
    window.location.href = 'index.html';
  });

  document.getElementById('upgradeNowBtn')?.addEventListener('click', () => {
    window.location.href = 'pricing.html';
  });

  document.getElementById('exportCsvBtn')?.addEventListener('click', exportToCSV);

  // Setup filters and sorting
  setupFilters();
  setupSorting();
});

// ============================================================
// UI: Show loading state
// ============================================================
function showLoading(isLoading) {
  const loadingEl = document.getElementById('loadingState');
  const tableEl = document.getElementById('stocksTable');
  
  if (loadingEl) {
    loadingEl.style.display = isLoading ? 'block' : 'none';
  }
  if (tableEl) {
    tableEl.style.opacity = isLoading ? '0.5' : '1';
  }
  if (isLoading) { showTableSkeleton(); }
}

function updateDashboardHeading(count, isFreeUser, laneMode = currentLaneMode) {
  const heading = document.getElementById('dashboardTitle');
  if (!heading) return;

  const lane = normalizeDashboardLane(laneMode);
  const laneLabel = DASHBOARD_LANE_LABELS[lane] || DASHBOARD_LANE_LABELS.core;
  heading.textContent = `${laneLabel} List`;
}

// ============================================================
// UI: Show banner for free users
// ============================================================
function showFreeUserBanner(count) {
  const gate = document.getElementById('subscriptionGate');
  if (gate) {
    gate.style.display = 'block';
    gate.innerHTML = `
      <div class="plan-strip">
        <p><strong>Free plan.</strong> You can see ${count} companies from this list. Pro is US$5 a month and shows the whole list, with the price, estimate and scores for every company.</p>
        <a href="pricing.html" class="btn-primary">View pricing</a>
      </div>
    `;
  }

  // Hide export button for free users
  const exportBtn = document.getElementById('exportCsvBtn');
  if (exportBtn) {
    exportBtn.style.display = 'none';
  }
}

// ============================================================
// UI: Show status for paid users
// ============================================================
function showPaidUserStatus(paidUntil, count) {
  const gate = document.getElementById('subscriptionGate');
  if (gate && paidUntil) {
    const expiryDate = new Date(paidUntil);
    const daysLeft = Math.ceil((expiryDate - new Date()) / (1000 * 60 * 60 * 24));
    
    gate.style.display = 'block';
    gate.innerHTML = `
      <div class="plan-strip is-pro">
        <p><strong>Pro plan.</strong> Full list, ${count} companies. ${daysLeft} days left in this billing period.</p>
        <a href="stedrokgpt-cli.html">Open Research Lab (beta)</a>
        <a href="account.html">Manage account</a>
      </div>
    `;
  }
}

// ============================================================
// UI: Show error message
// ============================================================
function showError(message) {
  const gate = document.getElementById('subscriptionGate');
  if (gate) {
    gate.style.display = 'block';
    gate.innerHTML = `
      <div style="background: rgba(239,68,68,0.14); border: 1px solid rgba(239,68,68,0.35); color: var(--text-primary); padding: 15px; border-radius: 8px;">
        <strong>Research feed unavailable.</strong> ${message}
      </div>
    `;
  }
}

function normalizeTickerKey(value) {
  const ticker = String(value || '').trim().toUpperCase();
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
  const parts = ticker.split('.');
  const suffix = parts.length > 1 ? parts[parts.length - 1] : '';
  if (suffixAliases[suffix]) {
    parts[parts.length - 1] = suffixAliases[suffix];
    return parts.join('.');
  }
  return ticker;
}

function decisionClassFromValue(decision) {
  const normalized = String(decision || '').toUpperCase();
  if (normalized === 'BUY') return 'badge-buy';
  if (normalized === 'AVOID') return 'badge-avoid';
  return 'badge-watch';
}

function formatDateTime(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function normalizeForComparison(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeForLooseComparison(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripPrimaryNewsLine(text) {
  return String(text || '')
    .replace(/(^|\n)\s*Primary news line:\s*[^\n]*(\n|$)/gi, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanupInsightSummary(rawText, headlineText) {
  const stripped = stripPrimaryNewsLine(rawText);
  if (!stripped) return '';

  const headlineNorm = normalizeForComparison(headlineText);
  const headlineLooseNorm = normalizeForLooseComparison(headlineText);
  const paragraphs = stripped
    .split(/\n\s*\n+/)
    .map(value => value.trim())
    .filter(Boolean);

  const cleaned = [];
  for (let i = 0; i < paragraphs.length; i += 1) {
    const paragraph = paragraphs[i];
    const norm = normalizeForComparison(paragraph);
    const looseNorm = normalizeForLooseComparison(paragraph);
    if (!norm) continue;

    // Remove duplicate headline line when summary payload already embeds it.
    if (headlineNorm && norm === headlineNorm) {
      continue;
    }
    // Also remove near-duplicate headline variants with minor punctuation/case differences.
    if (headlineLooseNorm && (looseNorm === headlineLooseNorm || looseNorm.startsWith(`${headlineLooseNorm} `))) {
      continue;
    }

    // Remove repetitive "currently sits in a ... view" lead line.
    if (/currently\s+sits\s+in\s+a\s+\w+\s+view/i.test(paragraph) && i < 2) {
      continue;
    }

    // Trim leading sentence from summary when it substantially overlaps with headline
    // (common when headline and summary start identically).
    if (i === 0 && headlineLooseNorm) {
      const headWords = headlineLooseNorm.split(/\s+/).slice(0, 6);
      const paraWords = looseNorm.split(/\s+/).slice(0, 6);
      const matchCount = headWords.filter((w, idx) => paraWords[idx] === w).length;
      if (matchCount >= 4) {
        // Split by sentence so "Inc." in a company name is not read as the end of one.
        const remaining = noteSentences(paragraph).slice(1).join(' ');
        if (remaining) cleaned.push(remaining);
        continue;
      }
    }

    // Remove stale headline-style tail lines that leak into body text.
    if (/^evaluating\s+/i.test(paragraph) || /headline is older and should be treated as background context/i.test(paragraph)) {
      continue;
    }

    if (cleaned.length > 0) {
      const previousNorm = normalizeForComparison(cleaned[cleaned.length - 1]);
      if (previousNorm === norm) {
        continue;
      }
    }

    cleaned.push(paragraph);
  }

  if (cleaned.length === 0) {
    return stripped;
  }
  return cleaned.join('\n\n');
}

function setTickerInsightAvailability(isPaidUser) {
  const hint = document.getElementById('tickerInsightHint');
  if (hint) {
    hint.style.display = 'block';
    hint.textContent = isPaidUser
      ? 'Select any company to open the company research note.'
      : 'Select any company to read the abbreviated company note. Pro includes the full research note.';
  }
}

function enforceTickerInsightModalLayout() {
  const panel = document.getElementById('tickerInsightPanel');
  const card = panel?.querySelector('.ticker-insight-card');
  if (!panel || !card) return;

  const isMobile = window.matchMedia('(max-width: 768px)').matches;
  const isOpen = panel.classList.contains('is-open');

  panel.style.position = 'fixed';
  panel.style.inset = '0';
  panel.style.zIndex = '1400';
  panel.style.display = 'flex';
  panel.style.alignItems = isMobile ? 'flex-end' : 'center';
  panel.style.justifyContent = 'center';
  panel.style.padding = isMobile ? '10px' : '18px';
  panel.style.margin = '0';
  panel.style.background = 'radial-gradient(110% 120% at 50% 0%, rgba(34, 197, 94, 0.16) 0%, rgba(2, 6, 23, 0.88) 55%), rgba(2, 6, 23, 0.78)';
  panel.style.backdropFilter = 'blur(10px)';
  panel.style.webkitBackdropFilter = 'blur(10px)';
  panel.style.transition = 'opacity 0.2s ease';
  panel.style.opacity = isOpen ? '1' : '0';
  panel.style.pointerEvents = isOpen ? 'auto' : 'none';

  card.style.width = isMobile ? '100%' : 'min(780px, calc(100vw - 36px))';
  card.style.maxHeight = isMobile ? 'calc(100vh - 20px)' : 'calc(100vh - 44px)';
  card.style.overflowY = 'auto';
  card.style.borderRadius = isMobile ? '14px 14px 12px 12px' : '16px';
}

function setupTickerInsightUI(accessToken) {
  currentAccessToken = accessToken || currentAccessToken;

  if (tickerInsightUiBound) return;
  tickerInsightUiBound = true;

  enforceTickerInsightModalLayout();
  window.addEventListener('resize', enforceTickerInsightModalLayout, { passive: true });
  window.addEventListener('orientationchange', enforceTickerInsightModalLayout, { passive: true });

  const panel = document.getElementById('tickerInsightPanel');
  panel?.addEventListener('click', event => {
    if (event.target === panel) {
      hideTickerInsight(true);
    }
  });

  const closeBtn = document.getElementById('closeTickerInsightBtn');
  closeBtn?.addEventListener('click', () => hideTickerInsight(true));

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      hideTickerInsight(true);
    }
    // Keep Tab inside the open research note
    if (event.key === 'Tab' && panel?.classList.contains('is-open')) {
      const items = [...panel.querySelectorAll('a[href], button:not([disabled]), summary')].filter(el => el.offsetParent);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = panel.contains(document.activeElement);
      if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  const tbody = document.getElementById('stocksTableBody');
  tbody?.addEventListener('click', event => {
    const trigger = event.target.closest('.ticker-insight-trigger');
    if (!trigger) return;

    const ticker = trigger.dataset.ticker || '';
    if (ticker) {
      showTickerInsight(ticker, trigger);
    }
  });
}

function syncActiveInsightRow() {
  const tbody = document.getElementById('stocksTableBody');
  if (!tbody) return;

  const normalizedActiveTicker = normalizeTickerKey(activeInsightTicker);
  tbody.querySelectorAll('tr').forEach(row => row.classList.remove('row-insight-active'));
  if (!normalizedActiveTicker) return;

  tbody.querySelectorAll('.ticker-insight-trigger').forEach(button => {
    if (normalizeTickerKey(button.dataset.ticker) === normalizedActiveTicker) {
      button.closest('tr')?.classList.add('row-insight-active');
    }
  });
}

function hideTickerInsight(resetSelection = false) {
  const panel = document.getElementById('tickerInsightPanel');
  if (panel) {
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
  }
  document.body.classList.remove('ticker-insight-open');
  enforceTickerInsightModalLayout();

  if (resetSelection) {
    activeInsightTicker = '';
    syncActiveInsightRow();
    if (lastInsightTriggerEl && typeof lastInsightTriggerEl.focus === 'function') {
      lastInsightTriggerEl.focus({ preventScroll: true });
    }
    lastInsightTriggerEl = null;
  }
}

function findStockByTicker(ticker) {
  const normalized = normalizeTickerKey(ticker);
  return allStocks.find(stock => normalizeTickerKey(stock.ticker) === normalized);
}

// Company notes describe results. Any sentence that reads like a prompt to trade is left out.
const TRADE_PROMPT = /\b(buy|buys|buying|accumulat\w*|staged|sizing|disciplined adds|add on weakness|entry|entries|position size|investment view|classification is)\b/i;
function noteSentences(paragraph) {
  return String(paragraph || '')
    .replace(/(\S+[.!?])\s+(?=[A-Z])/g, (all, word) => (/^\(?(Ltd|Inc|Corp|Co|Cos|Plc|S\.A|N\.V|U\.S|St|vs|No)\.$/i.test(word) ? all : `${word}\n`))
    .split('\n').map(sentence => sentence.trim()).filter(Boolean);
}
function withoutTradePrompts(text) {
  return String(text || '')
    .replace(/\bfair value\b/gi, 'estimated value')
    .split(/\n\s*\n+/)
    .map(paragraph => noteSentences(paragraph).filter(sentence => !TRADE_PROMPT.test(sentence)).join(' '))
    .filter(Boolean).join('\n\n').trim();
}

// Stored notes contain stock phrases that say nothing about the company, or that report a missing news feed as if there were no news.
const NO_NEWS_LINE = /^News signal is limited|headline (coverage|relevance|signal)|\bnews feed\b|^(Sparse|Limited)\b[^.]*\b(feed|coverage)\b|company coverage is (limited|not available)/i;
const EMPTY_LINE = /^News guidance keeps|^Primary watchpoint remains clear|constructive side of the thesis remains clear|latest (model )?refresh|^(Core support remains intact|Fundamental support remains constructive|The thesis still has clear support)\.$|^The AI review supports this \w+ through quality discipline, risk control, and valuation context\.$|^This narrative is refreshed|^News context is \w+, with |^Signal quality is supported|^The leading storyline currently centers|^This (update can support near-term context|coverage is still useful context|headline is older)|^News context supports the thesis|^Recent news (flow is constructive|context appears)|^The hybrid analysis validates|position building\.$/i;
// The price, estimate and scores are drawn above the text, so a sentence that argues with them is left out.
const VALUATION_LEAD = /^(The pricing backdrop is|Valuation remains central|From a valuation perspective)/i;
const VALUATION_CLASH = /closer to (fair|estimated) value|near (fair|estimated) value|(fair|estimated) value traits|(fair|estimated)-value score|expensive|stretched|premium|full,|mixed|balanced|not perfectly aligned/i;
function tidyStoredNote(text, stock, company) {
  const name = String(company || '').trim();
  const capitalised = name ? name.charAt(0).toUpperCase() + name.slice(1) : '';
  const below = Number(stock?.discount_pct) > 0;
  const seen = new Set();
  let newsMissing = false;
  // The row does not always carry an industry, so it is read from the note's own "operates in X within the Y sector".
  const placed = String(text || '').match(/operates in (.+?) within the (.+?) sector/i);
  const industry = String(stock?.industry || placed?.[1] || '');
  const sector = String(placed?.[2] || stock?.sector || '');
  const body = String(text || '').split(/\n\s*\n+/).map(paragraph => noteSentences(withoutAllClear(paragraph)).filter(sentence => {
    if (!sectorFits(sentence, sector, industry)) return false;
    if (NO_NEWS_LINE.test(sentence)) { newsMissing = true; return false; }
    if (EMPTY_LINE.test(sentence) || !claimFits(sentence, stock)) return false;
    if (VALUATION_LEAD.test(sentence) && VALUATION_CLASH.test(sentence)) return false;
    if (below && /\b(fair|premium|expensive) valuation\b|\b(fair|estimated)-value characteristics\b/i.test(sentence)) return false;
    const key = normalizeForLooseComparison(sentence);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join(' ')
    .replace(/,? (and serves|serving) demand pathways across [^.]*(?=\.)/gi, '')).filter(Boolean).join('\n\n');
  const cased = capitalised && capitalised !== name ? body.split(capitalised).join(name) : body;
  return { text: withoutFiller(withoutStrayName(plainWording(cased), name)), newsMissing };
}
// A headline scan cannot give a company the all-clear, so any "no such risk" claim is not shown, however it is worded. Other facts in the sentence stay.
const RISK_WORDS = '(?:fraud|bankruptcy|insolvency|distress|lawsuits?|litigation|legal (?:judg(?:e)?ments?|actions?|issues?|problems?|concerns?)|judg(?:e)?ments?|sanctions?|probes?|investigations?|risks?|red flags?|concerns?|collapses?|wrongdoing|adverse (?:news|developments?|events?))';
// The words between the denial and the risk may not start a new thought, or name something else that was denied.
const SAME_THOUGHT = '(?:(?!\\b(?:despite|but|although|though|while|after|as|because|comment|date|ruling|decision|hearing|update|settlement|timeline|resolution|response)\\b)[^.;])*?';
const ALL_CLEAR = new RegExp(`\\b(?:no|none|nothing|without|free (?:of|from)|absence of|lack of|(?:not|n['\u2019]t) (?:\\w+ )?(?:indicat|show|suggest|reveal|signal|mention|identif|detect|find|found|point|report|includ|contain)\\w*)\\b${SAME_THOUGHT}\\b${RISK_WORDS}\\b|\\b${RISK_WORDS}\\b[^.;]*?\\b(?:not|never) (?:been )?(?:identified|found|detected|reported|observed|flagged|seen)\\b`, 'i');
function withoutAllClear(text) {
  return noteSentences(text).map(sentence => {
    const mentions = sentence.match(/^Mentions of (.+?) do not constitute\b/i);
    if (mentions) return `Recent headlines mention ${mentions[1]}.`;
    if (/\bdo(?:es)? not (?:constitute|indicate|suggest|represent)\b[^.]*\b(?:risks?|distress|collapse|fraud)\b/i.test(sentence)) return '';
    if (!ALL_CLEAR.test(sentence)) return sentence;
    // A fact after "but" or "however" is kept on its own.
    const clauses = sentence.replace(/[.!?]+$/, '').split(/[,;]\s*(?:but|although|though|however)[,\s]+/i);
    if (clauses.length > 1) {
      const facts = clauses.filter(clause => !ALL_CLEAR.test(clause)).join(', but ').trim();
      if (facts.split(/\s+/).length >= 5) return `${facts.charAt(0).toUpperCase()}${facts.slice(1)}.`;
      return '';
    }
    // "... volatility, with no signs of fraud" keeps the part before the denial.
    const kept = sentence.replace(/,?\s+(?:(?:but|with|and|though|while)\s+(?:there (?:is|are|was|were)\s+|showing\s+)?(?:no|without|nothing)|without|showing no)\b.*$/i, '').replace(/[,;\s]+$/, '');
    return kept !== sentence && !ALL_CLEAR.test(kept) && kept.split(/\s+/).length >= 5 ? `${kept}.` : '';
  }).filter(Boolean).join(' ');
}
// Generic sector sentences: each set of words is only shown for the sector it was written for.
const SECTOR_WORDS = [
  [/brand strength and demand resilience|pricing power discipline|inventory discipline and channel quality/i, (sector, industry) => /^Consumer/i.test(sector) && !/Education/i.test(industry)],
  [/order quality and cycle-aware|backlog quality and margin conversion|free cash flow discipline and cost control/i, sector => /^Industrials$/i.test(sector)],
  [/credit quality and capital allocation|book value stewardship|funding resilience and portfolio quality/i, (sector, industry) => /^Financial/i.test(sector) && !/Insurance Brokers/i.test(industry)],
  [/platform adoption and product cycle|recurring revenue durability|customer retention quality and product momentum/i, sector => /^(Technology|Communication Services)$/i.test(sector)],
  [/pipeline execution|commercial adoption quality|regulatory execution/i, sector => /^Healthcare$/i.test(sector)],
  [/commodity cycle|operating leverage and cash conversion/i, sector => /^Energy$/i.test(sector)],
];
const SECTOR_SENTENCE = /^(In this sector,|The sector backdrop is|Long-term outcomes in this industry)/i;
function sectorFits(sentence, sector, industry) {
  return !SECTOR_SENTENCE.test(sentence) || !sector || SECTOR_WORDS.every(([words, fits]) => !words.test(sentence) || fits(sector, industry));
}
// One generic sector sentence is enough, and a summary of the scores is not said a second time.
function withoutFiller(text) {
  const scoresSummed = /Across the framework, value signal is/i.test(text);
  let sectorShown = false;
  return String(text || '').split('\n\n').map(paragraph => noteSentences(paragraph).filter(sentence => {
    if (scoresSummed && /^(Discounted valuation remains in place while|The setup continues to show discounted valuation|The model keeps discounted valuation)/i.test(sentence)) return false;
    if (!SECTOR_SENTENCE.test(sentence)) return true;
    if (sectorShown) return false;
    sectorShown = true;
    return true;
  }).join(' ')).filter(Boolean).join('\n\n');
}
// Stock sentences that praise the business whatever its scores say, or name the same watchpoint for every company.
const BLANKET_PRAISE = /^(Conviction across the fundamentals|Cross-checks confirm|The (overall assessment|fundamental picture) supports|Headline-driven moves rarely|Near-term volatility may create noise|Temporary dislocations happen|Market sentiment shifts are normal|Daily price swings are secondary)/i;
const QUALITY_CLAIM = /^(The investment case is grounded in|Long-term conviction rests on|What matters most here is|The thesis centers on|Core positioning depends on)/i;
// These describe how complete the data is, but read as if the company itself had been vetted.
const EVIDENCE_LEAD = /^(The evidence base behind .+ is robust|Model evidence quality is a leading strength|.+ benefits from a strong evidence profile)\b/i;
const SAME_WATCHPOINT = /^(Main risk checkpoint|Key watchpoint to monitor|Primary watchpoint): execution consistency\.$/i;
function claimFits(sentence, stock) {
  if (BLANKET_PRAISE.test(sentence) || SAME_WATCHPOINT.test(sentence) || EVIDENCE_LEAD.test(sentence)) return false;
  if (QUALITY_CLAIM.test(sentence) && !(Number(stock?.quality_score) >= 70)) return false;
  const industry = String(stock?.industry || '');
  if (/Education/i.test(industry) && /inventory discipline/i.test(sentence)) return false;
  if (/Insurance Brokers/i.test(industry) && /credit quality and capital allocation|funding resilience/i.test(sentence)) return false;
  return true;
}
// Stored notes can leave the company's name on its own in front of the next sentence: "Acme Ltd. The company operates".
function withoutStrayName(text, company) {
  const names = [company, company && company.charAt(0).toUpperCase() + company.slice(1)].filter(Boolean)
    .map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!names.length) return text;
  return text.replace(new RegExp(`(^|[.!?]\\s+)(?:${names.join('|')})\\s+(?=The (?:company|business)\\b)`, 'g'), '$1');
}
// One wording for the discount, whatever its size: the percentage is already shown above the note.
function plainWording(text) {
  return text
    .replace(/ shows a sturdy risk profile, which strengthens long-horizon positioning\./gi, ' has a high resilience score.')
    .replace(/Resilience is the defining feature in (.+?), with downside control supporting patient ownership\./g, '$1 has a high resilience score.')
    .replace(/Balance sheet resilience leads the (.+?) setup and helps stabilize the thesis\./g, '$1 has a high resilience score.')
    .replace(/the current pricing points to a high-conviction margin-of-safety setup/gi, 'the price is well below the estimated value')
    .replace(/resembles a rare deep-discount opportunity/gi, 'looks discounted')
    .replace(/looks deeply discounted and priced for imperfection/gi, 'looks discounted')
    .replace(/deep-discount valuation/g, 'discounted valuation').replace(/Deep-discount valuation/g, 'Discounted valuation')
    .replace(/cash runway discipline/gi, 'cash generation')
    .replace(/\btiming is (?:a )?((?:[a-z]+ )?[a-z]+) pullback\b/gi, 'timing is $1 after a pullback')
    .replace(/((?:execution|consistency|resilience|quality|discipline)) remains central, and investors/g, '$1 remain central, and investors')
    .replace(/\bSingapore, Singapore\b/g, 'Singapore');
}
// One company headline, in full where the stored line was shortened. The Outlook never repeats it.
const HEADLINE_LINE = /Latest company headline is [^\n]+?(?= (?:Analyst|Institutional|This|These|News|Treat|Headline|Signal) |\s*(?:\n|$))/;
function headlineLine(summary) {
  const full = String(summary?.primary_news_headline || '').trim();
  const stored = [summary?.summary_short, summary?.summary_300w, summary?.dashboard_story].map(text => String(text || '').match(HEADLINE_LINE)?.[0]).find(Boolean);
  if (!stored) return '';
  const start = stored.replace(/^Latest company headline is /, '').replace(/\.+$/, '');
  return full.startsWith(start) ? `Latest company headline is ${full.replace(/\.+$/, '')}.` : stored;
}
function withoutHeadlineLine(text, line) {
  const value = String(text || '');
  return (line && value.includes(line) ? value.replace(line, '') : value.replace(HEADLINE_LINE, '')).replace(/ {2,}/g, ' ');
}
// The stored news check stops at 240 characters and has its numbers removed, which can leave half a sentence.
function mendNewsCheck(text, check) {
  const cut = String(check || '').trim();
  let out = String(text || '');
  if (cut.length >= 225 && !/[.!?]$/.test(cut) && out.includes(cut)) {
    const before = noteSentences(cut).slice(0, -1).join(' ');
    out = out.replace(cut, before || `${cut.slice(0, cut.lastIndexOf(',')).replace(/[\s,]+$/, '').replace(/, ([^,]+)$/, ', or $1')}.`).replace(/([.!?])\.+/g, '$1');
  }
  return out.replace(/ (over|from|in|within|during) the (past|last) (days|weeks|months)\b/gi, '').replace(/ -week (lows?|highs?)\b/gi, ' recent $1');
}
// Outlook adds only what the note has not already said.
function withoutRepeats(text, noteText) {
  const said = new Set(noteSentences(String(noteText || '').replace(/\n+/g, ' ')).map(normalizeForLooseComparison));
  return noteSentences(text).filter(sentence => !said.has(normalizeForLooseComparison(sentence))).join(' ');
}

function buildFallbackSummary(stock) {
  if (!stock) {
    return {
      symbol: '',
      company_name: '',
      decision: '',
      headline: 'Summary is not available yet for this ticker.',
      summary_short: 'No summary record was found. Please use the score columns and methodology page for details.',
      news_guidance: '',
      news_theme: '',
      news_tone: '',
      primary_news_headline: '',
      updated_at_utc: ''
    };
  }

  const decision = String(stock.decision || '').toUpperCase();
  const discountText = stock.discount_pct != null
    ? `${stock.discount_pct.toFixed(1)}%`
    : 'not available';
  const scoreText = [
    `Value ${stock.value_score != null ? stock.value_score.toFixed(0) : 'n/a'}`,
    `Quality ${stock.quality_score != null ? stock.quality_score.toFixed(0) : 'n/a'}`,
    `Risk ${stock.risk_score != null ? stock.risk_score.toFixed(0) : 'n/a'}`,
    `Dip ${stock.dip_score != null ? stock.dip_score.toFixed(0) : 'n/a'}`
  ].join(' | ');

  const _fConf = stock.confidence != null ? Number(stock.confidence) : null;
  const _fConfPct = _fConf != null ? (_fConf < 1 ? (_fConf * 100).toFixed(0) : _fConf.toFixed(0)) : null;
  const _fDiscount = stock.discount_pct != null ? Number(stock.discount_pct) : null;
  const _fRisk = stock.risk_score != null ? Number(stock.risk_score).toFixed(0) : null;
  const _fSector = stock.sector || '';
  const _fName = stock.company_name || stock.ticker || 'This company';

  const parts = [];
  if (_fConfPct && !(Number(stock.current_price) > 0 && Number(stock.fair_value) > 0)) {
    parts.push(`${_fName} has a confidence rating of ${_fConfPct}%. This covers how many methods could be used, how closely they agree and how recent the accounts are.`);
  }
  const _figuresShown = Number(stock.current_price) > 0 && Number(stock.fair_value) > 0;
  if (_figuresShown) {
    // Price, estimate and scores are drawn above this text.
  } else if (_fDiscount != null && _fDiscount > 0) {
    parts.push(`The stock is trading approximately ${_fDiscount.toFixed(0)}% below its estimated fair value.`);
  } else if (_fDiscount != null) {
    parts.push(`The stock is trading near its estimated fair value.`);
  }
  if (_fSector && !_figuresShown) {
    parts.push(`${_fName} operates in the ${_fSector} sector.`);
  }
  if (_fRisk && !_figuresShown) {
    parts.push(`Resilience scores ${_fRisk} out of 100.`);
  }
  if (stock.selection_reason) {
    parts.push(String(stock.selection_reason).trim());
  }

  const fallbackSummaryText = _figuresShown && !parts.length ? '' : parts.length > 0
    ? parts.join(' ')
    : `Detailed analysis for ${_fName} is temporarily loading. Score columns and pillar bars above reflect the latest data.`;

  return {
    symbol: stock.ticker || '',
    company_name: stock.company_name || '',
    decision,
    headline: '',
    summary_short: fallbackSummaryText,
    news_guidance: '',
    news_theme: _fSector ? _fSector : '',
    news_tone: _fConfPct ? (_fConfPct >= 80 ? 'High confidence' : 'Moderate') : '',
    primary_news_headline: '',
    updated_at_utc: stock.data_date || ''
  };
}

function normalizeTickerSummaryMode(value) {
  const mode = String(value || '').trim().toLowerCase();
  if (mode === 'hybrid') return 'hybrid';
  return 'core';
}

function resolveTickerSummaryMode(stock) {
  const rawLane = String(stock?.selection_lane || '').trim().toLowerCase();
  const activeLane = normalizeDashboardLane(currentLaneMode);

  if (activeLane === 'hybrid') return 'hybrid';
  if (activeLane === 'core') return 'core';

  // Hybrid-origin rows use hybrid mode
  if (rawLane === 'hybrid') return 'hybrid';
  return 'core';
}

function tickerSummaryCacheKey(ticker, mode) {
  return `${normalizeTickerSummaryMode(mode)}::${normalizeTickerKey(ticker)}`;
}

async function fetchTickerSummary(ticker, stock = null) {
  const normalizedTicker = normalizeTickerKey(ticker);
  if (!normalizedTicker) return null;

  const summaryMode = resolveTickerSummaryMode(stock);
  const cacheKey = tickerSummaryCacheKey(normalizedTicker, summaryMode);

  if (tickerSummaryCache.has(cacheKey)) {
    return tickerSummaryCache.get(cacheKey);
  }

  if (tickerSummaryInFlight.has(cacheKey)) {
    return tickerSummaryInFlight.get(cacheKey);
  }

  const fetchPromise = (async () => {
    const response = await fetch(
      `${API_URL}/api/ticker-summary?symbol=${encodeURIComponent(normalizedTicker)}&mode=${encodeURIComponent(summaryMode)}`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${currentAccessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(`Ticker summary endpoint returned ${response.status}`);
    }

    const payload = await response.json();
    if (payload?.summary) {
      return {
        ...payload.summary,
        __preview: Boolean(payload.preview),
        __source_lane: payload.source_lane || summaryMode,
        __requested_mode: payload.requested_mode || summaryMode
      };
    }
    return null;
  })();

  tickerSummaryInFlight.set(cacheKey, fetchPromise);

  try {
    const summary = await fetchPromise;
    if (summary) {
      tickerSummaryCache.set(cacheKey, summary);
    }
    return summary;
  } finally {
    tickerSummaryInFlight.delete(cacheKey);
  }
}


function normalizeInsightChipValue(rawValue, fallbackValue) {
  const value = String(rawValue || '').trim();
  const lowered = value.toLowerCase();
  if (!value || lowered === 'n/a' || lowered === 'na' || lowered === 'none' || lowered === 'null' || lowered === 'undefined' || lowered === '-') {
    return fallbackValue;
  }
  return value;
}

function renderTickerInsight(summary, stock) {
  const titleEl = document.getElementById('tickerInsightTitle');
  const subheadEl = document.getElementById('tickerInsightSubhead');
  const decisionEl = document.getElementById('tickerInsightDecision');
  const themeEl = document.getElementById('tickerInsightTheme');
  const toneEl = document.getElementById('tickerInsightNewsTone');
  const freshnessEl = document.getElementById('tickerInsightNewsFreshness');
  const relevanceEl = document.getElementById('tickerInsightNewsRelevance');
  const headlineEl = document.getElementById('tickerInsightHeadline');
  const summaryEl = document.getElementById('tickerInsightSummary');
  const guidanceEl = document.getElementById('tickerInsightNewsGuidance');
  const newsHeadlineEl = document.getElementById('tickerInsightNewsHeadline');
  const updatedEl = document.getElementById('tickerInsightUpdated');

  const symbol = summary?.symbol || stock?.ticker || activeInsightTicker || '';
  const company = summary?.company_name || stock?.company_name || '';
  const decisionLabel = String(stock?.decision || summary?.decision_display || summary?.decision || '').trim();
  const decision = decisionLabel.toUpperCase();
  const isPreview = Boolean(summary?.__preview);

  if (titleEl) titleEl.textContent = company || symbol;
  if (subheadEl) subheadEl.textContent = company ? symbol : 'Ticker detail';

  if (decisionEl) {
    // Show no rating when none is known
    decisionEl.style.display = decisionLabel ? '' : 'none';
    decisionEl.textContent = ratingDisplayLabel(decisionLabel);
    decisionEl.classList.remove('badge-buy', 'badge-watch', 'badge-avoid');
    decisionEl.classList.add(decisionClassFromValue(decision));
  }

  if (themeEl) {
    const value = normalizeInsightChipValue(summary?.news_theme_display || summary?.news_theme || stock?.sector, 'Sector analysis');
    themeEl.textContent = value;
  }

  if (toneEl) {
    const value = normalizeInsightChipValue(summary?.news_tone_display || summary?.news_tone, 'data-driven');
    toneEl.textContent = `Tone: ${value}`;
  }

  if (freshnessEl) {
    const value = normalizeInsightChipValue(summary?.news_freshness_display || summary?.news_freshness || stock?.data_date, 'recent');
    freshnessEl.textContent = `Freshness: ${value}`;
  }

  if (relevanceEl) {
    const value = normalizeInsightChipValue(summary?.news_relevance_display || summary?.news_relevance, 'fundamental');
    relevanceEl.textContent = `Relevance: ${value}`;
  }

  const mcapEl = document.getElementById('tickerInsightMarketCap');
  if (mcapEl) {
    const mcapValue = Number(stock?.market_cap_usd ?? stock?.market_cap ?? 0);
    if (Number.isFinite(mcapValue) && mcapValue > 0) {
      mcapEl.textContent = 'Size ' + formatMarketCap(mcapValue, stock);
      mcapEl.style.display = '';
    } else {
      mcapEl.style.display = 'none';
    }
  }

  // A row that needs checking shows its figures and warning, not the stored story.
  const notShown = ['above', 'missing'].includes(stock?.valuation_status);
  if (headlineEl) {
    headlineEl.textContent = notShown || TRADE_PROMPT.test(summary?.headline || '') || ALL_CLEAR.test(summary?.headline || '') ? '' : String(summary?.headline || '').trim().replace(/\bfair value\b/gi, 'estimated value');
    headlineEl.style.display = headlineEl.textContent ? 'block' : 'none';
  }

  renderNoteFigures(stock, isPreview);

  // The headline stands on its own line at the end of the note, for Core and Hybrid alike.
  const newsLine = isPreview || notShown ? '' : headlineLine(summary);
  const storedText = withoutHeadlineLine(summary?.dashboard_story || summary?.summary_short || summary?.summary_300w, newsLine);
  const summaryTextRaw = notShown ? '' : withoutTradePrompts(storedText);
  const note = tidyStoredNote(cleanupInsightSummary(summaryTextRaw, headlineEl?.textContent || ''), stock, company);
  const summaryTextFull = isPreview || !note.text ? note.text
    : `${note.text}${newsLine ? `\n\n${newsLine}` : note.newsMissing && !summary?.ai_verdict ? '\n\nThis note does not cover company news.' : ''}`;
  if (summaryEl) {
    summaryEl.textContent = summaryTextFull;
    summaryEl.style.display = summaryEl.textContent ? 'block' : 'none';
  }

  if (guidanceEl) {
    let guidanceText = notShown ? '' : withoutTradePrompts(mendNewsCheck(withoutHeadlineLine(stripPrimaryNewsLine(String(summary?.news_guidance || '').trim()), newsLine), summary?.primary_news_headline));
    // Strip template guidance phrases that leak through from core summaries
    const _templatePhrases = [
      /Supplementary context[^.]*\./gi,
      /Analyst positioning is [^.]*\./gi,
      /Institutional sponsorship is [^.]*\./gi,
      /Headline freshness is [^.]*\./gi,
      /This update can support near-term context[^.]*\./gi,
      /Treat this as secondary context[^.]*\./gi,
      /Signal quality is supported[^.]*\./gi,
      /The leading[^.]*headline[^.]*\./gi,
      /News guidance keeps[^.]*\./gi,
      /News context is[^.]*\./gi,
      /News signal is limited[^.]*\./gi,
      /Fundamental support remains[^.]*\./gi,
    ];
    for (const _tp of _templatePhrases) {
      guidanceText = guidanceText.replace(_tp, '').trim();
    }
    guidanceText = withoutRepeats(tidyStoredNote(guidanceText, stock, company).text, summaryTextFull);
    // With no headline and nothing left for the Outlook, say plainly that the note has no news in it.
    if (summaryEl && note.text && !isPreview && !newsLine && !guidanceText && !summaryTextFull.includes('does not cover company news')) {
      summaryEl.textContent = `${summaryTextFull}\n\nThis note does not cover company news.`;
    }
    const summaryComparable = normalizeForComparison(summaryTextFull);
    const guidanceComparable = normalizeForComparison(guidanceText);
    const shouldShowGuidance = Boolean(guidanceText) &&
      (!guidanceComparable || !summaryComparable.includes(guidanceComparable));

    const guidanceParts = [];
    if (shouldShowGuidance) {
      guidanceParts.push(guidanceText);
      // A quiet set of headlines is not proof that nothing is wrong.
      if (currentLaneMode === 'hybrid') guidanceParts.push('This news check can miss items, including lawsuits.');
    }
    if (isPreview) {
      guidanceParts.push('This access tier includes an abbreviated company note. Pro includes the full research note.');
    }
    const _guidanceJoined = guidanceParts.filter(Boolean).join(' ');
    // Clean ALL-CAPS words that look jarring (CLEAR, PASS, FAIL etc.)
    let _guidanceFinal = _guidanceJoined
      .replace(/\bCLEAR\b/g, 'clear')
      .replace(/\bPASS\b/g, 'pass')
      .replace(/\bFAIL\b/g, 'fail')
      .replace(/\bFLAGGED\b/g, 'flagged')
      .replace(/\bWARNING\b/g, 'warning')
      .replace(/ - No disqualifying red flags found\.?/gi, '.')
      .replace(/\.\./g, '.')
      .trim();
    guidanceEl.textContent = _guidanceFinal ? ('Outlook: ' + _guidanceFinal) : '';
    guidanceEl.style.display = guidanceEl.textContent ? 'block' : 'none';
    guidanceEl.style.marginTop = guidanceEl.textContent ? '14px' : '0';
    guidanceEl.style.paddingTop = guidanceEl.textContent ? '10px' : '0';
    guidanceEl.style.borderTop = guidanceEl.textContent ? '1px solid rgba(255,255,255,0.08)' : 'none';
  }

  if (newsHeadlineEl) {
    newsHeadlineEl.textContent = '';
    newsHeadlineEl.style.display = 'none';
  }

  if (updatedEl) {
    const updatedValue = summary?.updated_at_utc || '';
    const formatted = formatDateTime(updatedValue);
    updatedEl.textContent = formatted ? `Updated: ${formatted}` : '';
    updatedEl.style.display = formatted ? 'block' : 'none';
  }
}

async function showTickerInsight(ticker, triggerEl = null) {
  const normalizedTicker = normalizeTickerKey(ticker);
  if (!normalizedTicker) return;

  lastInsightTriggerEl = triggerEl || lastInsightTriggerEl;
  activeInsightTicker = normalizedTicker;
  syncActiveInsightRow();

  const panel = document.getElementById('tickerInsightPanel');
  if (panel) {
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
  }
  document.body.classList.add('ticker-insight-open');
  enforceTickerInsightModalLayout();
  document.getElementById('closeTickerInsightBtn')?.focus({ preventScroll: true });

  const stock = findStockByTicker(normalizedTicker);
  populatePillarBars(stock);
  renderTickerInsight(
    {
      symbol: normalizedTicker,
      company_name: stock?.company_name || '',
      decision: stock?.decision || '',
      headline: 'Loading summary...',
      summary_short: 'Fetching secured paid-user insight from the server.',
      news_guidance: '',
      news_theme: '',
      news_tone: '',
      primary_news_headline: '',
      updated_at_utc: ''
    },
    stock
  );

  try {
    const summary = await fetchTickerSummary(normalizedTicker, stock);

    if (activeInsightTicker !== normalizedTicker) {
      return;
    }

    const finalSummary = summary || buildFallbackSummary(stock);
    renderTickerInsight(finalSummary, stock);
  } catch (error) {
    console.error(`Failed to load ticker summary for ${normalizedTicker}:`, error);
    if (activeInsightTicker !== normalizedTicker) {
      return;
    }
    const fallback = buildFallbackSummary(stock);
    fallback.headline = 'The company note is temporarily unavailable.';
    fallback.summary_short = 'The note could not be loaded. Please try again shortly.';
    renderTickerInsight(fallback, stock);
  }
}

// ============================================================
// Render stocks table
// ============================================================
// Plain words for the source-data warnings that come with a row.
const DATA_FLAG_TEXT = {
  SHARE_COUNT_DISCREPANCY: 'the share count differs between sources',
  MARGIN_MISMATCH: 'profit margins differ between sources',
  SUSPICIOUS_MARGIN: 'a profit margin looks unusual',
  UNUSUAL_TTM_RATIO: 'a recent-year ratio looks unusual'
};

function dataWarnings(stock) {
  const raw = stock?.dataQualityFlags ?? stock?.data_quality_flags ?? '';
  const list = Array.isArray(raw) ? raw : String(raw || '').split(',');
  const fromSource = [...new Set(list.map(f => String(f).trim().toUpperCase()).filter(f => f && f !== 'OK' && f !== 'NONE'))]
    .map(f => DATA_FLAG_TEXT[f] || 'a source figure needs checking');
  return [...(stock?.valuation_issues || []), ...fromSource];
}

// Price, estimate, ratios and strongest/weakest score inside the company note.
function renderNoteFigures(stock, isPreview) {
  const box = document.getElementById('noteFigures');
  if (!box) return;
  const price = Number(stock?.current_price);
  const estimate = Number(stock?.fair_value);
  const hasRange = stock?.estimate_low != null;
  const listing = [shortExchangeName(stock), resolveCurrencyCode(stock)].filter(Boolean).join(', ');
  if (isPreview || !stock || !(price > 0) || !(estimate > 0)) { box.innerHTML = ''; return; }
  const max = Math.max(price, estimate);
  const share = v => `${((v / max) * 100).toFixed(1)}%`;
  const num = (...keys) => {
    for (const k of keys) { const v = stock[k]; if (v != null && v !== '' && Number.isFinite(Number(v))) return Number(v); }
    return null;
  };
  const pct = v => (v == null ? null : `${(Math.abs(v) <= 3 ? v * 100 : v).toFixed(1)}%`);
  const times = v => (v == null || v <= 0 ? null : v.toFixed(1));
  const facts = [
    ['Exchange and currency', listing || null],
    ['List updated', formatAsOf(stock.data_date || listDataDate) || null],
    ['Confidence in the estimate', stock.confidence != null ? `${Math.round(stock.confidence)}%` : null],
    ['Price to earnings', times(num('peRatio', 'pe_ratio'))],
    ['Price to book', times(num('pbRatio', 'pb_ratio'))],
    ['Free cash flow yield', pct(num('fcfYield', 'fcf_yield'))],
    ['Return on equity', pct(num('roe'))],
    ['Operating margin', pct(num('operatingMargin', 'operating_margin'))]
  ].filter(f => f[1]);
  const scores = [['quality', stock.quality_score], ['value', stock.value_score], ['resilience', stock.risk_score], ['price context', stock.dip_score]]
    .filter(s => s[1] != null).sort((a, b) => b[1] - a[1]);
  const methods = num('methodsUsed', 'methods_used');
  const warnings = dataWarnings(stock);
  const gap = Math.round(stock.discount_pct);
  box.innerHTML = `
    <div class="n-bars">
      <div><span>Price</span><b>${formatPrice(price, stock)}</b><i style="width:${share(price)}"></i></div>
      <div><span>Estimated value</span><b>${estimateLabel(stock)}</b><i class="n-est" style="width:${share(estimate)}"><u style="width:${gap > 0 ? gap : 0}%"></u></i></div>
    </div>
    <p>${stock.valuation_status === 'ok' ? `The price is ${gap}% below the ${hasRange ? 'low end of the estimated range' : 'estimated value'}.` : `The price is not below the ${hasRange ? 'low end of the estimated range' : 'estimated value'}, so this company is not shown as passed.`} The estimated value is rounded, because no estimate is exact.${currentLaneMode === 'hybrid' ? ' On the AI Hybrid list, it is the average price target set by analysts.' : methods ? ` The estimate is the middle of ${methods} methods.` : ''}${scores.length > 1 ? ` Strongest score: ${scores[0][0]}. Weakest: ${scores[scores.length - 1][0]}.` : ''}</p>
    ${warnings.length ? `<p class="n-warn"><strong>Check the data.</strong> For this company, ${warnings.join(', and ')}. Compare the figures with its latest report.</p>` : ''}
    ${facts.length ? `<dl class="n-facts">${facts.map(f => `<div><dt>${f[0]}</dt><dd>${f[1]}</dd></div>`).join('')}</dl>` : ''}`;
}

// Country and sector menus list what is in the current list.
function fillFilterMenus() {
  [['countryFilter', 'country', 'All countries'], ['sectorFilter', 'sector', 'All sectors']].forEach(([id, key, label]) => {
    const select = document.getElementById(id);
    if (!select || select.tagName !== 'SELECT') return;
    const values = [...new Set(allStocks.map(s => s[key]).filter(Boolean))].sort();
    const signature = values.join('|');
    if (select.dataset.signature === signature) return;
    const keep = select.value;
    select.dataset.signature = signature;
    select.innerHTML = `<option value="">${label}</option>` + values.map(v => `<option value="${_escHtml(v)}">${_escHtml(v)}</option>`).join('');
    select.value = values.includes(keep) ? keep : '';
  });
  // Offer only the ratings that are in the current list.
  document.querySelectorAll('#decisionFilter option[value]:not([value=""])').forEach(option => {
    option.hidden = option.disabled = !allStocks.some(s => s.decision === option.value);
  });
}

function ratingDisplayLabel(decision) {
  const key = String(decision || '').trim().toUpperCase();
  return { BUY: 'Passed', WATCH: 'Watch', AVOID: 'Did not pass', CHECK: 'Needs checking' }[key] || String(decision || '');
}

// "28 Dec 2026", in UTC so every visitor sees the same date.
function formatAsOf(value, short = false) {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(short ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}

function shortExchangeName(stock) {
  const exchange = normalizeExchangeLabel(stock?.exchange || '');
  return exchange === US_EXCHANGE ? 'NYSE/Nasdaq' : exchange.replace(/\s*\([^)]*\)$/, match => (/ASX|NZX|NSE|BSE/.test(match) ? match : ''));
}

function formatEstimate(value, stock) {
  const digits = Number.isInteger(value) ? 0 : 2;
  return `${currencySymbolForStock(stock)}${Number(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

// A range when the list carries one, otherwise a rounded "about" figure.
function estimateLabel(stock) {
  if (stock?.estimate_low != null && stock?.estimate_high != null) {
    return `${formatEstimate(stock.estimate_low, stock)} to ${formatEstimate(stock.estimate_high, stock)}`;
  }
  return stock?.fair_value != null ? `about ${formatEstimate(stock.fair_value, stock)}` : '-';
}

function shortCountryName(country) {
  return { 'United States': 'US', 'United Kingdom': 'UK', 'United Arab Emirates': 'UAE' }[country] || country || '';
}

function renderTable(stocks) {
  _pagedStocks = stocks;
  // Update lane label above table
  const _llEl = document.getElementById('tableLaneLabel');
  if (_llEl) {
    const _laneNames = { core: 'Core List', hybrid: 'AI Hybrid List' };
    _llEl.textContent = _laneNames[normalizeDashboardLane(currentLaneMode)] || 'Core List';
    _llEl.style.display = '';
  }
  const totalPages = Math.max(1, Math.ceil(stocks.length / PAGE_SIZE));
  if (currentPage >= totalPages) currentPage = totalPages - 1;
  const pageStart = currentPage * PAGE_SIZE;
  const pageStocks = stocks.slice(pageStart, pageStart + PAGE_SIZE);
  const tbody = document.getElementById('stocksTableBody');
  if (!tbody) return;

  tbody.innerHTML = '';

  if (stocks.length === 0) {
    renderPaginationControls(0);
    const hasActiveFilters = Boolean(
      document.getElementById('searchInput')?.value?.trim() ||
      document.getElementById('countryFilter')?.value?.trim() ||
      document.getElementById('sectorFilter')?.value?.trim() ||
      document.getElementById('minScoreFilter')?.value?.trim() ||
      document.getElementById('decisionFilter')?.value
    );
    const emptyMessage = (allStocks.length > 0 && hasActiveFilters)
      ? 'No companies match these filters. Clear one to see more.'
      : 'This list is empty right now. It is refreshed each weekday.';
    tbody.innerHTML = `
      <tr>
        <td colspan="14" class="d-empty">
          ${emptyMessage}
        </td>
      </tr>
    `;
    return;
  }

  // Use profile subscription status, not missing fields
  const isFreeUser = userProfile && userProfile.subscription_status === 'free';
  document.getElementById('stocksTable')?.classList.toggle('is-free', Boolean(isFreeUser));

  pageStocks.forEach(stock => {
    const tr = document.createElement('tr');
    const decisionClass = decisionClassFromValue(stock.decision);
    const tickerDisplay = getTickerDisplayParts(stock);
    const _ams = stock.added_at ? new Date(stock.added_at).getTime() : 0;
    const _rec = _ams > 0 ? (Date.now() - _ams < 86400000) : true;
    const newBadgeHtml = (stock.is_new && isBuyDecision(stock.decision) && _rec) ? '<span class="badge badge-new ticker-new-badge">New</span>' : '';
    const ratingLabel = stock.decision ? ratingDisplayLabel(stock.decision) : '';
    const warnings = isFreeUser ? [] : dataWarnings(stock);
    const warnHtml = warnings.length ? `<small class="d-w"><span class="d-warn" aria-hidden="true">!</span>Check data: ${_escHtml(warnings.join(', and '))}</small>` : '';
    const geminiBadgeHtml = stock.gemini_selected ? '<span class="badge badge-ai-pick ticker-ai-badge" title="Kept by the AI check">★</span>' : '';

    const listing = shortExchangeName(stock);
    const identityHtml = action => `
        <td class="d-sy">
          <button type="button" class="ticker-insight-trigger" data-ticker="${_escHtml(stock.ticker)}" aria-label="View ${action} for ${_escHtml(stock.company_name || tickerDisplay.plain)}">${_escHtml(tickerDisplay.main)}</button>${geminiBadgeHtml}${newBadgeHtml}
          ${listing ? `<small>${_escHtml(listing)}</small>` : ''}
        </td>
        <td class="d-co">${_escHtml(stock.company_name || '-')}${isFreeUser || !stock.sector ? '' : `<small class="d-ph">${_escHtml(stock.sector)}</small>`}${warnHtml}</td>
        <td class="d-ct">${_escHtml(stock.country || '-')}</td>
        <td class="d-sc"><span class="d-ph">${_escHtml(stock.country ? `${stock.country}, ` : '')}</span>${_escHtml(stock.sector || '-')}</td>`;

    if (isFreeUser) {
      // Free user: symbol, company, country and sector, then a link to Pro
      tr.innerHTML = `${identityHtml('preview')}
        <td colspan="10" class="d-free"><a href="pricing.html">Upgrade to Pro for full metrics</a></td>
      `;
    } else {
      const discountValue = Number(stock.discount_pct);
      const hasGap = stock.discount_pct != null && Number.isFinite(discountValue);
      const discountHtml = !hasGap
        ? '<b>Not available</b>'
        : stock.valuation_status === 'ok'
          ? `<b class="d-pos">${Math.round(discountValue)}%</b>`
          : '<b>No discount</b>';
      const priceMeta = resolveCurrencyCode(stock);
      tr.innerHTML = `${identityHtml('insight')}
        <td class="d-rt"><span class="badge ${decisionClass}">${_escHtml(ratingLabel || '-')}</span></td>
        <td class="d-mc" data-l="Market cap" data-value="${formatNumericDataValue(stock.market_cap)}">${formatMarketCap(stock.market_cap, stock)}</td>
        <td class="d-cf" data-l="Confidence" data-value="${formatNumericDataValue(stock.confidence)}">${stock.confidence != null ? Number(stock.confidence).toFixed(1) + '%' : '-'}</td>
        ${scoreCell(stock.value_score, 'Value')}
        ${scoreCell(stock.quality_score, 'Quality')}
        ${scoreCell(stock.risk_score, 'Resilience')}
        ${scoreCell(stock.dip_score, 'Dip')}
        <td class="d-pr" data-l="Price" data-value="${formatNumericDataValue(stock.current_price)}">${formatPrice(stock.current_price, stock)}<small>${_escHtml(priceMeta)}</small></td>
        <td class="d-fv" data-l="Estimated value" data-value="${formatNumericDataValue(stock.fair_value)}">${estimateLabel(stock)}</td>
        <td class="d-disc" data-l="Discount" data-value="${formatNumericDataValue(stock.discount_pct)}">${discountHtml}</td>
      `;
    }

    tbody.appendChild(tr);
  });

  renderPaginationControls(_pagedStocks.length);
  syncActiveInsightRow();
  setDashboardLaneToggle(typeof currentLaneMode !== "undefined" ? currentLaneMode : "core");
}

// ============================================================
// Pagination controls (50 rows per page)
// ============================================================
function renderPaginationControls(totalCount) {
  let container = document.getElementById('dashPagination');
  if (!container) {
    const table = document.getElementById('stocksTable');
    if (!table) return;
    container = document.createElement('div');
    container.id = 'dashPagination';
    table.parentNode.insertBefore(container, table.nextSibling);
  }
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (totalPages <= 1) { container.innerHTML = ''; return; }
  const pageStart = currentPage * PAGE_SIZE + 1;
  const pageEnd = Math.min((currentPage + 1) * PAGE_SIZE, totalCount);
  const prevOff = currentPage === 0;
  const nextOff = currentPage >= totalPages - 1;
  container.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:center;gap:12px;' +
    'padding:14px 0;flex-wrap:wrap;">' +
    '<button onclick="goToPage(' + (currentPage - 1) + ')"' +
    (prevOff ? ' disabled' : '') +
    ' style="padding:6px 16px;border-radius:6px;border:1px solid rgba(255,255,255,0.15);' +
    'background:rgba(255,255,255,0.06);color:var(--text-primary);' +
    'cursor:' + (prevOff ? 'not-allowed' : 'pointer') + ';' +
    'opacity:' + (prevOff ? '0.4' : '1') + ';">' +
    '\u00ab Prev</button>' +
    '<span style="color:var(--text-secondary);font-size:0.9em;">' +
    pageStart + '\u2013' + pageEnd + ' of ' + totalCount + ' companies, page ' + (currentPage + 1) + ' of ' + totalPages +
    '</span>' +
    '<button onclick="goToPage(' + (currentPage + 1) + ')"' +
    (nextOff ? ' disabled' : '') +
    ' style="padding:6px 16px;border-radius:6px;border:1px solid rgba(255,255,255,0.15);' +
    'background:rgba(255,255,255,0.06);color:var(--text-primary);' +
    'cursor:' + (nextOff ? 'not-allowed' : 'pointer') + ';' +
    'opacity:' + (nextOff ? '0.4' : '1') + ';">' +
    'Next \u00bb</button>' +
    '</div>';
}

function goToPage(page) {
  const totalPages = Math.max(1, Math.ceil(_pagedStocks.length / PAGE_SIZE));
  if (page < 0 || page >= totalPages) return;
  currentPage = page;
  renderTable(_pagedStocks);
  updateStatBar(_pagedStocks);
  const tableEl = document.getElementById('stocksTable');
  if (tableEl) tableEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ============================================================
// Export to CSV (paid users only)
// ============================================================
function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportToCSV() {
  if (!allStocks || allStocks.length === 0) {
    alert('No stocks to export');
    return;
  }

  // Check subscription status (not data-based heuristic)
  if (!userProfile || userProfile.subscription_status === 'free') {
    alert('Export is only available for Pro members');
    window.location.href = 'pricing.html';
    return;
  }

  // Generate CSV
  const headers = ['Ticker', 'Company', 'Country', 'Sector', 'Exchange', 'Currency', 'List Updated', 'Market Cap', 'Confidence %', 'Price', 'Estimated Value',
                   'Estimate Low', 'Estimate High', 'Discount %', 'Value Score', 'Quality Score', 'Resilience Score', 'Dip Score',
                   'Rating', 'Data Warnings'];
  
  const round = (value, places) => value == null || value === '' || !Number.isFinite(Number(value)) ? '' : Number(Number(value).toFixed(places));
  const rows = allStocks.map(s => [
    s.ticker,
    s.company_name,
    s.country,
    s.sector,
    s.exchange,
    resolveCurrencyCode(s),
    formatAsOf(s.data_date || listDataDate),
    round(s.market_cap || 0, 0),
    round(s.confidence || 0, 1),
    round(s.current_price, 2),
    round(s.fair_value, 2),
    round(s.estimate_low, 2),
    round(s.estimate_high, 2),
    s.discount_pct == null ? '' : s.discount_pct.toFixed(1),
    round(s.value_score, 0),
    round(s.quality_score, 0),
    round(s.risk_score, 0),
    round(s.dip_score, 0),
    ratingDisplayLabel(s.decision),
    dataWarnings(s).join('; ')
  ]);

  const csvContent = [
    headers.join(','),
    ...rows.map(row => row.map(csvCell).join(','))
  ].join('\n');

  // Download
  const blob = new Blob([csvContent], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `stedrok-list-${formatDate(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function normalizeExchangeLabel(exchange) {
  const label = String(exchange || '')
    .replace(/\s+/g, ' ')
    .replace(/\u00a0/g, ' ')
    .trim();
  // The AI Hybrid list sends plain "US": same exchange group, priced in US dollars.
  return /^US$/i.test(label) ? US_EXCHANGE : label;
}

function normalizeCountryName(country) {
  return String(country || '')
    .replace(/\s+/g, ' ')
    .replace(/\u00a0/g, ' ')
    .trim();
}

function isUsCountryName(country) {
  const normalized = normalizeCountryName(country).toUpperCase();
  return normalized === 'UNITED STATES' || normalized === 'USA' || normalized === 'US';
}

function inferCountryFromExchangeLabel(exchange) {
  const ex = normalizeExchangeLabel(exchange).toUpperCase();
  if (!ex) return '';
  if (ex.includes('TAIWAN') || ex.includes('TWSE') || ex.includes('TPEX')) return 'Taiwan';
  if (ex.includes('AUSTRALIA') || ex.includes('ASX')) return 'Australia';
  if (ex.includes('LONDON') || ex.includes('LSE') || ex.includes('(UK)')) return 'United Kingdom';
  if (ex.includes('TORONTO') || ex.includes('TSX') || ex.includes('CANADA')) return 'Canada';
  if (ex.includes('FRANKFURT') || ex.includes('XETRA') || ex.includes('GERMANY')) return 'Germany';
  if (ex.includes('PARIS') || ex.includes('FRANCE')) return 'France';
  if (ex.includes('MILAN') || ex.includes('ITALY')) return 'Italy';
  if (ex.includes('MADRID') || ex.includes('SPAIN')) return 'Spain';
  if (ex.includes('AMSTERDAM') || ex.includes('NETHERLANDS')) return 'Netherlands';
  if (ex.includes('STOCKHOLM') || ex.includes('SWEDEN')) return 'Sweden';
  if (ex.includes('HELSINKI') || ex.includes('FINLAND')) return 'Finland';
  if (ex.includes('COPENHAGEN') || ex.includes('DENMARK')) return 'Denmark';
  if (ex.includes('OSLO') || ex.includes('NORWAY')) return 'Norway';
  if (ex.includes('SIX') || ex.includes('SWITZERLAND') || ex.includes('ZURICH')) return 'Switzerland';
  if (ex.includes('TOKYO') || ex.includes('JPX') || ex.includes('JAPAN')) return 'Japan';
  if (ex.includes('HONG KONG')) return 'Hong Kong';
  if (ex.includes('SINGAPORE')) return 'Singapore';
  if (ex.includes('SOUTH KOREA')) return 'South Korea';
  if (ex.includes('TEL AVIV') || ex.includes('ISRAEL')) return 'Israel';
  if (ex.includes('ABU DHABI') || ex.includes('UAE')) return 'United Arab Emirates';
  if (ex.includes('BRAZIL') || ex.includes('B3')) return 'Brazil';
  if (ex.includes('MEXICO')) return 'Mexico';
  if (ex.includes('USA') || ex.includes('NYSE') || ex.includes('NASDAQ') || ex.includes('AMEX')) return 'United States';
  return '';
}

function resolveStockCountry(stock) {
  const rawCountry = canonicalCountryName(stock?.country);
  const suffix = extractTickerSuffix(stock?.ticker || stock?.symbol);
  const suffixCountry = suffix ? (COUNTRY_FROM_SUFFIX[suffix] || '') : '';
  const exchangeCountry = inferCountryFromExchangeLabel(stock?.exchange);

  if (suffixCountry) {
    if (!rawCountry) return suffixCountry;
    if (isUsCountryName(rawCountry) && suffixCountry !== 'United States') return suffixCountry;
    if (exchangeCountry && suffixCountry === exchangeCountry && rawCountry !== suffixCountry) return suffixCountry;
  }

  if (exchangeCountry) {
    if (!rawCountry) return exchangeCountry;
    if (isUsCountryName(rawCountry) && exchangeCountry !== 'United States') return exchangeCountry;
  }

  return rawCountry || suffixCountry || exchangeCountry || '';
}

function extractTickerSuffix(symbol) {
  const value = String(symbol || '').trim().toUpperCase();
  if (!value.includes('.')) return '';
  const parts = value.split('.');
  return parts[parts.length - 1];
}

function deriveExchangeLabel(stock) {
  const suffix = extractTickerSuffix(stock.ticker || stock.symbol);
  const suffixExchange = suffix && EXCHANGE_FROM_SUFFIX[suffix] ? EXCHANGE_FROM_SUFFIX[suffix] : '';
  const explicitExchange = normalizeExchangeLabel(stock.exchange);
  const explicitUpper = explicitExchange.toUpperCase();

  if (suffixExchange) {
    const suffixUpper = suffixExchange.toUpperCase();
    const explicitLooksUs = /USA|NYSE|NASDAQ|AMEX/.test(explicitUpper);
    const suffixLooksNonUs = !/USA|NYSE|NASDAQ|AMEX/.test(suffixUpper);
    const countryLooksUs = isUsCountryName(stock?.country);
    if (!explicitExchange) return suffixExchange;
    if (explicitUpper !== suffixUpper && (suffixLooksNonUs || (explicitLooksUs && !countryLooksUs))) {
      return suffixExchange;
    }
  }

  if (explicitExchange) return explicitExchange;

  if (suffixExchange) {
    return suffixExchange;
  }

  const countryKey = canonicalCountryLookupKey(stock.country);
  if (countryKey && EXCHANGE_DEFAULT_BY_COUNTRY_UPPER[countryKey]) {
    return EXCHANGE_DEFAULT_BY_COUNTRY_UPPER[countryKey];
  }

  return '';
}

function getTickerDisplayParts(stock) {
  const rawTicker = normalizeTickerKey(stock?.ticker || stock?.symbol);
  if (!rawTicker) {
    return { main: '-', secondary: '', plain: '-' };
  }

  const suffix = extractTickerSuffix(rawTicker);
  if (!suffix) {
    return { main: rawTicker, secondary: '', plain: rawTicker };
  }

  return { main: rawTicker, secondary: '', plain: rawTicker };
}

function formatTickerDisplayLabel(stock) {
  return getTickerDisplayParts(stock).plain;
}

function isPaidUserProfile() {
  return Boolean(userProfile) && String(userProfile.subscription_status || '').toLowerCase() !== 'free';
}

function isPriorityMarketStock(stock) {
  const country = canonicalCountryName(stock?.country).toUpperCase();
  if (country && PRIORITY_MARKET_COUNTRIES.has(country)) {
    return true;
  }

  const exchange = normalizeExchangeLabel(deriveExchangeLabel(stock)).toUpperCase();
  if (exchange && PRIORITY_MARKET_EXCHANGES.has(exchange)) {
    return true;
  }

  const suffix = extractTickerSuffix(stock?.ticker || stock?.symbol).toUpperCase();
  if (suffix && PRIORITY_MARKET_SUFFIXES.has(suffix)) {
    return true;
  }

  if (
    exchange.includes('NYSE') ||
    exchange.includes('NASDAQ') ||
    exchange.includes('AMEX') ||
    exchange.includes('USA')
  ) {
    return true;
  }

  return false;
}

function isChinaAffinityStock(stock) {
  const country = normalizeCountryName(stock.country).toUpperCase();
  const exchange = normalizeExchangeLabel(deriveExchangeLabel(stock)).toUpperCase();
  const suffix = extractTickerSuffix(stock.ticker || stock.symbol);

  if (country.includes('CHINA') || country.includes('HONG KONG')) {
    return true;
  }
  if (suffix === 'HK') {
    return true;
  }
  if (exchange.includes('HONG KONG')) {
    return true;
  }
  return false;
}

function getCoordinatesForExchange(exchange, country) {
  const normalized = normalizeExchangeLabel(exchange);

  if (EXCHANGE_COORDINATES[normalized]) {
    return EXCHANGE_COORDINATES[normalized];
  }

  for (const rule of EXCHANGE_COORDINATE_RULES) {
    if (rule.regex.test(normalized)) {
      return EXCHANGE_COORDINATES[rule.key];
    }
  }

  const canonicalCountry = canonicalCountryName(country);
  if (canonicalCountry && COUNTRY_COORDINATES[canonicalCountry]) {
    return COUNTRY_COORDINATES[canonicalCountry];
  }
  return null;
}

function buildExchangePoints(stocks) {
  const grouped = new Map();

  stocks.forEach(stock => {
    const exchange = normalizeExchangeLabel(deriveExchangeLabel(stock));
    if (!exchange) return;

    const country = canonicalCountryName(stock.country);
    if (!grouped.has(exchange)) {
      grouped.set(exchange, {
        exchange,
        count: 0,
        countries: new Set(),
        marketCapSum: 0,
        sampleStock: null
      });
    }
    const item = grouped.get(exchange);
    item.count += 1;
    if (country) item.countries.add(country);
    if (!item.sampleStock) item.sampleStock = stock;
    const marketCap = Number(stock.market_cap);
    if (Number.isFinite(marketCap) && marketCap > 0) {
      item.marketCapSum += marketCap;
    }
  });

  return Array.from(grouped.values())
    .map(item => {
      const firstCountry = Array.from(item.countries).sort()[0] || '';
      const coords = getCoordinatesForExchange(item.exchange, firstCountry);
      if (!coords) return null;

      let size;
      let metricLabel;
      if (item.marketCapSum > 0) {
        const logCap = Math.log10(item.marketCapSum + 1);
        size = Math.max(9, Math.min(22, 9 + (logCap - 8) * 4.2));
        metricLabel = `Total market cap: ${formatMarketCap(item.marketCapSum, item.sampleStock)}`;
      } else {
        size = Math.max(9, Math.min(18, 8 + item.count * 0.18));
        metricLabel = `Stocks: ${item.count}`;
      }

      return {
        exchange: item.exchange,
        count: item.count,
        country: firstCountry,
        lat: coords.lat,
        lng: coords.lng,
        size,
        metricLabel
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.count - a.count);
}

function getExchangeMarkerData() {
  return exchangePoints.map(point => ({
    ...point,
    active: point.exchange === selectedExchange
  }));
}

function createExchangeDot(point) {
  const dot = document.createElement('button');
  dot.type = 'button';
  dot.className = `exchange-marker${point.active ? ' exchange-marker--active' : ''}`;
  dot.style.setProperty('--orb-size', `${Math.round(point.size)}px`);
  dot.style.setProperty('--orb-halo-size', `${Math.max(18, Math.round(point.size * 2.5))}px`);
  dot.title = `${point.exchange} (${point.count} stocks)\n${point.metricLabel || ''}`;
  dot.setAttribute('aria-label', `${point.exchange} exchange filter`);
  let lastActivationMs = 0;
  const activateFilter = event => {
    const now = Date.now();
    if (now - lastActivationMs < 220) return;
    lastActivationMs = now;
    event.preventDefault();
    event.stopPropagation();
    setExchangeFilter(point.exchange);
  };

  // Prevent orbit controls from hijacking marker taps/drags.
  dot.addEventListener('pointerdown', event => {
    event.stopPropagation();
  });

  // Pointer-up is more reliable than click on mobile inside draggable canvases.
  dot.addEventListener('pointerup', activateFilter);
  dot.addEventListener('click', activateFilter);

  // Keyboard support for accessibility.
  dot.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      activateFilter(event);
    }
  });

  return dot;
}

function updateExchangeFilterUI() {
  const label = document.getElementById('selectedExchangeLabel');
  if (label) {
    label.textContent = selectedExchange || 'All Exchanges';
  }

  const menu = document.getElementById('exchangeFilter');
  if (menu) menu.value = selectedExchange;

  document.querySelectorAll('.exchange-chip').forEach(chip => {
    chip.classList.toggle('active', chip.dataset.exchange === selectedExchange);
  });

  if (globeView) {
    globeView.htmlElementsData(getExchangeMarkerData());
  }
}

function setExchangeFilter(exchangeName) {
  selectedExchange = selectedExchange === exchangeName ? '' : exchangeName;
  updateExchangeFilterUI();
  applyFilters();
}

function renderExchangeChips() {
  const chipList = document.getElementById('exchangeChipList');
  if (!chipList) return;

  chipList.innerHTML = '';
  exchangePoints.forEach(point => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'exchange-chip';
    chip.dataset.exchange = point.exchange;
    chip.textContent = `${point.exchange} (${point.count})`;
    chip.addEventListener('click', () => setExchangeFilter(point.exchange));
    chipList.appendChild(chip);
  });
}

function stockExchange(stock) {
  return normalizeExchangeLabel(deriveExchangeLabel(stock));
}

function fillExchangeMenu(stocks) {
  const select = document.getElementById('exchangeFilter');
  if (!select) return;
  const counts = new Map();
  stocks.forEach(s => { const name = stockExchange(s); if (name) counts.set(name, (counts.get(name) || 0) + 1); });
  const names = [...counts.keys()].sort((a, b) => (b === US_EXCHANGE) - (a === US_EXCHANGE) || a.localeCompare(b));
  select.innerHTML = `<option value="">All exchanges</option>`
    + names.map(n => `<option value="${_escHtml(n)}">${_escHtml(n === US_EXCHANGE ? 'US-listed' : n)} (${counts.get(n)})</option>`).join('');
  select.value = selectedExchange;
}

function setupExchangeGlobe(stocks) {
  const panel = document.getElementById('exchangeGlobePanel');
  const globeEl = document.getElementById('exchangeGlobe');
  const clearBtn = document.getElementById('clearExchangeFilterBtn');
  if (!panel || !globeEl) return;

  exchangePoints = buildExchangePoints(stocks);
  // Show every exchange. Sorting always keeps US companies at the top.
  selectedExchange = '';
  fillExchangeMenu(stocks);

  if (exchangePoints.length === 0) {
    panel.style.display = 'none';
    return;
  }

  panel.style.display = 'block';
  renderExchangeChips();
  updateExchangeFilterUI();

  if (clearBtn) {
    clearBtn.onclick = () => {
      selectedExchange = '';
      updateExchangeFilterUI();
      applyFilters();
    };
  }

  if (typeof window.Globe !== 'function') {
    globeEl.innerHTML = '<p style="padding:16px;color:var(--text-secondary);">Globe unavailable. Use exchange chips to filter.</p>';
    return;
  }

  const syncGlobeSize = () => {
    if (!globeView) return;
    const width = Math.max(220, Math.floor(globeEl.clientWidth || 220));
    const height = Math.max(220, Math.floor(globeEl.clientHeight || 220));
    globeView.width(width).height(height);
  };

  const isMobileViewport = window.matchMedia('(max-width: 768px)').matches;

  if (!globeView) {
    globeView = window.Globe()(globeEl)
      .globeImageUrl('https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg')
      .backgroundColor('rgba(0,0,0,0)')
      .enablePointerInteraction(true)
      .showAtmosphere(true)
      .atmosphereColor('#7dd3fc')
      .atmosphereAltitude(0.12)
      .showGraticules(true)
      .htmlLat('lat')
      .htmlLng('lng')
      .htmlAltitude(point => (point.active ? 0.07 : 0.05))
      .htmlElement(point => createExchangeDot(point))
      .htmlTransitionDuration(200);

    const controls = globeView.controls();
    controls.autoRotate = !isMobileViewport;
    controls.autoRotateSpeed = isMobileViewport ? 0 : 0.45;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = !isMobileViewport;
    controls.enableZoom = true;
    controls.rotateSpeed = isMobileViewport ? 0.65 : 1.0;
    controls.zoomSpeed = isMobileViewport ? 0.8 : 1.0;
    controls.minDistance = isMobileViewport ? 170 : 140;
    controls.maxDistance = isMobileViewport ? 360 : 320;

    if (!globeResizeBound) {
      globeResizeBound = true;
      const onResize = () => requestAnimationFrame(syncGlobeSize);
      window.addEventListener('resize', onResize, { passive: true });
      window.addEventListener('orientationchange', onResize, { passive: true });

      if ('ResizeObserver' in window) {
        globeResizeObserver = new ResizeObserver(() => onResize());
        globeResizeObserver.observe(globeEl);
      }
    }
  }

  globeView.htmlElementsData(getExchangeMarkerData());
  syncGlobeSize();
  setTimeout(syncGlobeSize, 80);
  setTimeout(syncGlobeSize, 280);

  // Start from a neutral view near Europe/Atlantic so key exchanges are visible quickly.
  globeView.pointOfView({ lat: 30, lng: 0, altitude: isMobileViewport ? 2.35 : 2.1 }, 700);

  updateExchangeFilterUI();
}

// ============================================================
// Filters and sorting
// ============================================================
function setupFilters() {
  // Phones: show or hide the extra filters
  const moreFilters = document.getElementById('moreFilters');
  moreFilters?.addEventListener('click', () => {
    const open = moreFilters.parentElement.classList.toggle('is-open');
    moreFilters.setAttribute('aria-expanded', String(open));
  });

  document.getElementById('hideFlagged')?.addEventListener('change', applyFilters);

  // Search filter
  document.getElementById('searchInput')?.addEventListener('input', applyFilters);
  
  // Country filter
  document.getElementById('countryFilter')?.addEventListener('input', event => {
    // Choosing a country shows it on every exchange.
    if (event.target.value && selectedExchange) { selectedExchange = ''; updateExchangeFilterUI(); }
    applyFilters();
  });

  document.getElementById('exchangeFilter')?.addEventListener('change', event => {
    selectedExchange = event.target.value;
    updateExchangeFilterUI();
    applyFilters();
  });
  
  // Sector filter
  document.getElementById('sectorFilter')?.addEventListener('input', applyFilters);
  
  // Min score filter
  document.getElementById('minScoreFilter')?.addEventListener('input', applyFilters);
  
  // Decision filter
  document.getElementById('decisionFilter')?.addEventListener('change', applyFilters);
}

function setupSorting() {
  const headers = document.querySelectorAll('#stocksTable th[data-sort]');

  const sortSelect = document.getElementById('sortSelect');

  function updateSortIndicators() {
    if (sortSelect) {
      sortSelect.value = currentSortColumn;
      if (sortSelect.selectedIndex < 0) sortSelect.value = '';
    }
    headers.forEach(h => {
      const col = h.getAttribute('data-sort');
      if (col === currentSortColumn && userProfile?.subscription_status !== 'free') {
        h.dataset.sortState = currentSortDirection;
        h.setAttribute('aria-sort', currentSortDirection === 'desc' ? 'descending' : 'ascending');
        h.style.color = 'var(--table-header-active, var(--accent-green))';
      } else {
        h.dataset.sortState = 'none';
        h.setAttribute('aria-sort', 'none');
        h.style.color = '';
      }
    });
  }

  function triggerSort(header) {
    const column = header.getAttribute('data-sort');

    if (currentSortColumn === column) {
      currentSortDirection = currentSortDirection === 'desc' ? 'asc' : 'desc';
    } else {
      currentSortColumn = column;
      currentSortDirection = ['ticker', 'company_name', 'country', 'sector', 'decision'].includes(column) ? 'asc' : 'desc';
    }

    updateSortIndicators();
    applyFilters();
  }

  headers.forEach(header => {
    header.style.cursor = 'pointer';
    header.setAttribute('tabindex', '0');
    header.dataset.sortState = 'none';
    header.setAttribute('aria-sort', 'none');
    header.setAttribute('aria-label', `${header.textContent.trim()} sortable column`);

    header.addEventListener('click', () => triggerSort(header));
    header.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      triggerSort(header);
    });
  });

  sortSelect?.addEventListener('change', () => {
    if (!sortSelect.value) return;
    currentSortColumn = sortSelect.value;
    currentSortDirection = currentSortColumn === 'company_name' ? 'asc' : 'desc';
    updateSortIndicators();
    applyFilters();
  });

  // Clicking anywhere on a row opens the same note as the company name.
  document.getElementById('stocksTableBody')?.addEventListener('click', event => {
    if (event.target.closest('a, button') || String(window.getSelection?.() || '')) return;
    event.target.closest('tr')?.querySelector('.ticker-insight-trigger')?.click();
  });

  updateSortIndicators();
}

function getScoreValuesForFiltering(stock, laneMode = currentLaneMode) {
  const scores = [
    Number(stock?.value_score),
    Number(stock?.quality_score),
    Number(stock?.risk_score),
    Number(stock?.dip_score)
  ].filter(Number.isFinite);
  return scores;
}

function passesMinScoreThreshold(stock, threshold, laneMode = currentLaneMode) {
  if (!Number.isFinite(threshold)) return true;
  const values = getScoreValuesForFiltering(stock, laneMode);
  if (values.length === 0) return true;
  return values.every(value => value >= threshold);
}

function defaultMinScoreThresholdForLane(laneMode = currentLaneMode) {
  const normalizedLane = normalizeDashboardLane(laneMode);
  if (normalizedLane === 'core' || normalizedLane === 'hybrid') return Number.NaN;
  return DEFAULT_MIN_SCORE_THRESHOLD_BY_LANE[normalizedLane] ?? Number.NaN;
}

function passesLaneGuardrails(stock, laneMode = currentLaneMode) {
  const normalizedLane = normalizeDashboardLane(laneMode);
  if (normalizedLane === 'core' || normalizedLane === 'hybrid') return true;
  const laneGuardrails = DEFAULT_LANE_GUARDRAILS[normalizedLane];
  if (!laneGuardrails) return true;

  return Object.entries(laneGuardrails).every(([metric, threshold]) => {
    const value = Number(stock?.[metric]);
    return Number.isFinite(value) && value >= threshold;
  });
}

function marketRegionRank(stock) {
  const country = canonicalCountryName(stock?.country).toUpperCase();
  const exchange = normalizeExchangeLabel(deriveExchangeLabel(stock)).toUpperCase();
  const suffix = extractTickerSuffix(stock?.ticker || stock?.symbol).toUpperCase();

  const isUsCountry = country === 'UNITED STATES' || country === 'USA' || country === 'US';
  const isUsExchange =
    exchange.includes('NYSE') ||
    exchange.includes('NASDAQ') ||
    exchange.includes('AMEX') ||
    exchange.includes('USA');
  if (isUsCountry || isUsExchange) return 0;

  const isUkCountry = country === 'UNITED KINGDOM';
  const isUkExchange = exchange.includes('LONDON') || exchange.includes('LSE') || exchange.includes('(UK)');
  if (isUkCountry || isUkExchange || suffix === 'L') return 1;

  const isEuropeExchange = /FRANKFURT|PARIS|AMSTERDAM|MADRID|MILAN|STOCKHOLM|HELSINKI|COPENHAGEN|OSLO|BRUSSELS|SWITZERLAND|ZURICH|LISBON|VIENNA|WARSAW|ATHENS|PRAGUE|EURONEXT|XETRA|SIX/.test(exchange);
  if (EUROPE_REGION_COUNTRIES.has(country) || isEuropeExchange) return 2;

  const isAustralia = country === 'AUSTRALIA' || exchange.includes('ASX') || exchange.includes('AUSTRALIA') || suffix === 'AX';
  if (isAustralia) return 3;

  const isJapan = country === 'JAPAN' || exchange.includes('TOKYO') || exchange.includes('JPX') || suffix === 'T';
  if (isJapan) return 4;

  const isDevelopedExchange =
    exchange.includes('TORONTO') ||
    exchange.includes('TSX') ||
    exchange.includes('CANADA') ||
    exchange.includes('NEW ZEALAND') ||
    exchange.includes('NZX') ||
    exchange.includes('SINGAPORE') ||
    exchange.includes('SOUTH KOREA') ||
    exchange.includes('TAIWAN') ||
    exchange.includes('HONG KONG') ||
    exchange.includes('TEL AVIV');
  if (DEVELOPED_REGION_COUNTRIES.has(country) || isDevelopedExchange) return 5;

  return 6;
}

function applyFilters() {
  fillFilterMenus();
  let filtered = [...allStocks];

  // Apply search filter (ticker or company name)
  const searchValue = document.getElementById('searchInput')?.value || '';
  const searchTerm = searchValue.toLowerCase();
  const normalizedSearchTerm = normalizeTickerKey(searchValue).toLowerCase();
  if (searchTerm) {
    filtered = filtered.filter(s => 
      (s.ticker && s.ticker.toLowerCase().includes(searchTerm)) ||
      (normalizedSearchTerm && s.ticker && s.ticker.toLowerCase().includes(normalizedSearchTerm)) ||
      (s.company_name && s.company_name.toLowerCase().includes(searchTerm))
    );
  }

  // Apply country filter
  const countryTerm = document.getElementById('countryFilter')?.value?.toLowerCase();
  if (countryTerm) {
    filtered = filtered.filter(s => 
      s.country && s.country.toLowerCase().includes(countryTerm)
    );
  }

  // Apply sector filter
  const sectorTerm = document.getElementById('sectorFilter')?.value?.toLowerCase();
  if (sectorTerm) {
    filtered = filtered.filter(s => 
      s.sector && s.sector.toLowerCase().includes(sectorTerm)
    );
  }

  // Enforce lane-specific quality guardrails before user-adjustable score floor.
  filtered = filtered.filter(s => passesLaneGuardrails(s, currentLaneMode));

  // Apply minimum score filter across all score columns with a default floor.
  const minScoreRaw = document.getElementById('minScoreFilter')?.value;
  const hasCustomMinScore = String(minScoreRaw ?? '').trim() !== '' && !Number.isNaN(Number(minScoreRaw));
  const customMinScore = hasCustomMinScore ? Number(minScoreRaw) : null;
  const laneDefaultThreshold = defaultMinScoreThresholdForLane(currentLaneMode);
  const scoreThreshold = hasCustomMinScore
    ? (Number.isFinite(laneDefaultThreshold) ? Math.max(laneDefaultThreshold, customMinScore) : customMinScore)
    : laneDefaultThreshold;

  filtered = filtered.filter(s => passesMinScoreThreshold(s, scoreThreshold, currentLaneMode));

  // Apply decision/rating filter
  const decisionFilter = document.getElementById('decisionFilter')?.value;
  if (decisionFilter) {
    filtered = filtered.filter(s => s.decision === decisionFilter);
  }

  // Optional: leave out companies with a source-data warning
  const flaggedCount = allStocks.filter(s => dataWarnings(s).length).length;
  const hideBox = document.getElementById('hideFlagged');
  const hideRow = document.getElementById('hideFlaggedRow');
  if (hideRow) hideRow.hidden = flaggedCount === 0 || !isPaidUserProfile();
  const hideCount = document.getElementById('hideFlaggedCount');
  if (hideCount) hideCount.textContent = flaggedCount;
  if (hideBox?.checked && isPaidUserProfile()) {
    filtered = filtered.filter(s => !dataWarnings(s).length);
  }

  // Apply exchange filter from globe/chips
  // A search looks through every exchange.
  if (selectedExchange && !searchTerm) {
    filtered = filtered.filter(s => stockExchange(s) === selectedExchange);
  }

  // Apply sorting
  filtered.sort((a, b) => {
    // US companies always come first, then UK, Europe, Australia, Japan and the rest.
    // The chosen column sorts within each group.
    const regionDelta = marketRegionRank(a) - marketRegionRank(b);
    if (regionDelta !== 0) return regionDelta;

    const sortValue = row => currentSortColumn === 'market_cap' ? (row?.market_cap_usd ?? row?.market_cap) : row?.[currentSortColumn];
    const x = sortValue(a);
    const y = sortValue(b);
    const xMissing = x == null || x === '';
    const yMissing = y == null || y === '';
    if (xMissing !== yMissing) return xMissing ? 1 : -1;
    if (!xMissing) {
      const nx = Number(x);
      const ny = Number(y);
      const delta = Number.isFinite(nx) && Number.isFinite(ny) ? nx - ny : String(x).localeCompare(String(y));
      if (delta !== 0) return currentSortDirection === 'desc' ? -delta : delta;
    }
    return String(a?.ticker || '').localeCompare(String(b?.ticker || ''));
  });

  currentPage = 0;
  renderTable(filtered);
  updateStatBar(filtered);
}

// ============================================================
// Utility: Format market cap
// ============================================================
function formatMarketCap(value, stock = null) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '-';
  const symbol = currencySymbolForStock(stock);
  if (numeric === 0) return `${symbol}0`;

  const absValue = Math.abs(numeric);
  if (absValue >= 1e12) {
    return symbol + (numeric / 1e12).toFixed(2) + 'T';
  }
  if (absValue >= 1e9) {
    return symbol + (numeric / 1e9).toFixed(2) + 'B';
  }
  if (absValue >= 1e6) {
    return symbol + (numeric / 1e6).toFixed(2) + 'M';
  }
  return symbol + numeric.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function formatPrice(value, stock = null) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '-';
  if (numeric <= 0) return 'Not available';
  const symbol = currencySymbolForStock(stock);
  return `${symbol}${numeric.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ============================================================
// Utility: Format date
// ============================================================
function formatDate(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { 
    year: 'numeric', 
    month: 'short', 
    day: 'numeric' 
  });
}
