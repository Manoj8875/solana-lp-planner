/**
 * LP Lens — math unit tests.
 * Run: node tests/math.test.js   (no framework, uses node:assert)
 */
'use strict';

const assert = require('node:assert');
const M = require('../math.js');

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (e) {
    console.error('  FAIL  ' + name + ' — ' + e.message);
    process.exitCode = 1;
  }
}
function approx(actual, expected, tol, label) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    (label || '') + ' expected ~' + expected + ' (±' + tol + '), got ' + actual
  );
}

console.log('LP Lens math tests\n');

// ---- priceRatio ----
check('priceRatio: +0% -> 1', () => assert.strictEqual(M.priceRatio(0), 1));
check('priceRatio: +100% -> 2', () => assert.strictEqual(M.priceRatio(100), 2));
check('priceRatio: -50% -> 0.5', () => assert.strictEqual(M.priceRatio(-50), 0.5));
check('priceRatio: -100% is invalid (NaN)', () => assert.ok(Number.isNaN(M.priceRatio(-100))));
check('priceRatio: below -100% is invalid (NaN)', () => assert.ok(Number.isNaN(M.priceRatio(-150))));

// ---- impermanentLoss: known values ----
check('IL: r=1 -> 0', () => assert.strictEqual(M.impermanentLoss(1), 0));
check('IL: r=2 -> ~ -5.72%', () => approx(M.impermanentLoss(2), -0.057190958, 1e-9, 'IL r=2'));
check('IL: r=0.5 -> ~ -5.72% (symmetric)', () => approx(M.impermanentLoss(0.5), -0.057190958, 1e-9, 'IL r=0.5'));
check('IL: r=4 -> -20%', () => approx(M.impermanentLoss(4), -0.2, 1e-12, 'IL r=4'));
check('IL: r=0.25 -> -20% (symmetric)', () => approx(M.impermanentLoss(0.25), -0.2, 1e-12, 'IL r=0.25'));
check('IL: r=9 -> -40%', () => approx(M.impermanentLoss(9), -0.4, 1e-12, 'IL r=9'));
check('IL: never positive', () => {
  for (const r of [0.1, 0.3, 0.8, 1.5, 3, 10, 100]) {
    assert.ok(M.impermanentLoss(r) <= 0, 'IL at r=' + r + ' should be <= 0');
  }
});
check('IL: invalid r (0 / negative) -> NaN', () => {
  assert.ok(Number.isNaN(M.impermanentLoss(0)));
  assert.ok(Number.isNaN(M.impermanentLoss(-2)));
});

// ---- HODL / LP values ----
check('HODL: X=1000, r=1 -> 1000', () => assert.strictEqual(M.hodlValue(1000, 1), 1000));
check('HODL: X=1000, r=2 -> 1500', () => assert.strictEqual(M.hodlValue(1000, 2), 1500));
check('HODL: X=1000, r=0.5 -> 750', () => assert.strictEqual(M.hodlValue(1000, 0.5), 750));
check('LP no fees: X=1000, r=1 -> 1000', () => assert.strictEqual(M.lpValueNoFees(1000, 1), 1000));
check('LP no fees: X=1000, r=4 -> 2000', () => assert.strictEqual(M.lpValueNoFees(1000, 4), 2000));
check('LP no fees: X=1000, r=0.25 -> 500', () => assert.strictEqual(M.lpValueNoFees(1000, 0.25), 500));
check('LP <= HODL always (IL)', () => {
  for (const r of [0.25, 0.5, 2, 4]) {
    assert.ok(M.lpValueNoFees(1000, r) <= M.hodlValue(1000, r) + 1e-9);
  }
});

