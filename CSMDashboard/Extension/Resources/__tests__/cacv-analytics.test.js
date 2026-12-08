'use strict';
// cacv-analytics.test.js — cACV 고급 트렌드 순수함수 테스트 (설계문서 DESIGN_cACV_AI_INSIGHT.md §3 작업 A, §5)
// 대상: sidepanel/cacv-analytics.js — monthlyDiff / linregForecast / usageRatio / summarizeForInsight
// 원칙: 값 계산은 전부 코드(이 모듈). LLM(작업 B)은 summarizeForInsight 결과의 숫자만 인용.
const assert = require('assert');
const A = require('../cacv-analytics.js');

let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const near = (a, b, eps = 1e-6) => a != null && b != null && Math.abs(a - b) <= eps;

// ── [0] 월 키 유틸 ────────────────────────────────────────────────────
console.log('[0] 월 키 유틸');
t('nextMonth 2026-12 → 2027-01', A.nextMonth('2026-12') === '2027-01');
t('nextMonth 2026-01 → 2026-02', A.nextMonth('2026-01') === '2026-02');
t('monthIndex 차이 = 개월 수', A.monthIndex('2027-01') - A.monthIndex('2026-10') === 3);
t('잘못된 키 → null', A.monthIndex('2026-13') === null && A.monthIndex('abc') === null);

// ── [1] monthlyDiff ──────────────────────────────────────────────────
console.log('[1] monthlyDiff');
{
  const d = A.monthlyDiff({ '2026-03': 120, '2026-01': 100, '2026-02': 110 });
  t('월 오름차순 정렬', d.map(x => x.month).join() === '2026-01,2026-02,2026-03');
  t('첫 달: deltaAbs/deltaPct = null', d[0].deltaAbs === null && d[0].deltaPct === null);
  t('2월: +10 / +10%', d[1].deltaAbs === 10 && near(d[1].deltaPct, 10));
  t('3월: +10 / +9.0909%', d[2].deltaAbs === 10 && near(d[2].deltaPct, 100 / 11));
}
{
  const d = A.monthlyDiff({ '2026-01': 0, '2026-02': 50, '2026-03': 0 });
  t('전월 0 → deltaAbs 는 계산, deltaPct = null(∞ 금지)', d[1].deltaAbs === 50 && d[1].deltaPct === null);
  t('0으로 급락: -100%', d[2].deltaAbs === -50 && near(d[2].deltaPct, -100));
}
{
  const d = A.monthlyDiff({ '2026-01': 100, '2026-03': 130 });
  t('결측월(2월 없음): 3월 diff = null (건너뛴 달과 비교 안 함)', d.length === 2 && d[1].deltaAbs === null && d[1].deltaPct === null);
  t('결측은 0으로 채우지 않음(점 2개 그대로)', d[1].value === 130);
}
{
  const d = A.monthlyDiff({ '2026-01': 100, '2026-02': null, '2026-03': 'x', '2026-04': 120 });
  t('null/숫자 아닌 값은 결측 취급', d.length === 2 && d[1].month === '2026-04' && d[1].deltaAbs === null);
}
{
  const d = A.monthlyDiff({ '2026-01': -100, '2026-02': -50 });
  t('음수 기준(크레딧 등): 분모는 |전월| → +50%', near(d[1].deltaPct, 50));
}
t('빈 입력 → []', A.monthlyDiff({}).length === 0 && A.monthlyDiff(null).length === 0);

