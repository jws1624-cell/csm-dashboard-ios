'use strict';
// cacv-render.test.js — cACV 화면 재구성 (DESIGN_cACV_AI_INSIGHT.md §2·§3 작업 A, §5)
//   1레벨(제품별 최근월 kv 카드)·드릴다운 제거 → SA 통합 트렌드(실측 라인 + MoM diff 색 + 예측 점선 + 95% 밴드)
//   + 서비스(제품)별 미니 추이를 루트에 바로 노출.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'popup.html'), 'utf8');
const A = require('../cacv-analytics.js');
function body(name) {
  const m = sp.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  return m[0];
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

const { i18nPrelude } = require('./test-i18n-prelude');
const fn = new Function('CacvAnalytics', `
  ${i18nPrelude(sp, 'ko')}
  ${body('fmtEur')}
  ${body('aggregateCacvBySa')}
  ${body('buildCacvSections')}
  return { aggregateCacvBySa, buildCacvSections, fmtEur };`);
const R = fn(A);

const row = (sa, product, month, v) => ({
  values: { Solution_Area_ID: 'X', Logical_Product_ID: 'Y', Month: `${month}-01`, Monthly_CACV_EUR_Budget_Current_Year_Financial_Restricted: v },
  labels: { Solution_Area_ID: sa, Logical_Product_ID: product },
});
const rows = [];
['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].forEach((m, i) => {
  rows.push(row('BAIP - Data & AI', 'SAP Business Data Cloud', m, 17000 + 180 * i));
  rows.push(row('BAIP - Data & AI', 'SAP AI Units', m, 0));
  rows.push(row('BAIP - Technology Foundation', 'SAP Integration Suite', m, 500));
});

console.log('[1] aggregateCacvBySa');
const bySa = R.aggregateCacvBySa(rows);
t('SA 2개', Object.keys(bySa).length === 2);
t('SA 합계 월별', bySa['BAIP - Data & AI'].totalsByMonth['2026-10'] === 17900);
t('제품별 월별', bySa['BAIP - Data & AI'].products['SAP Business Data Cloud']['2026-05'] === 17000);
t('같은 SA·제품·월 중복 행은 합산', R.aggregateCacvBySa([row('S', 'P', '2026-01', 1), row('S', 'P', '2026-01', 2)]).S.totalsByMonth['2026-01'] === 3);
t('label 없으면 raw value 폴백', Object.keys(R.aggregateCacvBySa([{ values: { Solution_Area_ID: 'SADA', Logical_Product_ID: 'P1', Month: '2026-01', Monthly_CACV_EUR_Budget_Current_Year_Financial_Restricted: 5 } }]))[0] === 'SADA');

console.log('[2] buildCacvSections — 1레벨·드릴다운 제거');
const secs = R.buildCacvSections(bySa);
const da = secs.find(s => s.sa === 'BAIP - Data & AI');
t('SA별 섹션', secs.length === 2 && da && da.title === 'cACV — BAIP - Data & AI');
t('드릴다운(detail) 없음', secs.every(s => !s.detail));
t('1레벨 kv 카드 없음', secs.every(s => !s.blocks.some(b => b.kind === 'kv')));
t('"클릭하여 추이" 안내 문구 없음', !JSON.stringify(secs).includes('클릭하여'));
t('SA 합계가 큰 순서', secs[0].sa === 'BAIP - Data & AI');

console.log('[3] SA 통합 트렌드 차트');
const main = da.blocks.find(b => b.kind === 'chart' && !b.compact);
t('메인 차트 = line', main && main.mode === 'line');
t('라벨 = 관측 6개월 + 예측 3개월', main.labels.length === 9 && main.labels[6] === '2026-11' && main.labels[8] === '2027-01');
const actual = main.series.find(s => s.role === 'actual');
const fc = main.series.find(s => s.role === 'forecast');
const band = main.series.find(s => s.role === 'band');
t('실측: 예측 구간은 null', actual.values.slice(0, 6).every(v => typeof v === 'number') && actual.values.slice(6).every(v => v === null));
t('실측에 MoM diff(점 색용) — 첫 달 null', Array.isArray(actual.diff) && actual.diff[0] === null && actual.diff[1] > 0);
t('예측: 점선(dashed) + 마지막 실측점에서 이어짐', fc.dashed === true && fc.values[5] === 17900 && fc.values.slice(0, 5).every(v => v === null));
t('예측값 = linregForecast', Math.abs(fc.values[6] - A.linregForecast(bySa['BAIP - Data & AI'].totalsByMonth, 3).points[0].yhat) < 1e-6);
t('밴드: lo/hi 배열, 마지막 실측점 = 실측값(폭 0에서 시작)', band && band.lo[5] === 17900 && band.hi[5] === 17900 && band.lo.slice(0, 5).every(v => v === null));
t('밴드: 예측 구간 lo ≤ yhat ≤ hi', [6, 7, 8].every(i => band.lo[i] <= fc.values[i] && fc.values[i] <= band.hi[i]));

console.log('[4] 추세 요약(부제)');
t('부제에 최근 합계·월', da.subtitle.includes('€17,900') && da.subtitle.includes('2026-10'));
t('부제에 MoM %', /MoM [+▲▼-]?[+-]?\d/.test(da.subtitle) || da.subtitle.includes('MoM'));
t('부제에 3개월 추세 화살표', /[↗→↘]/.test(da.subtitle));
t('부제에 다음달 예측 + R²', da.subtitle.includes('예측') && da.subtitle.includes('R²'));

