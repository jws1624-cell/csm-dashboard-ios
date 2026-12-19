'use strict';
// one360-5xx-retry.test.js — 세션 재확보 후 504 도 1회 재발사(크롬 v1.45.1 이식, 2026-12-08).
// 장애: 401 → SSO → 재시도가 콜드 서버에서 504 Gateway Timeout → 재발사 없이 "ONE360 504" 표시.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
// popup.html 은 one360-request-profiles.js 를 sidepanel.js 보다 먼저 로드한다(one360Fetch 기본 version = appVersion). 실환경과 동일하게 로드.
globalThis.One360RequestProfiles = require('../one360-request-profiles');
function body(name) {
  const m = src.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  return m[0];
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

async function run(statuses) {
  const log = { fetches: 0, ensures: 0, invalidates: 0 };
  const fn = new Function('ctx', `
    const ONE360_HOST = 'one360.for.sap';
    const console = { log: () => {} };
    const window = { CSMSession: {
      ensureSession: async () => { ctx.log.ensures++; return true; },
      invalidate: () => { ctx.log.invalidates++; } } };
    const one360FetchOnce = async () => {
      const s = ctx.statuses[Math.min(ctx.log.fetches++, ctx.statuses.length - 1)];
      return { ok: s === 200, status: s, type: 'basic',
        headers: { get: () => 'application/json' },
        text: async () => 'Gateway Timeout', json: async () => ({ rows: [{ a: 1 }] }) };
    };
    ${body('one360Fetch')}
    return one360Fetch('db', {});`);
  try { const rows = await fn({ statuses, log }); return { ok: true, rows, ...log }; }
  catch (e) { return { ok: false, err: e.message, ...log }; }
}

(async () => {
  console.log('[1] one360Fetch 5xx 재발사');
  const a = await run([401, 504, 200]);
  t('401 → 세션 재확보 → 504 → 재발사 → 200 (이번 장애)', a.ok && a.fetches === 3);
  const b = await run([504, 200]);
  t('504 → 재발사 → 200', b.ok && b.fetches === 2);
  const c = await run([500, 500, 500]);
  t('5xx 연속 → 재발사 1회 후 throw(무한루프 없음)', !c.ok && c.fetches === 2 && /ONE360 500/.test(c.err));
  const f = await run([504, 401, 200]);
  t('(Codex) 504 → 재발사 401 → 세션 재확보 → 200', f.ok && f.fetches === 3 && f.ensures === 2);
  const g = await run([401, 504, 504]);
  t('401 → 재확보 → 504 → 재발사 504 → throw(총 3회)', !g.ok && g.fetches === 3);
  const h = await run([504, 401, 504, 200]);
  t('504→401→504 → 5xx 예산 이미 사용 → throw(무한루프 없음)', !h.ok && h.fetches === 3);
  const d = await run([200]);
  t('200 바로 성공(추가 호출 없음)', d.ok && d.fetches === 1);
  const e = await run([404]);
  t('404 등 그 외 → 재발사 없이 throw', !e.ok && e.fetches === 1);
  console.log('[2] 상한(크롬 v1.46.1 이식)');
  const once = body('one360FetchOnce');
  t('one360FetchOnce: 90초 AbortController + 응답 없음 오류', /ONE360_ATTEMPT_MS = 90 \* 1000/.test(once) && /AbortError/.test(once) && /응답 없음/.test(once));
  t('one360Fetch: 30초 넘게 걸린 5xx 는 재발사 안 함', /took <= ONE360_SLOW_5XX_MS/.test(body('one360Fetch')));
  t('itsmRequest: 읽기 요청 30초 상한(쓰기 제외)', /ITSM_GET_DEADLINE_MS = 30 \* 1000/.test(body('itsmRequest')) && /if \(!write && typeof AbortController/.test(body('itsmRequest')));
  t('(Codex MEDIUM) itsmFetch 일반 GET 경로도 30초 상한 + 본문까지', /ITSM_GET_DEADLINE_MS = 30 \* 1000/.test(body('itsmFetch')) && /signal: gctrl \? gctrl\.signal/.test(body('itsmFetch')));
  t('(Codex MEDIUM) itsmRequest: 호출 signal 과 상한을 AbortSignal.any 로 합침', /AbortSignal\.any\(\[fetchOptions\.signal, deadlineSignal\]\)/.test(body('itsmRequest')));
  t('(Codex MEDIUM) iOS cACV 캐시도 요청 연도로 자름', /rows = filterCacvRowsToYear\(rows, year\)/.test(body('one360GetCACV')));
  t('(Codex LOW) 본문 수신 중 상한 → 응답 없음 메시지', /AbortError'\) throw new Error\('응답 없음\(90초\)/.test(body('one360Fetch')));
  console.log(`\n결과: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