// ── [2] linregForecast — 정확도 ───────────────────────────────────────
console.log('[2] linregForecast 정확도');
{
  // 알려진 직선 y = 1000 + 50·i (i = 0..11), 2026-01 ~ 2026-12
  const map = {};
  for (let i = 0; i < 12; i++) map[`2026-${String(i + 1).padStart(2, '0')}`] = 1000 + 50 * i;
  const f = A.linregForecast(map, 3);
  t('완전 직선: slope = 50', near(f.slope, 50));
  t('완전 직선: intercept = 1000 (첫 관측월 기준 x=0)', near(f.intercept, 1000));
  t('완전 직선: r2 = 1', near(f.r2, 1));
  t('완전 직선: residualStd = 0', near(f.residualStd, 0));
  t('예측 3개월: 2027-01~03', f.points.map(p => p.month).join() === '2027-01,2027-02,2027-03');
  t('예측값 = 1600, 1650, 1700', near(f.points[0].yhat, 1600) && near(f.points[1].yhat, 1650) && near(f.points[2].yhat, 1700));
  t('잔차 0 → 밴드 폭 0 (lo = hi = yhat)', f.points.every(p => near(p.lo, p.yhat) && near(p.hi, p.yhat)));
  t('관측 12개 → lowConfidence=false', f.lowConfidence === false && f.n === 12);
}
{
  // 잡음 있는 데이터: 알려진 최소제곱 해
  // x=0..4, y=[2,4,5,4,5] → slope 0.6, intercept 2.8, r2 = 0.6
  const f = A.linregForecast({ '2026-01': 2, '2026-02': 4, '2026-03': 5, '2026-04': 4, '2026-05': 5 }, 3, { floor: null });
  t('최소제곱 slope = 0.6', near(f.slope, 0.6));
  t('최소제곱 intercept = 2.8', near(f.intercept, 2.8));
  t('r2 = 0.6', near(f.r2, 0.6));
  // SSres = 2.4, df = 3 → s = sqrt(0.8)
  t('residualStd = sqrt(SSres/(n-2)) = sqrt(0.8)', near(f.residualStd, Math.sqrt(0.8)));
  const w = f.points.map(p => p.hi - p.lo);
  t('오차밴드 폭: 멀어질수록 단조 증가', w[0] > 0 && w[1] > w[0] && w[2] > w[1]);
  t('밴드는 yhat 대칭', f.points.every(p => near(p.yhat - p.lo, p.hi - p.yhat)));
  t('예측 6월 yhat = 2.8 + 0.6·5 = 5.8', near(f.points[0].yhat, 5.8));
}
{
  // 결측월: x 는 달력 개월 수 기준(인덱스 아님)
  const f = A.linregForecast({ '2026-01': 100, '2026-02': 110, '2026-04': 130, '2026-05': 140 }, 1);
  t('결측월 있어도 달력 기준 x → slope = 10', near(f.slope, 10));
  t('다음 달 = 마지막 관측월 + 1 (2026-06)', f.points[0].month === '2026-06' && near(f.points[0].yhat, 150));
}

