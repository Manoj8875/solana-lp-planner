/**
 * LP Lens — app logic (vanilla JS, no libraries).
 *
 * Data: CoinGecko Onchain API.
 *   Public host https://api.coingecko.com/api/v3/onchain (Demo key / keyless);
 *   Pro host https://pro-api.coingecko.com/api/v3/onchain (Pro / Analyst key).
 *   - GET /networks/solana/trending_pools
 *   - GET /networks/solana/pools
 *   - GET /networks/solana/pools/{address}
 *   - GET /networks/solana/pools/{address}/ohlcv/day?aggregate=1&limit=30
 *   - GET /search/pools?query=...&page=1
 * Keyless by default, but CoinGecko onchain endpoints reject keyless requests
 * (HTTP 401) — so keyless mode shows embedded demo data. Optional user key
 * (localStorage only) sent as x-cg-demo-api-key or x-cg-pro-api-key.
 * On any API failure the app falls back to embedded demo data (real pools
 * captured from CoinGecko on 2026-12-10) and says so on screen.
 */
(function () {
  'use strict';

  var PUBLIC_BASE = 'https://api.coingecko.com/api/v3/onchain';
  var PRO_BASE = 'https://pro-api.coingecko.com/api/v3/onchain';
  var NETWORK = 'solana';
  var CACHE_TTL_MS = 60 * 1000;
  var MAX_CALLS_PER_ACTION = 10;

  /* ------------------------------------------------------------------ */
  /* Demo data — real CoinGecko responses, captured 2026-12-10.         */
  /* Used ONLY when the live API is unreachable. No API keys anywhere.  */
  /* ------------------------------------------------------------------ */
  var DEMO_DATA = [
    {
      address: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE',
      name: 'SOL / USDC', dex: 'orca', price: 59.247967094237418,
      priceChange24h: -5.06, volume24h: 82879377.34, reserveUsd: 14326622.87,
      fdvUsd: 827701108.71, feePct: null, txns24h: 154834, createdAt: '2026-05-01T00:00:06Z'
    },
    {
      address: 'HTvjzsfX3yU6BUodCjZ5vZkUrAxMDTrBs3CJaq43ashR',
      name: 'SOL / USDC', dex: 'meteora', price: 59.344745645855507,
      priceChange24h: -4.95, volume24h: 7365977.96, reserveUsd: 176200.32,
      fdvUsd: null, feePct: null, txns24h: null, createdAt: null
    },
    {
      address: 'DJNtGuBGEQiUCWE8F981M2C3ZghZt2XLD8f2sQdZ6rsZ',
      name: 'SOL / USDC', dex: 'pancakeswap-v3-solana', price: 59.247967094237418,
      priceChange24h: -5.056, volume24h: 5771239.20, reserveUsd: 569421.01,
      fdvUsd: 827729564.16, feePct: null, txns24h: 154834, createdAt: '2026-05-01T00:00:00Z'
    },
    {
      address: 'HpHVgYFGpr7oH5v3w8DEJP2GiyRAyWa4xe77T51LNd9E',
      name: 'HOLD / SOL', dex: 'pumpswap', price: 0.00008715970949179327,
      priceChange24h: -75.058, volume24h: 3542251.06, reserveUsd: 57200.52,
      fdvUsd: null, feePct: null, txns24h: null, createdAt: null
    },
    {
      address: '83v8iPyZihDEjDdY8RdZddyZNyUtXngz69Lgo9Kt5d6d',
      name: 'SOL / USDC', dex: 'orca', price: 59.247006251431795,
      priceChange24h: -5.061, volume24h: 1165877.80, reserveUsd: 18473.51,
      fdvUsd: null, feePct: null, txns24h: null, createdAt: null
    }
  ];

  /* ------------------------------------------------------------------ */
  /* Small helpers                                                       */
  /* ------------------------------------------------------------------ */
  function $(id) { return document.getElementById(id); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  function fmtUsd(v, digits) {
    if (v == null || !isFinite(v)) return '—';
    var d = digits == null ? 2 : digits;
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function fmtCompact(v) {
    if (v == null || !isFinite(v)) return '—';
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return fmtUsd(v, 2);
  }
  function fmtSignedUsd(v) {
    if (v == null || !isFinite(v)) return '—';
    return (v < 0 ? '−' : '+') + fmtUsd(Math.abs(v));
  }
  function fmtPct(v, digits) {
    if (v == null || !isFinite(v)) return '—';
    var d = digits == null ? 2 : digits;
    return (v > 0 ? '+' : '') + v.toFixed(d) + '%';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function showBanner(kind, text) {
    var b = $('banner');
    b.className = 'banner show ' + kind;
    b.textContent = text;
  }
  function hideBanner() {
    var b = $('banner');
    b.className = 'banner';
    b.textContent = '';
  }

  /* ------------------------------------------------------------------ */
  /* API key settings (localStorage only)                                */
  /* ------------------------------------------------------------------ */
  var KEY_STORE = 'lplens_cg_key';
  var KEY_TYPE_STORE = 'lplens_cg_key_type';

  function getKeySettings() {
    try {
      return {
        type: localStorage.getItem(KEY_TYPE_STORE) || '',
        key: localStorage.getItem(KEY_STORE) || ''
      };
    } catch (e) { return { type: '', key: '' }; }
  }
  // Pro / Analyst keys MUST use the pro host (api.coingecko.com rejects them
  // with HTTP 400); Demo keys and keyless use the public host. CoinGecko
  // onchain endpoints reject keyless requests with HTTP 401, so keyless
  // mode falls back to the embedded demo data below.
  function apiBase() {
    var s = getKeySettings();
    return (s.type === 'pro' && s.key) ? PRO_BASE : PUBLIC_BASE;
  }
  function apiHeaders() {
    var s = getKeySettings();
    if (s.type === 'demo' && s.key) return { 'x-cg-demo-api-key': s.key };
    if (s.type === 'pro' && s.key) return { 'x-cg-pro-api-key': s.key };
    return {};
  }
  function refreshKeyStatus() {
    var s = getKeySettings();
    $('key-type').value = s.type;
    $('key-input').value = s.key;
    $('key-status').textContent = s.key
      ? (s.type === 'pro' ? 'Pro / Analyst key saved in this browser only.' : 'Demo key saved in this browser only.')
      : 'Keyless mode — CoinGecko onchain endpoints need a free key, so the app shows demo data. Paste a free Demo key above for live data.';
  }

  /* ------------------------------------------------------------------ */
  /* CoinGecko client: 60s cache, call budget per action                 */
  /* ------------------------------------------------------------------ */
  var cache = {}; // url -> { at, data }
  var callsThisAction = 0;

  function beginAction() { callsThisAction = 0; }

  function cgFetch(path) {
    var url = apiBase() + path;
    var now = Date.now();
    var hit = cache[url];
    if (hit && now - hit.at < CACHE_TTL_MS) return Promise.resolve(hit.data);
    if (callsThisAction >= MAX_CALLS_PER_ACTION) {
      return Promise.reject(new Error('Call budget reached for this action.'));
    }
    callsThisAction++;
    return fetch(url, { headers: apiHeaders() }).then(function (res) {
      if (!res.ok) {
        var err = new Error('CoinGecko API error: HTTP ' + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json();
    }).then(function (json) {
      cache[url] = { at: Date.now(), data: json };
      return json;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Pool normalisation (raw CoinGecko JSON -> flat pool object)         */
  /* ------------------------------------------------------------------ */
  function normalizePool(item) {
    if (!item || !item.attributes) return null;
    var a = item.attributes;
    var dex = item.relationships && item.relationships.dex && item.relationships.dex.data
      ? item.relationships.dex.data.id : '';
    var fee = a.pool_fee_percentage;
    return {
      address: a.address || '',
      name: a.name || a.pool_name || 'Unknown pool',
      dex: dex,
      price: num(a.base_token_price_usd),
      priceChange24h: a.price_change_percentage ? num(a.price_change_percentage.h24) : 0,
      volume24h: a.volume_usd ? num(a.volume_usd.h24) : 0,
      reserveUsd: num(a.reserve_in_usd),
      fdvUsd: a.fdv_usd != null ? num(a.fdv_usd) : null,
      feePct: fee == null ? null : num(fee) / 100, // API gives a percent number, e.g. 0.3 -> 0.003
      txns24h: a.transactions && a.transactions.h24
        ? num(a.transactions.h24.buys) + num(a.transactions.h24.sells) : null,
      createdAt: a.pool_created_at || null
    };
  }
  function normalizeList(json) {
    if (!json || !Array.isArray(json.data)) return [];
    return json.data.map(normalizePool).filter(Boolean);
  }

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */
  var state = {
    listMode: 'trending', // 'trending' | 'top' | 'search' | 'demo'
    pools: [],
    current: null, // selected pool
    compare: [], // up to 3 pools
    days: 30,
    priceChangePct: 0,
    demoMode: false
  };

  /* ------------------------------------------------------------------ */
  /* Pool list                                                           */
  /* ------------------------------------------------------------------ */
  function setTab(mode) {
    state.listMode = mode;
    $('tab-trending').classList.toggle('active', mode === 'trending');
    $('tab-top').classList.toggle('active', mode === 'top');
  }

  function renderPoolList() {
    var ul = $('pool-list');
    ul.innerHTML = '';
    $('pool-empty').style.display = state.pools.length ? 'none' : 'block';
    state.pools.forEach(function (p) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pool-item' + (state.current && state.current.address === p.address ? ' selected' : '');
      btn.innerHTML =
        '<span class="pname">' + esc(p.name) + '</span>' +
        '<span class="pprice">' + esc(p.price > 0 ? fmtUsd(p.price, p.price < 0.01 ? 6 : 2) : '—') + '</span>' +
        '<span class="pdex">' + esc(p.dex || 'solana') + '</span>' +
        '<span class="pvol">' + esc(fmtCompact(p.volume24h)) + ' vol 24h</span>' +
        '<span class="pchg"></span>' +
        '<span class="pchg ' + (p.priceChange24h >= 0 ? 'pos' : 'neg') + '">' + esc(fmtPct(p.priceChange24h)) + ' / 24h</span>';
      btn.addEventListener('click', function () { selectPool(p); });
      li.appendChild(btn);
      ul.appendChild(li);
    });
    $('pool-source').textContent = state.demoMode
      ? 'Demo data — live API unreachable. Real pools captured 2026-12-10.'
      : 'Live data from CoinGecko Onchain (solana).';
  }

  function setLoading(on, text) {
    $('pool-loading').style.display = on ? 'block' : 'none';
    if (on) $('pool-loading').textContent = text || 'Loading…';
    $('pool-list').style.display = on ? 'none' : '';
  }

  function loadTrending() {
    setTab('trending');
    beginAction();
    setLoading(true, 'Loading trending Solana pools…');
    cgFetch('/networks/solana/trending_pools')
      .then(function (json) {
        state.pools = normalizeList(json).slice(0, 20);
        state.demoMode = false;
        hideBanner();
        setLoading(false);
        renderPoolList();
      })
      .catch(function (err) { useDemoData('Trending pools could not be loaded (' + err.message + '). Showing demo data instead.'); });
  }

  function loadTop() {
    setTab('top');
    beginAction();
    setLoading(true, 'Loading top Solana pools…');
    cgFetch('/networks/solana/pools')
      .then(function (json) {
        state.pools = normalizeList(json).slice(0, 20);
        state.demoMode = false;
        hideBanner();
        setLoading(false);
        renderPoolList();
      })
      .catch(function (err) { useDemoData('Top pools could not be loaded (' + err.message + '). Showing demo data instead.'); });
  }

  var searchTimer = null;
  function runSearch(query) {
    query = (query || '').trim();
    if (!query) { loadTrending(); return; }
    setTab('search');
    beginAction();
    setLoading(true, 'Searching pools for “' + query + '”…');
    cgFetch('/search/pools?query=' + encodeURIComponent(query) + '&page=1')
      .then(function (json) {
        state.pools = normalizeList(json).slice(0, 20);
        state.demoMode = false;
        hideBanner();
        setLoading(false);
        renderPoolList();
      })
      .catch(function (err) {
        // Search fallback: filter the demo pools by name locally.
        var q = query.toLowerCase();
        var hits = DEMO_DATA.filter(function (p) { return p.name.toLowerCase().indexOf(q) !== -1; });
        state.pools = hits;
        state.demoMode = true;
        setLoading(false);
        renderPoolList();
        showBanner('warn', 'Search failed (' + err.message + '). Showing matching demo pools instead.');
      });
  }

  function loadByAddress(address) {
    address = (address || '').trim();
    if (!address) return;
    beginAction();
    setLoading(true, 'Loading pool ' + address.slice(0, 12) + '…');
    cgFetch('/networks/solana/pools/' + encodeURIComponent(address))
      .then(function (json) {
        var p = normalizePool(json.data);
        if (!p) throw new Error('Pool not found.');
        state.pools = [p];
        state.demoMode = false;
        hideBanner();
        setLoading(false);
        renderPoolList();
        selectPool(p);
      })
      .catch(function (err) {
        var hit = DEMO_DATA.filter(function (p) { return p.address === address; })[0];
        setLoading(false);
        if (hit) {
          state.pools = [hit];
          state.demoMode = true;
          renderPoolList();
          selectPool(hit);
          showBanner('warn', 'Live lookup failed (' + err.message + '). Showing this pool from demo data.');
        } else {
          renderPoolList();
          showBanner('error', 'Could not load that pool address (' + err.message + '). Check the address and try again.');
        }
      });
  }

  function useDemoData(message) {
    state.pools = DEMO_DATA.slice();
    state.demoMode = true;
    setLoading(false);
    renderPoolList();
    showBanner('demo', message + ' Data below is demo data (real pools, captured 2026-12-10).');
  }

  /* ------------------------------------------------------------------ */
  /* Pool detail + OHLCV                                                 */
  /* ------------------------------------------------------------------ */
  function effectiveFeePct(pool) {
    if (pool.feePct != null && pool.feePct > 0) return { pct: pool.feePct, fromApi: true };
    return { pct: num($('fee-select').value) || 0.0025, fromApi: false };
  }

  function selectPool(pool) {
    state.current = pool;
    renderPoolList(); // refresh selected highlight
    $('detail').hidden = false;
    $('simulator').hidden = false;
    $('compare').hidden = false;
    $('pool-name').textContent = pool.name;
    $('pool-address').textContent = pool.address + (pool.dex ? ' · ' + pool.dex : '');
    $('stat-price').textContent = pool.price > 0 ? fmtUsd(pool.price, pool.price < 0.01 ? 6 : 2) : '—';
    $('stat-price-sub').textContent = 'base token price in USD';
    $('stat-volume').textContent = fmtCompact(pool.volume24h);
    $('stat-txns').textContent = pool.txns24h != null ? pool.txns24h.toLocaleString('en-US') + ' txns / 24h' : '';
    $('stat-reserve').textContent = fmtCompact(pool.reserveUsd);
    $('stat-fdv').textContent = pool.fdvUsd != null ? 'FDV ' + fmtCompact(pool.fdvUsd) : '';
    $('stat-change').textContent = fmtPct(pool.priceChange24h);
    $('stat-change').className = 'value ' + (pool.priceChange24h >= 0 ? 'pos' : 'neg');
    $('stat-dex').textContent = pool.dex ? 'DEX: ' + pool.dex : '';
    updateFeeUI();
    recompute();

    // OHLCV: 30 daily closes, just for a range note (1 call, cached).
    $('ohlcv-note').textContent = '';
    beginAction();
    cgFetch('/networks/solana/pools/' + encodeURIComponent(pool.address) + '/ohlcv/day?aggregate=1&limit=30')
      .then(function (json) {
        var list = json && json.data && json.data.attributes && json.data.attributes.ohlcv_list;
        if (!Array.isArray(list) || !list.length) return;
        var closes = list.map(function (c) { return c[4]; }).filter(isFinite);
        if (!closes.length) return;
        var lo = Math.min.apply(null, closes), hi = Math.max.apply(null, closes);
        $('ohlcv-note').textContent = 'Last ' + closes.length + ' daily closes ranged ' +
          fmtUsd(lo, lo < 0.01 ? 6 : 2) + ' – ' + fmtUsd(hi, hi < 0.01 ? 6 : 2) +
          '. (CoinGecko OHLCV, day candles.)';
      })
      .catch(function () { /* OHLCV is a nice-to-have; silence failures. */ });

    $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updateFeeUI() {
    var pool = state.current;
    if (!pool) return;
    var eff = effectiveFeePct(pool);
    var fees24h = LPMath.poolFees24h(pool.volume24h, eff.pct);
    $('stat-fee').textContent = (eff.pct * 100) + '%';
    $('stat-fee-sub').textContent = eff.fromApi ? 'from CoinGecko' : 'assumed — CoinGecko lists no fee tier for this pool';
    $('stat-fees24h').textContent = fmtCompact(fees24h);
    var sel = $('fee-select');
    sel.disabled = eff.fromApi;
    $('fee-note').textContent = eff.fromApi
      ? 'Fee tier comes from CoinGecko for this pool (' + (eff.pct * 100) + '%).'
      : 'CoinGecko often does not publish the fee tier — this is an assumption, change it to match the pool.';
  }

  /* ------------------------------------------------------------------ */
  /* Simulator + chart                                                   */
  /* ------------------------------------------------------------------ */
  function simInputs() {
    var pool = state.current;
    var eff = effectiveFeePct(pool);
    return {
      investment: Math.max(0, num($('invest-input').value)),
      days: state.days,
      priceChangePct: state.priceChangePct,
      volume24hUsd: pool ? pool.volume24h : 0,
      reserveUsd: pool ? pool.reserveUsd : 0,
      feePct: eff.pct
    };
  }

  function recompute() {
    if (!state.current) return;
    var s = LPMath.simulate(simInputs());
    $('res-fees').textContent = fmtUsd(s.feeIncome);
    $('res-fees-sub').textContent = 'over ' + s.days + ' days at current 24h volume';
    $('res-il').textContent = '−' + fmtUsd(Math.abs(s.ilUsd));
    $('res-il-sub').textContent = fmtPct(s.ilPct) + ' vs HODL at ' + fmtPct(state.priceChangePct, 0) + ' price move';
    $('res-netlp').textContent = fmtUsd(s.netLpValue);
    $('res-netlp-sub').textContent = 'LP value after ' + s.days + ' days';
    $('res-hodl').textContent = fmtUsd(s.hodlValue);
    $('res-hodl-sub').textContent = 'just holding 50/50, no fees';

    var v = $('verdict');
    if (s.netPlVsHodl > 0.5) {
      v.className = 'verdict good';
      v.textContent = 'LP beats HODL by ' + fmtUsd(s.netPlVsHodl) + ' (' + fmtPct(s.netPlVsHodlPct) + ') in this scenario — fees cover the impermanent loss.';
    } else if (s.netPlVsHodl < -0.5) {
      v.className = 'verdict bad';
      v.textContent = 'HODL beats LP by ' + fmtUsd(Math.abs(s.netPlVsHodl)) + ' (' + fmtPct(s.netPlVsHodlPct) + ') in this scenario — fees do not cover the impermanent loss.';
    } else {
      v.className = 'verdict';
      v.textContent = 'Roughly a tie — LP and HODL end within $0.50 of each other in this scenario.';
    }
    drawChart();
    renderCompare();
  }

  function drawChart() {
    var inputs = simInputs();
    var pts = LPMath.chartSeries(inputs);
    var W = 640, H = 300, padL = 58, padR = 12, padT = 14, padB = 30;
    var xs = pts.map(function (p) { return p.pct; });
    var ys = pts.map(function (p) { return p.netPlVsHodl; }).concat(pts.map(function (p) { return p.hodlPl; }));
    var yMin = Math.min.apply(null, ys.concat([0]));
    var yMax = Math.max.apply(null, ys.concat([0]));
    if (yMax - yMin < 1) { yMax += 1; yMin -= 1; }
    var yPad = (yMax - yMin) * 0.08;
    yMin -= yPad; yMax += yPad;
    function X(pct) { return padL + ((pct + 50) / 150) * (W - padL - padR); }
    function Y(v) { return padT + (1 - (v - yMin) / (yMax - yMin)) * (H - padT - padB); }
    function line(points, key) {
      return points.map(function (p, i) {
        return (i === 0 ? 'M' : 'L') + X(p.pct).toFixed(1) + ',' + Y(p[key]).toFixed(1);
      }).join(' ');
    }
    var zeroY = Y(0);
    var xTicks = [-50, -25, 0, 25, 50, 75, 100];
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="P and L versus price change chart">';
    // gridlines + y labels
    var yTicks = [yMin + (yMax - yMin) * 0.25, yMin + (yMax - yMin) * 0.5, yMin + (yMax - yMin) * 0.75];
    yTicks.forEach(function (t) {
      svg += '<line x1="' + padL + '" y1="' + Y(t).toFixed(1) + '" x2="' + (W - padR) + '" y2="' + Y(t).toFixed(1) + '" stroke="#262e42" stroke-width="1"/>';
      svg += '<text x="' + (padL - 6) + '" y="' + (Y(t) + 4).toFixed(1) + '" fill="#6b7688" font-size="11" text-anchor="end">' + fmtCompact(t) + '</text>';
    });
    // zero line
    svg += '<line x1="' + padL + '" y1="' + zeroY.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + zeroY.toFixed(1) + '" stroke="#6b7688" stroke-width="1.5"/>';
    // x labels
    xTicks.forEach(function (t) {
      svg += '<text x="' + X(t).toFixed(1) + '" y="' + (H - 8) + '" fill="#6b7688" font-size="11" text-anchor="middle">' + (t > 0 ? '+' : '') + t + '%</text>';
    });
    // lines
    svg += '<path d="' + line(pts, 'hodlPl') + '" fill="none" stroke="#9945ff" stroke-width="2.5"/>';
    svg += '<path d="' + line(pts, 'netPlVsHodl') + '" fill="none" stroke="#14f195" stroke-width="2.5"/>';
    // current scenario marker
    var cur = pts.reduce(function (best, p) {
      return Math.abs(p.pct - state.priceChangePct) < Math.abs(best.pct - state.priceChangePct) ? p : best;
    }, pts[0]);
    svg += '<circle cx="' + X(cur.pct).toFixed(1) + '" cy="' + Y(cur.netPlVsHodl).toFixed(1) + '" r="5" fill="#14f195" stroke="#0b0e14" stroke-width="2"/>';
    svg += '</svg>';
    $('chart').innerHTML = svg;
  }

  /* ------------------------------------------------------------------ */
  /* Compare                                                             */
  /* ------------------------------------------------------------------ */
  function renderCompare() {
    var chips = $('compare-chips');
    var body = $('compare-body');
    chips.innerHTML = '';
    if (!state.compare.length) {
      body.innerHTML = '<p class="muted small" style="margin:10px 0 0">No pools added yet. Open a pool and tap “+ Add to compare”.</p>';
      return;
    }
    state.compare.forEach(function (p) {
      var chip = document.createElement('span');
      chip.className = 'chip';
      chip.innerHTML = '<span>' + esc(p.name) + ' · ' + esc(p.dex || '') + '</span>';
      var x = document.createElement('button');
      x.type = 'button';
      x.textContent = '×';
      x.setAttribute('aria-label', 'Remove ' + p.name + ' from compare');
      x.addEventListener('click', function () {
        state.compare = state.compare.filter(function (c) { return c.address !== p.address; });
        renderCompare();
      });
      chip.appendChild(x);
      chips.appendChild(chip);
    });

    var inputs = simInputs();
    var rows = state.compare.map(function (p) {
      var eff = p.feePct != null && p.feePct > 0 ? p.feePct : inputs.feePct;
      var s = LPMath.simulate({
        investment: inputs.investment, priceChangePct: inputs.priceChangePct,
        days: inputs.days, volume24hUsd: p.volume24h, reserveUsd: p.reserveUsd, feePct: eff
      });
      return { pool: p, feePct: eff, sim: s };
    });
    var bestNet = Math.max.apply(null, rows.map(function (r) { return r.sim.netPlVsHodl; }));

    var html = '<table class="compare-table"><thead><tr>' +
      '<th>Pool</th><th>Fee tier</th><th>Fee income</th><th>IL</th><th>Net vs HODL</th><th>Net LP value</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      var isBest = r.sim.netPlVsHodl === bestNet && rows.length > 1;
      html += '<tr>' +
        '<td class="poolname">' + esc(r.pool.name) + '<br><span class="muted small">' + esc(r.pool.dex || '') + ' · ' + esc(fmtCompact(r.pool.reserveUsd)) + ' liq.</span>' + (isBest ? ' <span class="pos small">★ best</span>' : '') + '</td>' +
        '<td>' + (r.feePct * 100) + '%</td>' +
        '<td class="pos">' + esc(fmtUsd(r.sim.feeIncome)) + '</td>' +
        '<td class="neg">−' + esc(fmtUsd(Math.abs(r.sim.ilUsd))) + '</td>' +
        '<td class="' + (r.sim.netPlVsHodl >= 0 ? 'pos' : 'neg') + '">' + esc(fmtSignedUsd(r.sim.netPlVsHodl)) + '</td>' +
        '<td>' + esc(fmtUsd(r.sim.netLpValue)) + '</td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    html += '<p class="small muted" style="margin:10px 0 0">Same investment ($' + inputs.investment.toLocaleString('en-US') + '), same ' + inputs.days + '-day hold, same ' + fmtPct(inputs.priceChangePct, 0) + ' price move. Fee income differs because each pool has different volume and liquidity.</p>';
    body.innerHTML = html;
  }

  /* ------------------------------------------------------------------ */
  /* Wiring                                                              */
  /* ------------------------------------------------------------------ */
  function init() {
    // Tabs
    $('tab-trending').addEventListener('click', loadTrending);
    $('tab-top').addEventListener('click', loadTop);

    // Search (debounced + button)
    $('search-input').addEventListener('input', function () {
      clearTimeout(searchTimer);
      var q = this.value;
      searchTimer = setTimeout(function () { runSearch(q); }, 450);
    });
    $('search-btn').addEventListener('click', function () { runSearch($('search-input').value); });
    $('search-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { clearTimeout(searchTimer); runSearch(this.value); }
    });

    // Address paste
    $('address-btn').addEventListener('click', function () { loadByAddress($('address-input').value); });
    $('address-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') loadByAddress(this.value);
    });

    // Simulator inputs
    $('invest-input').addEventListener('input', recompute);
    $('price-slider').addEventListener('input', function () {
      state.priceChangePct = num(this.value);
      var v = $('price-val');
      v.textContent = (state.priceChangePct > 0 ? '+' : '') + state.priceChangePct + '%';
      v.className = 'slider-val ' + (state.priceChangePct >= 0 ? 'pos' : 'neg');
      recompute();
    });
    $('days-seg').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-days]');
      if (!btn) return;
      state.days = num(btn.getAttribute('data-days'));
      Array.prototype.forEach.call($('days-seg').querySelectorAll('button'), function (b) {
        b.classList.toggle('active', b === btn);
      });
      recompute();
    });
    $('fee-select').addEventListener('change', function () {
      updateFeeUI();
      recompute();
    });

    // Compare
    $('add-compare-btn').addEventListener('click', function () {
      if (!state.current) return;
      if (state.compare.some(function (c) { return c.address === state.current.address; })) return;
      if (state.compare.length >= 3) {
        showBanner('warn', 'Compare holds up to 3 pools — remove one first.');
        return;
      }
      state.compare.push(state.current);
      hideBanner();
      renderCompare();
      $('compare').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // API key settings
    $('key-save').addEventListener('click', function () {
      var type = $('key-type').value;
      var key = $('key-input').value.trim();
      try {
        if (type && key) {
          localStorage.setItem(KEY_TYPE_STORE, type);
          localStorage.setItem(KEY_STORE, key);
        } else {
          localStorage.removeItem(KEY_TYPE_STORE);
          localStorage.removeItem(KEY_STORE);
        }
      } catch (e) { /* storage unavailable (e.g. private mode) */ }
      cache = {}; // key change -> drop cached keyless responses
      refreshKeyStatus();
      showBanner('info', type && key ? 'Key saved in this browser only. Reloading pools with the key…' : 'Key cleared — back to keyless mode.');
      loadTrending();
    });
    $('key-clear').addEventListener('click', function () {
      try {
        localStorage.removeItem(KEY_TYPE_STORE);
        localStorage.removeItem(KEY_STORE);
      } catch (e) { /* ignore */ }
      cache = {};
      refreshKeyStatus();
      hideBanner();
      loadTrending();
    });

    refreshKeyStatus();
    loadTrending();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
