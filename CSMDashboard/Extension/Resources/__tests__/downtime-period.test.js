// downtime-period.test.js — Downtime: 상단 기간(1/3/6개월) 필터 + 500행 페이징 + 이벤트 고유 집계 (2026-12-09)
//   실측(삼성 163611): 1년 = 1000행/835 이벤트(한 이벤트가 제품·DC별 여러 행). 단일 호출 limit 500 → 과거엔 500행에서 잘림(~5.5개월).
//   offset 페이징은 겹침 0·누락 0 확인(6개월 조회 534 = 1년 결과의 6개월 구간 534).
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const P = require('../downtime-payload');

let pass = 0, fail = 0;
function t(name, cond) { if (cond) { pass++; } else { fail++; console.log('  ✗ FAIL:', name); } }
const row = (id, start, extra = {}) => ({ values: { EVENT_ID: id, START_TST_GMT: start, ...extra } });

console.log('[1] periodFromDay — 상단 periodSelect(일수) → GMT 기준 시작일');
const NOW = new Date(Date.UTC(2026, 11, 9, 3, 0, 0)); // 2026-12-09T03:00Z
t('30일 → 2026-11-09', P.periodFromDay(30, NOW) === '2026-11-09');
t('90일 → 2026-09-10', P.periodFromDay(90, NOW) === '2026-09-10');
t('180일 → 2026-06-12', P.periodFromDay(180, NOW) === '2026-06-12');
t('잘못된 값 → null(필터 없음)', P.periodFromDay('abc', NOW) === null && P.periodFromDay(0, NOW) === null);

console.log('[2] filterRowsByPeriod — START_TST_GMT >= 시작일');
const rows = [row('A', '2026-12-01T01:00:00Z'), row('B', '2026-11-09T00:00:00Z'), row('C', '2026-11-08T23:59:00Z'), row('D', '')];
const f = P.filterRowsByPeriod(rows, '2026-11-09');
t('경계일 포함, 이전 제외, 시작시각 없는 행 제외', f.map(r => r.values.EVENT_ID).join() === 'A,B');
t('fromDay null → 원본 그대로', P.filterRowsByPeriod(rows, null).length === 4);

console.log('[3] uniqueEventCount — 한 이벤트 여러 행(제품·DC)은 1건');
const multi = [row('E1', 'x', { SYSTEM_ROLE: 'IAS' }), row('E1', 'x', { SYSTEM_ROLE: 'SAP ID Service' }), row('E2', 'x')];
t('행 3 → 이벤트 2', P.uniqueEventCount(multi) === 2);
t('EVENT_ID 없는 행은 행 단위로 셈', P.uniqueEventCount([row('', 'x'), row('', 'y')]) === 2);

console.log('[4] buildDowntimeRequest(offset) — 페이징');
const r0 = P.buildDowntimeRequest('163611');
const r1 = P.buildDowntimeRequest('163611', null, { offset: 500 });
t('기본 offset 0 / limit 500 유지', r0.payload.offset === 0 && r0.payload.limit === 500);
t('offset 500 전달', r1.payload.offset === 500 && r1.payload.limit === 500);
t('fromDay 미지정 시 기존 1년(하위호환)', JSON.stringify(r1.payload.filters).includes('${exp:currentDay-1y}'));
t('PAGE_SIZE/MAX_PAGES 노출', P.PAGE_SIZE === 500 && P.MAX_PAGES >= 6);

console.log('[5] iOS one360GetDowntime — offset 페이징 + truncated');
const spSrc = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const h = (spSrc.match(/async function one360GetDowntime\([\s\S]*?\n\}/) || [''])[0];
t('offset 반복 조회', /offset/.test(h) && /PAGE_SIZE/.test(h) && /MAX_PAGES/.test(h));
t('truncated 플래그 반환', /truncated/.test(h));
t('실패 캐시 재조회', /_downtimeAll\.rows === null/.test(spSrc));

console.log('[6] sidepanel — 기간 필터·고유 이벤트·다국어');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const rd = (sp.match(/function renderDowntime\(\) \{[\s\S]*?\n\}/) || [''])[0];
t('renderDowntime 이 periodSelect 기간 적용', /periodFromDay\(/.test(rd) && /filterRowsByPeriod\(/.test(rd) && /periodSelect/.test(rd));
t('요약 칩은 고유 이벤트 수', /uniqueEventCount\(/.test(rd));
t('하드코딩 한국어 제거(총 이벤트/SLA 관련/최근 1년/시작 시각)', !/'총 이벤트'|'SLA 관련'|최근 1년\)|시작 시각 내림차순|'전체'/.test(rd));
t('dtTotal/dtSla/dtNone/dtSort/dtPeriod 키 4개 언어', ['dtTotal', 'dtSla', 'dtNone', 'dtSort', 'dtPeriod'].every(k => (sp.match(new RegExp(`\\b${k}:`, 'g')) || []).length >= 4));
const dfl = (sp.match(/const DOWNTIME_FILTERS = \{[\s\S]*?\n\};/) || [''])[0];
t('DOWNTIME_FILTERS 라벨 하드코딩 한국어 없음', !/SLA 관련/.test(dfl));


console.log('[7] 조회 시작일 = 가장 오래된 Report 분기 1일(ext 동일)');
t('2026-12-09 → 2025-10-01', P.fetchFromDay(new Date(2026, 11, 9)) === '2025-10-01');
t('iOS one360GetDowntime 이 fetchFromDay 전달', /fromDay: DP\.fetchFromDay\(new Date\(\)\)/.test(h));

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
