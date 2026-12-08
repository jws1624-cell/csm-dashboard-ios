'use strict';
// consumption-render.test.js — Consumption 탭 재구성 (cACV 작업 A 와 같은 맥락, 2026-12-08)
//   1레벨 kv·드릴다운 제거 → SA 카드: 메트릭별 사용률(%) 통합 차트 + 100% 계약선 + 위험 요약,
//   메트릭별: 정확 수치(Used/Entitled, %, MoM, 추세) + 한도 초과/도달 예상 플래그 + 미니 차트(Used·Entitled 점선).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const A = require('../cacv-analytics.js');
function body(name) {
  const m = sp.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  return m[0];
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

const { i18nPrelude } = require('./test-i18n-prelude');
const R = new Function('CacvAnalytics', `
  ${i18nPrelude(sp, 'ko')}
  ${body('layoutKey')}
  ${body('fmtMonth')}
  ${body('buildConsumptionSections')}
  return { buildConsumptionSections, layoutKey };`)(A);
const NOW = new Date(2026, 11, 8); // 2026-12-08 — 테스트 데이터(05~10월)는 전부 완료월

const months = ['202605', '202606', '202607', '202608', '202609', '202610'];
const trendRows = (used, ent) => ({ rows: months.map((m, i) => ({ values: { CalendarMonthYYYYMM: m, No_Utilized_Max_: used[i], No_Entitled_Max_: ent[i] } })) });
const layout = [{
  sa: 'BAIP - Data & AI', saId: 'SADA.2026', list: [
    { saId: 'SADA.2026', v: { MetricID: 'CH19', MetricText: 'SAC BI Users' } },
    { saId: 'SADA.2026', v: { MetricID: 'CY475', MetricText: 'BDC Capacity Units' } },
    { saId: 'SADA.2026', v: { MetricID: 'CP285', MetricText: 'Datasphere' } },
    { saId: 'SADA.2026', v: { MetricID: 'CY220', MetricText: 'SAC Test Tenant', Unlimited_Entitlement_Flag: 'X' } },
  ],
}];
const trend = {
  'SADA.2026|CH19': trendRows([400, 420, 440, 460, 480, 500], [600, 600, 600, 600, 600, 600]),   // 83% · 증가 → 한도 도달 예상
  'SADA.2026|CY475': trendRows([900, 950, 1000, 1050, 1100, 1200], [1000, 1000, 1000, 1000, 1000, 1000]), // 120% 초과
  'SADA.2026|CP285': trendRows([10, 10, 11, 10, 10, 10], [100, 100, 100, 100, 100, 100]),          // 10% 저활용
  'SADA.2026|CY220': trendRows([1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0]),
};
const secs = R.buildConsumptionSections(layout, trend, NOW);
const s0 = secs[0];

console.log('[1] 구조 — 1레벨·드릴다운 제거');
t('SA 섹션 1개, 제목 유지', secs.length === 1 && s0.title === '사용량 — BAIP - Data & AI' && s0.group === 'consumption');
t('drilldown 없음', !s0.detail);
t('kv 카드·"클릭하여 추이" 없음', !s0.blocks.some(b => b.kind === 'kv') && !JSON.stringify(s0).includes('클릭하여'));

console.log('[2] SA 통합 사용률 차트');
const main = s0.blocks.find(b => b.kind === 'chart' && !b.compact);
t('메인 = line, 값 단위 pct', main && main.mode === 'line' && main.valueFmt === 'pct');
t('라벨 = YYYY-MM 6개월', main.labels.length === 6 && main.labels[0] === '2026-05');
const ch19 = main.series.find(s => s.label === 'SAC BI Users');
t('메트릭별 사용률 시리즈(%)', ch19 && Math.abs(ch19.values[5] - 500 / 600 * 100) < 1e-6);
t('무제한·계약 0 메트릭은 사용률 시리즈에서 제외', !main.series.some(s => s.label === 'SAC Test Tenant'));
const limit = main.series.find(s => s.role === 'limit');
t('100% 계약선(점선)', limit && limit.dashed === true && limit.values.every(v => v === 100));
t('시리즈별 색 구분(color)', main.series.filter(s => s.role !== 'limit').every(s => typeof s.color === 'string') && new Set(main.series.filter(s => s.role !== 'limit').map(s => s.color)).size === 3);

console.log('[3] 위험 요약(부제)');
t('부제: 기준월 + 초과·도달예상·저활용 개수', s0.subtitle.includes('2026-10 기준') && s0.subtitle.includes('한도 초과 1') && s0.subtitle.includes('도달 예상 1') && s0.subtitle.includes('저활용 1'));

console.log('[4] 메트릭별 라인 + 정렬');
const lines = s0.blocks.filter(b => b.kind === 'text' && b.metric);
t('메트릭 4개 모두 노출', lines.length === 4);
t('정렬: 초과 → 도달예상 → 사용률 높은 순 → 무제한', lines.map(l => l.metric).join() === 'CY475,CH19,CP285,CY220');
t('초과 메트릭: 정확 수치 + % + ⚠ 한도 초과', lines[0].text.includes('1,200 / 1,000') && lines[0].text.includes('120%') && lines[0].text.includes('한도 초과'));
t('증가 메트릭: 한도 도달 예상 YYYY-MM(N개월 후)', /한도 도달 예상 2026-1[12]|한도 도달 예상 2027-\d\d/.test(lines[1].text) && /개월 후/.test(lines[1].text));
t('저활용 메트릭: 저활용 표기', lines[2].text.includes('저활용'));
t('무제한: "무제한" 표기, % 없음', lines[3].text.includes('무제한') && !lines[3].text.includes('%'));
t('MoM 표기', lines[1].text.includes('MoM'));
const minis = s0.blocks.filter(b => b.kind === 'chart' && b.compact);
t('미니 차트: 무제한 제외 3개, Used + Entitled 점선', minis.length === 3 && minis.every(m => m.series.length === 2 && m.series[1].dashed === true));

console.log('[5] 엣지');
const empty = R.buildConsumptionSections([{ sa: 'X', saId: 'X', list: [{ saId: 'X', v: { MetricID: 'M1', MetricText: 'M1' } }] }], {}, NOW);
t('추이 없는 메트릭 → "월별 추이 없음" 텍스트, 차트 없음(throw 없음)', empty.length === 1 && empty[0].blocks.some(b => b.kind === 'text' && /추이 없음/.test(b.text)) && !empty[0].blocks.some(b => b.kind === 'chart'));
t('NaN 없음', !JSON.stringify(secs).includes('NaN'));

{
  // 진행 중 당월(2026-10, now=10/8): 10월 값 과소(25%) → 통계는 9월 기준, 차트엔 10월 포함
  const p = R.buildConsumptionSections([{ sa: 'S', saId: 'S', list: [{ saId: 'S', v: { MetricID: 'CU', MetricText: 'CU' } }] }],
    { 'S|CU': trendRows([4000, 4200, 4300, 4400, 4500, 1200], [10000, 10000, 10000, 10000, 10000, 10000]) }, new Date(2026, 9, 8));
  const line = p[0].blocks.find(b => b.metric === 'CU');
  t('당월 진행 중 → 통계는 직전 완료월(9월 4,500 / 45%)', line.text.includes('4,500 / 10,000') && line.text.includes('(45%)'));
  t('당월 과소값으로 MoM 급락·저활용 오판 안 함', !line.text.includes('-73') && !line.text.includes('저활용'));
  t('부제: "2026-09 기준 (2026-10 진행 중 제외)"', p[0].subtitle.includes('2026-09 기준') && p[0].subtitle.includes('2026-10 진행 중 제외'));
  t('차트에는 당월 포함', p[0].blocks.find(b => b.kind === 'chart' && !b.compact).labels.includes('2026-10'));
}

{
  const one = (rows, now = NOW) => R.buildConsumptionSections([{ sa: 'S', saId: 'S', list: [{ saId: 'S', v: { MetricID: 'M', MetricText: 'M' } }] }], { 'S|M': { rows } }, now)[0];
  const row = (m, u, e) => ({ values: { CalendarMonthYYYYMM: m, No_Utilized_Max_: u, No_Entitled_Max_: e } });
  const a = one([row('202609', 70, 100), row('202610', 80, 100), row('202611', null, 100)]);
  const la = a.blocks.find(b => b.metric === 'M').text;
  t('(Codex) null 사용량 = 결측: 0%·MoM -100%·저활용 둔갑 안 함 → 10월 80% 기준', la.includes('80 / 100') && !la.includes('-100') && !la.includes('저활용'));
  const b = one([row('202609', 70, 100), row('202610', 80, 100), row('202611', 90, null)]);
  const lb = b.blocks.find(bb => bb.metric === 'M').text;
  t('(Codex) 최근월 계약값 없음 → "— (계약값 없음)" 표기, 차트 유지', lb.includes('계약값 없음') && !lb.includes('/ 0') && b.blocks.some(bb => bb.kind === 'chart'));
  const c = one([row('202612', 10, 100)], new Date(2026, 11, 8));
  const lc = c.blocks.find(bb => bb.metric === 'M').text;
  t('(Codex) 당월 데이터만 → 진행 중(확정 전), 저활용 판정 보류', lc.includes('진행 중') && !lc.includes('저활용'));
  const d = one([row('202601', 10, 100), row('202602', 20, 100), row('202611', 20, 100)]);
  t('(Codex) 3개월 추세는 달력 기준(1·2월은 11월의 최근 3개월 밖) → →', d.blocks.find(bb => bb.metric === 'M').text.includes('→'));
  const e = one([row('202610', 0.004, 1), row('202611', 0.004, 1)]);
  t('(Codex LOW) 작은 값 유효숫자(0.004)', e.blocks.find(bb => bb.metric === 'M').text.includes('0.004'));
}

{
  const mk = (list, trend) => R.buildConsumptionSections([{ sa: 'S', saId: 'S', list }], trend, NOW)[0];
  const row = (m, u, e) => ({ values: { CalendarMonthYYYYMM: m, No_Utilized_Max_: u, No_Entitled_Max_: e } });
  const snap = mk([{ saId: 'S', v: { MetricID: 'M', MetricText: 'M', _ActualMeasured: 40, _Licensed: 100 } }], {});
  t('(Codex) 추이 없음 + 스냅샷 값 → "40 / 100 (40%) · 스냅샷 기준"', snap.blocks.find(b => b.metric === 'M').text.includes('40 / 100 (40%)') && snap.blocks.find(b => b.metric === 'M').text.includes('스냅샷 기준'));
  const mixed = mk([{ saId: 'S', v: { MetricID: 'OLD', MetricText: 'OLD' } }, { saId: 'S', v: { MetricID: 'NEW', MetricText: 'NEW' } }],
    { 'S|OLD': { rows: [row('202608', 110, 100), row('202609', 120, 100)] }, 'S|NEW': { rows: [row('202610', 50, 100), row('202611', 55, 100)] } });
  const old = mixed.blocks.find(b => b.metric === 'OLD').text;
  t('(Codex) 기준월(11월)보다 오래된 메트릭 → "2026-09 기준(이후 관측 없음)" 표기', old.includes('2026-09 기준'));
  t('(Codex) stale 메트릭은 위험 집계 제외(한도 초과 0)', !mixed.subtitle.includes('한도 초과'));
}

console.log('[6] 배선');
const rc = body('renderConsumption');
t('renderConsumption 이 buildConsumptionSections 사용', /buildConsumptionSections\(layout, trendByMetric\)/.test(rc));
t('BTP credit 섹션은 그대로 append', /appendUsageBasedSection\(sections, _consumptionAll\.usageBased, activeSaNames\)/.test(rc));
t('renderChartBlock: series.color 지원', /s\.color/.test(body('renderChartBlock')));

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
