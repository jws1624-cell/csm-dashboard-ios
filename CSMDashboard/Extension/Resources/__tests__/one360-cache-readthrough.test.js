'use strict';
// one360-cache-readthrough 단위 테스트 (node --test) — Safari ext.
// 실행: node --test __tests__/one360-cache-readthrough.test.js
//
// 모듈은 크롬과 "동일"(순수 로직 복제)이라 어댑터/queryCache/flagsForProfile 테스트는 크롬 것을 그대로
//   재사용한다. 추가로 Safari 비대칭(🚨 캐시 경로가 ensureSession/invalidate('one360') 를 절대 호출하지
//   않음 = 재인증 소유권이 live 경로에만 있음)을 시뮬레이션으로 검증한다.
const { test } = require('node:test');
const assert = require('assert');
const RT = require('../one360-cache-readthrough');

// ── background.js saBucketOf/normalizeSaId 정본 복제(주입용) ──────────────
function saBucketOf(saKey) {
  const s = String(saKey || '').toUpperCase();
  if (s.startsWith('SABTP') || s.includes('TECHNOLOGY FOUNDATION') || s.includes('BUSINESS TECHNOLOGY')) return 'BTP';
  if (s.startsWith('SADA') || s.includes('DATA & AI') || s.includes('DATA AND AI')) return 'BDC';
  return 'OTHER';
}
function normalizeSaId(saRaw, year) {
  const s = String(saRaw || '').toUpperCase();
  const y = year || new Date().getFullYear();
  if (s.startsWith('SADA') || s.includes('DATA & AI') || s.includes('DATA AND AI')) return `SADA.${y}`;
  if (s.startsWith('SABTP') || s.includes('TECHNOLOGY FOUNDATION') || s.includes('BUSINESS TECHNOLOGY')) return `SABTP.${y}`;
  return saRaw;
}

// ── fixtures: summary 빌더(claude-scripts/one360-extract.js)와 1:1 ──────────
const CONTRACTS_FIXTURE = [
  {
    'Customer Name': 'ACME', 'CRM ID': '1234567890',
    'Solution Area': 'Data & AI', 'Initial Order': '0001', 'Order ID': '55001',
    'Doc Type': 'Subscription', 'Period': 'Current', 'Status': 'Active',
    'Start Date': '2026-01-01', 'End Date': '2026-12-31',
    'Material ID': 'MAT1', 'Material Name': 'HANA Cloud', 'Quantity': 5,
    'Active ACV': 10000, 'TCV': 30000, 'Sub Solution Area': 'HANA', 'Renewal Type': 'New'
  },
  {
    'Customer Name': 'ACME', 'CRM ID': '1234567890',
    'Solution Area': 'Business Technology Platform', 'Initial Order': '', 'Order ID': '55002',
    'Doc Type': 'Renewal', 'Period': 'Future', 'Status': 'Active',
    'Start Date': '2027-01-01', 'End Date': '2027-12-31',
    'Material ID': 'MAT2', 'Material Name': 'Integration Suite', 'Quantity': 1,
    'Active ACV': 5000, 'TCV': 5000, 'Sub Solution Area': '', 'Renewal Type': 'Renewal'
  }
];

const OPPS_FIXTURE = [
  { 'Type': 'Cloud', 'Opp ID': 'OPP-C1', 'Description': 'Cloud deal', 'DRM Category': 'Committed',
    'Status': 'In process', 'New ACV (EUR)': 20000, 'Year/Quarter': '2026-Q4', 'Closing Date': '2026-11-30',
    'Solution Area': 'Data & AI' },
  { 'Type': 'On-Premise', 'Opp ID': 'OPP-O1', 'Description': 'OnPrem deal', 'DRM Category': 'Booked/Won',
    'Status': 'Won', 'New ACV (EUR)': 15000, 'Year/Quarter': '2026-Q3', 'Closing Date': '2026-09-15',
    'Solution Area': 'Business Technology Platform' },
  { 'Type': 'Service', 'Opp ID': 'OPP-S1', 'Description': 'Svc deal', 'DRM Category': 'Probable',
    'Status': 'New', 'New ACV (EUR)': 3000, 'Year/Quarter': '2026-Q4-Q', 'Closing Date': '2026-12-01',
    'Solution Area': 'Data & AI' }
];

const CACV_FIXTURE = [
  { 'Customer Name': 'ACME', 'CRM ID': '1234567890', 'Month': '2026-10',
    'Solution Area': 'Data & AI', 'Logical Product': 'HANA', 'Monthly cACV (EUR)': 1234.5 },
  { 'Customer Name': 'ACME', 'CRM ID': '1234567890', 'Month': '2026-09',
    'Solution Area': 'Business Technology Platform', 'Logical Product': 'CPI', 'Monthly cACV (EUR)': null }
];

