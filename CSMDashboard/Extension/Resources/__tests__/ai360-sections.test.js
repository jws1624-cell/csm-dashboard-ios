// ai360-sections.test.js — AI360 탭 재구성(2026-12-09): 어디에 얼마나 + AI Units 소진 추이
//   실측 근거(LG Innotek 1234020 / HMC 1099120 / Samsung 163611, 2026-12-09):
//   - usage 스냅샷 최신월(2026-10)은 집계 중 → ONE360 규칙대로 직전월(2026-09) 기준
//   - 같은 월 AI Units 차감·Consumed ACV 도 미게시(0/€1) → 컷오프를 usage 집계 중 월에 맞춤
//   - BILL_METRIC_NAME null 행 = AI Units 기본 메트릭(LPR1158 Requests / LPR1209 Users)
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../ai360-sections.js');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const NOW = new Date(2026, 11, 9);
const U = (m, type, feat, n) => ({ values: { SNAPSHOT_MONTH: m, AI_TYPE: type, AI_FEATURE: feat, TRAFFIC: n } });
const C = (m, c, a) => ({ values: { month: `${m}-01`, 'consumed-acv-1': c, 'active-acv-1': a } });
const B = (m, name, used, ch, uom = 'Requests') => ({ values: { BILL_FROM_DATE: `${m}-01`, BILL_METRIC_NAME: name, BILL_USAGE: used, CHARGES_UNITS: ch, BILL_USAGE_UNIT_OF_MEASUREMENT: uom } });

const data = {
  usage: [
    U('2026-07', 'AI Features', 'Doc Grounding', 8000), U('2026-08', 'AI Features', 'Doc Grounding', 8667), U('2026-09', 'AI Features', 'Doc Grounding', 9750), U('2026-10', 'AI Features', 'Doc Grounding', 900),
    U('2026-08', 'Joule', 'Joule Interactions', 587), U('2026-09', 'Joule', 'Joule Interactions', 333),
    U('2026-09', 'AI Agents', 'Agent Basic', 173),
    U('2026-07', 'Joule', 'Joule Disamb', 50), U('2026-08', 'Joule', 'Joule Disamb', 40),
    U('2026-08', 'BTP AI Services', 'AI Core', 20), U('2026-09', 'BTP AI Services', 'AI Core', 60),
  ],
  consumedAcv: [C('2026-06', 47.63, 6813), C('2026-07', 9.64, 6813), C('2026-08', 4.85, 6795), C('2026-09', 486.47, 6795), C('2026-10', 1.05, 6795)],
  unitsCharged: [B('2026-08', 'Doc Grounding', 100, 177), B('2026-09', null, 42, 2), B('2026-09', 'Doc Grounding', 120, 175), B('2026-10', 'Doc Grounding', 0, 0), B('2026-11', null, 5, 2)],
  contracts: [{ values: { MATERIAL: 'AI Units', ITEM_PAST_CURRENT_FUTURE: 'Current', ACTIVE_ACV_RESTRICTED: 88643.71, TYPE_SKU: 'Premium' } },
              { values: { MATERIAL: 'AI Units', ITEM_PAST_CURRENT_FUTURE: 'Future', ACTIVE_ACV_RESTRICTED: 0 } }],
  activeAcv: [{ values: { 'total-active-acv-selected-customer-1': 207474.86, 'total-active-average-acv-overall-customer-1': 116748 } }],
  adoption: null, // 서버 장애(NucleusViewNotMaterializedException)
};
const r = M.buildAi360Sections(data, { lang: 'ko', now: NOW });
const [us, un, ct, ad, det] = r.sections;

