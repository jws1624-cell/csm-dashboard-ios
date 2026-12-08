// cacv-analytics.js — cACV 고급 트렌드 순수함수 (DESIGN_cACV_AI_INSIGHT.md §3 작업 A)
//   전월대비 diff · 선형회귀 예측 + 95% 예측구간 · 계약 대비 사용률 · LLM 입력용 압축 요약.
//   원칙: 값 계산은 전부 여기(코드). 작업 B(LLM)는 summarizeForInsight 결과의 숫자만 인용한다.
//   DOM/네트워크 의존 0 — 브라우저(sidepanel window)와 node(테스트) 양쪽에서 로드.
//   테스트: cacv-analytics.test.js

(function (root) {
  'use strict';

  // ── 월 키("YYYY-MM") 유틸 ──────────────────────────────────────────
  function monthIndex(key) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    if (!m) return null;
    const mo = Number(m[2]);
    if (mo < 1 || mo > 12) return null;
    return Number(m[1]) * 12 + (mo - 1);
  }
  function monthKey(idx) {
    const y = Math.floor(idx / 12);
    const mo = idx - y * 12 + 1;
    return `${y}-${String(mo).padStart(2, '0')}`;
  }
  function nextMonth(key) {
    const i = monthIndex(key);
    return i === null ? null : monthKey(i + 1);
  }
  // map → 유효 관측만 월 오름차순 [{month, idx, value}]. null/비숫자/잘못된 키 = 결측(0으로 채우지 않음).
  function observations(map) {
    if (!map || typeof map !== 'object') return [];
    const out = [];
    for (const k of Object.keys(map)) {
      const idx = monthIndex(k);
      const v = map[k];
      if (idx === null || typeof v !== 'number' || !Number.isFinite(v)) continue;
      out.push({ month: k, idx, value: v });
    }
    return out.sort((a, b) => a.idx - b.idx);
  }

  // ── 전월대비 diff ──────────────────────────────────────────────────
  // 전월(달력상 바로 앞 달)이 관측된 경우만 비교. 첫 달·결측 다음 달은 null.
  // 전월 0 → deltaPct null(∞ 금지). 분모 |전월|(음수 크레딧도 방향 보존).
  function monthlyDiff(map) {
    const obs = observations(map);
    return obs.map((o, i) => {
      const prev = i > 0 ? obs[i - 1] : null;
      if (!prev || prev.idx !== o.idx - 1) return { month: o.month, value: o.value, deltaAbs: null, deltaPct: null };
      const deltaAbs = o.value - prev.value;
      const deltaPct = prev.value === 0 ? null : (deltaAbs / Math.abs(prev.value)) * 100;
      return { month: o.month, value: o.value, deltaAbs, deltaPct };
    });
  }

  // ── 선형회귀 + 예측구간 ─────────────────────────────────────────────
  // t 분포 양측 95% 임계값(df 1~30). 소표본일수록 밴드를 정직하게 넓힌다. df>30 → 1.96.
  const T95 = [null, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
    2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086,
    2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042];
  function tCrit(df) { return df >= 1 && df <= 30 ? T95[df] : 1.96; }

  // x = 첫 관측월부터의 달력 개월 수(결측월이 있어도 기울기 정확). 최근 window 개월만 사용.
  // n=1: 평탄 예측, r2/residualStd/밴드 null. n=2: 직선만(자유도 0 → 밴드 null). n≤3 → lowConfidence.
  // floor(기본 0): yhat/lo/hi 하한 — cACV 는 음수가 될 수 없다. floor:null 이면 제한 없음.
  function linregForecast(map, horizon = 3, opts = {}) {
    const window = opts.window == null ? 12 : opts.window;
    const floor = opts.floor === undefined ? 0 : opts.floor;
    let obs = observations(map);
    if (!obs.length) return null;
    // 앞쪽 연속 0(계약 시작 전) 제외 — 실데이터 LG Innotek: 2025-10~2026-01 €0 후 시작 → 포함 시 R² 0.40·밴드 ±€13k.
    //   전 구간 0이면 그대로 둔다(상수 0). opts.trimLeadingZeros:false 로 끌 수 있음.
    //   "0" = 시계열 최대 |값|의 1% 미만(실데이터 LG Innotek: 계약 전 달에 AI Units €1 이 섞여 정확히 0이 아님).
    if (opts.trimLeadingZeros !== false) {
      const maxAbs = Math.max(...obs.map(o => Math.abs(o.value)));
      const firstNz = obs.findIndex(o => Math.abs(o.value) >= maxAbs * 0.01 && o.value !== 0);
      if (firstNz > 0) obs = obs.slice(firstNz);
    }
    // window = 달력 개월 수(관측 개수 아님, Codex LOW): 마지막 관측월 기준 최근 window 개월만.
    if (window > 0) { const lastI = obs[obs.length - 1].idx; obs = obs.filter(o => o.idx > lastI - window); }
    const n = obs.length;
    const x0 = obs[0].idx;
    const xs = obs.map(o => o.idx - x0);
    const ys = obs.map(o => o.value);
    const xbar = xs.reduce((a, b) => a + b, 0) / n;
    const ybar = ys.reduce((a, b) => a + b, 0) / n;
    let sxx = 0, sxy = 0, sst = 0;
    for (let i = 0; i < n; i++) {
      sxx += (xs[i] - xbar) ** 2;
      sxy += (xs[i] - xbar) * (ys[i] - ybar);
      sst += (ys[i] - ybar) ** 2;
    }
    const slope = sxx === 0 ? 0 : sxy / sxx;
    const intercept = ybar - slope * xbar;
    let sse = 0;
    for (let i = 0; i < n; i++) sse += (ys[i] - (intercept + slope * xs[i])) ** 2;
    if (sse < 1e-12 * Math.max(1, sst)) sse = 0; // 부동소수 잡음 제거(완전 직선/상수열)

    let r2 = null;
    if (n >= 2) r2 = sst === 0 ? (sse === 0 ? 1 : 0) : 1 - sse / sst;
    const df = n - 2;
    const residualStd = df >= 1 ? Math.sqrt(sse / df) : null;
    const t = df >= 1 ? tCrit(df) : null;

    const clamp = (v) => (v === null || floor === null ? v : Math.max(floor, v));
    const lastIdx = obs[n - 1].idx;
    const points = [];
    for (let h = 1; h <= horizon; h++) {
      const x = lastIdx + h - x0;
      const yhat = intercept + slope * x;
      let lo = null, hi = null;
      if (residualStd !== null && sxx > 0) {
        const half = t * residualStd * Math.sqrt(1 + 1 / n + (x - xbar) ** 2 / sxx);
        lo = yhat - half; hi = yhat + half;
      }
      points.push({ month: monthKey(lastIdx + h), yhat: clamp(yhat), lo: clamp(lo), hi: clamp(hi) });
    }
    // lowConfidence: 관측 ≤3개월, 또는 설명력 R² < 0.3(실데이터 LG Innotek: 일회성 급등 1회로 R² 0.07 — 추세 불명확).
    const LOW_R2 = 0.3;
    const lowConfidence = n <= 3 || (r2 !== null && r2 < LOW_R2);
    return { n, slope, intercept, r2, residualStd, lowConfidence, points };
  }

  // ── 계약 대비 사용률 ───────────────────────────────────────────────
  const USAGE_OVER = 100;   // 초과 = 리스크
  const USAGE_UNDER = 30;   // 과소 = 업셀/미사용 신호
  function usageRatio(measuredMap, subscribedMap) {
    const m = new Map(observations(measuredMap).map(o => [o.month, o.value]));
    const s = new Map(observations(subscribedMap).map(o => [o.month, o.value]));
    const months = [...new Set([...m.keys(), ...s.keys()])].sort((a, b) => monthIndex(a) - monthIndex(b));
    return months.map(month => {
      const measured = m.has(month) ? m.get(month) : null;
      const subscribed = s.has(month) ? s.get(month) : null;
      let ratio = null, status = null;
      if (subscribed === 0) status = 'no-entitlement';
      else if (measured !== null && subscribed !== null) {
        ratio = (measured / subscribed) * 100;
        status = ratio > USAGE_OVER ? 'over' : ratio < USAGE_UNDER ? 'under' : 'normal';
      }
      return { month, measured, subscribed, ratio, status };
    });
  }

  // ── LLM 입력용 압축 요약 ───────────────────────────────────────────
  const TREND_FLAT_PCT = 2;    // 최근 3개 관측의 처음→끝 변화가 ±2% 이내면 flat
  const DROP_ALERT_PCT = -20;  // MoM ≤ -20% → drop
  // 최근 "달력" 3개월(마지막 관측월 포함) 안의 관측만 — 결측 간격으로 몇 년을 3개월이라 부르지 않는다(Codex MEDIUM).
  function trend3Of(obs) {
    if (!obs.length) return 'flat';
    const lastI = obs[obs.length - 1].idx;
    const last = obs.filter(o => o.idx >= lastI - 2);
    if (last.length < 2) return 'flat';
    const a = last[0].value, b = last[last.length - 1].value;
    if (a === 0) return b > 0 ? 'up' : b < 0 ? 'down' : 'flat';
    const pct = ((b - a) / Math.abs(a)) * 100;
    return pct > TREND_FLAT_PCT ? 'up' : pct < -TREND_FLAT_PCT ? 'down' : 'flat';
  }
  function collectNumbers(v, out) {
    if (typeof v === 'number') { if (Number.isFinite(v)) out.push(v); return out; }
    if (Array.isArray(v)) { v.forEach(x => collectNumbers(x, out)); return out; }
    if (v && typeof v === 'object') Object.values(v).forEach(x => collectNumbers(x, out));
    return out;
  }
  function summarizeForInsight({ label, totalsByMonth, products, usage } = {}) {
    const obs = observations(totalsByMonth);
    if (!obs.length) {
      return { label: label || null, empty: true, period: null, lastMonth: null, lastValue: null,
        mom: { abs: null, pct: null }, trend3: 'flat', forecast: null, usage: null,
        products: [], alerts: [], numbers: [] };
    }
    const last = obs[obs.length - 1];
    const diffs = monthlyDiff(totalsByMonth);
    const lastDiff = diffs[diffs.length - 1];
    const f = linregForecast(totalsByMonth, 1);
    const fp = f && f.points[0];
    const forecast = fp ? { month: fp.month, yhat: fp.yhat, lo: fp.lo, hi: fp.hi, r2: f.r2, lowConfidence: f.lowConfidence } : null;

    let usageOut = null;
    if (usage && (usage.measured || usage.subscribed)) {
      const u = usageRatio(usage.measured, usage.subscribed).filter(x => x.ratio !== null || x.status);
      const lu = u[u.length - 1];
      if (lu) usageOut = { month: lu.month, ratio: lu.ratio, status: lu.status };
    }

    const prods = Object.keys(products || {}).map(name => {
      const po = observations(products[name]);
      if (!po.length) return null;
      const pd = monthlyDiff(products[name]);
      const lp = po[po.length - 1];
      // SA 최근월 기준 정렬(Codex MEDIUM): 그 달 관측이 없는 서비스는 stale=true 로 뒤로(오래된 값이 최신처럼 1위 금지).
      const stale = lp.month !== last.month;
      return { name, lastMonth: lp.month, lastValue: lp.value, stale, momPct: pd[pd.length - 1].deltaPct,
        trend3: trend3Of(po), zeroNow: !stale && lp.value === 0 };
    }).filter(Boolean).sort((a, b) => (a.stale - b.stale) || (b.lastValue - a.lastValue));

    const alerts = [];
    if (lastDiff.deltaPct !== null && lastDiff.deltaPct <= DROP_ALERT_PCT) alerts.push('drop');
    if (last.value === 0 && obs.length > 1 && obs[obs.length - 2].value > 0) alerts.push('zero');
    if (usageOut && usageOut.status === 'over') alerts.push('over-usage');
    if (usageOut && usageOut.status === 'under') alerts.push('under-usage');

    const summary = {
      label: label || null, empty: false,
      period: { from: obs[0].month, to: last.month, months: obs.length },
      lastMonth: last.month, lastValue: last.value,
      mom: { abs: lastDiff.deltaAbs, pct: lastDiff.deltaPct },
      trend3: trend3Of(obs), forecast, usage: usageOut, products: prods, alerts,
    };
    summary.numbers = [...new Set(collectNumbers(summary, []))];
    return summary;
  }

  // ── 계약 한도 도달 예상 (Consumption) ─────────────────────────────────
  // 한도 = 최근 관측월 계약량. 이미 초과면 {status:'over'}. 증가 추세면 선형 예측이 한도를 처음 넘는 달.
  // horizon 안에 안 넘거나 평탄/하락이면 null. 예측 신뢰도(lowConfidence)를 그대로 전달.
  function forecastLimitBreach(usedMap, entitledMap, horizon = 12) {
    const ent = observations(entitledMap);
    const used = observations(usedMap);
    if (!ent.length || !used.length) return null;
    const limit = ent[ent.length - 1].value;
    if (!(limit > 0)) return null;
    const lastU = used[used.length - 1];
    if (lastU.value > limit) return { status: 'over', month: lastU.month, limit, monthsAway: 0, lowConfidence: false };
    const f = linregForecast(usedMap, horizon, { trimLeadingZeros: true });
    if (!f || !(f.slope > 0)) return null;
    for (let h = 0; h < f.points.length; h++) {
      if (f.points[h].yhat >= limit) {
        return { status: 'forecast', month: f.points[h].month, limit, monthsAway: h + 1, lowConfidence: f.lowConfidence };
      }
    }
    return null;
  }

  const api = { monthIndex, nextMonth, monthlyDiff, linregForecast, usageRatio, summarizeForInsight, forecastLimitBreach };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CacvAnalytics = api;
})(typeof self !== 'undefined' ? self : this);