const CONSUMPTION_FIXTURE = [{
  subscription: {
    byMetric: {
      'CY475': {
        label: 'Compute Blocks', solutionArea: 'Data & AI', currentUsed: 80, currentLicensed: 100, status: 'OK',
        measured: { '2026-08': 60, '2026-09': 70, '2026-10': 80 },
        subscribed: { '2026-08': 100, '2026-09': 100, '2026-10': 100 },
        months: ['2026-08', '2026-09', '2026-10']
      },
      'CP56': {
        label: 'Runtime', solutionArea: 'Business Technology Platform', currentUsed: 5, currentLicensed: 10, status: 'OK',
        measured: { '2026-10': 5 }, subscribed: { '2026-10': 10 }, months: ['2026-10']
      }
    },
    metricList: [
      { metricId: 'CY475', metricText: 'Compute Blocks', solutionArea: 'Data & AI', used: 80, licensed: 100 },
      { metricId: 'CP56', metricText: 'Runtime', solutionArea: 'Business Technology Platform', used: 5, licensed: 10 }
    ],
    saIds: ['SADA.2026', 'SABTP.2026']
  },
  usageBased: {
    source: 'one360-btp-credit', ok: true, reason: null,
    balanceTrend: [{ BILL_MONTH: '202610', BALANCE: 500 }],
    serviceByMonth: [{ SERVICE_SHORT_NAME: 'ai-core', RATED_AMOUNT_EUR: 120 }],
    lineItems: [], latestMonth: '202610'
  }
}];

// ─────────────────────────── adaptContracts ───────────────────────────
test('adaptContracts: 필드 역매핑 + _saBucket 라벨 fallback + per-record + _fresh', () => {
  const rows = RT.adaptContracts(CONTRACTS_FIXTURE, saBucketOf);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows._fresh, true); // 비열거 _fresh
  const a = rows[0];
  assert.strictEqual(a.values.Item_Past_Current_Future, 'Current');
  assert.strictEqual(a.values.Sub_Solution_Area, 'HANA');
  assert.strictEqual(a.values.Active_ACV_Restricted, 10000);
  assert.strictEqual(a.values.TCV_Restricted, 30000);
  assert.strictEqual(a.values.MaterialID, 'MAT1');
  assert.strictEqual(a.labels.MaterialID, 'HANA Cloud'); // l.MaterialID = Material Name
  assert.strictEqual(a.values.Order, '55001');
  assert.strictEqual(a.values.InitialOrder, '0001');
  assert.strictEqual(a.values.Quantity, 5);
  assert.strictEqual(a.values.Contract_Start_Date_Item_, '2026-01-01');
  assert.strictEqual(a.values.Contract_End_Date_Item_, '2026-12-31');
  assert.strictEqual(a.values.Status, 'Active');
  assert.strictEqual(a.values.SalesDocumentType, 'Subscription');
  assert.strictEqual(a.labels.SalesDocumentType, 'Subscription');
  assert.strictEqual(a.values.Solution_Area_ID, 'Data & AI'); // 라벨을 코드자리에
  assert.strictEqual(a._saBucket, 'BDC'); // saBucketOf('Data & AI')
  assert.strictEqual(rows[1]._saBucket, 'BTP'); // 'Business Technology Platform' → BTP
});

test('adaptContracts: 빈/비배열 입력 안전', () => {
  assert.strictEqual(RT.adaptContracts([], saBucketOf).length, 0);
  assert.strictEqual(RT.adaptContracts(null, saBucketOf).length, 0);
  assert.strictEqual(RT.adaptContracts(undefined).length, 0); // saBucketOf 없어도 throw 안 함
});

// ─────────────────────────── adaptOpps ───────────────────────────
test('adaptOpps: type별 raw키 역매핑 + On-Premise→OnPrem + per-record + _fresh', () => {
  const rows = RT.adaptOpps(OPPS_FIXTURE);
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows._fresh, true);
  const cloud = rows.find(r => r._type === 'Cloud');
  assert.ok(cloud, 'Cloud row');
  assert.strictEqual(cloud.OpportunityID, 'OPP-C1');
  assert.strictEqual(cloud.OpportunityDescription, 'Cloud deal');
  assert.strictEqual(cloud.DRMCategory, 'Committed');
  assert.strictEqual(cloud.OppStatus, 'In process');
  assert.strictEqual(cloud.Cloud_New_ACV_Financial_Restricted, 20000);
  assert.strictEqual(cloud.Year_Quarter, '2026-Q4');
  assert.strictEqual(cloud.ClosingDateFactSource, '2026-11-30');

  const onprem = rows.find(r => r._type === 'OnPrem');
  assert.ok(onprem, 'On-Premise → OnPrem');
  assert.strictEqual(onprem.OpportunityID, 'OPP-O1');
  assert.strictEqual(onprem.RevenueUnweightedAfterSplit_MC_Financial_Restricted, 15000);
  assert.strictEqual(onprem.ClosingDate, '2026-09-15');
  assert.strictEqual(onprem.Year_Quarter, '2026-Q3');

  const svc = rows.find(r => r._type === 'Service');
  assert.ok(svc, 'Service row');
  assert.strictEqual(svc.Opportunity_ID, 'OPP-S1');
  assert.strictEqual(svc.Opportunity_Description, 'Svc deal');
  assert.strictEqual(svc.DRM_Category, 'Probable');
  assert.strictEqual(svc.Opp_Status, 'New');
  assert.strictEqual(svc.Restricted_ACV_Travel_curr_, 3000);
  assert.strictEqual(svc.Year_Quarter_YYYY_Q_Q, '2026-Q4-Q');
  assert.strictEqual(svc.Opportunity_Closing_Date, '2026-12-01');
});

