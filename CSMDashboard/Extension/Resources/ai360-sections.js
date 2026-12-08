// ai360-sections.js — AI360 탭 재구성 (cACV/Consumption 과 같은 맥락, 2026-12-09)
//   비즈니스 포커스: ① AI 기능을 "어디에 얼마나" 쓰고 있나 ② AI Units 소진 추이(계약 대비·예측).
//   입력 = sidepanel 의 _ai360All({usage, unitsCharged, consumedAcv, activeAcv, contracts, adoption}; 실패 섹션 = null).
//   출력 = { sections(renderSection 블록 형식), insight(서버 /api/ai/usage-insight kind 'ai360' 요약) }.
//   UMD 순수함수(ext + iOS 공용, Node 테스트). 통계 계산은 CacvAnalytics(monthlyDiff/linregForecast) 재사용.
(function (root) {
  'use strict';
  const A = (typeof module !== 'undefined' && module.exports)
    ? require('./cacv-analytics.js') : root.CacvAnalytics;

  const STR = {
    ko: {
      usageTitle: 'AI 활용 현황 — 어디에 얼마나', usageSub: '{m} 기준 · 총 {n}회 호출 · 기능 {k}개 사용', inProgress: ' ({m} 집계 중 — 통계 제외)',
      total: '총 호출', mom: '전월 대비', features: '사용 기능 수', jouleShare: 'Joule 비중', byType: 'AI 유형별 월별 호출',
      fNew: '신규', fSurge: '급증', fDrop: '급감', fStopped: '사용 중단(0회)', calls: '회',
      featLine: '{name} · {type} — {n}회{mom}{flag}', noUsage: 'AI 사용 데이터 없음',
      unitsTitle: 'AI Units 소진 추이', unitsSub: '{m} 기준 · 소진율 {r}% · 최근 12개월 누적 {r12}%', unitsSubNoAcv: '{m} 기준 AI Units 차감',
      consumed: 'Consumed ACV', active: 'Active ACV(월)', ratio: '소진율', ratio12: '최근 12개월 누적 소진율', contractAcv: 'AI Units 계약 ACV(Current)',
      forecast: '예측', band: '95% 구간', fcLine: '다음 달 Consumed ACV 예측 {v}{ref}', ref: ' (참고용)',
      under: '저활용 — 활성화·추가 유스케이스 기회', over: '계약 초과 소진', unitsChart: '월별 AI Units 차감(Charges) — 기능별',
      unnamed: 'AI Units ({u})', others: '기타', unitsNone: 'AI Units 계약·소진 데이터 없음', excluded: '({m} 이후 집계 중 — 제외)',
      partFailed: '일부 데이터 조회 실패 — 해당 부분 제외',
      failed: '조회 실패 — 서버 오류로 이 섹션만 제외했습니다', noData: '데이터 없음',
      contractsTitle: 'AI 계약', activeAiAcv: 'Active AI ACV', avgAll: '전체 고객 평균', adoptionTitle: 'AI Adoption', adoptionSub: 'AI Roadmap 식별 Feature',
      detailTitle: 'AI Units 상세', colMonth: 'Month', colFeature: 'Feature', colMeasure: 'Measure', colUsed: 'Used', colCharges: 'Charges',
    },
    en: {
      usageTitle: 'AI usage — where and how much', usageSub: 'As of {m} · {n} calls · {k} features in use', inProgress: ' ({m} still aggregating — excluded)',
      total: 'Total calls', mom: 'MoM', features: 'Features in use', jouleShare: 'Joule share', byType: 'Monthly calls by AI type',
      fNew: 'new', fSurge: 'surge', fDrop: 'sharp drop', fStopped: 'stopped (0 calls)', calls: ' calls',
      featLine: '{name} · {type} — {n} calls{mom}{flag}', noUsage: 'No AI usage data',
      unitsTitle: 'AI Units consumption trend', unitsSub: 'As of {m} · burn {r}% · last 12 months {r12}%', unitsSubNoAcv: 'AI Units charged as of {m}',
      consumed: 'Consumed ACV', active: 'Active ACV (monthly)', ratio: 'Burn rate', ratio12: 'Burn rate, last 12 months', contractAcv: 'AI Units contract ACV (Current)',
      forecast: 'Forecast', band: '95% interval', fcLine: 'Next-month Consumed ACV forecast {v}{ref}', ref: ' (for reference only)',
      under: 'Underused — activation / new use-case opportunity', over: 'Consumption above contract', unitsChart: 'Monthly AI Units charged — by feature',
      unnamed: 'AI Units ({u})', others: 'Others', unitsNone: 'No AI Units contract or consumption data', excluded: '({m} onward still aggregating — excluded)',
      partFailed: 'some data failed to load — that part is excluded',
      failed: 'Query failed — only this section was skipped due to a server error', noData: 'No data',
      contractsTitle: 'AI contracts', activeAiAcv: 'Active AI ACV', avgAll: 'All-customer average', adoptionTitle: 'AI Adoption', adoptionSub: 'AI Roadmap identified features',
      detailTitle: 'AI Units details', colMonth: 'Month', colFeature: 'Feature', colMeasure: 'Measure', colUsed: 'Used', colCharges: 'Charges',
    },
    ja: {
      usageTitle: 'AI活用状況 — どこで・どれだけ', usageSub: '{m} 時点 · 呼び出し計 {n}回 · 利用機能 {k}件', inProgress: '（{m} は集計中 — 統計から除外）',
      total: '呼び出し合計', mom: '前月比', features: '利用機能数', jouleShare: 'Joule比率', byType: 'AIタイプ別 月次呼び出し',
      fNew: '新規', fSurge: '急増', fDrop: '急減', fStopped: '利用停止(0回)', calls: '回',
      featLine: '{name} · {type} — {n}回{mom}{flag}', noUsage: 'AI利用データなし',
      unitsTitle: 'AI Units 消化推移', unitsSub: '{m} 時点 · 消化率 {r}% · 直近12か月累計 {r12}%', unitsSubNoAcv: '{m} 時点の AI Units 消費',
      consumed: 'Consumed ACV', active: 'Active ACV(月)', ratio: '消化率', ratio12: '直近12か月累計消化率', contractAcv: 'AI Units 契約ACV(Current)',
      forecast: '予測', band: '95%区間', fcLine: '翌月 Consumed ACV 予測 {v}{ref}', ref: '（参考値）',
      under: '低活用 — 活性化・追加ユースケースの機会', over: '契約超過の消化', unitsChart: '月次 AI Units 消費(Charges) — 機能別',
      unnamed: 'AI Units ({u})', others: 'その他', unitsNone: 'AI Units の契約・消化データなし', excluded: '（{m} 以降は集計中のため除外）',
      partFailed: '一部データの取得に失敗 — 該当部分を除外',
      failed: '取得失敗 — サーバーエラーのためこのセクションのみ除外しました', noData: 'データなし',
      contractsTitle: 'AI契約', activeAiAcv: 'Active AI ACV', avgAll: '全顧客平均', adoptionTitle: 'AI Adoption', adoptionSub: 'AI Roadmap 特定機能',
      detailTitle: 'AI Units 詳細', colMonth: 'Month', colFeature: 'Feature', colMeasure: 'Measure', colUsed: 'Used', colCharges: 'Charges',
    },
    zh: {
      usageTitle: 'AI 使用情况 — 用在哪里、用了多少', usageSub: '截至 {m} · 共调用 {n} 次 · 使用 {k} 项功能', inProgress: '（{m} 仍在汇总 — 不计入统计）',
      total: '调用总数', mom: '环比', features: '使用功能数', jouleShare: 'Joule 占比', byType: '按 AI 类型的月度调用',
      fNew: '新增', fSurge: '激增', fDrop: '骤降', fStopped: '停用(0 次)', calls: ' 次',
      featLine: '{name} · {type} — {n} 次{mom}{flag}', noUsage: '无 AI 使用数据',
      unitsTitle: 'AI Units 消耗趋势', unitsSub: '截至 {m} · 消耗率 {r}% · 近 12 个月累计 {r12}%', unitsSubNoAcv: '截至 {m} 的 AI Units 扣减',
      consumed: 'Consumed ACV', active: 'Active ACV(月)', ratio: '消耗率', ratio12: '近 12 个月累计消耗率', contractAcv: 'AI Units 合同 ACV(Current)',
      forecast: '预测', band: '95% 区间', fcLine: '下月 Consumed ACV 预测 {v}{ref}', ref: '（仅供参考）',
      under: '利用率低 — 激活/新增用例机会', over: '消耗超出合同', unitsChart: '月度 AI Units 扣减(Charges) — 按功能',
      unnamed: 'AI Units ({u})', others: '其他', unitsNone: '无 AI Units 合同或消耗数据', excluded: '（{m} 起仍在汇总，已排除）',
      partFailed: '部分数据查询失败 — 已排除该部分',
      failed: '查询失败 — 因服务器错误仅排除此部分', noData: '无数据',
      contractsTitle: 'AI 合同', activeAiAcv: 'Active AI ACV', avgAll: '全部客户平均', adoptionTitle: 'AI Adoption', adoptionSub: 'AI Roadmap 识别功能',
      detailTitle: 'AI Units 明细', colMonth: 'Month', colFeature: 'Feature', colMeasure: 'Measure', colUsed: 'Used', colCharges: 'Charges',
    },
  };
  const UNDER = 30, OVER = 100; // 소진율(%) 저활용/초과 기준 — Consumption 사용률과 동일 기준
  const TYPE_COLOR = { 'Joule': '#7b3fe4', 'AI Features': '#0078d4', 'BTP AI Services': '#00897b' };
  const PALETTE = ['#0078d4', '#7b3fe4', '#00897b', '#f57c00', '#c2185b', '#5d6d7e'];

  const val = (r, c) => { const v = (r && r.values) || r || {}; return v[c]; };
  const lbl = (r, c) => { const l = (r && r.labels) || {}; return l[c] != null && l[c] !== '' ? l[c] : val(r, c); };
  const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
  const ym = (s) => String(s || '').slice(0, 7);
  const int = (n) => Math.round(n).toLocaleString('en-US');
  const eur = (n) => '€' + Math.round(n).toLocaleString('en-US');
  const r1 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10) / 10);
  // 비율 표기: 1% 미만은 소수 2자리(HMC 0.027% 가 0% 로 보이지 않게)
  const rp = (n) => (n == null || !Number.isFinite(n) ? null : Math.abs(n) < 1 ? Math.round(n * 100) / 100 : r1(n));
  const pctTxt = (p) => (p == null ? '' : `${p > 0 ? '+' : ''}${r1(p)}%`);
  const curMonthOf = (now) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  function fill(tpl, vars) { return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : '')); }
  function monthShift(k, d) { let y = +k.slice(0, 4), m = +k.slice(5, 7) + d; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${String(m).padStart(2, '0')}`; }
  function monthRange(a, b) { // 'YYYY-MM' a..b 포함
    const out = []; if (!a || !b) return out;
    let y = +a.slice(0, 4), m = +a.slice(5, 7); const ey = +b.slice(0, 4), em = +b.slice(5, 7);
    while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
    return out;
  }

  // ── ① AI 활용: 어디에 얼마나 ───────────────────────────────────────
  function usageModel(rows) {
    const months = [...new Set(rows.map(r => ym(val(r, 'SNAPSHOT_MONTH'))).filter(Boolean))].sort();
    if (!months.length) return null;
    const all = monthRange(months[0], months[months.length - 1]); // 차트 축(빈 달 0 채움)
    // ONE360 원본 규칙: 최신 스냅샷 월은 집계 중 → 직전(penultimate) "관측" 월이 기준월. 1개월뿐이면 그 월.
    //   🔧 Codex MEDIUM: 관측월 기준(7·8·10월 관측이면 기준=8월 — 빈 9월을 기준으로 삼아 0회·가짜 중단 신호 내지 않게).
    const base = months.length >= 2 ? months[months.length - 2] : months[0];
    const partial = months.length >= 2 ? months[months.length - 1] : null;
    // MoM 비교월 = 기준월 직전 달력월이 관측됐을 때만(공백이면 비교 안 함)
    const bi = months.indexOf(base);
    const cand = bi > 0 ? months[bi - 1] : null;
    const prev = cand && monthRange(cand, base).length === 2 ? cand : null;
    const feats = {}; const byType = {};
    rows.forEach(r => {
      const m = ym(val(r, 'SNAPSHOT_MONTH')); if (!m) return;
      const type = lbl(r, 'AI_TYPE') || '-'; const name = lbl(r, 'AI_FEATURE') || type;
      const k = `${type}|${name}`;
      const f = feats[k] || (feats[k] = { name, type, byMonth: {} });
      f.byMonth[m] = (f.byMonth[m] || 0) + num(val(r, 'TRAFFIC'));
      (byType[type] || (byType[type] = {}))[m] = (byType[type][m] || 0) + num(val(r, 'TRAFFIC'));
    });
    const list = Object.values(feats).map(f => {
      const b = f.byMonth[base] || 0, p = prev ? (f.byMonth[prev] || 0) : null;
      const before = all.filter(m => m < base).some(m => (f.byMonth[m] || 0) > 0);
      const momPct = p ? ((b - p) / p) * 100 : null;
      let flag = null;
      if (b > 0 && !before && prev) flag = 'new';
      else if (p > 0 && b === 0) flag = 'stopped';
      else if (momPct != null && momPct <= -50) flag = 'drop';
      else if (momPct != null && momPct >= 100 && p >= 10) flag = 'surge';
      return { ...f, base: b, prev: p, momPct, flag };
    }).filter(f => f.base > 0 || f.flag === 'stopped')
      .sort((a, b) => b.base - a.base || (b.prev || 0) - (a.prev || 0));
    const total = list.reduce((s, f) => s + f.base, 0);
    const prevTotal = prev ? Object.values(feats).reduce((s, f) => s + (f.byMonth[prev] || 0), 0) : null;
    const typeTotals = Object.fromEntries(Object.entries(byType).map(([t, m]) => [t, m[base] || 0]));
    return { all, base, partial, prev, list, total, prevTotal, momPct: prevTotal >= 10 ? ((total - prevTotal) / prevTotal) * 100 : null,
      used: list.filter(f => f.base > 0).length, byType, typeTotals };
  }

  function usageSection(m, S) {
    if (!m || !m.list.length) return null;
    const flagTxt = { new: S.fNew, surge: S.fSurge, drop: S.fDrop, stopped: S.fStopped };
    const joule = m.total ? ((m.typeTotals['Joule'] || 0) / m.total) * 100 : null;
    const kv = [
      { label: S.total, value: int(m.total) + (m.momPct != null ? ` (${S.mom} ${pctTxt(m.momPct)})` : ''), tone: m.momPct != null && m.momPct < -30 ? 'warn' : 'ok' },
      { label: S.features, value: String(m.used) },
    ];
    if (joule != null && m.typeTotals['Joule'] != null) kv.push({ label: S.jouleShare, value: `${r1(joule)}%` });
    const types = Object.keys(m.byType).sort((a, b) => (m.typeTotals[b] || 0) - (m.typeTotals[a] || 0));
    const blocks = [{ kind: 'kv', rows: kv }, {
      kind: 'chart', mode: 'bar', stacked: true, valueFmt: 'int', showAxis: true, showLegend: true, title: S.byType,
      labels: m.all,
      series: types.map((t, i) => ({ label: t, values: m.all.map(mm => m.byType[t][mm] || 0), color: TYPE_COLOR[t] || PALETTE[i % PALETTE.length] })),
    }];
    m.list.forEach(f => {
      const mom = f.momPct != null && f.flag !== 'stopped' ? ` · ${S.mom} ${pctTxt(f.momPct)}` : '';
      const flag = f.flag ? ` · ${f.flag === 'drop' || f.flag === 'stopped' ? '⚠ ' : '★ '}${flagTxt[f.flag]}` : '';
      blocks.push({ kind: 'text', feature: f.name, text: fill(S.featLine, { name: f.name, type: f.type, n: int(f.base), mom, flag }) });
    });
    m.list.filter(f => f.base > 0).slice(0, 5).forEach((f, i) => blocks.push({
      kind: 'chart', mode: 'line', compact: true, valueFmt: 'int', labels: m.all, title: f.name,
      series: [{ label: f.name, values: m.all.map(mm => f.byMonth[mm] || 0), color: TYPE_COLOR[f.type] || PALETTE[i % PALETTE.length] }],
    }));
    return {
      title: S.usageTitle, group: 'ai360', copyable: true,
      subtitle: fill(S.usageSub, { m: m.base, n: int(m.total), k: m.used }) + (m.partial ? fill(S.inProgress, { m: m.partial }) : ''),
      blocks,
    };
  }

  // ── ② AI Units 소진 추이 ───────────────────────────────────────────
  // 🔧 실측(2026-12-09 LG Innotek/HMC): 최신 월(=usage 집계 중 월, 2026-10)은 AI Units 차감·Consumed ACV 도 미게시(0/€1)
  //   → MoM -99%·저활용 오판. 컷오프 = usage 집계 중 월(있으면) 또는 당월. 그 이후는 통계·차트 제외(부제에 명시).
  //   🔧 Codex MEDIUM: usage 가 없거나 1개월뿐이면 컷오프를 못 얻음 → 실측 게시 지연(12월에 10월 미게시)에 맞춰
  //   당월-2 를 보수적 기본 컷오프로 쓴다(그 이후 월은 미확정으로 제외).
  function unitsModel(data, now, S, cutoffMonth) {
    const fallback = monthShift(curMonthOf(now), -2);
    // 🔧 Codex MEDIUM: usage 집계 중 월이 있으면 그 월을 그대로 컷오프(당월이어도) — 완료된 전월들을 버리지 않게
    const cur = cutoffMonth || fallback;
    const consRows = Array.isArray(data.consumedAcv) ? data.consumedAcv : [];
    const unitRows = Array.isArray(data.unitsCharged) ? data.unitsCharged : [];
    const consumed = {}, active = {};
    let consExcluded = null;
    consRows.forEach(r => { const m = ym(val(r, 'month') || val(r, 'calendar-month-yyyymm')); if (!m) return;
      if (m >= cur) { if (!consExcluded || m < consExcluded) consExcluded = m; return; }
      consumed[m] = (consumed[m] || 0) + num(val(r, 'consumed-acv-1')); active[m] = (active[m] || 0) + num(val(r, 'active-acv-1')); });
    const charges = {}, byFeat = {};
    let unitsExcluded = null;
    unitRows.forEach(r => {
      const m = ym(val(r, 'BILL_FROM_DATE')); if (!m) return;
      if (m >= cur) { if (!unitsExcluded || m < unitsExcluded) unitsExcluded = m; return; }
      const c = num(val(r, 'CHARGES_UNITS')); if (!c) return;
      const name = lbl(r, 'BILL_METRIC_NAME') || fill(S.unnamed, { u: lbl(r, 'BILL_USAGE_UNIT_OF_MEASUREMENT') || '-' });
      charges[m] = (charges[m] || 0) + c; (byFeat[name] || (byFeat[name] = {}))[m] = (byFeat[name][m] || 0) + c;
    });
    const cMonths = Object.keys(consumed).sort();
    const contractAcv = (Array.isArray(data.contracts) ? data.contracts : [])
      .filter(r => /AI Units/i.test(String(lbl(r, 'MATERIAL') || '')) && String(lbl(r, 'ITEM_PAST_CURRENT_FUTURE')) === 'Current')
      .reduce((s, r) => s + num(val(r, 'ACTIVE_ACV_RESTRICTED')), 0);
    if (!cMonths.length && !Object.keys(charges).length) return { empty: true, contractAcv };
    const base = cMonths[cMonths.length - 1] || null;
    const ratio = base && active[base] ? (consumed[base] / active[base]) * 100 : null;
    const last12 = cMonths.slice(-12);
    const sa = last12.reduce((s, m) => s + active[m], 0);
    const ratio12 = sa ? (last12.reduce((s, m) => s + consumed[m], 0) / sa) * 100 : null;
    const fc = cMonths.length >= 2 ? A.linregForecast(consumed, 3) : null;
    const diffs = A.monthlyDiff(consumed);
    // 직전 월이 Active ACV 의 1% 미만(무시할 기준값)이면 MoM 은 의미 없는 수천 % → 미표시
    const lastD = diffs.length ? diffs[diffs.length - 1] : null;
    const prevM = lastD && cMonths.length >= 2 ? cMonths[cMonths.length - 2] : null;
    const mom = lastD && prevM && consumed[prevM] >= (active[base] || 0) * 0.01 ? lastD.deltaPct : null;
    const alert = ratio12 != null ? (ratio12 > OVER ? 'over' : ratio12 < UNDER ? 'under' : null) : null;
    const excludedFrom = [consExcluded, unitsExcluded].filter(Boolean).sort()[0] || null;
    return { empty: false, cur, consumed, active, cMonths, base, ratio, ratio12, fc, diffs, mom, alert, charges, byFeat, excludedFrom, contractAcv };
  }

  function unitsSection(u, S, failedAny) {
    if (!u) return null;
    const failNote = failedAny ? ` · ⚠ ${S.partFailed}` : ''; // 🔧 Codex MEDIUM: 한쪽 소스 실패는 정상처럼 보이지 않게
    if (u.empty) {
      return { title: S.unitsTitle, group: 'ai360', copyable: true, subtitle: failedAny ? S.failed : S.unitsNone,
        blocks: u.contractAcv ? [{ kind: 'kv', rows: [{ label: S.contractAcv, value: eur(u.contractAcv) }] }] : [] };
    }
    const kv = [];
    if (u.contractAcv) kv.push({ label: S.contractAcv, value: eur(u.contractAcv) });
    if (u.base) {
      kv.push({ label: `${S.consumed} (${u.base})`, value: eur(u.consumed[u.base]) + (u.mom != null ? ` (${S.mom} ${pctTxt(u.mom)})` : '') });
      kv.push({ label: `${S.active} (${u.base})`, value: eur(u.active[u.base]) });
      if (u.ratio != null) kv.push({ label: S.ratio, value: `${rp(u.ratio)}%` });
      if (u.ratio12 != null) kv.push({ label: S.ratio12, value: `${rp(u.ratio12)}%`, tone: u.alert === 'over' ? 'danger' : u.alert === 'under' ? 'warn' : 'ok' });
    }
    const blocks = [{ kind: 'kv', rows: kv }];
    if (u.alert) blocks.push({ kind: 'text', text: `⚠ ${u.alert === 'over' ? S.over : S.under}` });
    if (u.cMonths.length) {
      const fcPts = u.fc ? u.fc.points : [];
      const labels = u.cMonths.concat(fcPts.map(p => p.month));
      const pad = (arr, n) => arr.concat(new Array(n).fill(null));
      const series = [
        { label: S.consumed, values: pad(u.cMonths.map(m => u.consumed[m]), fcPts.length), diff: pad(u.diffs.map(d => d.deltaPct), fcPts.length), tone: 'ok', valueFmt: 'eur' },
        { label: S.active, values: pad(u.cMonths.map(m => u.active[m]), fcPts.length), dashed: true, tone: 'default', valueFmt: 'eur' },
      ];
      if (fcPts.length) {
        const lastI = u.cMonths.length - 1;
        const fcVals = new Array(lastI).fill(null).concat([u.consumed[u.cMonths[lastI]]], fcPts.map(p => p.yhat));
        series.push({ label: S.forecast, values: fcVals, dashed: true, tone: 'forecast', valueFmt: 'eur' });
        if (fcPts.every(p => p.lo != null && p.hi != null)) {
          series.push({ role: 'band', label: S.band, lo: new Array(lastI + 1).fill(null).concat(fcPts.map(p => p.lo)), hi: new Array(lastI + 1).fill(null).concat(fcPts.map(p => p.hi)), valueFmt: 'eur' });
        }
      }
      blocks.push({ kind: 'chart', mode: 'line', valueFmt: 'eur', showAxis: true, showLegend: true, beginAtZero: true, labels, series });
      if (fcPts.length) blocks.push({ kind: 'text', text: fill(S.fcLine, { v: eur(fcPts[0].yhat), ref: u.fc.lowConfidence ? S.ref : '' }) });
    }
    const uMonths = Object.keys(u.charges).sort();
    if (uMonths.length) {
      const feats = Object.keys(u.byFeat).sort((a, b) => sumOf(u.byFeat[b]) - sumOf(u.byFeat[a]));
      const top = feats.slice(0, 4), rest = feats.slice(4);
      const series = top.map((f, i) => ({ label: f, values: uMonths.map(m => u.byFeat[f][m] || 0), color: PALETTE[i % PALETTE.length] }));
      if (rest.length) series.push({ label: S.others, values: uMonths.map(m => rest.reduce((s, f) => s + (u.byFeat[f][m] || 0), 0)), color: PALETTE[5] });
      blocks.push({ kind: 'chart', mode: 'bar', stacked: true, valueFmt: 'int', showAxis: true, showLegend: true, title: S.unitsChart, labels: uMonths, series });
    }
    const subBase = u.base || uMonths[uMonths.length - 1];
    const subtitle = (u.ratio != null ? fill(S.unitsSub, { m: subBase, r: rp(u.ratio), r12: rp(u.ratio12) }) : fill(S.unitsSubNoAcv, { m: subBase }))
      + (u.excludedFrom ? ' ' + fill(S.excluded, { m: u.excludedFrom }) : '');
    return { title: S.unitsTitle, group: 'ai360', copyable: true, subtitle: subtitle + failNote, blocks };
  }
  function sumOf(m) { return Object.values(m).reduce((s, v) => s + v, 0); }

  // ── ③ 계약 · Adoption · 상세 ─────────────────────────────────────────
  function contractsSection(data, S) {
    const failed = data.contracts === null && data.activeAcv === null;
    const rows = Array.isArray(data.contracts) ? data.contracts : [];
    const order = { Current: 0, Future: 1, Past: 2 };
    const sorted = rows.slice().sort((a, b) => (order[lbl(a, 'ITEM_PAST_CURRENT_FUTURE')] ?? 3) - (order[lbl(b, 'ITEM_PAST_CURRENT_FUTURE')] ?? 3)
      || num(val(b, 'ACTIVE_ACV_RESTRICTED')) - num(val(a, 'ACTIVE_ACV_RESTRICTED')));
    const a0 = Array.isArray(data.activeAcv) ? data.activeAcv[0] : null;
    const kv = [];
    if (a0) {
      kv.push({ label: S.activeAiAcv, value: eur(num(val(a0, 'total-active-acv-selected-customer-1'))), tone: 'ok' });
      const avg = num(val(a0, 'total-active-average-acv-overall-customer-1'));
      if (avg) kv.push({ label: S.avgAll, value: eur(avg) });
    }
    const blocks = [];
    if (kv.length) blocks.push({ kind: 'kv', rows: kv });
    if (sorted.length) blocks.push({ kind: 'table', columns: ['Product', 'Type', 'Active ACV', 'P/C/F'],
      rows: sorted.map(r => { const acv = num(val(r, 'ACTIVE_ACV_RESTRICTED'));
        return [lbl(r, 'MATERIAL') || val(r, 'MATERIAL_ID_UNPADDED') || '', lbl(r, 'TYPE_SKU') || '', acv > 0 ? eur(acv) : '-', lbl(r, 'ITEM_PAST_CURRENT_FUTURE') || '']; }) });
    const partFail = data.contracts === null || data.activeAcv === null;
    return { title: S.contractsTitle, group: 'ai360', copyable: true,
      subtitle: failed ? S.failed : (partFail ? S.failed : (blocks.length ? null : S.noData)), blocks };
  }
  function adoptionSection(data, S) {
    const rows = Array.isArray(data.adoption) ? data.adoption : [];
    const detail = rows.map(r => [lbl(r, 'ai_roadmap_ai_feature_catalog_items_product') || '', lbl(r, 'ai_roadmap_ai_feature_catalog_items_name') || '',
      lbl(r, 'ai_roadmap_feature_status') || '', String(val(r, 'ai_roadmap_deadline') || '').slice(0, 10)]).filter(x => x[0] || x[1]);
    return { title: S.adoptionTitle, group: 'ai360', copyable: true,
      subtitle: data.adoption === null ? S.failed : (detail.length ? S.adoptionSub : S.noData),
      blocks: detail.length ? [{ kind: 'table', columns: ['Product', 'AI Feature', 'Status', 'Deadline'], rows: detail }] : [] };
  }
  function unitsDetailSection(data, S) {
    const rows = (Array.isArray(data.unitsCharged) ? data.unitsCharged : [])
      .map(r => ({ m: ym(val(r, 'BILL_FROM_DATE')), f: lbl(r, 'BILL_METRIC_NAME') || fill(S.unnamed, { u: lbl(r, 'BILL_USAGE_UNIT_OF_MEASUREMENT') || '-' }), u: lbl(r, 'BILL_USAGE_UNIT_OF_MEASUREMENT') || '',
        used: num(val(r, 'BILL_USAGE')), ch: num(val(r, 'CHARGES_UNITS')) }))
      .filter(d => d.used > 0 || d.ch > 0).sort((a, b) => b.m.localeCompare(a.m) || b.ch - a.ch || b.used - a.used);
    if (!rows.length) return null;
    return { title: S.detailTitle, group: 'ai360', copyable: true, subtitle: null,
      blocks: [{ kind: 'table', columns: [S.colMonth, S.colFeature, S.colMeasure, S.colUsed, S.colCharges], rows: rows.map(d => [d.m, d.f, d.u, int(d.used), int(d.ch)]) }] };
  }

  // ── Insight 입력(화면 표기와 같은 정밀도 — 서버 날조 가드는 출력 숫자 ⊂ 입력 숫자) ─────────
  function insightInput(um, u) {
    const out = [];
    if (um && um.list.length) {
      out.push({ part: 'aiUsage', baseMonth: um.base, totalCalls: Math.round(um.total), momPct: r1(um.momPct), featuresUsed: um.used,
        callsByType: Object.fromEntries(Object.entries(um.typeTotals).map(([k, v]) => [k, Math.round(v)])),
        // 🔧 Codex: 화면에 표시하는 Joule 비중(%)만 같은 반올림값으로 입력에 포함(화면에 없는 유형별 % 는 넣지 않음)
        jouleSharePct: um.total && um.typeTotals['Joule'] != null ? r1((um.typeTotals['Joule'] / um.total) * 100) : null,
        features: um.list.slice(0, 8).map(f => ({ name: f.name, type: f.type, calls: Math.round(f.base), momPct: f.flag === 'stopped' ? null : r1(f.momPct), signal: f.flag })) });
    }
    if (u && !u.empty && u.base) {
      out.push({ part: 'aiUnits', baseMonth: u.base, consumedAcvEur: Math.round(u.consumed[u.base]), activeAcvEur: Math.round(u.active[u.base]),
        burnPct: rp(u.ratio), burn12mPct: rp(u.ratio12), momPct: r1(u.mom), contractAcvEur: u.contractAcv ? Math.round(u.contractAcv) : null,
        status: u.alert || 'normal',
        forecastNextEur: u.fc && u.fc.points[0] ? Math.round(u.fc.points[0].yhat) : null, forecastLowConfidence: u.fc ? u.fc.lowConfidence : null });
    }
    return out;
  }

  function buildAi360Sections(data, opts = {}) {
    const S = STR[opts.lang] || STR.ko;
    const now = opts.now instanceof Date ? opts.now : new Date();
    const d = data || {};
    const um = Array.isArray(d.usage) ? usageModel(d.usage) : null;
    const u = unitsModel(d, now, S, um && um.partial);
    const sections = [];
    const us = usageSection(um, S);
    sections.push(us || { title: S.usageTitle, group: 'ai360', copyable: true, subtitle: d.usage === null ? S.failed : S.noUsage, blocks: [] });
    sections.push(unitsSection(u, S, d.consumedAcv === null || d.unitsCharged === null));
    sections.push(contractsSection(d, S));
    sections.push(adoptionSection(d, S));
    const det = unitsDetailSection(d, S); if (det) sections.push(det);
    return { sections, insight: insightInput(um, u) };
  }

  const api = { buildAi360Sections, usageModel, STR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Ai360Sections = api;
})(typeof self !== 'undefined' ? self : this);
