'use strict';

const assert = require('assert');
const SplitEngine = require('../split_engine.js');
const PocketQR = require('../qr_encoder.js');

function testEqualSplitExactPaise() {
  const res = SplitEngine.computeShares({
    amountPaise: 10000, // ₹100.00
    splitMode: 'equal',
    participantIds: ['m1', 'm2', 'm3']
  });
  assert.strictEqual(res.error, undefined);
  assert.deepStrictEqual(
    res.splits.map(s => s.amountPaise),
    [3334, 3333, 3333],
    'Equal split must distribute odd paise deterministically without drift'
  );
  const sum = res.splits.reduce((a, b) => a + b.amountPaise, 0);
  assert.strictEqual(sum, 10000);
}

function testExactSplitValidationAndSum() {
  const bad = SplitEngine.computeShares({
    amountPaise: 50000,
    splitMode: 'exact',
    participantIds: ['m1', 'm2'],
    exactPaiseMap: { m1: 30000, m2: 15000 }
  });
  assert.ok(bad.error && bad.error.includes('still left to assign'));

  const ok = SplitEngine.computeShares({
    amountPaise: 50000,
    splitMode: 'exact',
    participantIds: ['m1', 'm2', 'm3'],
    exactPaiseMap: { m1: 35000, m2: 15000, m3: 0 }
  });
  assert.strictEqual(ok.error, undefined);
  assert.strictEqual(ok.splits.length, 2);
  assert.strictEqual(ok.splits.reduce((a, b) => a + b.amountPaise, 0), 50000);
}

function testPercentSplitHamiltonRemainder() {
  const bad = SplitEngine.computeShares({
    amountPaise: 10000,
    splitMode: 'percent',
    participantIds: ['m1', 'm2'],
    percentMap: { m1: 60, m2: 30 }
  });
  assert.ok(bad.error);

  const ok = SplitEngine.computeShares({
    amountPaise: 10000,
    splitMode: 'percent',
    participantIds: ['m1', 'm2', 'm3'],
    percentMap: { m1: 33.33, m2: 33.33, m3: 33.34 }
  });
  assert.strictEqual(ok.error, undefined);
  const total = ok.splits.reduce((a, b) => a + b.amountPaise, 0);
  assert.strictEqual(total, 10000, 'Percentage shares must sum strictly to total paise');
}