test('adaptOpps: 빈 입력 안전', () => {
  assert.strictEqual(RT.adaptOpps([]).length, 0);
  assert.strictEqual(RT.adaptOpps(null).length, 0);
});

test('adaptOpps: 확장 업무필드(Owner/Phase/Origin/DealScore/Impact) 있으면 전달, 없으면 생략', () => {
  const rich = RT.adaptOpps([{
    'Type': 'Cloud', 'Opp ID': 'OPP-C9', 'Description': 'rich', 'DRM Category': 'Upside',
    'Status': 'In process', 'New ACV (EUR)': 100, 'Year/Quarter': '2026-Q4', 'Closing Date': '2026-12-31',
    'Owner': 'Alice Lee', 'Phase': 'E - Consider', 'Origin': 'Campaign', 'Deal Score': 100,
    'Upside Impact ACV': 72612.06, 'Upside Impact %': 0.7178,
    'aDRM Impact ACV': 0, 'aDRM Impact %': 0,
  }]);
  const r = rich[0];
  assert.strictEqual(r.Owner, 'Alice Lee');
  assert.strictEqual(r.Phase, 'E - Consider');
  assert.strictEqual(r.Origin, 'Campaign');
  assert.strictEqual(r['Deal Score'], 100);
  assert.strictEqual(r['Upside Impact ACV'], 72612.06);
  assert.strictEqual(r['Upside Impact %'], 0.7178);
  assert.strictEqual(r['aDRM Impact ACV'], 0);
  assert.strictEqual(r['aDRM Impact %'], 0);

  const lean = RT.adaptOpps([{
    'Type': 'Cloud', 'Opp ID': 'OPP-C8', 'Description': 'lean', 'DRM Category': 'Upside',
    'Status': 'In process', 'New ACV (EUR)': 50, 'Year/Quarter': '2026-Q4', 'Closing Date': '2026-12-31',
  }])[0];
  assert.ok(!('Owner' in lean));
  assert.ok(!('Phase' in lean));
  assert.ok(!('Deal Score' in lean));
});

// ─────────────────────────── adaptCacv ───────────────────────────
test('adaptCacv: 필드 역매핑 + _saBucket + null cACV 보존 + _fresh', () => {
  const rows = RT.adaptCacv(CACV_FIXTURE, saBucketOf);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows._fresh, true);
  const a = rows[0];
  assert.strictEqual(a.values.Logical_Product_ID, 'HANA');
  assert.strictEqual(a.labels.Logical_Product_ID, 'HANA');
  assert.strictEqual(a.values.Solution_Area_ID, 'Data & AI');
  assert.strictEqual(a.labels.Solution_Area_ID, 'Data & AI');
  assert.strictEqual(a.values.Month, '2026-10');
  assert.strictEqual(a.values.Monthly_CACV_EUR_Budget_Current_Year_Financial_Restricted, 1234.5);
  assert.strictEqual(a._saBucket, 'BDC');
  assert.strictEqual(rows[1].values.Monthly_CACV_EUR_Budget_Current_Year_Financial_Restricted, null); // null 보존
  assert.strictEqual(rows[1]._saBucket, 'BTP');
});

// ─────────────────────────── adaptConsumption ───────────────────────────
test('adaptConsumption: byMetric → snapshot 행배열 (MetricID/MetricText/_ActualMeasured/_Licensed, _saBucket, _saId)', () => {
  const out = RT.adaptConsumption(CONSUMPTION_FIXTURE, { saBucketOf, normalizeSaId, year: 2026 });
  assert.strictEqual(out.snapshotRows.length, 2);
  assert.strictEqual(out.snapshotRows._fresh, true);
  const cy = out.snapshotRows.find(r => r.values.MetricID === 'CY475');
  assert.ok(cy);
  assert.strictEqual(cy.values.MetricText, 'Compute Blocks');
  assert.strictEqual(cy.values._ActualMeasured, 80);
  assert.strictEqual(cy.values._Licensed, 100);
  assert.strictEqual(cy.values.Solution_Area_ID, 'Data & AI');
  assert.strictEqual(cy._saBucket, 'BDC');
  assert.strictEqual(cy._saId, 'SADA.2026'); // normalizeSaId('Data & AI', 2026)
  const cp = out.snapshotRows.find(r => r.values.MetricID === 'CP56');
  assert.strictEqual(cp._saBucket, 'BTP');
  assert.strictEqual(cp._saId, 'SABTP.2026');
});

