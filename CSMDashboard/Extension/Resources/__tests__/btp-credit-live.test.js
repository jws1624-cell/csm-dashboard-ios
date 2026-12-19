'use strict';
// btp-credit-live.test.js — iOS BTP credit: 캐시 HIT 이면 캐시, MISS 면 크롬 ext 와 동일하게 직접 조회.
// 사용자 보고(2026-12-18): 사파리는 캐시 HIT 에서만 credit 이 나오고 MISS 면 NOT_FETCHED.
//   원인: 1c32f6d(2026-12-06, "크롬 동형") 이식 때 ext f8d88e1 의 live 경로(btp-credit-payload.js)를 빠뜨림.
//   수정: ext 와 같은 공유 빌더로 balance → 최신 청구월 → service 직접 조회.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const RES = path.join(__dirname, '..');
const EXT = process.env.EXT || '/Users/woosuk/Projects/csm-dashboard-ext';
const src = fs.readFileSync(path.join(RES, 'sidepanel.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
function body(name) {
  const m = src.match(new RegExp(`\\n(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문 없음`);
  return m[0];
}
const BP = require(path.join(RES, 'btp-credit-payload.js'));

function make({ cacheHit = null, balRows = [], svcRows = [], throwOn = null }) {
  const calls = [];
  const env = {
    self: { BtpCreditPayload: BP },
    one360ConsumptionCacheGet: async () => cacheHit,
    one360Fetch: async (dbId, payload, host, version) => {
      calls.push({ dbId, payload, host, version });
      if (throwOn === dbId) throw new Error('ONE360 세션 확보 실패');
      return dbId === BP.BTP_BALANCE_DB ? balRows : svcRows;
    },
    console: { warn() {}, log() {} },
  };
  const fn = new Function('env', `with (env) { ${body('one360GetCredit')}; return one360GetCredit; }`)(env);
  return { fn, calls };
}

(async () => {
  console.log('[1] 캐시 HIT → 캐시 그대로, 직접 조회 없음');
  {
    const hit = { usageBased: { ok: true, balanceTrend: [1], serviceByMonth: [2], lineItems: [] } };
    const { fn, calls } = make({ cacheHit: hit });
    const r = await fn('1234020');
    t('캐시 값 반환', r === hit.usageBased);
    t('live 호출 0', calls.length === 0);
  }

  console.log('[2] 캐시 MISS → ext 와 동일 payload 로 balance → service');
  {
    const bal = [{ values: { 'bill-month-1': '2026-11-01' } }];
    const svc = [{ values: { SERVICE_SHORT_NAME: 'Integration Suite', RATED_AMOUNT_EUR: 4886.16 } }];
    const { fn, calls } = make({ balRows: bal, svcRows: svc });
    const r = await fn('1234020');
    t('2회 호출(balance 먼저)', calls.length === 2 && calls[0].dbId === BP.BTP_BALANCE_DB && calls[1].dbId === BP.BTP_SERVICE_DB);
    t('balance payload = 공유 빌더', JSON.stringify(calls[0].payload) === JSON.stringify(BP.buildBtpBalanceRequest('1234020').payload));
    t('service payload = 202611/SABTP.2026', JSON.stringify(calls[1].payload) === JSON.stringify(BP.buildBtpServiceRequest('1234020', 'SABTP.2026', '202611').payload));
    t('host/version = one360.for.sap / 앱 버전(BTP_CREDIT_VERSION)', calls.every(c => c.host === 'one360.for.sap' && c.version === BP.BTP_CREDIT_VERSION));
    t('결과 ok + ext shape', r.ok === true && r.source === 'one360-btp-credit' && r.latestMonth === '202611'
      && r.balanceTrend.length === 1 && r.serviceByMonth[0].SERVICE_SHORT_NAME === 'Integration Suite' && Array.isArray(r.lineItems));
  }

  console.log('[3] balance 비면 현재월-1 폴백 (ext 동일)');
  {
    const { fn, calls } = make({ balRows: [] });
    await fn('1234020');
    const ym = BP.prevMonthYm();
    t('service = 현재월-1', JSON.stringify(calls[1].payload) === JSON.stringify(BP.buildBtpServiceRequest('1234020', BP.saCodeForMonth(ym), ym).payload));
  }

  console.log('[4] 실패 → ok:false + reason (throw 안 함, subscription 섹션 독립)');
  {
    const { fn } = make({ throwOn: BP.BTP_BALANCE_DB });
    const r = await fn('1234020');
    t('ok:false', r.ok === false && /EXCEPTION_/.test(r.reason || ''));
  }

  console.log('[5] 공유 사본·로드');
  {
    t('btp-credit-payload.js = 크롬 ext 와 바이트 동일',
      fs.readFileSync(path.join(RES, 'btp-credit-payload.js'), 'utf8') === fs.readFileSync(path.join(EXT, 'sidepanel', 'btp-credit-payload.js'), 'utf8'));
    const html = fs.readFileSync(path.join(RES, 'popup.html'), 'utf8');
    const i = html.indexOf('<script src="btp-credit-payload.js"></script>');
    t('popup.html 이 sidepanel.js 보다 먼저 로드', i > -1 && i < html.indexOf('<script src="sidepanel.js"></script>'));
  }

  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