console.log('[1] 어디에 얼마나 — 기준월·유형·기능 순위·신호');
t('섹션 순서: 활용 → 소진 → 계약 → Adoption → 상세', us.title.includes('어디에 얼마나') && un.title.includes('AI Units') && ct.title === 'AI 계약' && ad.title === 'AI Adoption' && det.title.includes('상세'));
t('기준월 = 직전월(2026-09), 최신월 집계 중 명시', us.subtitle.startsWith('2026-09 기준') && us.subtitle.includes('2026-10 집계 중'));
t('총 호출 = 9750+333+173+60 = 10,316', us.subtitle.includes('10,316'));
const stack = us.blocks.find(b => b.kind === 'chart' && b.stacked);
t('AI 유형별 누적 막대(월 4개, 유형 4개)', stack && stack.labels.length === 4 && stack.series.length === 4);
const lines = us.blocks.filter(b => b.kind === 'text' && b.feature);
t('기능 순위: 호출 많은 순', lines[0].feature === 'Doc Grounding');
t('신규 신호(이전 월 0)', lines.find(l => l.feature === 'Agent Basic').text.includes('신규'));
t('급증 신호(+200%, 직전 ≥10)', lines.find(l => l.feature === 'AI Core').text.includes('급증'));
t('사용 중단 신호(직전>0, 기준월 0)', lines.find(l => l.feature === 'Joule Disamb').text.includes('사용 중단'));
t('급감 아님 -43%(기준 -50%)', !lines.find(l => l.feature === 'Joule Interactions').text.includes('급감'));
const minis = us.blocks.filter(b => b.kind === 'chart' && b.compact);
t('미니 추이: 사용 중 기능만, 제목 = 기능명', minis.length === 4 && minis.every(m => m.title) && !minis.some(m => m.title === 'Joule Disamb'));

console.log('[2] AI Units 소진 추이');
t('컷오프 = usage 집계 중 월(2026-10 이후 제외)', un.subtitle.startsWith('2026-09 기준') && un.subtitle.includes('2026-10 이후'));
const kv = un.blocks.find(b => b.kind === 'kv').rows;
t('계약 ACV = Current AI Units 만', kv.find(x => x.label.includes('계약')).value === '€88,644');
t('소진율 2026-09 = 486.47/6795 = 7.2%', kv.find(x => x.label === '소진율').value === '7.2%');
t('직전 월이 Active 의 1% 미만이면 MoM 미표시(+9930% 노이즈 제거)', !kv.find(x => x.label.startsWith('Consumed')).value.includes('전월'));
t('저활용 경고', un.blocks.some(b => b.kind === 'text' && b.text.includes('저활용')));
const main = un.blocks.find(b => b.kind === 'chart' && !b.stacked);
t('Consumed/Active(점선)/예측(점선)', main && main.series[0].label === 'Consumed ACV' && main.series[1].dashed && main.series.some(s => s.tone === 'forecast'));
t('예측 라벨은 기준월 다음부터(2026-10~)', main.labels.slice(-3)[0] === '2026-10');
const ub = un.blocks.find(b => b.kind === 'chart' && b.stacked);
t('기능별 AI Units 누적 막대, 이름 없는 행 = "AI Units (Requests)"', ub && ub.series.some(s => s.label === 'AI Units (Requests)') && !ub.labels.includes('2026-11'));

console.log('[3] 실패 섹션만 제외');
t('Adoption null → "조회 실패 — 서버 오류로 이 섹션만 제외"', ad.subtitle.includes('이 섹션만 제외') && ad.blocks.length === 0);
const allFail = M.buildAi360Sections({ usage: null, consumedAcv: null, unitsCharged: null, contracts: null, activeAcv: null, adoption: null }, { lang: 'ko', now: NOW });
t('전부 실패해도 throw 없이 섹션별 실패 표기', allFail.sections.every(s => !s.subtitle || /실패|없음/.test(s.subtitle)));
const noUnits = M.buildAi360Sections({ usage: data.usage, consumedAcv: [], unitsCharged: [], contracts: [], activeAcv: [], adoption: [] }, { lang: 'ko', now: NOW });
t('AI Units 데이터 없음(삼성형)', noUnits.sections[1].subtitle.includes('데이터 없음'));

console.log('[4] 다국어 — 화면 문구 전부 언어 설정');
const en = M.buildAi360Sections(data, { lang: 'en', now: NOW }).sections;
const ja = M.buildAi360Sections(data, { lang: 'ja', now: NOW }).sections;
const hangul = /[가-힣]/;
t('en: 한글 없음', !hangul.test(JSON.stringify(en)));
t('ja: 한글 없음 + 일본어 제목', !hangul.test(JSON.stringify(ja)) && ja[0].title.includes('AI活用'));
t('4개 언어 키 동일', ['en', 'ja', 'zh'].every(l => Object.keys(M.STR[l]).sort().join() === Object.keys(M.STR.ko).sort().join()));