test('adaptConsumption: byMetric 월맵 → per-metric trend 행배열 (CalendarMonthYYYYMM/No_Utilized_Max_/No_Entitled_Max_)', () => {
  const out = RT.adaptConsumption(CONSUMPTION_FIXTURE, { saBucketOf, normalizeSaId, year: 2026 });
  const trend = out.trendByMetricId['CY475'];
  assert.strictEqual(trend.length, 3);
  assert.strictEqual(trend._fresh, true);
  assert.strictEqual(trend[0].values.CalendarMonthYYYYMM, '2026-08');
  assert.strictEqual(trend[0].values.No_Utilized_Max_, 60);
  assert.strictEqual(trend[0].values.No_Entitled_Max_, 100);
  assert.strictEqual(trend[0].values.MetricID, 'CY475');
  assert.strictEqual(trend[2].values.CalendarMonthYYYYMM, '2026-10');
  assert.strictEqual(trend[2].values.No_Utilized_Max_, 80);
  assert.strictEqual(out.trendByMetricId['CP56'].length, 1);
  assert.strictEqual(out.trendByMetricId['CP56'][0].values.No_Utilized_Max_, 5);
});

test('adaptConsumption: usageBased(credit)는 summary 그대로', () => {
  const out = RT.adaptConsumption(CONSUMPTION_FIXTURE, { saBucketOf, normalizeSaId });
  assert.strictEqual(out.usageBased.source, 'one360-btp-credit');
  assert.strictEqual(out.usageBased.ok, true);
  assert.deepStrictEqual(out.usageBased.balanceTrend, [{ BILL_MONTH: '202610', BALANCE: 500 }]);
  assert.deepStrictEqual(out.usageBased.serviceByMonth, [{ SERVICE_SHORT_NAME: 'ai-core', RATED_AMOUNT_EUR: 120 }]);
});

test('adaptConsumption: 빈/없는 consumption 안전', () => {
  const out = RT.adaptConsumption([], { saBucketOf, normalizeSaId });
  assert.strictEqual(out.snapshotRows.length, 0);
  assert.deepStrictEqual(out.trendByMetricId, {});
  assert.strictEqual(out.usageBased.ok, false);
  const out2 = RT.adaptConsumption(null);
  assert.strictEqual(out2.snapshotRows.length, 0);
});

// ─────────────────────────── flagsForProfile ───────────────────────────
test('flagsForProfile: 섹션→flag 매핑 + 값플래그 + 비적격 null', () => {
  assert.deepStrictEqual(RT.flagsForProfile('contract', {}), ['--contract']);
  assert.deepStrictEqual(RT.flagsForProfile('opp', {}), ['--opp']);
  assert.deepStrictEqual(RT.flagsForProfile('cacv', { year: '2026' }), ['--cacv', '--year', '2026']);
  assert.deepStrictEqual(RT.flagsForProfile('consumption', { sa: 'all' }), ['--consumption', '--sa', 'all']);
  assert.deepStrictEqual(RT.flagsForProfile('consumption_trend', { sa: 'bdc' }), ['--consumption', '--sa', 'bdc']);
  assert.deepStrictEqual(RT.flagsForProfile('btp_credit', { sa: 'btp' }), ['--consumption', '--sa', 'btp']);
  assert.deepStrictEqual(RT.flagsForProfile('cacv', { year: '2026', month: '2026-10', sa: 'bdc' }),
    ['--cacv', '--sa', 'bdc', '--year', '2026', '--month', '2026-10']);
  assert.strictEqual(RT.flagsForProfile('systems', {}), null);
  assert.strictEqual(RT.flagsForProfile('ai360', {}), null);
  assert.strictEqual(RT.flagsForProfile('entitlement', {}), null);
  assert.strictEqual(RT.flagsForProfile('downtime', {}), null);
  assert.strictEqual(RT.flagsForProfile('', {}), null);
});

// ─────────────────────────── queryCache ───────────────────────────
function mkResp(ok, body) {
  return { ok, json: async () => body };
}