// ---- fee income ----
check('feeIncome: share math — $1000 in $1M pool, $2M vol, 0.25%, 30d = $150', () => {
  // (1000/1,000,000) * 2,000,000 * 0.0025 * 30 = 150
  approx(M.feeIncome(1000, 1000000, 2000000, 0.0025, 30), 150, 1e-9, 'fees');
});
check('feeIncome: 7 days scales linearly', () => {
  approx(M.feeIncome(1000, 1000000, 2000000, 0.0025, 7), 35, 1e-9, 'fees 7d');
});
check('feeIncome: 1% tier = 4x the 0.25% tier', () => {
  approx(
    M.feeIncome(1000, 1000000, 2000000, 0.01, 30),
    4 * M.feeIncome(1000, 1000000, 2000000, 0.0025, 30),
    1e-9,
    'tier ratio'
  );
});
check('feeIncome: zero volume -> 0', () => assert.strictEqual(M.feeIncome(1000, 1000000, 0, 0.0025, 30), 0));
check('feeIncome: zero reserve -> 0 (no division by zero)', () => assert.strictEqual(M.feeIncome(1000, 0, 2000000, 0.0025, 30), 0));
check('feeIncome: zero investment -> 0', () => assert.strictEqual(M.feeIncome(0, 1000000, 2000000, 0.0025, 30), 0));
check('feeIncome: zero days -> 0', () => assert.strictEqual(M.feeIncome(1000, 1000000, 2000000, 0.0025, 0), 0));
check('poolFees24h: $5,771,239 vol x 0.25% = ~$14,428', () => {
  approx(M.poolFees24h(5771239.2, 0.0025), 14428.1, 0.5, 'pool fees 24h');
});

// ---- simulate (combined) ----
check('simulate: flat price, no IL, fees only — net beats HODL by fees', () => {
  const s = M.simulate({ investment: 1000, priceChangePct: 0, days: 30, volume24hUsd: 2000000, reserveUsd: 1000000, feePct: 0.0025 });
  assert.strictEqual(s.ilPct, 0);
  approx(s.feeIncome, 150, 1e-9, 'fees');
  approx(s.netPlVsHodl, 150, 1e-9, 'net vs HODL');
  approx(s.netLpValue, 1150, 1e-9, 'net LP value');
});
check('simulate: price doubles, fees offset part of IL', () => {
  const s = M.simulate({ investment: 1000, priceChangePct: 100, days: 30, volume24hUsd: 2000000, reserveUsd: 1000000, feePct: 0.0025 });
  approx(s.ilPct, -5.7190958, 1e-6, 'IL%');
  approx(s.ilUsd, -85.786, 0.01, 'IL $'); // 1414.21 - 1500
  approx(s.netLpValue, 1414.21356 + 150, 1e-4, 'net LP');
  approx(s.netPlVsHodl, 64.21356, 1e-4, 'net vs HODL'); // fees beat IL here
});
check('simulate: price crashes -50%, IL -5.72% of HODL', () => {
  const s = M.simulate({ investment: 1000, priceChangePct: -50, days: 30, volume24hUsd: 0, reserveUsd: 1000000, feePct: 0.0025 });
  approx(s.ilPct, -5.7190958, 1e-6, 'IL%');
  approx(s.hodlValue, 750, 1e-9, 'HODL');
  approx(s.lpValueNoFees, 707.10678, 1e-4, 'LP');
  assert.strictEqual(s.feeIncome, 0);
});
check('simulate: zero investment -> all zero', () => {
  const s = M.simulate({ investment: 0, priceChangePct: 50, days: 30, volume24hUsd: 2000000, reserveUsd: 1000000, feePct: 0.0025 });
  assert.strictEqual(s.hodlValue, 0);
  assert.strictEqual(s.lpValueNoFees, 0);
  assert.strictEqual(s.feeIncome, 0);
  assert.strictEqual(s.netLpValue, 0);
});

// ---- chartSeries ----
check('chartSeries: 16 points, -50%..+100%, middle point is flat price', () => {
  const pts = M.chartSeries({ investment: 1000, days: 30, volume24hUsd: 2000000, reserveUsd: 1000000, feePct: 0.0025 });
  assert.strictEqual(pts.length, 16);
  assert.strictEqual(pts[0].pct, -50);
  assert.strictEqual(pts[15].pct, 100);
  const flat = pts.find((p) => p.pct === 0);
  assert.ok(flat, '0% point exists');
  approx(flat.netPlVsHodl, 150, 1e-9, 'flat net vs HODL = fees');
  assert.strictEqual(flat.hodlPl, 0);
});
check('chartSeries: HODL P&L rises monotonically with price', () => {
  const pts = M.chartSeries({ investment: 1000, days: 30, volume24hUsd: 0, reserveUsd: 1000000, feePct: 0.0025 });
  for (let i = 1; i < pts.length; i++) {
    assert.ok(pts[i].hodlPl >= pts[i - 1].hodlPl, 'HODL P&L should rise with price');
  }
});

console.log('\n' + passed + ' tests passed' + (process.exitCode ? ' (with failures)' : '') + '.');
