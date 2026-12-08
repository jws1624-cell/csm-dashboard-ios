// usage-insight-input.js — AI Insight 입력(압축 요약) 생성 공유 모듈 (DESIGN_cACV_AI_INSIGHT.md 작업 C, 2026-12-08)
//   확장(sidepanel)·iOS(popup)·relay 배치가 **같은 코드**로 요약을 만든다 → 서버 캐시 키(요약 해시)가 일치해
//   relay 가 미리 만든 Insight 를 사용자가 탭을 열자마자 받는다. 화면 문구는 i18n({t, tf}) 주입(relay 는 항등).
//   의존: CacvAnalytics(cacv-analytics.js). DOM/네트워크 의존 0.
(function (root) {
  'use strict';
  const CacvAnalytics = (typeof module !== 'undefined' && module.exports) ? require('./cacv-analytics.js') : root.CacvAnalytics;
  const IDENTITY_I18N = { t: (k) => k, tf: (k) => k };
  const _r0 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
  const _r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
  const _r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
  function layoutKey(saId, metricId) { return `${saId}|${metricId}`; }

  // 트렌드 캐시 엔트리(+메트릭 목록 폴백) → 루트 kv 행 { label, value, tone, key }.
  //   트렌드 최신월(No_Utilized_Max_/No_Entitled_Max_) 우선, 없으면 메트릭목록 실제값(_ActualMeasured/
  //   _Licensed) 폴백. entry=null(아직 미완료/실패)이면 value='—'(스켈레톤 채움 실패 표식).
  function computeMetricRowValue(m, saId, entry) {
    const label = m.MetricText || m.MetricID;
    const key = layoutKey(saId, m.MetricID);
    const unlimited = m.Unlimited_Entitlement_Flag === 'X';
    if (unlimited) return { label, value: '무제한', tone: undefined, key };
    const latest = latestTrendPoint(entry);
    const hasFallback = m._ActualMeasured != null || m._Licensed != null;
    if (!latest && !hasFallback) return { label, value: '—', tone: undefined, key };
    const used = latest ? latest.used : Number(m._ActualMeasured ?? 0);
    const sub = latest ? latest.sub : Number(m._Licensed ?? 0);
    const ratio = sub > 0 ? Math.round((used / sub) * 100) : undefined;
    const parts = [used.toLocaleString('en-US'), sub.toLocaleString('en-US')].join(' / ');
    const value = parts + (ratio != null ? ` (${ratio}%)` : '');
    return { label, value, tone: ratioTone(ratio), key };
  }
  function fmtMonth(raw) {
    const s = String(raw || '');
    if (/^\d{6}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
    return s.slice(0, 7);
  }
  function aggregateCacvBySa(rows) {
    const bySa = {};
    (rows || []).forEach(row => {
      const v = row.values || row;
      const l = row.labels || {};
      const sa = l.Solution_Area_ID || v.Solution_Area_ID || 'Unknown';
      const product = l.Logical_Product_ID || v.Logical_Product_ID || '(미상 제품)';
      const month = v.Month ? String(v.Month).slice(0, 7) : null;
      if (!month) return;
      const val = Number(v.Monthly_CACV_EUR_Budget_Current_Year_Financial_Restricted || 0);
      if (!Number.isFinite(val) || !/^\d{4}-\d{2}$/.test(month)) return; // 비숫자/잘못된 월 → 버림(NaN 차트 유입 방지, Codex MEDIUM)
      if (!bySa[sa]) bySa[sa] = { totalsByMonth: {}, products: {} };
      const d = bySa[sa];
      if (!d.products[product]) d.products[product] = {};
      d.products[product][month] = (d.products[product][month] || 0) + val;
      d.totalsByMonth[month] = (d.totalsByMonth[month] || 0) + val;
    });
    return bySa;
  }
  function cacvInsightInput(bySa) {
    const A = CacvAnalytics;
    return Object.entries(bySa || {}).map(([sa, d]) => {
      const s = A.summarizeForInsight({ label: sa, totalsByMonth: d.totalsByMonth, products: d.products });
      if (s.empty) return null;
      const f = s.forecast;
      return {
        sa, period: s.period, lastMonth: s.lastMonth, lastValueEur: _r0(s.lastValue),
        momPct: _r1(s.mom.pct), momAbsEur: _r0(s.mom.abs), trend3: s.trend3, alerts: s.alerts,
        forecast: f ? { month: f.month, eur: _r0(f.yhat), loEur: _r0(f.lo), hiEur: _r0(f.hi), r2: _r2(f.r2), lowConfidence: f.lowConfidence } : null,
        services: s.products.slice(0, 8).map(p => ({ name: p.name, lastValueEur: _r0(p.lastValue), momPct: _r1(p.momPct),
          trend3: p.trend3, zeroNow: p.zeroNow, stale: p.stale || false, lastMonth: p.lastMonth })),
      };
    }).filter(Boolean);
  }
  function buildConsumptionSections(layout, trendByMetric, now = new Date(), i18n = IDENTITY_I18N) {
    const { t, tf } = i18n;
    const A = CacvAnalytics;
    const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const PALETTE = ['#0078d4', '#2e7d32', '#8e24aa', '#ef6c00', '#00897b', '#c2185b', '#5d4037', '#3949ab'];
    const ARROW = { up: '↗', flat: '→', down: '↘' };
    // 작은 값(0.004 등)은 유효숫자로 — 반올림 0 표기 금지(Codex LOW)
    const n0 = (v) => (v == null ? '—' : (v !== 0 && Math.abs(v) < 1)
      ? Number(v).toLocaleString('en-US', { maximumSignificantDigits: 3 })
      : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }));
    // null/빈값은 결측(0 아님 — Codex MEDIUM: 결측월이 0%·MoM -100%·저활용으로 둔갑)
    const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
    const pct = (p) => (p == null ? '—' : `${p >= 0 ? '▲ +' : '▼ '}${p.toFixed(1)}%`);
    // 최근 "달력" 3개월(마지막 관측월 포함) 안의 관측만(Codex MEDIUM)
    const trend3 = (map) => {
      const all = Object.keys(map).sort();
      if (!all.length) return 'flat';
      const lastI = A.monthIndex(all[all.length - 1]);
      const ks = all.filter(k => A.monthIndex(k) >= lastI - 2);
      if (ks.length < 2) return 'flat';
      const a = map[ks[0]], b = map[ks[ks.length - 1]];
      if (!a) return b > 0 ? 'up' : 'flat';
      const p = (b - a) / Math.abs(a) * 100;
      return p > 2 ? 'up' : p < -2 ? 'down' : 'flat';
    };
    return (layout || []).map(({ sa, list }) => {
      const metrics = list.map(({ v: m, saId }) => {
        const label = m.MetricText || m.MetricID;
        const entry = trendByMetric[layoutKey(saId, m.MetricID)];
        const used = {}, ent = {};
        ((entry && entry.rows) || []).forEach(r => {
          const p = r.values || r;
          const mo = fmtMonth(p.CalendarMonthYYYYMM);
          if (!/^\d{4}-\d{2}$/.test(mo)) return;
          const u = num(p.No_Utilized_Max_), e = num(p.No_Entitled_Max_);
          if (Number.isFinite(u)) used[mo] = u;
          if (Number.isFinite(e)) ent[mo] = e;
        });
        const months = Object.keys(used).sort();
        // 통계용 = 완료월만(당월 이후 제외). 완료월이 하나도 없으면 있는 그대로.
        const doneMonths = months.filter(mo => mo < curMonth);
        const statMonths = doneMonths.length ? doneMonths : months;
        const partial = statMonths.length < months.length;
        const provisional = !doneMonths.length && months.length > 0; // 당월 데이터만 → 확정 판정 보류(Codex MEDIUM)
        const pick = (map) => Object.fromEntries(statMonths.filter(mo => map[mo] != null).map(mo => [mo, map[mo]]));
        const usedS = pick(used), entS = pick(ent);
        const last = statMonths[statMonths.length - 1];
        const unlimited = m.Unlimited_Entitlement_Flag === 'X';
        const lastUsed = last ? used[last] : null;
        const lastEnt = last ? ent[last] : null;
        const ratio = !unlimited && lastEnt > 0 ? lastUsed / lastEnt * 100 : null;
        const diffs = A.monthlyDiff(usedS);
        const mom = diffs.length ? diffs[diffs.length - 1].deltaPct : null;
        const breach = !unlimited ? A.forecastLimitBreach(usedS, entS, 12) : null;
        const hasAnyRatio = !unlimited && Object.keys(ent).some(mo => ent[mo] > 0 && used[mo] != null);
        const status = (ratio == null || provisional) ? 'none' : breach && breach.status === 'over' ? 'over'
          : breach && breach.status === 'forecast' ? 'breach' : ratio < 30 ? 'under' : 'normal';
        // 추이 실패/없음 → 스냅샷(_ActualMeasured/_Licensed) 폴백 표기(Codex MEDIUM: 과거 iOS 는 40 / 100 (40%) 를 보여줌)
        const snapUsed = num(m._ActualMeasured), snapLic = num(m._Licensed);
        const snapshot = !months.length && (Number.isFinite(snapUsed) || Number.isFinite(snapLic))
          ? { used: Number.isFinite(snapUsed) ? snapUsed : null, lic: Number.isFinite(snapLic) ? snapLic : null } : null;
        return { id: m.MetricID, label, used, ent, months, last, lastUsed, lastEnt, ratio, mom, breach, status, unlimited,
          trend: trend3(usedS), partial, provisional, hasAnyRatio, snapshot };
      });
      // 정렬: 초과 → 도달 예상(빠른 순) → 사용률 높은 순 → 사용률 없음(무제한/계약 0) → 추이 없음
      const rank = (x) => (x.status === 'over' ? 0 : x.status === 'breach' ? 1 : x.ratio != null ? 2 : x.months.length ? 3 : 4);
      // (최근월 계약이 비어도 과거 사용률 이력이 있으면 차트 유지 — Codex MEDIUM)
      metrics.sort((a, b) => rank(a) - rank(b)
        || (a.status === 'breach' && b.status === 'breach' ? a.breach.monthsAway - b.breach.monthsAway : 0)
        || (b.ratio ?? -1) - (a.ratio ?? -1) || a.label.localeCompare(b.label));

      const allMonths = [...new Set(metrics.flatMap(x => x.months))].sort();
      const baseMonth = metrics.map(x => x.last).filter(Boolean).sort().pop();
      const anyPartial = metrics.some(x => x.partial);
      // 기준월보다 오래된 관측으로 끝난 메트릭 = stale(Codex MEDIUM): 자기 관측월을 표기하고 위험 집계에서 제외
      metrics.forEach(x => { x.stale = !!(x.last && baseMonth && x.last < baseMonth); });
      const blocks = [];
      const rated = metrics.filter(x => x.hasAnyRatio);
      if (rated.length && allMonths.length) {
        const series = rated.map((x, i) => ({
          label: x.label, color: PALETTE[i % PALETTE.length], valueFmt: 'pct',
          values: allMonths.map(mo => (x.ent[mo] > 0 && x.used[mo] != null ? x.used[mo] / x.ent[mo] * 100 : null)),
        }));
        series.push({ role: 'limit', label: t('limit100'), tone: 'warn', dashed: true, valueFmt: 'pct', values: allMonths.map(() => 100) });
        blocks.push({ kind: 'chart', mode: 'line', valueFmt: 'pct', showAxis: true, showLegend: true, labels: allMonths, series });
      }
      metrics.forEach(x => {
        if (!x.months.length) {
          if (x.snapshot) {
            const r = x.snapshot.lic > 0 && x.snapshot.used != null ? ` (${Math.round(x.snapshot.used / x.snapshot.lic * 100)}%)` : '';
            const u = x.unlimited ? tf('unlimitedUse', { u: n0(x.snapshot.used) }) : `${n0(x.snapshot.used)} / ${x.snapshot.lic > 0 ? n0(x.snapshot.lic) : '—'}${r}`;
            blocks.push({ kind: 'text', metric: x.id, text: `${x.label} · ${u} · ${t('snapshotBasis')}` });
          } else {
            blocks.push({ kind: 'text', metric: x.id, text: `${x.label} · ${t('noTrend')}` });
          }
          return;
        }
        let txt;
        if (x.unlimited) txt = `${x.label} · ${tf('unlimitedUse', { u: n0(x.lastUsed) })}`;
        else {
          const entTxt = x.lastEnt > 0 ? n0(x.lastEnt) : t('noEntitlement');
          txt = `${x.label} · ${n0(x.lastUsed)} / ${entTxt}${x.ratio != null ? ` (${Math.round(x.ratio)}%)` : ''} · MoM ${pct(x.mom)} ${ARROW[x.trend]}`;
          if (x.provisional) txt += ` · ${tf('inProgressShort', { m: x.last })}`;
          else if (x.stale) txt += ` · ${tf('staleShort', { m: x.last })}`;
          else if (x.status === 'over') txt += ` · ${t('overFlag')}`;
          else if (x.status === 'breach') txt += ` · ${tf('reachFlag', { m: x.breach.month, k: x.breach.monthsAway, ref: x.breach.lowConfidence ? t('refShort') : '' })}`;
          else if (x.status === 'under') txt += ` · ${t('underFlag')}`;
        }
        blocks.push({ kind: 'text', metric: x.id, text: txt });
        if (x.hasAnyRatio) {
          blocks.push({ kind: 'chart', compact: true, mode: 'line', labels: x.months, series: [
            { label: 'Used', tone: 'ok', values: x.months.map(mo => x.used[mo]) },
            { label: 'Entitled', tone: 'warn', dashed: true, values: x.months.map(mo => (x.ent[mo] != null ? x.ent[mo] : null)) },
          ] });
        }
      });
      const cnt = (st) => metrics.filter(x => x.status === st && !x.stale).length;
      const risk = [[t('overLimit'), cnt('over')], [t('reachExpected'), cnt('breach')], [t('underused'), cnt('under')]]
        .filter(([, c]) => c > 0).map(([k, c]) => `${k} ${c}`);
      const subtitle = `${tf('metricsN', { n: metrics.length })} · ${tf('basis', { m: baseMonth || '—' })}${anyPartial ? ' ' + tf('inProgressExcl', { m: curMonth }) : ''}${risk.length ? ' · ' + risk.join(' · ') : ''}`;
      // AI Insight 입력(작업 B) — 화면과 같은 반올림, 위험 순.
      const insight = { sa, baseMonth: baseMonth || null, currentMonthExcluded: anyPartial ? curMonth : null,
        metrics: metrics.slice(0, 10).map(x => ({
          name: x.label, lastMonth: x.last || null, used: x.lastUsed, entitled: x.lastEnt > 0 ? x.lastEnt : null,
          usagePct: x.ratio != null ? Math.round(x.ratio) : null, momPct: x.mom != null ? Math.round(x.mom * 10) / 10 : null,
          trend3: x.trend, status: x.stale ? 'stale' : x.status, unlimited: x.unlimited,
          limitReachMonth: x.breach && x.breach.status === 'forecast' ? x.breach.month : null,
          monthsToLimit: x.breach && x.breach.status === 'forecast' ? x.breach.monthsAway : null,
          forecastLowConfidence: x.breach ? !!x.breach.lowConfidence : null })) };
      return { title: `${t('usageTitle')} — ${sa}`, group: 'consumption', sa, subtitle, blocks, insight };
    });
  }

  // 스냅샷 행(adaptConsumption.snapshotRows) → layout (크롬 buildConsumptionLayout 과 같은 정렬·중복 제거, SA 필터 없음 = 전체)
  function layoutFromSnapshotRows(rows) {
    const bySa = {};
    const seen = new Set();
    (rows || []).forEach(row => {
      const v = row.values || {};
      const sa = v.Solution_Area || 'Unknown';
      const saId = row._saId || v.Solution_Area_ID || sa;
      if (!v.MetricID) return;
      const key = layoutKey(saId, v.MetricID);
      if (seen.has(key)) return;
      seen.add(key);
      if (!bySa[sa]) bySa[sa] = { sa, saId, list: [] };
      bySa[sa].list.push({ v, saId });
    });
    const sections = Object.values(bySa).sort((a, b) => a.sa.localeCompare(b.sa));
    sections.forEach(s => s.list.sort((a, b) => {
      const la = a.v.MetricText || a.v.MetricID || '';
      const lb = b.v.MetricText || b.v.MetricID || '';
      return la.localeCompare(lb) || String(a.v.MetricID).localeCompare(String(b.v.MetricID));
    }));
    return sections;
  }

  // 크롬 background.js saBucketOf 와 동일(SA → BDC|BTP|OTHER) — relay 가 컴포넌트 기본 필터 변형(iOS: Other 해제)을 만들 때 사용
  function saBucketOf(saKey) {
    const s = String(saKey || '').toUpperCase();
    // ⚠️ 'BAIP -'는 BDC/BTP 공통 접두사라 BDC 신호가 아니다. 고유 텍스트/코드로만 구분하고,
    //    'BAIP - Technology Foundation'이 BDC로 새지 않게 BTP를 먼저 판정(relay saMatches 정합).
    if (s.startsWith('SABTP') || s.includes('TECHNOLOGY FOUNDATION') || s.includes('BUSINESS TECHNOLOGY')) return 'BTP';
    if (s.startsWith('SADA') || s.includes('DATA & AI') || s.includes('DATA AND AI')) return 'BDC';
    return 'OTHER';
  }

  const api = { saBucketOf, aggregateCacvBySa, cacvInsightInput, buildConsumptionSections, layoutFromSnapshotRows, layoutKey, fmtMonth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UsageInsightInput = api;
})(typeof self !== 'undefined' ? self : this);
