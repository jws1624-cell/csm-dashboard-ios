'use strict';
// itsm-deadline-behavior.test.js — itsmRequest/itsmFetch GET 상한을 "실행"으로 검증 (Codex LOW: 소스 문자열 검사만으론 부족)
//   setTimeout 을 즉시 실행으로 바꿔 상한을 바로 발화시키고, 응답 없는 fetch(signal 존중)가 중단되는지 본다.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
function body(name) {
  const m = src.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  return m[0];
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const hangingFetch = (log) => (url, init) => new Promise((_, rej) => {
  log.fetches++;
  const sig = init && init.signal;
  if (!sig) return; // signal 없으면 영원히 대기(실패 기대 아님 — 아래 race 로 감지)
  sig.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
});
async function runReq({ withCallerSignal, removeAny }) {
  const log = { fetches: 0 };
  const AS = removeAny ? { } : AbortSignal;
  const fn = new Function('ctx', 'AbortSignal', `
    const ITSM_BASE = 'https://itsm';
    const setTimeout = (f) => { Promise.resolve().then(f); return 0; };
    const isSessionBreakStatus = () => false;
    const window = { CSMSession: { getToken: () => 'tok', ensureSession: async () => true, invalidate: () => {} } };
    const fetch = ctx.fetch;
    ${body('itsmRequest')}
    const opts = ctx.withCallerSignal ? { signal: new AbortController().signal } : {};
    return itsmRequest('/api/x', opts);`);
  const p = fn({ fetch: hangingFetch(log), withCallerSignal }, AS);
  const r = await Promise.race([p.then(() => 'resolved', e => e.message), new Promise(res => global.setTimeout(() => res('HANG'), 500))]);
  return { r, ...log };
}
(async () => {
  console.log('[1] itsmRequest GET 상한(실행)');
  const a = await runReq({ withCallerSignal: false, removeAny: false });
  t('호출 signal 없음 → 상한 발화 → "ITSM 응답 없음"', /ITSM 응답 없음/.test(a.r));
  const b = await runReq({ withCallerSignal: true, removeAny: false });
  t('호출 signal + AbortSignal.any → 상한 발화로 중단(무한 대기 X)', b.r !== 'HANG' && /응답 없음|abort/i.test(b.r));
  const c = await runReq({ withCallerSignal: true, removeAny: true });
  t('호출 signal + AbortSignal.any 미지원 → 수동 병합으로 중단(Codex MEDIUM)', c.r !== 'HANG' && /응답 없음|abort/i.test(c.r));

  console.log('[2] itsmFetch GET 상한(실행)');
  const log = { fetches: 0 };
  const f = new Function('ctx', `
    const ITSM_BASE = 'https://itsm';
    const setTimeout = (fn) => { Promise.resolve().then(fn); return 0; };
    const clearTimeout = () => {};
    const isSessionBreakStatus = () => false;
    const window = { CSMSession: { getToken: () => 'gck', ensureSession: async () => true, invalidate: () => {} } };
    const console = { log: () => {} };
    const fetch = ctx.fetch;
    ${body('itsmFetch')}
    return itsmFetch('/api/now/table/x');`);
  const r2 = await Promise.race([f({ fetch: hangingFetch(log) }).then(() => 'resolved', e => e.message), new Promise(res => global.setTimeout(() => res('HANG'), 500))]);
  t('itsmFetch: 응답 없는 GET → "ITSM 응답 없음"', /ITSM 응답 없음/.test(r2));

  console.log(`\n결과: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
