/**
 * LP Lens — LP math engine (pure functions, no DOM, no network).
 *
 * Model: 50/50 constant-product pool where the quote token is a stablecoin
 * (e.g. SOL/USDC). The base token price moves by a ratio r = newPrice/oldPrice.
 *
 *   HODL value (no fees, no IL)  = X * (1 + r) / 2
 *   LP value (no fees)           = X * sqrt(r)
 *   Impermanent loss vs HODL    = 2*sqrt(r)/(1 + r) - 1
 *   Fee income                   = (X / reserve_in_usd) * volume24h_usd * feePct * days
 *   Net LP value                 = X * sqrt(r) + feeIncome
 *
 * Works in Node (module.exports) and in the browser (window.LPMath).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.LPMath = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Price ratio r from a percentage price change. pct must be > -100. */
  function priceRatio(priceChangePct) {
    var pct = Number(priceChangePct);
    if (!isFinite(pct) || pct <= -100) return NaN;
    return 1 + pct / 100;
  }

  /**
   * Impermanent loss as a fraction of the HODL value (negative or zero).
   * r = 1 -> 0. r = 2 or 0.5 -> ~ -0.0572. r = 4 or 0.25 -> -0.20.
   */
  function impermanentLoss(r) {
    r = Number(r);
    if (!isFinite(r) || r <= 0) return NaN;
    return (2 * Math.sqrt(r)) / (1 + r) - 1;
  }

  /** Value of simply holding the two tokens 50/50, no fees, no IL. */
  function hodlValue(investment, r) {
    var x = Number(investment);
    r = Number(r);
    if (!isFinite(x) || x <= 0 || !isFinite(r) || r <= 0) return 0;
    return (x * (1 + r)) / 2;
  }

  /** LP position value before fees (IL only). */
  function lpValueNoFees(investment, r) {
    var x = Number(investment);
    r = Number(r);
    if (!isFinite(x) || x <= 0 || !isFinite(r) || r <= 0) return 0;
    return x * Math.sqrt(r);
  }

  /**
   * Estimated fee income over `days`.
   * feePct is a fraction (0.0025 = 0.25%), not a percentage number.
   * No compounding: the same daily volume is assumed every day.
   * Returns 0 when the pool has no usable liquidity or volume.
   */
  function feeIncome(investment, reserveUsd, volume24hUsd, feePct, days) {
    var x = Number(investment);
    var reserve = Number(reserveUsd);
    var vol = Number(volume24hUsd);
    var fee = Number(feePct);
    var d = Number(days);
    if (!isFinite(x) || x <= 0) return 0;
    if (!isFinite(reserve) || reserve <= 0) return 0;
    if (!isFinite(vol) || vol <= 0) return 0;
    if (!isFinite(fee) || fee <= 0) return 0;
    if (!isFinite(d) || d <= 0) return 0;
    return (x / reserve) * vol * fee * d;
  }

  /** 24h fee income for the whole pool (volume x fee%). */
  function poolFees24h(volume24hUsd, feePct) {
    var vol = Number(volume24hUsd);
    var fee = Number(feePct);
    if (!isFinite(vol) || vol <= 0 || !isFinite(fee) || fee <= 0) return 0;
    return vol * fee;
  }

  /**
   * Full simulation for one scenario.
   * opts: { investment, priceChangePct, days, volume24hUsd, reserveUsd, feePct }
   * feePct is a fraction (0.0025 = 0.25%).
   */
  function simulate(opts) {
    var x = Number(opts.investment) || 0;
    var r = priceRatio(opts.priceChangePct);
    var days = Number(opts.days) || 0;
    var fees = feeIncome(x, opts.reserveUsd, opts.volume24hUsd, opts.feePct, days);
    var hodl = hodlValue(x, r);
    var lp = lpValueNoFees(x, r);
    var netLp = lp + fees;
    var il = isFinite(r) ? impermanentLoss(r) : NaN;
    return {
      r: r,
      investment: x,
      days: days,
      hodlValue: hodl,
      lpValueNoFees: lp,
      ilFraction: il,
      ilPct: isFinite(il) ? il * 100 : NaN,
      ilUsd: lp - hodl, // dollar value lost to IL vs HODL (<= 0)
      feeIncome: fees,
      netLpValue: netLp,
      netPlVsHodl: netLp - hodl, // > 0 means LP beats HODL
      netPlVsHodlPct: hodl > 0 ? ((netLp - hodl) / hodl) * 100 : 0,
      hodlPl: hodl - x, // HODL profit vs the original investment
      netLpPl: netLp - x // LP profit vs the original investment
    };
  }

  /**
   * P&L-vs-price-change series for the chart.
   * Returns [{ pct, r, netPlVsHodl, hodlPl, netLpPl }] for pct in
   * [-50, -40, ..., 90, 100] (16 points).
   */
  function chartSeries(opts) {
    var out = [];
    for (var pct = -50; pct <= 100; pct += 10) {
      var s = simulate({
        investment: opts.investment,
        priceChangePct: pct,
        days: opts.days,
        volume24hUsd: opts.volume24hUsd,
        reserveUsd: opts.reserveUsd,
        feePct: opts.feePct
      });
      out.push({
        pct: pct,
        r: s.r,
        netPlVsHodl: s.netPlVsHodl,
        hodlPl: s.hodlPl,
        netLpPl: s.netLpPl
      });
    }
    return out;
  }

  return {
    priceRatio: priceRatio,
    impermanentLoss: impermanentLoss,
    hodlValue: hodlValue,
    lpValueNoFees: lpValueNoFees,
    feeIncome: feeIncome,
    poolFees24h: poolFees24h,
    simulate: simulate,
    chartSeries: chartSeries
  };
});
