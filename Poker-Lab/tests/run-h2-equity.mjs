import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { exactMultiEquity, multiEquity, forEachRunout } from '../js/multi-equity.js';
import { makeRng, FULL_DECK } from '../js/cards.js';
import { scoreBest, scoreBestNaive } from '../js/evaluator.js';
const vectors = [
  { holes: [['As','Ah'],['Ks','Kh'],['Qs','Qh']], expected: [67.670,17.232,15.098], samples: 1370754 },
  { holes: [['As','Ah'],['7s','6s'],['Ad','Kc']], expected: [68.4438,24.0170,7.5392], samples: 1370754 },
  { holes: [['As','Ah'],['Ks','Kh'],['Qs','Qh'],['Js','Jh']], expected: [54.986,17.423,14.674,12.916], samples: 1086008 },
  { holes: [['As','Ah'],['Ks','Kh'],['Qs','Qh'],['Js','Jh']], board: ['Kd','7c','2h'], expected: [9.390,90.366,0.122,0.122], samples: 820 },
];
const results = [];
for (const v of vectors) {
  const samplingIterations = 20000, samplingTolerance = v.holes.length === 3 ? 1.0 : 1.2;
  const exact = exactMultiEquity(v);
  const sampled = multiEquity({ hole: v.holes[0], board: v.board, opponents: v.holes.slice(1).map(h => ({ range: [h] })), iterations: samplingIterations, rng: makeRng(20261206) });
  const failures = [];
  try { assert.equal(exact.samples, v.samples); } catch (e) { failures.push(e.message); }
  exact.equities.forEach((e, i) => {
    try { assert.ok(Math.abs(e * 100 - v.expected[i]) <= 0.05, `exact ${e * 100} / ${v.expected[i]}`); }
    catch (error) { failures.push(error.message); }
  });
  sampled.equities.forEach((e, i) => {
    try { assert.ok(Math.abs(e * 100 - v.expected[i]) <= samplingTolerance, `sample ${e * 100} / ${v.expected[i]}`); }
    catch (error) { failures.push(error.message); }
  });
  results.push({ ...v, samplingIterations, samplingTolerance, exact, sampled, failures, passed: !failures.length });
  console.log(failures.length ? 'FAIL' : 'PASS', JSON.stringify(results.at(-1)));
}
// Retain the business correction evidence and verify the split rule independently of
// the accumulator: count winner sets, then calculate both payout interpretations.
const holes = vectors[1].holes, dead = new Set(holes.flat()), winnerCounts = {};
forEachRunout(FULL_DECK.filter(c => !dead.has(c)), 5, board => {
  const scores = holes.map(h => scoreBest([...h, ...board]));
  const best = Math.max(...scores);
  const winners = scores.map((s,i) => s === best ? i : -1).filter(i => i >= 0);
  const key = winners.join(','); winnerCounts[key] = (winnerCounts[key] || 0) + 1;
});
const samples = Object.values(winnerCounts).reduce((a,b) => a+b, 0);
const correct = [0,0,0], allSplit = [0,0,0]; let tieBoards = 0;
for (const [key,count] of Object.entries(winnerCounts)) {
  const winners = key.split(',').map(Number);
  for (const i of winners) correct[i] += count / winners.length;
  if (winners.length > 1) { tieBoards += count; for (let i=0;i<3;i++) allSplit[i] += count/3; }
  else allSplit[winners[0]] += count;
}
const board = ['2s','2h','2d','2c','9h'];
assert.deepEqual(holes.map(h=>scoreBest([...h,...board])), holes.map(h=>scoreBestNaive([...h,...board])));
assert.deepEqual(exactMultiEquity({holes,board}).equities,[.5,0,.5]);
await writeFile(new URL('./evidence/h2-fix-ties.json', import.meta.url), JSON.stringify({
  holes, samples, winnerCounts, tieBoards,
  winnersOnlyEquityPercent:correct.map(n=>n/samples*100),
  allThreeShareEveryTiePercent:allSplit.map(n=>n/samples*100),
  requestedPercent:vectors[1].expected,
  twoWinnerExample:{board,equities:[.5,0,.5],fastAndNaiveAgree:true},
}, null, 2));
await writeFile(new URL('./evidence/h2-equity.json', import.meta.url), JSON.stringify(results, null, 2));
process.exitCode = results.every(r => r.passed) ? 0 : 1;