function testGreedyDebtMinimizationAndPartialSettlement() {
  const members = [
    { id: 'm1', name: 'Ekaant', vpa: 'ekaant@okhdfcbank' },
    { id: 'm2', name: 'Aman', vpa: 'aman@paytm' },
    { id: 'm3', name: 'Priya', vpa: 'priya@ybl' },
    { id: 'm4', name: 'Rohan', vpa: 'rohan@icici' }
  ];

  // Goa Trip scenario:
  // m1 paid ₹9600 split 4 ways (₹2400 each)
  // m4 paid ₹4800 split 4 ways (₹1200 each)
  // m1 paid ₹4000 split 4 ways (₹1000 each)
  // Totals: total ₹18400 (₹4600 each share).
  // Nets: m1 = +9000, m4 = +200, m2 = -4600, m3 = -4600
  const entries = [
    {
      id: 'e1',
      type: 'expense',
      title: 'Villa Rent',
      amountPaise: 960000,
      paidByMemberId: 'm1',
      splits: [
        { memberId: 'm1', amountPaise: 240000 },
        { memberId: 'm2', amountPaise: 240000 },
        { memberId: 'm3', amountPaise: 240000 },
        { memberId: 'm4', amountPaise: 240000 }
      ]
    },
    {
      id: 'e2',
      type: 'expense',
      title: 'Thar Rental',
      amountPaise: 480000,
      paidByMemberId: 'm4',
      splits: [
        { memberId: 'm1', amountPaise: 120000 },
        { memberId: 'm2', amountPaise: 120000 },
        { memberId: 'm3', amountPaise: 120000 },
        { memberId: 'm4', amountPaise: 120000 }
      ]
    },
    {
      id: 'e3',
      type: 'expense',
      title: 'Seafood Dinner',
      amountPaise: 400000,
      paidByMemberId: 'm1',
      splits: [
        { memberId: 'm1', amountPaise: 100000 },
        { memberId: 'm2', amountPaise: 100000 },
        { memberId: 'm3', amountPaise: 100000 },
        { memberId: 'm4', amountPaise: 100000 }
      ]
    }
  ];

  const balState = SplitEngine.computeSpaceBalances(members, entries);
  assert.strictEqual(balState.totalSpendPaise, 1840000);
  assert.strictEqual(balState.balancesByMember.m1.netPaise, 900000);
  assert.strictEqual(balState.balancesByMember.m4.netPaise, 20000);
  assert.strictEqual(balState.balancesByMember.m2.netPaise, -460000);
  assert.strictEqual(balState.balancesByMember.m3.netPaise, -460000);

  const transfers = SplitEngine.simplifyDebts(members, balState.balancesByMember);
  assert.strictEqual(transfers.length, 3, '9 raw obligations must simplify into 3 transfers');
  const sumTransfers = transfers.reduce((a, t) => a + t.amountPaise, 0);
  assert.strictEqual(sumTransfers, 920000);

  // Record a partial settlement: Aman (m2) pays ₹2000 to Ekaant (m1)
  entries.push({
    id: 's1',
    type: 'settlement',
    fromMemberId: 'm2',
    toMemberId: 'm1',
    amountPaise: 200000,
    method: 'upi'
  });

  const afterPartial = SplitEngine.computeSpaceBalances(members, entries);
  assert.strictEqual(afterPartial.balancesByMember.m2.netPaise, -260000);
  assert.strictEqual(afterPartial.balancesByMember.m1.netPaise, 700000);
}

function testCircularZeroNetSimplification() {
  const members = [
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B' },
    { id: 'c', name: 'C' }
  ];
  const entries = [
    { id: '1', type: 'expense', title: '1', amountPaise: 10000, paidByMemberId: 'a', splits: [{ memberId: 'b', amountPaise: 10000 }] },
    { id: '2', type: 'expense', title: '2', amountPaise: 10000, paidByMemberId: 'b', splits: [{ memberId: 'c', amountPaise: 10000 }] },
    { id: '3', type: 'expense', title: '3', amountPaise: 10000, paidByMemberId: 'c', splits: [{ memberId: 'a', amountPaise: 10000 }] }
  ];
  const bal = SplitEngine.computeSpaceBalances(members, entries);
  const transfers = SplitEngine.simplifyDebts(members, bal.balancesByMember);
  assert.strictEqual(transfers.length, 0, 'Circular A->B->C->A debt must collapse to 0 transfers');
}

function testUpiUriAndOfflineQrMatrix() {
  const uri = SplitEngine.buildUpiPayUri({
    vpa: 'ekaant@okhdfcbank',
    name: 'Ekaant Taparia',
    amountPaise: 175050,
    note: 'Goa Trip Split'
  });
  assert.ok(uri.startsWith('upi://pay?pa=ekaant%40okhdfcbank'));
  assert.ok(uri.includes('&am=1750.50&cu=INR'));

  const qr = PocketQR.encodeMatrix(uri);
  assert.ok(qr.size >= 21 && qr.modules.length === qr.size);
  // Check top-left 7x7 finder outer border dark & 5x5 inner ring light
  assert.strictEqual(qr.modules[0][0], 1);
  assert.strictEqual(qr.modules[1][1], 0);
  assert.strictEqual(qr.modules[3][3], 1);
}

testEqualSplitExactPaise();
testExactSplitValidationAndSum();
testPercentSplitHamiltonRemainder();
testGreedyDebtMinimizationAndPartialSettlement();
testCircularZeroNetSimplification();
testUpiUriAndOfflineQrMatrix();

console.log('ALL SPLIT ENGINE & OFFLINE QR TESTS PASSED!');