test('queryCache: HIT → parsed output, x-one360-cookie 전달, body {crmId,flags}', async () => {
  let captured = null;
  const fetchImpl = async (url, opts) => { captured = { url, opts }; return mkResp(true, { ok: true, cached: true, output: JSON.stringify({ contracts: [{ x: 1 }] }) }); };
  const parsed = await RT.queryCache('1234567890', ['--contract'], 'JSESSIONID=abc', { fetchImpl, cacheUrl: 'https://cache/x' });
  assert.deepStrictEqual(parsed, { contracts: [{ x: 1 }] });
  assert.strictEqual(captured.url, 'https://cache/x');
  assert.strictEqual(captured.opts.method, 'POST');
  assert.strictEqual(captured.opts.headers['x-one360-cookie'], 'JSESSIONID=abc');
  const sentBody = JSON.parse(captured.opts.body);
  assert.strictEqual(sentBody.crmId, '1234567890');
  assert.deepStrictEqual(sentBody.flags, ['--contract']);
});

test('queryCache: MISS (cached:false) → null', async () => {
  const fetchImpl = async () => mkResp(true, { ok: true, cached: false, reason: 'miss' });
  assert.strictEqual(await RT.queryCache('123', [], 'c=1', { fetchImpl }), null);
});

test('queryCache: 비200 → null', async () => {
  const fetchImpl = async () => mkResp(false, { error: 'boom' });
  assert.strictEqual(await RT.queryCache('123', [], 'c=1', { fetchImpl }), null);
});

test('queryCache: fetch throw/타임아웃 → null (throw 안 함)', async () => {
  const fetchImpl = async () => { throw new Error('network'); };
  assert.strictEqual(await RT.queryCache('123', [], 'c=1', { fetchImpl }), null);
});

test('queryCache: output 파싱 실패 → null', async () => {
  const fetchImpl = async () => mkResp(true, { ok: true, cached: true, output: '{bad json' });
  assert.strictEqual(await RT.queryCache('123', [], 'c=1', { fetchImpl }), null);
});

test('queryCache: 쿠키 없음 → null (fetch 미호출) — Safari 핵심 경로(HttpOnly JSESSIONID 못 읽음)', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; return mkResp(true, {}); };
  assert.strictEqual(await RT.queryCache('123', [], null, { fetchImpl }), null);
  assert.strictEqual(await RT.queryCache('123', [], '', { fetchImpl }), null);
  assert.strictEqual(called, false, '쿠키 없으면 fetch 안 함');
});

test('queryCache: crmId 없음 → null', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; return mkResp(true, {}); };
  assert.strictEqual(await RT.queryCache(null, [], 'c=1', { fetchImpl }), null);
  assert.strictEqual(called, false);
});

// ─────────────── x-cache-token 경로(iOS Safari: HttpOnly 쿠키 못 읽음 → 토큰 인증) ───────────────
// iOS 는 getOne360CookieHeader()→null 이라 쿠키경로로 영구 MISS. 사용자가 개인 봇 토큰을 설정에 넣으면
//   deps.cacheToken 으로 queryCache 에 전달 → x-cache-token 헤더로 relay 가 raw 매칭 인증.
test('queryCache: 토큰 있으면 x-cache-token 헤더 포함(쿠키와 함께)', async () => {
  let captured = null;
  const fetchImpl = async (url, opts) => { captured = { url, opts }; return mkResp(true, { ok: true, cached: true, output: JSON.stringify({ contracts: [] }) }); };
  const parsed = await RT.queryCache('123', ['--contract'], 'JSESSIONID=abc', { fetchImpl, cacheToken: 'bot-tok-xyz' });
  assert.deepStrictEqual(parsed, { contracts: [] });
  assert.strictEqual(captured.opts.headers['x-cache-token'], 'bot-tok-xyz');
  assert.strictEqual(captured.opts.headers['x-one360-cookie'], 'JSESSIONID=abc', '쿠키도 함께(relay가 아무 경로나 통과)');
});

test('queryCache: 토큰 없으면 x-cache-token 헤더 미포함(쿠키만)', async () => {
  let captured = null;
  const fetchImpl = async (url, opts) => { captured = { url, opts }; return mkResp(true, { ok: true, cached: true, output: '{}' }); };
  await RT.queryCache('123', [], 'JSESSIONID=abc', { fetchImpl });
  assert.ok(!('x-cache-token' in captured.opts.headers), '토큰 없으면 x-cache-token 미포함');
  assert.strictEqual(captured.opts.headers['x-one360-cookie'], 'JSESSIONID=abc');
});

