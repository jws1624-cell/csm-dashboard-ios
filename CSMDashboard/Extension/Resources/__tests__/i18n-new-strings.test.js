'use strict';
// i18n-new-strings.test.js — 2026-12-08 추가 문구가 언어 설정(ko/en/ja/zh)을 따르는지 (사용자 요구: 한국어·일본어·영어 특히)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const A = require('../cacv-analytics.js');
const { i18nPrelude } = require('./test-i18n-prelude');
function body(name) {
  const m = sp.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  return m[0];
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const HANGUL = /[가-힣]/;

const X = new Function(`${i18nPrelude(sp, 'ko')}; return STRINGS_X;`)();
console.log('[1] 사전 키 정합');
const ko = Object.keys(X.ko).sort().join();
['en', 'ja', 'zh'].forEach(l => t(`${l} 키 = ko 키`, Object.keys(X[l]).sort().join() === ko));
['en', 'ja', 'zh'].forEach(l => t(`${l} 값에 한글 없음`, Object.values(X[l]).every(v => !HANGUL.test(v))));

const build = (lang) => new Function('CacvAnalytics', `
  ${i18nPrelude(sp, lang)}
  ${body('fmtEur')} ${body('aggregateCacvBySa')} ${body('buildCacvSections')}
  ${body('layoutKey')} ${body('fmtMonth')} ${body('buildConsumptionSections')}
  return { aggregateCacvBySa, buildCacvSections, buildConsumptionSections, localizeError, tf };`)(A);
const row = (sa, p, m, v) => ({ values: { Month: `${m}-01`, Monthly_CACV_EUR_Budget_Current_Year_Financial_Restricted: v }, labels: { Solution_Area_ID: sa, Logical_Product_ID: p } });
const cacvRows = ['2026-07', '2026-08', '2026-09'].flatMap((m, i) => [row('BAIP - Data & AI', 'BDC', m, 100 + i * 10), row('BAIP - Data & AI', 'AI Units', m, 0), row('TF', 'IS', m, 0)]);
const consLayout = [{ sa: 'S', saId: 'S', list: [{ saId: 'S', v: { MetricID: 'A', MetricText: 'A' } }, { saId: 'S', v: { MetricID: 'U', MetricText: 'U', Unlimited_Entitlement_Flag: 'X' } }, { saId: 'S', v: { MetricID: 'N', MetricText: 'N', _ActualMeasured: 4, _Licensed: 10 } }] }];
const trow = (u, e) => ({ rows: ['202608', '202609', '202610'].map((m, i) => ({ values: { CalendarMonthYYYYMM: m, No_Utilized_Max_: u[i], No_Entitled_Max_: e } })) });
const consTrend = { 'S|A': trow([90, 110, 120], 100), 'S|U': trow([1, 1, 1], 0) };

console.log('[2] 렌더 결과에 한글 없음(en/ja/zh)');
for (const lang of ['en', 'ja', 'zh']) {
  const R = build(lang);
  const c = JSON.stringify(R.buildCacvSections(R.aggregateCacvBySa(cacvRows)));
  const k = JSON.stringify(R.buildConsumptionSections(consLayout, consTrend, new Date(2026, 11, 8)).map(s => ({ t: s.title, st: s.subtitle, b: s.blocks })));
  t(`${lang}: cACV 부제·서비스·범례에 한글 없음`, !HANGUL.test(c.replace(/"title":"cACV — [^"]*"/g, '')));
  t(`${lang}: Consumption 제목·부제·플래그·범례에 한글 없음`, !HANGUL.test(k));
}
const en = build('en');
t('en: Consumption 부제 "as of"', en.buildConsumptionSections(consLayout, consTrend, new Date(2026, 11, 8))[0].subtitle.includes('as of 2026-10'));
const ja = build('ja');
t('ja: cACV 부제 "SA合計"', ja.buildCacvSections(ja.aggregateCacvBySa(cacvRows))[0].subtitle.includes('SA合計'));

console.log('[3] background 오류 문구 현지화');
t('en: ONE360 90초 → "no response (90s)"', /no response \(90s\)/.test(en.localizeError('ONE360 응답 없음(90초) — 서버 지연. 잠시 후 다시 시도하세요.')));
t('ja: 응답 없음(600초) → "応答なし(600秒)"', /応答なし\(600秒\)/.test(ja.localizeError('응답 없음(600초) — 탭을 다시 눌러 재시도하세요.')));
t('en: ITSM 30초', /ITSM no response \(30s\)/.test(en.localizeError('ITSM 응답 없음(30초)')));
t('접두어 붙은 iOS 형식도 인식', /no response \(90s\)/.test(en.localizeError('ONE360 네트워크 오류: 응답 없음(90초) — 서버 지연. 잠시 후 다시 시도하세요')));
t('모르는 문구는 원문 유지', en.localizeError('ONE360 HTTP 500: x') === 'ONE360 HTTP 500: x');

console.log('[4] 배선');
t('AI Insight 요청에 현재 언어 전달', /language: lang/.test(body('requestUsageInsight')));
t('loader 오류 표시가 localizeError 경유(renderSectionError)', /function renderSectionError\([\s\S]{0,500}localizeError\(/.test(sp) && (sp.match(/renderSectionError\(\w+, '/g) || []).length >= 5);
t('새 문구 하드코딩 잔재 없음(예측(선형)/계약 100%/생성 중…)', !/label: '예측\(선형\)'|label: '계약 100%'|>생성 중…</.test(sp));

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