console.log('[5] 서비스별 미니 추이');
const svcTexts = da.blocks.filter(b => b.kind === 'text' && b.service);
t('서비스 2개 모두 노출(최근값 큰 순)', svcTexts.length === 2 && svcTexts[0].service === 'SAP Business Data Cloud');
const mini = da.blocks.filter(b => b.kind === 'chart' && b.compact);
t('값 있는 서비스는 미니 차트(compact)', mini.length === 1 && mini[0].series[0].label === 'SAP Business Data Cloud');
t('€0 서비스는 차트 없이 "미사용" 표기', svcTexts[1].text.includes('€0') && svcTexts[1].text.includes('미사용'));

console.log('[6] 소표본 경고');
const few = R.buildCacvSections(R.aggregateCacvBySa([row('S', 'P', '2026-09', 100), row('S', 'P', '2026-10', 110)]));
t('관측 ≤3개월 → 부제에 "참고용" 명시', few[0].subtitle.includes('참고용'));
const one = R.buildCacvSections(R.aggregateCacvBySa([row('S', 'P', '2026-10', 100)]));
t('단일 월 → 밴드 없음(throw 없음)', one.length === 1 && !one[0].blocks.find(b => b.kind === 'chart' && !b.compact).series.some(s => s.role === 'band'));

const zero = R.buildCacvSections(R.aggregateCacvBySa([row('TF', 'SAP Integration Suite', '2026-09', 0), row('TF', 'SAP Integration Suite', '2026-10', 0), row('DA', 'BDC', '2026-10', 100)]));
const zs = zero.find(s => s.sa === 'TF');
t('전 기간 €0 SA → 차트 없음 + "미사용" 부제 + 서비스 텍스트', zs && !zs.blocks.some(b => b.kind === 'chart') && zs.subtitle.includes('미사용') && zs.blocks[0].text.includes('€0'));
t('전 기간 €0 SA 는 뒤로 정렬', zero[zero.length - 1].sa === 'TF');

const spike = R.buildCacvSections(R.aggregateCacvBySa(['2026-01','2026-02','2026-03','2026-04','2026-05','2026-06'].map((m, i) => row('S', 'P', m, [100, 300, 100, 110, 105, 112][i]))));
t('R² 낮음 → 부제 "추세 불명확 … 참고용"', spike[0].subtitle.includes('추세 불명확') && spike[0].subtitle.includes('참고용'));

const bad = R.buildCacvSections(R.aggregateCacvBySa([row('S', 'P', '2026-01', 100), row('S', 'P', '2026-02', 110), row('S', 'P', '2026-03', 'bad')]));
t('(Codex MEDIUM) 비숫자 값 → 버림, NaN 없음, 라벨 중복 없음', !JSON.stringify(bad).includes('NaN') && new Set(bad[0].blocks[0].labels).size === bad[0].blocks[0].labels.length);
const allBad = R.aggregateCacvBySa([row('S', 'P', '2026-01', 'x')]);
t('(Codex MEDIUM) 전부 비숫자 → SA 자체 없음("미사용" 오표기 금지)', Object.keys(allBad).length === 0);
const cl = R.buildCacvSections(R.aggregateCacvBySa(['2026-01','2026-02','2026-03','2026-04'].map((m, i) => row('S', 'P', m, [300, 200, 100, 50][i]))));
t('(Codex MEDIUM) 예측구간은 하한~상한 명시(대칭 ± 아님)', /\(€[\d,]+~€[\d,]+/.test(cl[0].subtitle) && !cl[0].subtitle.includes('±'));
const gap = R.buildCacvSections(R.aggregateCacvBySa([row('S', 'P', '2026-01', 100), row('S', 'P', '2026-04', 130)]));
t('(Codex MEDIUM) 결측월을 달력 빈칸(null)으로 채움', gap[0].blocks[0].labels.slice(0, 4).join() === '2026-01,2026-02,2026-03,2026-04' && gap[0].blocks[0].series[0].values[1] === null);
const stl = R.buildCacvSections(R.aggregateCacvBySa([row('S', 'Old', '2026-01', 900), row('S', 'New', '2026-02', 100)]));
t('(Codex MEDIUM) stale 서비스는 "최근 관측 YYYY-MM" 표기 + 뒤로', stl[0].blocks.filter(b => b.service)[0].service === 'New' && stl[0].blocks.filter(b => b.service).some(b => b.text.includes('최근 관측 2026-01')));

console.log('[7] 배선');
t('index.html: cacv-analytics.js 를 sidepanel.js 보다 먼저 로드', html.indexOf('cacv-analytics.js') > 0 && html.indexOf('cacv-analytics.js') < html.indexOf('src="sidepanel.js"'));
const rc = body('renderCACV');
t('renderCACV 가 aggregate + build 사용', /aggregateCacvBySa\(/.test(rc) && /buildCacvSections\(/.test(rc));
const rcb = body('renderChartBlock');
t('renderChartBlock: dashed → borderDash', /borderDash/.test(rcb));
t('renderChartBlock: band → fill 채움', /fill:\s*'-1'/.test(rcb));
t('renderChartBlock: diff → 점 색(상승/하락)', /pointBackgroundColor/.test(rcb));
t('renderChartBlock: compact → 축·범례 숨김', /compact/.test(rcb));

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