// ── [3] linregForecast — 엣지 ─────────────────────────────────────────
console.log('[3] linregForecast 엣지');
{
  const f = A.linregForecast({ '2026-01': 500, '2026-02': 500, '2026-03': 500, '2026-04': 500, '2026-05': 500 }, 2);
  t('상수열: slope = 0', near(f.slope, 0));
  t('상수열: r2 = 1 (분산 0 이고 잔차 0)', near(f.r2, 1));
  t('상수열: 예측 = 500, 밴드 0', f.points.every(p => near(p.yhat, 500) && near(p.lo, 500) && near(p.hi, 500)));
  t('상수열: NaN 없음', [f.slope, f.intercept, f.r2, f.residualStd].every(Number.isFinite));
}
{
  const f = A.linregForecast({ '2026-07': 300 }, 3);
  t('단일점: slope = 0, 예측 = 300 평탄', near(f.slope, 0) && f.points.every(p => near(p.yhat, 300)));
  t('단일점: r2/residualStd = null(계산 불가), 밴드 null', f.r2 === null && f.residualStd === null && f.points.every(p => p.lo === null && p.hi === null));
  t('단일점: lowConfidence=true', f.lowConfidence === true && f.n === 1);
}
{
  const f2 = A.linregForecast({ '2026-01': 100, '2026-02': 200 }, 1);
  t('2점: 직선은 계산(slope 100)', near(f2.slope, 100));
  t('2점: 자유도 0 → residualStd/밴드 null', f2.residualStd === null && f2.points[0].lo === null);
  t('2점: lowConfidence=true', f2.lowConfidence === true);
  const f3 = A.linregForecast({ '2026-01': 100, '2026-02': 120, '2026-03': 110 }, 1);
  t('3점: lowConfidence=true (관측 2~3개월)', f3.lowConfidence === true && f3.residualStd !== null);
  const f4 = A.linregForecast({ '2026-01': 100, '2026-02': 120, '2026-03': 110, '2026-04': 130 }, 1);
  t('4점: lowConfidence=false', f4.lowConfidence === false);
}
t('빈 입력 → null', A.linregForecast({}, 3) === null && A.linregForecast(null, 3) === null);
{
  const f = A.linregForecast({ '2026-01': 300, '2026-02': 200, '2026-03': 100, '2026-04': 50 }, 3);
  t('하락 추세: 예측/하한은 0 미만으로 안 내려감(기본 floor=0)', f.points.every(p => p.yhat >= 0 && (p.lo === null || p.lo >= 0)));
  const g = A.linregForecast({ '2026-01': 300, '2026-02': 200, '2026-03': 100, '2026-04': 50 }, 3, { floor: null });
  t('floor:null 이면 음수 예측 허용(크레딧 등)', g.points[2].yhat < 0);
}
{
  const map = {};
  for (let i = 0; i < 24; i++) { const y = 2025 + Math.floor(i / 12); map[`${y}-${String((i % 12) + 1).padStart(2, '0')}`] = i < 12 ? 9999 : 100 + i; }
  const f = A.linregForecast(map, 1, { window: 12 });
  t('window=12: 최근 12개월만 회귀(과거 이상치 배제)', f.n === 12 && near(f.slope, 1));
}
{
  const f = A.linregForecast({ '2025-10': 0, '2025-11': 0, '2026-01': 0, '2026-02': 100, '2026-03': 110, '2026-04': 120, '2026-05': 130 }, 1);
  t('앞쪽 연속 0(계약 전) 제외 → 시작 후 4개월만 회귀(slope 10, r2 1)', f.n === 4 && near(f.slope, 10) && near(f.r2, 1));
  const g = A.linregForecast({ '2026-01': 0, '2026-02': 100, '2026-03': 0, '2026-04': 100 }, 1);
  t('중간의 0은 유지(실제 0 소비)', g.n === 3);
  const z = A.linregForecast({ '2026-01': 0, '2026-02': 0, '2026-03': 0, '2026-04': 0 }, 1);
  t('전 구간 0 → 제외하지 않음(상수 0, n=4)', z.n === 4 && near(z.points[0].yhat, 0));
  const tiny = A.linregForecast({ '2025-12': 1, '2026-01': 0.5, '2026-02': 10000, '2026-03': 11000, '2026-04': 12000, '2026-05': 13000 }, 1);
  t('앞쪽 거의 0(최대의 1% 미만, 예: €1) 도 계약 전으로 제외', tiny.n === 4 && near(tiny.slope, 1000));
  const off = A.linregForecast({ '2026-01': 0, '2026-02': 0, '2026-03': 100, '2026-04': 200 }, 1, { trimLeadingZeros: false });
  t('trimLeadingZeros:false 면 전체 사용', off.n === 4);
}
{
  const f = A.linregForecast({ '2026-01': 100, '2026-02': 300, '2026-03': 100, '2026-04': 110, '2026-05': 105, '2026-06': 112 }, 1);
  t('R² < 0.3(일회성 급등) → lowConfidence=true', f.r2 < 0.3 && f.lowConfidence === true);
}
{
  const w = A.linregForecast({ '2024-01': 5000, '2025-01': 100, '2026-01': 200 }, 1, { window: 2, trimLeadingZeros: false });
  t('(Codex LOW) window=달력 개월: 2개월이면 2026-01 하나만', w.n === 1);
  const s3 = A.summarizeForInsight({ label: 'X', totalsByMonth: { '2025-01': 100, '2025-06': 1000, '2026-12': 1000 }, products: {} });
  t('(Codex MEDIUM) 3개월 추세는 달력 3개월 안 관측만(몇 년 간격 → flat)', s3.trend3 === 'flat');
  const st = A.summarizeForInsight({ label: 'X', totalsByMonth: { '2026-01': 900, '2026-02': 100 },
    products: { Old: { '2026-01': 900 }, New: { '2026-02': 100 } } });
  t('(Codex MEDIUM) SA 최근월에 없는 서비스 = stale, 뒤로 정렬', st.products[0].name === 'New' && st.products[1].stale === true && st.products[1].lastMonth === '2026-01');
}
t('horizon=0 → points 없음', A.linregForecast({ '2026-01': 1, '2026-02': 2, '2026-03': 3, '2026-04': 4 }, 0).points.length === 0);