test('queryCache: iOS 핵심 — 쿠키 없어도 토큰 있으면 fetch 진행(토큰만으로 인증)', async () => {
  let captured = null;
  const fetchImpl = async (url, opts) => { captured = { url, opts }; return mkResp(true, { ok: true, cached: true, output: JSON.stringify({ contracts: [{ x: 1 }] }) }); };
  const parsed = await RT.queryCache('123', ['--contract'], null, { fetchImpl, cacheToken: 'bot-tok-xyz' });
  assert.deepStrictEqual(parsed, { contracts: [{ x: 1 }] }, '쿠키 null 이어도 토큰으로 HIT');
  assert.strictEqual(captured.opts.headers['x-cache-token'], 'bot-tok-xyz');
  assert.ok(!('x-one360-cookie' in captured.opts.headers), '쿠키 없으면 x-one360-cookie 미포함');
});

test('queryCache: 쿠키도 토큰도 없으면 → null (fetch 미호출)', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; return mkResp(true, {}); };
  assert.strictEqual(await RT.queryCache('123', [], null, { fetchImpl }), null);
  assert.strictEqual(await RT.queryCache('123', [], '', { fetchImpl, cacheToken: '' }), null);
  assert.strictEqual(called, false, '인증수단(쿠키/토큰) 둘 다 없으면 fetch 안 함');
});

// ─────────────── read-through 정합성(ensureSession/invalidate 미호출) ───────────────
// Safari 핸들러 진입부 read-through 패턴을 시뮬레이션해, 🚨 캐시 경로가 ensureSession/invalidate('one360')
//   를 절대 호출하지 않음(카운트 0)을 검증한다. HIT→adapt·live(one360Fetch) 미호출, MISS→live 폴백.
test('read-through: HIT → adapt 반환, ensureSession/invalidate/one360Fetch 미호출', async () => {
  let ensureSessionCalls = 0, invalidateCalls = 0, one360FetchCalls = 0;
  const fetchImpl = async () => mkResp(true, { ok: true, cached: true, output: JSON.stringify({ contracts: CONTRACTS_FIXTURE }) });
  // one360GetContract 패턴 복제(캐시 경로는 CSMSession 를 절대 안 건드림)
  const CSMSession = {
    ensureSession: async () => { ensureSessionCalls++; return true; },
    invalidate: () => { invalidateCalls++; },
  };
  async function contractHandler(crmId, cookieHeader) {
    const summary = await RT.queryCache(crmId, RT.flagsForProfile('contract', {}), cookieHeader, { fetchImpl });
    if (summary && Array.isArray(summary.contracts)) {
      const rows = RT.adaptContracts(summary.contracts, saBucketOf);
      return { ok: true, rows, fresh: rows._fresh === true, _cacheHit: true };
    }
    // live 폴백(ensureSession 소유)
    if (!(await CSMSession.ensureSession('one360'))) throw new Error('no session');
    one360FetchCalls++;
    return { ok: true, rows: [], fresh: true, _cacheHit: false };
  }
  const res = await contractHandler('1234567890', 'JSESSIONID=x');
  assert.strictEqual(res._cacheHit, true);
  assert.strictEqual(res.rows.length, 2);
  assert.strictEqual(res.fresh, true);
  assert.strictEqual(ensureSessionCalls, 0, '🚨 HIT 시 ensureSession 미호출(활성탭 redirect 선점 금지)');
  assert.strictEqual(invalidateCalls, 0, '🚨 HIT 시 invalidate 미호출');
  assert.strictEqual(one360FetchCalls, 0, 'HIT 시 one360Fetch 미호출');
});

test('read-through: MISS → ensureSession 폴백(캐시 경로 자체는 ensureSession/invalidate 미호출)', async () => {
  let ensureSessionCalls = 0, invalidateCalls = 0, one360FetchCalls = 0;
  const fetchImpl = async () => mkResp(true, { ok: true, cached: false, reason: 'miss' });
  const CSMSession = {
    ensureSession: async () => { ensureSessionCalls++; return true; },
    invalidate: () => { invalidateCalls++; },
  };
  async function contractHandler(crmId, cookieHeader) {
    const summary = await RT.queryCache(crmId, RT.flagsForProfile('contract', {}), cookieHeader, { fetchImpl });
    // MISS 반환 시점 → 캐시 경로는 ensureSession/invalidate 를 한 번도 안 호출했어야 한다.
    assert.strictEqual(ensureSessionCalls, 0, '🚨 캐시 질의 단계에서 ensureSession 미호출');
    assert.strictEqual(invalidateCalls, 0, '🚨 캐시 질의 단계에서 invalidate 미호출');
    if (summary && Array.isArray(summary.contracts)) {
      return { ok: true, rows: RT.adaptContracts(summary.contracts, saBucketOf), _cacheHit: true };
    }
    if (!(await CSMSession.ensureSession('one360'))) throw new Error('no session');
    one360FetchCalls++; // live 폴백
    return { ok: true, rows: [], _cacheHit: false };
  }
  const res = await contractHandler('1234567890', 'JSESSIONID=x');
  assert.strictEqual(res._cacheHit, false);
  assert.strictEqual(one360FetchCalls, 1, 'MISS → live(one360Fetch) 1회 폴백');
  assert.strictEqual(ensureSessionCalls, 1, '폴백에서만 ensureSession 1회(live 가 소유)');
  assert.strictEqual(invalidateCalls, 0);
});

