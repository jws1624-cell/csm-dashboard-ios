'use strict';
// usage-insight-client.test.js — cACV/Consumption AI Insight 클라이언트 (작업 B)
//   입력 = 코드 계산 압축 요약(반올림, 원시 배열 없음) · 서버 /api/ai/usage-insight · 카드 표시/실패/가드 폐기/캐시
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const A = require('../cacv-analytics.js');
require('./test-i18n-prelude'); // 공유 모듈 전역 등록
function body(name) {
  const m = sp.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  return m[0];
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

const consts = sp.match(/const _r0 = [\s\S]*?\nconst _r2 = [^\n]*\n/)[0];
const B = new Function('CacvAnalytics', `${consts}\n${body('cacvInsightInput')}\n return { cacvInsightInput };`)(A);

(async () => {
  console.log('[1] cACV 입력');
  const bySa = { 'BAIP - Data & AI': { totalsByMonth: { '2026-07': 17000.4, '2026-08': 17300.6, '2026-09': 17580.2, '2026-10': 17914.49 },
    products: { BDC: { '2026-07': 17000.4, '2026-08': 17300.6, '2026-09': 17580.2, '2026-10': 17914.49 } } }, Empty: { totalsByMonth: {}, products: {} } };
  const inp = B.cacvInsightInput(bySa);
  t('빈 SA 제외', inp.length === 1 && inp[0].sa === 'BAIP - Data & AI');
  t('금액 정수 반올림(화면 표기와 동일)', inp[0].lastValueEur === 17914 && inp[0].momAbsEur === 334);
  t('MoM % 소수 1자리', inp[0].momPct === 1.9);
  t('예측 포함 + r2 소수 2자리', inp[0].forecast && Number.isInteger(inp[0].forecast.eur) && /^\d+(\.\d{1,2})?$/.test(String(inp[0].forecast.r2)));
  t('원시 월별 배열 없음(압축)', !JSON.stringify(inp).includes('totalsByMonth') && !('numbers' in inp[0]));
  t('서비스 요약 포함', inp[0].services[0].name === 'BDC' && inp[0].services[0].lastValueEur === 17914);

  console.log('[2] Consumption 입력');
  const { i18nPrelude } = require('./test-i18n-prelude');
  const cons = new Function('CacvAnalytics', `${i18nPrelude(sp, 'ko')}\n${body('layoutKey')}\n${body('fmtMonth')}\n${body('buildConsumptionSections')}\n return buildConsumptionSections;`)(A);
  const rows = (u, e) => ({ rows: ['202608', '202609', '202610'].map((m, i) => ({ values: { CalendarMonthYYYYMM: m, No_Utilized_Max_: u[i], No_Entitled_Max_: e } })) });
  const sec = cons([{ sa: 'S', saId: 'S', list: [{ saId: 'S', v: { MetricID: 'CU', MetricText: 'CU' } }] }], { 'S|CU': rows([1100, 1150, 1200.4], 1000) }, new Date(2026, 11, 8))[0];
  t('섹션에 insight 입력 첨부', sec.insight && sec.insight.sa === 'S' && sec.insight.baseMonth === '2026-10');
  t('메트릭: 사용률 정수 % + 상태 over', sec.insight.metrics[0].usagePct === 120 && sec.insight.metrics[0].status === 'over');

  console.log('[3] 배선');
  t('renderCACV → requestUsageInsight(cacv)', /requestUsageInsight\('cacv', 'cacvTab', cacvInsightInput\(bySa\)\)/.test(body('renderCACV')));
  t('renderConsumption → requestUsageInsight(consumption)', /requestUsageInsight\('consumption', 'consumptionTab', consInsight\)/.test(body('renderConsumption')));
  t('엔드포인트 /api/ai/usage-insight', /\/api\/ai\/usage-insight/.test(sp));

  console.log('[4] requestUsageInsight 실행(가짜 DOM)');
  const mkEl = () => {
    const el = { children: [], classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); } },
      isConnected: true, _html: '', textContent: '' };
    Object.defineProperty(el, 'innerHTML', { get() { return this._html; }, set(v) { this._html = v; if (v.includes('ai-usage-insight-body')) this._bodyEl = mkEl(); } });
    el.querySelector = (sel) => (sel === '.ai-usage-insight-body' ? el._bodyEl : sel === '.overview-section-body' ? el._section : null);
    el.prepend = (c) => el.children.unshift(c);
    el.appendChild = (c) => { el.children.push(c); return c; };
    return el;
  };
  const run = async (fetchImpl, summaries = [{ sa: 'S', lastMonth: '2026-10' }]) => {
    const tab = mkEl(); tab._section = mkEl();
    const ctx = { tab, fetchImpl, mkEl };
    const fn = new Function('ctx', `
      let _selectedAccount = { crmId: '1' }, _accountDetailTab = 'cacv', _uiLang = ctx.lang || 'ko';
      ${i18nPrelude(sp)}
      const _usageInsightPending = new Map();
      const makeCopyButton = () => ctx.mkEl(); const _viewStack = []; const EmailCopy = {};
      const document = { getElementById: () => ctx.tab, createElement: () => ctx.mkEl() };
      const escHtml = (s) => String(s); const selectedAccountLabel = () => 'X';
      const getUsageInsightUrl = () => 'https://x/api/ai/usage-insight';
      const fetch = ctx.fetchImpl;
      const _usageInsightCache = new Map();
      ${body('requestUsageInsight')}
      return requestUsageInsight('cacv', 'cacvTab', ctx.summaries).then(() => ctx.tab._section.children[0]);`);
    ctx.summaries = summaries;
    return fn(ctx);
  };
  const ok = await run(async () => ({ ok: true, json: async () => ({ lines: ['BDC €17,914, MoM +1.9%.', '특이 신호 없음.'] }) }));
  t('성공: 카드에 줄 + 근거 표기', ok && /BDC €17,914/.test(ok._bodyEl._html) && /수치는 코드 계산, 서술만 AI/.test(ok._bodyEl._html));
  const guard = await run(async () => ({ ok: true, json: async () => ({ lines: null, reason: 'unsupported-numbers' }) }));
  t('가드 폐기: "숫자 검증…표시하지 않습니다"', guard && /숫자 검증/.test(guard._bodyEl.textContent));
  const err = await run(async () => { throw new Error('net'); });
  t('네트워크 실패: 재시도 안내', err && /생성 실패/.test(err._bodyEl.textContent));
  const none = await run(async () => ({ ok: true, json: async () => ({}) }), []);
  t('입력 없음 → 카드 안 만듦', none === undefined);

  console.log(`\n결과: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
