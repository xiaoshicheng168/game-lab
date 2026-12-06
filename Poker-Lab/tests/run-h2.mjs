import assert from 'node:assert/strict';
import { PerformanceObserver } from 'node:perf_hooks';
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createHand, applyAction, legalFor, actionOrder, assertNoSidePot, showdown, validatePlayAction } from '../js/multi-engine.js';
import { createSession } from '../js/multi-session.js';
import { preflopAction, multiPostflopAction, OPEN_RANGES } from '../js/multi-ai.js';
import { createMultiEquityCache, multiEquity, forEachRunout } from '../js/multi-equity.js';
import { postflopAction } from '../js/ai.js';
import { makeRng } from '../js/cards.js';
import { reviewHand } from '../js/play-review.js';
import { historyHTML, exportPayload } from '../js/play-history.js';
const checks = [];
async function test(label, fn) {
  try { const detail = await fn(); checks.push({ label, passed: true, detail }); console.log('PASS', label, detail || ''); }
  catch (error) { checks.push({ label, passed: false, error: error.message }); console.error('FAIL', label, error.message); }
}
await test('H1 测试文件与 Git 基线逐字相同', async () => {
  const file = await readFile(new URL('./run-h1.mjs', import.meta.url));
  const baseline = execFileSync('git', ['show', 'HEAD:Poker-Lab/tests/run-h1.mjs']);
  assert.deepEqual(file, baseline); return createHash('sha256').update(file).digest('hex');
});
await test('盲注、四街顺序、固定物理座位和按钮四次轮转', () => {
  for (let button = 0; button < 4; button++) {
    let h = createHand({ button });
    assert.equal(h.pot, 1.5); assert.equal(h.stacks[h.sbSeat], 99.5); assert.equal(h.stacks[h.bbSeat], 99);
    for (const street of ['preflop','flop','turn','river']) {
      assert.equal(h.street, street);
      const expected = street === 'preflop' ? ['UTG','BTN','SB','BB'] : ['SB','BB','UTG','BTN'];
      assert.deepEqual(actionOrder(h).map(s => h.positions[s]), expected);
      for (const position of expected) { assert.equal(h.positions[h.toAct], position); h = applyAction(h, h.toAct, { action: legalFor(h, h.toAct).check ? 'check' : 'call' }); }
    }
    assert.ok(h.finished); assert.equal(Object.values(h.stacks).reduce((a,b) => a+b), 400);
  }
});
await test('全下后只有跟注/弃牌；摊牌才检查活跃玩家累计投入', () => {
  let h = createHand(); h = applyAction(h, h.toAct, { action: 'raise', amount: 100 });
  for (let i = 0; i < 3; i++) {
    const l = legalFor(h, h.toAct); assert.ok(l.call && l.fold); assert.ok(!l.raise && !l.bet && !l.check);
    h = applyAction(h, h.toAct, { action: 'call' });
  }
  assert.ok(h.finished); assert.equal(h.board.length, 5); assert.equal(h.result.pot, 400);
  const bad = createHand(); bad.board = ['2s','3h','4d','5c','7s']; bad.invested = {hero:10,ai1:10,ai2:9,ai3:10};
  assert.throws(() => showdown(bad), /需要边池/);
  bad.folded.ai2 = true; assert.doesNotThrow(() => assertNoSidePot(bad));
  let dead = createHand();
  dead = applyAction(dead, dead.toAct, {action:'raise',amount:3});
  dead = applyAction(dead, dead.toAct, {action:'fold'});
  dead = applyAction(dead, dead.toAct, {action:'fold'});
  dead = applyAction(dead, dead.toAct, {action:'call'});
  while(!dead.finished) dead = applyAction(dead, dead.toAct, {action:'check'});
  assert.equal(dead.result.pot,6.5); assert.equal(Object.values(dead.stacks).reduce((a,b)=>a+b),400);
});
await test('BB 特殊规则及各位置开池/防守/3bet', () => {
  const legal = {raise:true,call:true,minRaiseTo:2,maxRaiseTo:100};
  const choose = (position,hole,raiseCount=0,currentBet=1) => preflopAction({position,hole,raiseCount,currentBet,legal});
  assert.equal(choose('BB',['As','Ah']).amount,4); assert.equal(choose('BB',['7s','2h']).action,'check');
  assert.equal(choose('UTG',['As','Ah']).amount,2.5); assert.equal(choose('SB',['As','Ah']).amount,3); assert.equal(choose('BTN',['As','Ah']).amount,2.5);
  assert.equal(choose('UTG',['7s','2h']).action,'fold');
  for(const position of ['UTG','BTN','SB','BB']) {
    assert.equal(choose(position,['As','Ah'],1,2.5).amount,7.5);
    assert.equal(choose(position,['9s','9h'],2,7.5).action,'call');
    assert.equal(choose(position,['8s','8h'],2,7.5).action,'fold');
  }
});
await test('多路复用所有单挑阈值且理由用 e_all', () => {
  for(const street of ['flop','turn','river']) for(const e of [.2,.35,.45,.55,.75,.85,.99]) for(const toCall of [0,5,80]) for(const random of [.05,.2,.5,.9]) {
    const args = {street,pot:20,toCall,currentBet:toCall,streetInvested:0,stackLeft:100,canBet:true,canRaise:true};
    const multi = multiPostflopAction({...args,eAll:e ** 3,opponentCount:3,rng:()=>random});
    const hu = postflopAction({...args,equity:(e ** 3) ** (1/3),rng:()=>random});
    assert.equal(multi.action, hu.action); assert.equal(multi.amount, hu.amount);
    assert.ok(multi.reason.includes(`4 家胜率约 ${Math.round(e ** 3 * 100)}%`));
  }
});
await test('复盘价格与领先阈值边界、全下跟注、worst', () => {
  const action = (eAll,action='call') => ({seat:'hero',street:'flop',action,eAll,allIn:true,legalBefore:{toCall:10,pot:30}});
  assert.equal(reviewHand([action(.25)]).flags.length,0);
  assert.equal(reviewHand([action(.249)]).flags[0].type,'price');
  assert.equal(reviewHand([action(.4,'fold')]).flags[0].type,'fold-lead');
  assert.equal(reviewHand([action(.399,'fold')]).flags.length,0);
  assert.equal(reviewHand([action(.1,'check'),action(.1,'bet')]).flags.length,0);
  assert.equal(reviewHand([action(.2),action(.6,'fold')]).worst.type,'fold-lead');
});
await test('缓存区分对手集合；各街 3000 抽样；平分按 1/N', () => {
  const get = createMultiEquityCache(), args = {seed:'test',handNo:1,hole:['As','Ah'],board:['2c','3c','4c'],opponents:[{seat:'ai1',range:OPEN_RANGES.BTN},{seat:'ai2',range:OPEN_RANGES.SB}]};
  assert.strictEqual(get(args),get(args)); assert.notStrictEqual(get(args),get({...args,opponents:args.opponents.slice(0,1)}));
  const split = multiEquity({hole:['2h','3h'],board:['As','Ks','Qs','Js','Ts'],opponents:[{range:[['4h','5h']]},{range:[['6h','7h']]}]});
  assert.equal(split.samples,3000); assert.ok(Math.abs(split.equity-1/3)<1e-10);
  const twoWinners = multiEquity({hole:['As','Ah'],board:['2s','2h','2d','2c','9h'],opponents:[{range:[['7s','6s']]},{range:[['Ad','Kc']]}]});
  assert.deepEqual(twoWinners.equities,[.5,0,.5]);
});
await test('枚举牌面数等于组合数，且每个组合唯一', () => {
  const choose = (n, k) => { let c = 1; for (let i = 1; i <= k; i++) c = c * (n - i + 1) / i; return Math.round(c); };
  for (const [n, k] of [[6,3],[8,5],[5,0],[5,5],[4,5],[10,2]]) {
    const seen = new Set(); let count = 0;
    forEachRunout(Array.from({length:n}, (_, i) => i), k, picked => {
      assert.equal(picked.length, k); assert.equal(new Set(picked).size, k);
      seen.add(JSON.stringify(picked)); count++;
    });
    assert.equal(count, choose(n,k)); assert.equal(seen.size, count);
  }
});
await test('缓存不序列化范围；命中、冷缓存和清空后行动重放一致', () => {
  const get = createMultiEquityCache();
  const run = equityCache => {
    const s = createSession({seed:'h2-cache-replay', equityCache});
    while (!s.hand.finished) s.needsAi() ? s.aiTurn() : s.heroAct({action:s.legal().check?'check':'call'});
    return s.hand.actions.map(({elapsedMs,...a}) => a);
  };
  const cold = run(get); assert.deepEqual(run(get), cold);
  assert.deepEqual(run(createMultiEquityCache()), cold);
  const range = [['Ks','Kh']];
  range.toJSON = () => { throw new Error('范围不应被序列化'); };
  const args = {seed:'light-key', handNo:1, hole:['As','Ah'], board:['2c','3c','4c','5d','9h'], opponents:[{seat:'ai1',position:'BTN',range}]};
  const first = get(args); assert.strictEqual(get(args), first);
  for (let handNo = 2; handNo < 132; handNo++) get({...args, handNo});
  assert.notStrictEqual(get(args), first); assert.deepEqual(get(args), first);
  assert.deepEqual(get({...args,hole:[...args.hole].reverse()}), first);
  assert.notStrictEqual(get({...args,opponents:[{...args.opponents[0],position:'SB'}]}), first);
  assert.deepEqual(run(get), cold);
});
await test('旧记录显示/导出原样保留、空状态、HTML 转义', () => {
  const old = {kind:'play-hand',button:'hero',hole:{hero:['As','Ah'],ai:['Ks','Kh']},board:[],result:{heroDelta:1},actions:[{seat:'ai',action:'fold',street:'preflop',reason:'<script>oops</script>'}]};
  const html = historyHTML([old]); assert.ok(html.includes('旧记录')); assert.ok(html.includes('SB')); assert.ok(!html.includes('<script>'));
  assert.ok(historyHTML([]).includes('还没有可读取的对局')); assert.deepEqual(exportPayload([old]).hands,[old]);
  assert.equal((historyHTML(Array.from({length:55},()=>old)).match(/<details/g)||[]).length,50);
});
await test('正式 createSession 同 seed 重放一致', () => {
  const run = () => { const s=createSession({seed:'h2-replay'}); while(!s.hand.finished) s.needsAi()?s.aiTurn():s.heroAct({action:s.legal().check?'check':'call'}); return s.hand.actions.map(({elapsedMs,...a})=>a); };
  assert.deepEqual(run(),run());
});
await test('FIX2 翻前零调用；hero 仅翻后 call/fold 取行动前真实胜率', () => {
  let calls = 0;
  const s = createSession({ equityCache: () => { calls++; return {equity:.123,samples:3000,method:'test'}; } });
  assert.equal(s.heroEquityOnDemand(), null);
  while (s.hand.street === 'preflop' && !s.hand.finished) {
    const seat = s.hand.toAct;
    if (seat === 'hero') assert.ok(s.heroAct({action:s.legal().check?'check':'call'}).ok);
    else s.aiTurn();
    assert.equal(s.hand.actions.at(-1).eAll, null);
  }
  assert.equal(calls, 0);
  assert.ok(historyHTML([{actions:s.hand.actions}]).includes('翻前按范围表'));
  const seen = new Set();
  for (let n = 0; n < 80; n++) {
    const session = createSession({seed:`fix2-${n}`, equityCache: args => {
      calls++; assert.ok(args.board.length >= 3);
      assert.deepEqual(args.board, session.hand.board);
      return {equity:.123,samples:3000,method:'test'};
    }});
    while (!session.hand.finished) {
      const before = calls, street = session.hand.street;
      if (session.needsAi()) {
        session.aiTurn(); assert.equal(calls-before, street === 'preflop' ? 0 : 1);
      } else {
        const l = session.legal(), options = ['check','bet','raise','call','fold'].filter(a=>l[a]);
        const action = street === 'preflop' ? (l.check?'check':'call') : options[n % options.length];
        assert.ok(session.heroAct({action,amount:l.maxRaiseTo}).ok);
        const expected = street !== 'preflop' && ['call','fold'].includes(action);
        assert.equal(calls-before, expected ? 1 : 0);
        const record = session.hand.actions.at(-1);
        assert.equal(record.eAll, expected ? .123 : null);
        if (street !== 'preflop') { seen.add(action); if(record.allIn && action==='call') seen.add('all-in-call'); }
      }
    }
  }
  // Deterministic all-in call fixture: three opponents act before BTN hero.
  let allIn = createHand();
  while (allIn.street === 'preflop') allIn = applyAction(allIn, allIn.toAct, {action:legalFor(allIn,allIn.toAct).check?'check':'call'});
  allIn = applyAction(allIn, allIn.toAct, {action:'bet',amount:99});
  while (allIn.toAct !== 'hero') allIn = applyAction(allIn, allIn.toAct, {action:'fold'});
  Object.assign(s.hand, allIn);
  const before = calls;
  assert.ok(s.heroAct({action:'call'}).ok);
  assert.equal(calls-before,1);
  assert.equal(s.hand.actions.at(-1).eAll,.123);
  assert.equal(s.hand.actions.at(-1).allIn,true);
  seen.add('all-in-call');
  for (const action of ['check','bet','raise','call','fold','all-in-call']) assert.ok(seen.has(action), action);
});
await test('1000 手正式 createSession 模拟：合法、终止、400 BB、单步 ≤300ms', async () => {
  const seed='h2-simulation', times=[], heroTimes=[], slowDecisions=[], rng=makeRng(20261206), s=createSession({seed});
  const startedAt=new Date().toISOString();
  const gcEvents = [];
  const observer = new PerformanceObserver(list => {
    for (const e of list.getEntries()) gcEvents.push({start:e.startTime,end:e.startTime+e.duration,duration:e.duration,kind:e.detail.kind});
  });
  observer.observe({entryTypes:['gc']});
  const captureSlow = (before, start, elapsedMs, heapUsedBefore) => {
    if(elapsedMs>300) slowDecisions.push({seed,handNo:before.handNo,street:before.street,seat:before.toAct,
      actionIndex:before.actions.length,elapsedMs,start,end:start+elapsedMs,heapUsedBefore,heapUsed:process.memoryUsage().heapUsed});
  };
  let steps=0, maxHandSteps=0;
  for(let n=0;n<1000;n++) {
    const positions = ['BTN','UTG','BB','SB']; assert.equal(s.position,positions[n%4]);
    let count=0;
    while(!s.hand.finished) {
      assert.ok(++count<150,'死循环');
      if(s.needsAi()) { const before=structuredClone(s.hand), heap=process.memoryUsage().heapUsed, start=performance.now(), out=s.aiTurn(); assert.equal(validatePlayAction(before,before.toAct,out.decision).valid,true); assert.equal(out.fallback,null); times.push(out.elapsedMs);
        captureSlow(before,start,out.elapsedMs,heap);
      }
      else { const l=s.legal(); const roll=rng(); const action=roll<.08?'fold':roll<.24&&(l.raise||l.bet)?(l.raise?'raise':'bet'):l.check?'check':'call';
        const decision={action,amount:roll<.10?l.maxRaiseTo:Math.min(l.maxRaiseTo,Math.max(l.minRaiseTo,Math.ceil((s.hand.currentBet*3||s.hand.pot/2)*2)/2))};
        const before=s.hand, heap=process.memoryUsage().heapUsed, start=performance.now(); assert.equal(s.heroAct(decision).ok,true); const elapsedMs=performance.now()-start; heroTimes.push(elapsedMs); captureSlow(before,start,elapsedMs,heap);
      }
      const h=s.hand; assert.equal(Object.values(h.stacks).reduce((a,b)=>a+b,0)+(h.finished?0:h.pot),400);
      assert.ok(Object.values(h.stacks).every(v=>v>=0&&Number.isInteger(v*2)));
    }
    const record=s.finishRecord(); assert.equal(record.kind,'play-hand'); assert.ok(record.review); assert.equal(s.finishRecord(),null);
    steps+=count; maxHandSteps=Math.max(maxHandSteps,count);
    if(n%100===99) console.log('SIM',n+1,'hands');
    if(n<999)s.nextHand();
    await new Promise(resolve=>setImmediate(resolve));
  }
  await new Promise(resolve=>setImmediate(resolve));
  observer.disconnect();
  for (const slow of slowDecisions) {
    slow.gcEvents = gcEvents.filter(e=>e.start < slow.end && e.end > slow.start);
    slow.accompaniedByGC = slow.gcEvents.length > 0;
  }
  const dist = a => { a.sort((x,y)=>x-y);return {count:a.length,p50:a[Math.floor(a.length*.5)],p95:a[Math.floor(a.length*.95)],p99:a[Math.floor(a.length*.99)],max:a.at(-1),over300ms:a.filter(v=>v>300).length}; };
  const distribution={startedAt,finishedAt:new Date().toISOString(),node:process.version,seed,heroRngSeed:20261206,hands:1000,steps,maxHandSteps,ai:dist(times),hero:dist(heroTimes),slowDecisions};
  await writeFile(new URL('./evidence/h2-simulation.json',import.meta.url),JSON.stringify(distribution,null,2));
  assert.ok(distribution.ai.max<=300 && distribution.hero.max<=300,JSON.stringify(distribution)); return distribution;
});
await writeFile(new URL('./evidence/h2-results.json',import.meta.url),JSON.stringify({checks,totals:{passed:checks.filter(c=>c.passed).length,checks:checks.length}},null,2));

process.exitCode = checks.every(c => c.passed) ? 0 : 1;