console.log('[5] Insight 입력 — 화면 표기 숫자와 일치');
const ins = r.insight;
t('aiUsage + aiUnits 2개', ins.length === 2 && ins[0].part === 'aiUsage' && ins[1].part === 'aiUnits');
t('aiUsage: totalCalls 10316, 기능 신호 포함', ins[0].totalCalls === 10316 && ins[0].features.some(f => f.signal === 'new'));
t('aiUnits: burnPct 7.2, status under, momPct null', ins[1].burnPct === 7.2 && ins[1].status === 'under' && ins[1].momPct === null);
t('NaN 없음', !JSON.stringify(r).includes('NaN'));

console.log('[6] 배선');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'popup.html'), 'utf8');
const ra = (sp.match(/function renderAI360\(\) \{[\s\S]*?\n\}/) || [''])[0];
t('renderAI360 → Ai360Sections + Insight(ai360)', /Ai360Sections\.buildAi360Sections\(_ai360All/.test(ra) && /requestUsageInsight\('ai360', 'ai360Tab'/.test(ra));
t('index.html: cacv-analytics 다음 ai360-sections 로드', html.indexOf('ai360-sections.js') > html.indexOf('cacv-analytics.js'));
t('buildChartConfig: stacked·title 지원', /block\.stacked/.test(sp) && /block\.title/.test(sp));
t('언어 변경 시 AI360 재렌더', /_accountDetailTab === 'ai360' && _ai360All\) renderAI360\(\)/.test(sp));
t('Insight 탭 키 ai360', /kind === 'ai360' \? 'ai360'/.test(sp));


console.log('[7] Codex 2차');
{
  const gap = M.usageModel([U('2026-07','AI Features','F',10), U('2026-08','AI Features','F',20), U('2026-10','AI Features','F',5)]);
  t('관측월 기준: 7·8·10 → 기준 8월(빈 9월 아님), 중단 신호 없음', gap.base === '2026-08' && gap.partial === '2026-10' && !gap.list.some(f => f.flag === 'stopped'));
  const nu = M.buildAi360Sections({ usage: [], consumedAcv: [C('2026-08', 480, 6800), C('2026-09', 500, 6800), C('2026-10', 1, 6800)], unitsCharged: [], contracts: [], activeAcv: [], adoption: [] }, { lang: 'ko', now: NOW });
  t('usage 없음 → 기본 컷오프 당월-2(10월 제외), 기준 9월', nu.sections[1].subtitle.startsWith('2026-09 기준') && nu.sections[1].subtitle.includes('2026-10 이후'));
  const pf = M.buildAi360Sections({ ...data, consumedAcv: null }, { lang: 'ko', now: NOW });
  t('Consumed ACV 실패 + 차감 성공 → 부분 실패 표기', pf.sections[1].subtitle.includes('일부 데이터 조회 실패'));
  const sp2 = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
  t('기간 변경: Downtime 탭이면 재렌더만 + Cases stale', /_casesPeriodStale = true;\s*renderDowntime\(\);\s*return;/.test(sp2));
  t('언어 변경 시 Downtime 재렌더', /_accountDetailTab === 'downtime' && _downtimeAll\) renderDowntime\(\)/.test(sp2));
  t('truncated 경고 insertAdjacentHTML', /insertAdjacentHTML\('beforeend', ` <span class="dt-count" style="color:#c26b00">/.test(sp2));
}


console.log('[9] Codex 3차');
{
  t('Insight: 화면 표시 Joule 비중만(유형별 % 없음)', r.insight[0].jouleSharePct === Math.round(333 / 10316 * 1000) / 10 && r.insight[0].sharePctByType === undefined);
  const curP = M.buildAi360Sections({ usage: [U('2026-10','AI Features','F',5), U('2026-11','AI Features','F',6), U('2026-12','AI Features','F',1)],
    consumedAcv: [C('2026-10', 100, 1000), C('2026-11', 120, 1000), C('2026-12', 1, 1000)], unitsCharged: [], contracts: [], activeAcv: [], adoption: [] }, { lang: 'ko', now: NOW });
  t('집계 중 월=당월이면 컷오프=당월(10·11월 유지, 기준 11월)', curP.sections[1].subtitle.startsWith('2026-11 기준'));
  const spX = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
  t('loadAI360: 전부 실패 캐시는 재조회', /AI360_WHICH\.every\(w => _ai360All\[w\] === null\)\) \{/.test(spX));
  if (/function renderReport/.test(spX)) t('Report: 잘린 Downtime 이 선택 분기를 못 덮으면 실패 처리', /dtTruncatedForQuarter/.test(spX) && /\(to\.downtime \|\| dtTruncatedForQuarter\)/.test(spX));
}

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