// ── [4] usageRatio ───────────────────────────────────────────────────
console.log('[4] usageRatio');
{
  const u = A.usageRatio({ '2026-01': 50, '2026-02': 120, '2026-03': 10 }, { '2026-01': 100, '2026-02': 100, '2026-03': 0 });
  t('월 정렬 + ratio = measured/subscribed·100', u.map(x => x.month).join() === '2026-01,2026-02,2026-03' && near(u[0].ratio, 50));
  t('초과 사용 120% → status=over', near(u[1].ratio, 120) && u[1].status === 'over');
  t('계약 0 → ratio=null(÷0 금지), status=no-entitlement', u[2].ratio === null && u[2].status === 'no-entitlement');
  t('50% → status=normal (과소 기준 미만 아님)', u[0].status === 'normal');
}
{
  const u = A.usageRatio({ '2026-01': 5 }, { '2026-01': 100, '2026-02': 100 });
  t('사용량 결측월: measured=null, ratio=null', u.length === 2 && u[1].measured === null && u[1].ratio === null);
  t('5% → status=under (업셀/미사용 신호)', u[0].status === 'under');
}
t('빈 입력 → []', A.usageRatio(null, null).length === 0);

// ── [5] summarizeForInsight ──────────────────────────────────────────
console.log('[5] summarizeForInsight');
{
  const s = A.summarizeForInsight({
    label: 'BAIP - Data & AI',
    totalsByMonth: { '2026-07': 17000, '2026-08': 17300, '2026-09': 17580, '2026-10': 17914 },
    products: {
      'SAP Business Data Cloud': { '2026-07': 17000, '2026-08': 17300, '2026-09': 17580, '2026-10': 17914 },
      'SAP AI Units': { '2026-07': 0, '2026-08': 0, '2026-09': 0, '2026-10': 0 },
    },
  });
  t('label/최근월/최근값', s.label === 'BAIP - Data & AI' && s.lastMonth === '2026-10' && s.lastValue === 17914);
  t('MoM = 17914-17580 / %', s.mom.abs === 334 && near(s.mom.pct, 334 / 17580 * 100));
  t('3개월 추세 up', s.trend3 === 'up');
  t('예측 다음달 1개 + r2 + lowConfidence', s.forecast && s.forecast.month === '2026-11' && typeof s.forecast.r2 === 'number' && s.forecast.lowConfidence === false);
  t('관측기간 from/to/개월수', s.period.from === '2026-07' && s.period.to === '2026-10' && s.period.months === 4);
  t('서비스별 요약 2개(최근값 큰 순)', s.products.length === 2 && s.products[0].name === 'SAP Business Data Cloud');
  t('0원 서비스 → zeroNow=true', s.products[1].zeroNow === true && s.products[1].lastValue === 0);
  t('원시 월별 배열을 싣지 않음(압축 요약)', !('totalsByMonth' in s) && s.products.every(p => !('series' in p)));
  t('numbers: 요약에 나온 모든 숫자 목록(작업B 날조가드용)', Array.isArray(s.numbers) && s.numbers.includes(17914) && s.numbers.includes(334));
  t('JSON 직렬화 가능(NaN/Infinity 없음)', !/NaN|Infinity/.test(JSON.stringify(s)));
}
{
  const s = A.summarizeForInsight({ label: 'X', totalsByMonth: { '2026-10': 500, '2026-09': 1000, '2026-08': 1000 }, products: {} });
  t('급락(-50%) → 3개월 추세 down + alerts 에 drop', s.trend3 === 'down' && s.alerts.includes('drop'));
}
{
  const s = A.summarizeForInsight({ label: 'X', totalsByMonth: { '2026-09': 1000, '2026-10': 0 }, products: {} });
  t('0으로 급락 → alerts zero', s.alerts.includes('zero'));
}
{
  const s = A.summarizeForInsight({ label: 'X', totalsByMonth: { '2026-10': 1000, '2026-09': 1005, '2026-08': 998 }, products: {} });
  t('±2% 이내 → flat', s.trend3 === 'flat');
}
{
  const s = A.summarizeForInsight({ label: 'X', totalsByMonth: {}, products: {} });
  t('빈 데이터 → empty=true, 예측 null, throw 없음', s.empty === true && s.forecast === null);
}
{
  const s = A.summarizeForInsight({ label: 'X', totalsByMonth: { '2026-10': 100 }, products: {},
    usage: { measured: { '2026-10': 130 }, subscribed: { '2026-10': 100 } } });
  t('사용률 입력 시 최근월 사용률 + over alert', near(s.usage.ratio, 130) && s.alerts.includes('over-usage'));
}