test('read-through: 쿠키 없음(Safari HttpOnly) → 캐시 skip, ensureSession 폴백만', async () => {
  let ensureSessionCalls = 0, fetchCalls = 0;
  const fetchImpl = async () => { fetchCalls++; return mkResp(true, { ok: true, cached: true, output: '{}' }); };
  const CSMSession = { ensureSession: async () => { ensureSessionCalls++; return true; }, invalidate: () => {} };
  async function contractHandler(crmId, cookieHeader) {
    const summary = await RT.queryCache(crmId, RT.flagsForProfile('contract', {}), cookieHeader, { fetchImpl });
    if (summary && Array.isArray(summary.contracts)) return { _cacheHit: true };
    await CSMSession.ensureSession('one360');
    return { _cacheHit: false };
  }
  // Safari iOS: getOne360CookieHeader() → null(JSESSIONID HttpOnly 미반환). cookieHeader=null 전달.
  const res = await contractHandler('1234567890', null);
  assert.strictEqual(res._cacheHit, false, '쿠키 없음 → 캐시 skip → live 폴백');
  assert.strictEqual(fetchCalls, 0, '쿠키 없으면 프록시 fetch 조차 안 함');
  assert.strictEqual(ensureSessionCalls, 1, 'live 폴백만 ensureSession');
});

// ── cACV HIT + saFilter 로컬필터 등치(크롬 Codex P2-1 미러) ──
test('cACV HIT: saFilter[BDC] → BTP 행 제외(등치), saFilter 없음 → 전체', () => {
  const rows = RT.adaptCacv(CACV_FIXTURE, saBucketOf); // BDC 1 + BTP 1
  const applySa = (rows, sf) => {
    if (!Array.isArray(sf) || !sf.length || (sf.includes('BDC') && sf.includes('BTP'))) return rows;
    const keep = new Set(sf);
    return rows.filter(r => keep.has(r._saBucket));
  };
  const bdcOnly = applySa(rows, ['BDC']);
  assert.strictEqual(bdcOnly.length, 1, 'BDC-only 는 1행');
  assert.strictEqual(bdcOnly[0]._saBucket, 'BDC');
  const btpOnly = applySa(rows, ['BTP']);
  assert.strictEqual(btpOnly.length, 1);
  assert.strictEqual(btpOnly[0]._saBucket, 'BTP');
  assert.strictEqual(applySa(rows, ['BDC', 'BTP']).length, 2, 'BDC+BTP → 전체');
  assert.strictEqual(applySa(rows, null).length, 2, 'saFilter 없음 → 전체');
});

// ── consumption 동시 호출 pending 공유(프록시 1회) — 크롬 Codex P2-2 미러 ──
test('consumption cache: 동시 N호출(snapshot+trend) → queryCache(프록시) 1회만', async () => {
  let fetchCalls = 0;
  const fetchImpl = async () => { fetchCalls++; await new Promise(r => setTimeout(r, 10));
    return mkResp(true, { ok: true, cached: true, output: JSON.stringify({ consumption: CONSUMPTION_FIXTURE }) }); };
  const pending = new Map(); const cache = new Map();
  async function consGet(crmId) {
    const key = String(crmId);
    if (cache.has(key)) return cache.get(key);
    if (pending.has(key)) return pending.get(key);
    const p = (async () => {
      const summary = await RT.queryCache(crmId, RT.flagsForProfile('consumption', {}), 'JSESSIONID=x', { fetchImpl });
      const adapted = summary ? RT.adaptConsumption(summary.consumption, { saBucketOf, normalizeSaId }) : null;
      if (adapted) cache.set(key, adapted);
      return adapted;
    })().finally(() => pending.delete(key));
    pending.set(key, p);
    return p;
  }
  const [a, b, c] = await Promise.all([consGet('1234567890'), consGet('1234567890'), consGet('1234567890')]);
  assert.strictEqual(fetchCalls, 1, '동시 3호출이어도 프록시 1회');
  assert.ok(a && b && c, '셋 다 결과 받음');
});

