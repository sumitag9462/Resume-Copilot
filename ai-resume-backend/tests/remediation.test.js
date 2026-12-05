const { FEATURES } = require('../config/features');
const { validateFeatureOutput } = require('../services/OutputValidator');
const { prepareRebuild } = require('../services/rebuildInput');
const { groundClaims } = require('../services/groundClaims');

test.each(Object.keys(FEATURES))('%s rejects unrelated-only results', key => {
  expect(validateFeatureOutput(key,{ unrelated:true }).valid).toBe(false);
});
test.each([24999,25000,25001,1000000])('discloses truncation for %i characters', n => {
  const result = prepareRebuild('a'.repeat(n));
  expect(result.text.length).toBe(Math.min(n,25000));
  expect(result.isTruncated).toBe(n>25000);
});
test('blank rebuild input fails', () => expect(()=>prepareRebuild('  ')).toThrow());
test('ground quantities independently even when the source contains a year', () => {
  expect(groundClaims('In 2024 reduced time by 20 percent.', 'In 2024 saved 20% for 500 users and USD 450.'))
    .toBe('In 2024 saved 20% for [confirm quantity] and [$ metrics].');
});
test('paired cache keys track order and both documents', () => {
  const {computeCacheKey} = require('../controllers/arenaController');
  const key = (a,b) => computeCacheKey('resume_comparison',{resumeTextA:a,resumeTextB:b});
  expect(key('a','b')).toBe(key('a','b'));
  expect(new Set([key('a','b'),key('b','a'),key('a','c'),key('d','b')]).size).toBe(4);
});
test('long runs share until actual deadline, late resolution cannot evict another run', async () => {
  jest.useFakeTimers();
  try {
    const ActiveRuns = require('../services/activeRuns');
    const runs = new ActiveRuns();
    let finish, signal;
    const execute = jest.fn(s => { signal=s;return new Promise(r=>{finish=r;}); });
    const first=runs.run('user-a:key',execute);
    await jest.advanceTimersByTimeAsync(61000);
    expect(runs.run('user-a:key',execute).promise).toBe(first.promise);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(await runs.run('user-b:key',async()=>42).promise).toBe(42);
    const rejected=expect(first.promise).rejects.toMatchObject({statusCode:504});
    await jest.advanceTimersByTimeAsync(30000);await rejected;expect(signal.aborted).toBe(true);
    let release;
    const second=runs.run('user-a:key',()=>new Promise(r=>{release=r;}));
    finish('late');await Promise.resolve();
    expect(runs.run('user-a:key',execute).promise).toBe(second.promise);
    release('ok');expect(await second.promise).toBe('ok');
  }finally{jest.useRealTimers();}
});
