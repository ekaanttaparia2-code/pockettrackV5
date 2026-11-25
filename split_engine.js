/*
 * Pure, deterministic Split Groups math & settlement engine (integer paise precision).
 * Zero DOM dependencies — runnable in browser (window.SplitEngine), Node tests,
 * and mirrored 1:1 in d:\pockettrack-android Kotlin DebtSimplifier.kt.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SplitEngine = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function toPaise(rupees) {
    const n = Number(rupees);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * 100);
  }

  function fromPaise(paise) {
    return Math.round(Number(paise) || 0) / 100;
  }

  function formatINR(paise, opts) {
    const showZeroDec = opts && opts.forceDecimals;
    const absPaise = Math.abs(Math.round(Number(paise) || 0));
    const rupees = absPaise / 100;
    const formatted = (absPaise % 100 === 0 && !showZeroDec)
      ? Math.round(rupees).toLocaleString('en-IN')
      : rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (paise < 0 ? '-\u20B9' : '\u20B9') + formatted;
  }

  /**
   * Computes exact integer-paise splits across participants so sum(splits) === amountPaise.
   * Supported splitModes: 'equal' | 'exact' | 'percent'
   */
  function computeShares({ amountPaise, splitMode, participantIds, exactPaiseMap, percentMap }) {
    const total = Math.round(Number(amountPaise) || 0);
    if (total <= 0) return { error: 'Amount must be greater than ₹0' };

    const ids = Array.isArray(participantIds) ? participantIds.filter(Boolean) : [];
    if (ids.length === 0) return { error: 'Select at least one participant' };

    if (splitMode === 'equal') {
      const n = ids.length;
      const base = Math.floor(total / n);
      const rem = total - base * n;
      const pct = Math.round((10000 / n)) / 100;
      const splits = ids.map((id, i) => ({
        memberId: id,
        amountPaise: base + (i < rem ? 1 : 0),
        percent: pct
      }));
      return { splits };
    }

    if (splitMode === 'exact') {
      const map = exactPaiseMap || {};
      let sum = 0;
      const splits = [];
      for (const id of ids) {
        const val = Math.round(Number(map[id] || 0));
        if (val < 0) return { error: 'Exact amounts cannot be negative' };
        sum += val;
        splits.push({
          memberId: id,
          amountPaise: val,
          percent: Math.round((val * 10000) / total) / 100
        });
      }
      if (sum !== total) {
        const diff = total - sum;
        return {
          error: diff > 0
            ? `${formatINR(diff)} still left to assign`
            : `Assigned amounts exceed bill by ${formatINR(-diff)}`
        };
      }
      return { splits: splits.filter(s => s.amountPaise > 0) };
    }

    if (splitMode === 'percent') {
      const map = percentMap || {};
      let pctSum = 0;
      const rawItems = [];
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const pct = Number(map[id] || 0);
        if (!Number.isFinite(pct) || pct < 0) return { error: 'Percentages must be non-negative' };
        pctSum += pct;
        const exactVal = (total * pct) / 100;
        const floored = Math.floor(exactVal);
        rawItems.push({
          idx: i,
          memberId: id,
          percent: Math.round(pct * 100) / 100,
          floored,
          frac: exactVal - floored
        });
      }
      if (Math.abs(pctSum - 100) > 0.05) {
        const pctDiff = Math.round((100 - pctSum) * 100) / 100;
        return {
          error: pctDiff > 0
            ? `${pctDiff}% remaining to reach 100%`
            : `Percentages exceed 100% by ${Math.abs(pctDiff)}%`
        };
      }

      const sumFloored = rawItems.reduce((acc, item) => acc + item.floored, 0);
      let rem = total - sumFloored;

      // Largest remainder (Hamilton) distribution so total is 100% exact
      const byRemainder = [...rawItems].sort((a, b) => (b.frac - a.frac) || (a.idx - b.idx));
      for (let i = 0; i < byRemainder.length && rem > 0; i++) {
        byRemainder[i].floored += 1;
        rem--;
      }

      const splits = rawItems
        .map(item => ({
          memberId: item.memberId,
          amountPaise: item.floored,
          percent: item.percent
        }))
        .filter(s => s.amountPaise > 0);
      return splits.length ? { splits } : { error: 'Total allocated shares cannot be ₹0' };
    }

    return { error: `Unsupported split mode: ${splitMode}` };
  }

  /**
   * Computes member totals and net balances in integer paise.
   * Positive netPaise => owed money ("gets back"); negative => owes money.
   */
  function computeSpaceBalances(members, entries) {
    const memberMap = {};
    const balancesByMember = {};
    (members || []).forEach(m => {
      memberMap[m.id] = m;
      balancesByMember[m.id] = {
        memberId: m.id,
        name: m.name,
        vpa: m.vpa || '',
        uid: m.uid || null,
        isVirtual: !!m.isVirtual,
        paidPaise: 0,
        sharePaise: 0,
        settlementsPaidPaise: 0,
        settlementsReceivedPaise: 0,
        netPaise: 0
      };
    });

    let totalSpendPaise = 0;
    (entries || []).forEach(e => {
      if (!e || !(e.amountPaise > 0)) return;
      if (e.type === 'expense') {
        totalSpendPaise += e.amountPaise;
        if (balancesByMember[e.paidByMemberId]) {
          balancesByMember[e.paidByMemberId].paidPaise += e.amountPaise;
        }
        (e.splits || []).forEach(s => {
          if (balancesByMember[s.memberId]) {
            balancesByMember[s.memberId].sharePaise += Math.round(Number(s.amountPaise) || 0);
          }
        });
      } else if (e.type === 'settlement') {
        if (balancesByMember[e.fromMemberId]) {
          balancesByMember[e.fromMemberId].settlementsPaidPaise += e.amountPaise;
        }
        if (balancesByMember[e.toMemberId]) {
          balancesByMember[e.toMemberId].settlementsReceivedPaise += e.amountPaise;
        }
      }
    });

    const balancesList = Object.values(balancesByMember).map(b => {
      b.netPaise = (b.paidPaise + b.settlementsPaidPaise) - (b.sharePaise + b.settlementsReceivedPaise);
      return b;
    });

    return { totalSpendPaise, balancesByMember, balancesList };
  }

  /**
   * Greedy Debt Minimization: matches largest debtor with largest creditor.
   * Collapses circular/multi-hop group debts to minimum direct UPI transfers.
   */
  function simplifyDebts(members, balancesByMember) {
    const creditors = [];
    const debtors = [];

    Object.values(balancesByMember || {}).forEach(b => {
      if (b.netPaise > 1) {
        creditors.push({ memberId: b.memberId, name: b.name, vpa: b.vpa || '', remaining: b.netPaise });
      } else if (b.netPaise < -1) {
        debtors.push({ memberId: b.memberId, name: b.name, vpa: b.vpa || '', remaining: -b.netPaise });
      }
    });

    creditors.sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name));
    debtors.sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name));

    const transfers = [];
    let ci = 0;
    let di = 0;

    while (ci < creditors.length && di < debtors.length) {
      const c = creditors[ci];
      const d = debtors[di];
      const amt = Math.min(c.remaining, d.remaining);

      if (amt > 1) {
        transfers.push({
          fromMemberId: d.memberId,
          fromName: d.name,
          toMemberId: c.memberId,
          toName: c.name,
          toVpa: c.vpa || '',
          amountPaise: amt
        });
      }

      c.remaining -= amt;
      d.remaining -= amt;

      if (c.remaining <= 1) ci++;
      if (d.remaining <= 1) di++;
    }

    return transfers;
  }

  /**
   * Computes unsimplified pairwise debts from expenses (for Raw Breakdown comparison view).
   */
  function computeRawObligations(members, entries) {
    const byId = {};
    (members || []).forEach(m => { byId[m.id] = m; });
    const obligations = [];

    (entries || []).forEach(e => {
      if (!e || e.type !== 'expense') return;
      const payer = byId[e.paidByMemberId];
      if (!payer) return;
      (e.splits || []).forEach(s => {
        if (s.memberId === e.paidByMemberId || !(s.amountPaise > 0)) return;
        const debtor = byId[s.memberId];
        if (!debtor) return;
        obligations.push({
          entryId: e.id,
          title: e.title,
          fromMemberId: debtor.id,
          fromName: debtor.name,
          toMemberId: payer.id,
          toName: payer.name,
          toVpa: payer.vpa || '',
          amountPaise: s.amountPaise
        });
      });
    });

    return obligations;
  }

  function isValidVpa(vpa) {
    return typeof vpa === 'string' && /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]{2,}$/.test(vpa.trim());
  }

  function buildUpiPayUri({ vpa, name, amountPaise, note }) {
    const cleanVpa = String(vpa || '').trim();
    const amt = fromPaise(amountPaise);
    const amtStr = (amountPaise % 100 === 0) ? String(Math.round(amt)) : amt.toFixed(2);
    const pn = encodeURIComponent(String(name || 'PocketTrack').trim());
    const tn = encodeURIComponent(String(note || 'PocketTrack Split Settlement').trim().slice(0, 60));
    if (!cleanVpa) {
      return `upi://pay?pn=${pn}&am=${amtStr}&cu=INR&tn=${tn}`;
    }
    return `upi://pay?pa=${encodeURIComponent(cleanVpa)}&pn=${pn}&am=${amtStr}&cu=INR&tn=${tn}`;
  }

  function buildWhatsAppSummary({ spaceName, totalSpendPaise, balancesList, transfers, inviteUrl, inviteCode }) {
    const lines = [];
    lines.push(`PocketTrack Split Summary: ${spaceName}`);
    lines.push(`Total Group Spend: ${formatINR(totalSpendPaise)}`);
    lines.push('');
    lines.push('Member Balances:');
    (balancesList || []).forEach(b => {
      if (b.netPaise > 1) lines.push(`- ${b.name}: gets back ${formatINR(b.netPaise)}`);
      else if (b.netPaise < -1) lines.push(`- ${b.name}: owes ${formatINR(-b.netPaise)}`);
      else lines.push(`- ${b.name}: settled`);
    });
    lines.push('');
    if (transfers && transfers.length) {
      lines.push('Suggested Settlements:');
      transfers.forEach(t => {
        lines.push(`- ${t.fromName} -> ${t.toName}: ${formatINR(t.amountPaise)}`);
      });
    } else {
      lines.push('All group balances are settled!');
    }
    if (inviteUrl) {
      lines.push('');
      lines.push(`Join & add bills live (Code ${inviteCode}): ${inviteUrl}`);
    }
    return lines.join('\n');
  }

  return {
    toPaise,
    fromPaise,
    formatINR,
    computeShares,
    computeSpaceBalances,
    simplifyDebts,
    computeRawObligations,
    isValidVpa,
    buildUpiPayUri,
    buildWhatsAppSummary
  };
}));