// ── Safari 소스 가드: sidepanel.js 조회 래퍼가 ensureSession 앞에 read-through 를 배선했는지 ──
// (실제 핸들러는 in-page fetch 라 순수 추출 불가 → 소스 가드로 배선/정합성 불변식 검증. opp-pure 패턴.)
const fs = require('fs');
const path = require('path');
test('소스 가드: sidepanel 조회 래퍼에 one360CacheQuery read-through 배선 + 캐시 헬퍼가 ensureSession/invalidate 미호출', () => {
  const RES = path.join(__dirname, '..');
  const js = fs.readFileSync(path.join(RES, 'sidepanel.js'), 'utf8');
  const html = fs.readFileSync(path.join(RES, 'popup.html'), 'utf8');

  // popup.html 이 모듈을 로드하는가.
  assert.ok(/one360-cache-readthrough\.js/.test(html), 'popup.html <script> one360-cache-readthrough.js');

  // 각 래퍼가 one360CacheQuery / one360ConsumptionCacheGet 로 read-through 하는가.
  assert.ok(/one360CacheQuery\(accountId, 'contract'/.test(js), 'contract read-through');
  assert.ok(/one360CacheQuery\(accountId, 'opp'/.test(js), 'opp read-through');
  assert.ok(/one360CacheQuery\(accountId, 'cacv'/.test(js), 'cacv read-through');
  assert.ok(/one360ConsumptionCacheGet\(accountId\)/.test(js), 'consumption read-through');

  // getOne360CookieHeader / one360CacheQuery / one360ConsumptionCacheGet 헬퍼 존재.
  assert.ok(/async function getOne360CookieHeader\(/.test(js), 'getOne360CookieHeader 헬퍼');
  assert.ok(/async function one360CacheQuery\(/.test(js), 'one360CacheQuery 헬퍼');
  assert.ok(/async function one360ConsumptionCacheGet\(/.test(js), 'one360ConsumptionCacheGet 헬퍼');

  // 🚨 정합성: 세 캐시 헬퍼 본문 어디에도 ensureSession/invalidate 가 없어야 한다(재인증 소유권 = live 전용).
  const helperStart = js.indexOf('async function getOne360CookieHeader(');
  // 2026-12-08: v2.6.19(565db6d)에서 one360GetAccount(account 선행 live) 삭제 → 헬퍼 블록 끝 표시를 바로 뒤 함수로.
  const helperEnd = js.indexOf('async function one360GetContract(');
  assert.ok(helperStart > 0 && helperEnd > helperStart, '캐시 헬퍼 블록 추출');
  const helperBlock = js.slice(helperStart, helperEnd);
  // 주석에는 "ensureSession 을 호출 안 함" 설명이 있으므로, 실제 "호출"(식별자+'(') 만 금지한다.
  //   코드줄만 남기고(// 주석 제거) ensureSession( / .invalidate( / one360Fetch( 호출이 없는지 본다.
  const codeOnly = helperBlock.split('\n').map(line => {
    const i = line.indexOf('//');
    return i >= 0 ? line.slice(0, i) : line;
  }).join('\n');
  assert.ok(!/ensureSession\s*\(/.test(codeOnly), '🚨 캐시 헬퍼 블록에 ensureSession() 호출 없음');
  assert.ok(!/\binvalidate\s*\(/.test(codeOnly), '🚨 캐시 헬퍼 블록에 invalidate() 호출 없음');
  assert.ok(!/one360Fetch\s*\(/.test(codeOnly), '🚨 캐시 헬퍼 블록에 one360Fetch() 호출 없음');
});

// ── x-cache-token 배선 소스 가드: 설정 입력(secure)·storage 로드·queryCache 토큰 전달 ──
test('소스 가드: one360CacheToken 설정 UI(secure) + storage 로드 + one360CacheQuery 가 cacheToken 전달', () => {
  const RES = path.join(__dirname, '..');
  const js = fs.readFileSync(path.join(RES, 'sidepanel.js'), 'utf8');
  const html = fs.readFileSync(path.join(RES, 'popup.html'), 'utf8');

  // popup.html: secure(password) 입력란 존재.
  assert.ok(/id="settingsOne360CacheToken"/.test(html), 'popup.html 캐시 토큰 입력란 존재');
  const inputTag = (html.match(/<input[^>]*id="settingsOne360CacheToken"[^>]*>/) || [''])[0];
  assert.ok(/type="password"/.test(inputTag), '캐시 토큰 입력란은 password 타입(secure)');

  // sidepanel.js: storage.local 에서 one360CacheToken 로드.
  assert.ok(/one360CacheToken/.test(js), 'sidepanel 에 one360CacheToken 키 존재');
  assert.ok(/storage\.local\.set\(\s*\{\s*one360CacheToken/.test(js), 'one360CacheToken storage 저장');

  // one360CacheQuery 가 queryCache 에 cacheToken 을 전달하는가.
  assert.ok(/cacheToken\s*:/.test(js), 'queryCache deps 에 cacheToken 전달');

  // 🚨 토큰 원문 로그 금지: 토큰 식별자를 console.* 인자로 직접 넘기지 않는다.
  assert.ok(!/console\.(log|warn|error|info)\([^)]*one360CacheToken/.test(js), '🚨 토큰 원문 로그 금지');
});