// ── [6] forecastLimitBreach (Consumption: 계약 한도 도달 예상) ─────────
console.log('[6] forecastLimitBreach');
{
  const used = { '2026-05': 50, '2026-06': 60, '2026-07': 70, '2026-08': 80 };
  const ent = { '2026-05': 100, '2026-06': 100, '2026-07': 100, '2026-08': 100 };
  const b = A.forecastLimitBreach(used, ent, 12);
  t('월 +10 증가, 한도 100 → 2026-10 도달 예상(2개월 후)', b && b.status === 'forecast' && b.month === '2026-10' && b.monthsAway === 2);
  t('한도 = 최근월 계약량', b.limit === 100);
  const over = A.forecastLimitBreach({ '2026-07': 90, '2026-08': 120 }, { '2026-07': 100, '2026-08': 100 }, 12);
  t('이미 초과 → status over(최근월)', over && over.status === 'over' && over.month === '2026-08');
  const flat = A.forecastLimitBreach({ '2026-05': 50, '2026-06': 50, '2026-07': 50, '2026-08': 50 }, ent, 12);
  t('평탄/하락 → null(도달 안 함)', flat === null);
  const far = A.forecastLimitBreach({ '2026-05': 10, '2026-06': 11, '2026-07': 12, '2026-08': 13 }, ent, 12);
  t('horizon(12개월) 안에 도달 안 하면 null', far === null);
  t('계약 0/없음 → null', A.forecastLimitBreach(used, { '2026-08': 0 }, 12) === null && A.forecastLimitBreach(used, {}, 12) === null);
  const lc = A.forecastLimitBreach({ '2026-07': 80, '2026-08': 95 }, { '2026-08': 100 }, 12);
  t('관측 2개월 → lowConfidence 전달', lc && lc.lowConfidence === true);
  const eq = A.forecastLimitBreach({ '2026-07': 90, '2026-08': 100 }, { '2026-08': 100 }, 12);
  t('정확히 100% = 초과 아님(도달) → over 아님', eq === null || eq.status !== 'over');
}

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
