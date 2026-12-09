'use strict';
/*
 * one360-cache-readthrough.js — ONE360 relay 캐시 read-through + summary→ext raw shape 어댑터.
 *
 * 목적: ext 가 ONE360 datablock 을 브라우저 쿠키로 직접(one360Fetch, 섹션당 3~4초) 치기 "전에"
 *   dashboard 프록시(POST .../api/one360/cache)로 relay 캐시를 먼저 질의한다.
 *   HIT 이면 summary 를 ext 가 기대하는 raw shape 로 어댑터 변환해 쓰고(빠름),
 *   MISS/에러/쿠키없음이면 조용히 null 을 돌려 기존 one360Fetch 폴백에 맡긴다.
 *
 * 🚨 정합성 원칙:
 *   - 이 모듈은 live(ONE360) 호출을 절대 하지 않는다. bootstrapOne360Session 도 절대 호출 안 함.
 *   - queryCache 는 어떤 실패에서도 throw 하지 않는다(쿠키없음/MISS/비200/타임아웃/네트워크 전부 null).
 *     → 재인증·폴백 소유권은 전적으로 기존 one360Fetch(_one360Bootstrapping 락)에 남긴다.
 *   - 어댑터는 순수함수. live one360Fetch 결과를 먹였을 때와 "동일 렌더"가 나오도록 raw 필드/
 *     _saBucket(라벨 fallback)/consumption 2단계 reshape/per-record 를 그대로 재현한다.
 *
 * dual-export: module.exports(node --test) + self/window 전역(background.js SW).
 *
 * summary output 구조(JSON.parse(output), 요청 섹션만 최상위 키):
 *   contracts/opportunities/cacv/consumption. consumption 은 항상 있음(기본값).
 *   (필드명은 claude-scripts/one360-extract.js 의 summary 빌더와 1:1 역매핑.)
 *
 * ext raw shape(어댑터 목표, 기존 background 핸들러 반환형):
 *   - contract/cacv : [{values:{<rawCode>:val}, labels:{<rawCode>:displayVal}}] + 비열거 _fresh + 행별 _saBucket
 *   - opp           : [{...flatValues, _type}]  (mapOpp 가 values 평탄화 + _type 태깅)
 *   - consumption   : 2단계 — (1) snapshot 행배열 [{values:{...}, _saBucket, _saId}]
 *                              (2) per-metric trend 행배열 [{values:{CalendarMonthYYYYMM, No_Utilized_Max_, No_Entitled_Max_, MetricID}}]
 *                     usageBased(credit) 는 summary 그대로 (ext ONE360_BTP_CREDIT shape 과 동일).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var api = factory();
    root.One360CacheReadThrough = api;
    if (typeof self !== 'undefined') self.One360CacheReadThrough = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  var DEFAULT_CACHE_URL = 'https://csm-case-dashboard.cfapps.ap12.hana.ondemand.com/api/one360/cache';
  var DEFAULT_TIMEOUT_MS = 4000;

  // ── 비열거 _fresh 태깅 (compat 의 fetchRows 와 동일 규약) ───────────────
  function tagFresh(arr) {
    try { Object.defineProperty(arr, '_fresh', { value: true, enumerable: false }); } catch (_) {}
    return arr;
  }

  // ── queryCache: dashboard 프록시 POST. HIT→parsed summary output, 그 외 전부 null(throw 안 함) ──
  //   deps: { fetchImpl, cacheUrl, timeoutMs, cacheToken }  (테스트에서 fetch/토큰 주입)
  //   인증수단: 쿠키(x-one360-cookie) 또는 토큰(x-cache-token). 둘 다 없으면 skip.
  //     iOS Safari 는 HttpOnly JSESSIONID 를 못 읽어 쿠키가 항상 비므로, 사용자가 설정에 넣은
  //     개인 봇 토큰(cacheToken)으로 x-cache-token 인증한다. relay 는 아무 경로나 통과(토큰 우선).
  async function queryCache(crmId, flags, cookieHeader, deps) {
    deps = deps || {};
    var fetchImpl = deps.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) return null;
    if (!crmId) return null;
    var cacheToken = deps.cacheToken || '';
    if (!cookieHeader && !cacheToken) return null; // 쿠키·토큰 둘 다 없음 → 캐시 skip(재인증 소유 안 함)

    var url = deps.cacheUrl || DEFAULT_CACHE_URL;
    var timeoutMs = deps.timeoutMs || DEFAULT_TIMEOUT_MS;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { try { controller.abort(); } catch (_) {} }, timeoutMs) : null;

    var headers = { 'Content-Type': 'application/json' };
    if (cookieHeader) headers['x-one360-cookie'] = cookieHeader; // 쿠키경로(크롬/쿠키 가능 환경)
    if (cacheToken) headers['x-cache-token'] = cacheToken;       // 토큰경로(iOS Safari)

    try {
      var resp = await fetchImpl(url, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ crmId: String(crmId), flags: flags || [] }),
        signal: controller ? controller.signal : undefined
      });
      if (!resp || !resp.ok) return null;          // 비200 → MISS 취급
      var body = await resp.json();
      if (!body || body.cached !== true || !body.output) {
        // 🔔 proxy_error(=relay 401 → 대시보드프록시가 200 cached:false reason:proxy_error 로 치환) =
        //   "세션/토큰 인증이 relay 관문에서 거부됨" → 캐시 못 쓴 원인이 "데이터 없음"이 아니라 "인증 실패".
        //   deps.onAuthFail() 로 알려 호출측(sidepanel)이 ⚠️ toast. 정상 miss 는 조용히(onAuthFail 미호출).
        if (body && body.reason === 'proxy_error' && typeof deps.onAuthFail === 'function') {
          try { deps.onAuthFail(); } catch (_) {}
        }
        return null; // MISS/에러 신호
      }
      try { return JSON.parse(body.output); } catch (_) { return null; } // output 파싱 실패 → null
    } catch (_) {
      return null; // 타임아웃/네트워크/abort 전부 조용히 null
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // ── flagsForProfile: profileKey/section → CLI flag 토큰 배열. 비적격이면 null(캐시 skip) ──
  //   적격 섹션만 매핑. systems/ai/entitlement/sapteam/downtime 등은 캐시 비적격 → null.
  //   opts: { sa:'bdc'|'btp'|'all', year:'YYYY', month:'YYYY-MM' }
  function flagsForProfile(section, opts) {
    opts = opts || {};
    var s = String(section || '').toLowerCase();
    var flags;
    if (s === 'contract' || s === 'contracts') flags = ['--contract'];
    else if (s === 'opp' || s === 'opportunities' || s === 'opportunity') flags = ['--opp'];
    else if (s === 'cacv') flags = ['--cacv'];
    else if (s === 'consumption' || s === 'consumption_trend' || s === 'btp_credit' || s === 'credit') flags = ['--consumption'];
    else return null; // 비적격 섹션 → 캐시 skip
    // 값 플래그 부착(endpoint allowlist: --sa/--year/--month).
    if (opts.sa) flags.push('--sa', String(opts.sa));
    if (opts.year) flags.push('--year', String(opts.year));
    if (opts.month) flags.push('--month', String(opts.month));
    return flags;
  }

  // ── adaptContracts: summary.contracts[] → ext contract raw rows [{values,labels, _saBucket}] + _fresh ──
  //   saBucketOf 는 background 에서 주입(라벨 'Data & AI'/'Business Technology Platform' 로 버킷 판정).
  function adaptContracts(summaryContracts, saBucketOf) {
    var bucket = typeof saBucketOf === 'function' ? saBucketOf : function () { return 'OTHER'; };
    var src = Array.isArray(summaryContracts) ? summaryContracts : [];
    var rows = src.map(function (c) {
      var saLabel = c['Solution Area'] || '';
      var values = {
        Item_Past_Current_Future: c['Period'] || '',
        Sub_Solution_Area: c['Sub Solution Area'] || '',
        Active_ACV_Restricted: c['Active ACV'],
        TCV_Restricted: c['TCV'],
        MaterialID: c['Material ID'] || '',
        Order: c['Order ID'] || '',
        InitialOrder: c['Initial Order'] || '',
        Quantity: c['Quantity'],
        Contract_Start_Date_Item_: c['Start Date'] || '',
        Contract_End_Date_Item_: c['End Date'] || '',
        Status: c['Status'] || '',
        SalesDocumentType: c['Doc Type'] || '',
        Renewal_Type: c['Renewal Type'] || '',
        // raw SA 코드는 summary 에 없음 → 라벨을 Solution_Area_ID 자리에 넣어 saBucketOf 가 버킷 판정.
        Solution_Area_ID: saLabel
      };
      var labels = {
        MaterialID: c['Material Name'] || '',       // l.MaterialID = Material Name(표시명)
        SalesDocumentType: c['Doc Type'] || '',
        Solution_Area_ID: saLabel
      };
      var r = { values: values, labels: labels };
      r._saBucket = bucket(saLabel);
      return r;
    });
    return tagFresh(rows);
  }

  // ── adaptOpps: summary.opportunities[] → ext opp flat rows [{...rawPerType, _type}] + _fresh ──
  //   renderOpp 는 type 별 raw 키를 읽으므로 summary 통합키를 type 별 raw 키로 역매핑.
  //   summary Type: 'Cloud'|'On-Premise'|'Service' → ext _type: 'Cloud'|'OnPrem'|'Service'.
  function adaptOpps(summaryOpps) {
    var src = Array.isArray(summaryOpps) ? summaryOpps : [];
    var rows = src.map(function (o) {
      var sType = o['Type'] || '';
      var type = sType === 'On-Premise' ? 'OnPrem' : (sType === 'Cloud' ? 'Cloud' : (sType === 'Service' ? 'Service' : sType));
      var row = { _type: type };
      var oppId = o['Opp ID'] || '';
      var desc = o['Description'] || '';
      var drm = o['DRM Category'] || '';
      var status = o['Status'] || '';
      var acv = o['New ACV (EUR)'];
      var yq = o['Year/Quarter'] || '';
      var closing = o['Closing Date'] || '';
      if (type === 'Service') {
        row.Opportunity_ID = oppId;
        row.Opportunity_Description = desc;
        row.DRM_Category = drm;
        row.Opp_Status = status;
        row.Restricted_ACV_Travel_curr_ = acv;
        row.Year_Quarter_YYYY_Q_Q = yq;
        row.Opportunity_Closing_Date = closing;
      } else {
        row.OpportunityID = oppId;
        row.OpportunityDescription = desc;
        row.DRMCategory = drm;
        row.OppStatus = status;
        row.Year_Quarter = yq;
        if (type === 'Cloud') {
          row.Cloud_New_ACV_Financial_Restricted = acv;
          row.ClosingDateFactSource = closing;
        } else { // OnPrem
          row.RevenueUnweightedAfterSplit_MC_Financial_Restricted = acv;
          row.ClosingDate = closing;
        }
      }
      // 확장 업무 필드(relay 재생성 후 summary 에 포함) — renderOpp oppFields 의 평평한 폴백 키로 그대로 전달.
      //   구 캐시엔 없을 수 있으므로 "값이 있을 때만" 심는다(없으면 renderOpp 가 생략 → 방어 렌더).
      var put = function (key, val) { if (val !== undefined && val !== null && val !== '') row[key] = val; };
      put('Owner', o['Owner']);
      put('Phase', o['Phase']);
      put('Origin', o['Origin']);
      put('Deal Score', o['Deal Score']);
      put('Upside Impact ACV', o['Upside Impact ACV']);
      put('Upside Impact %', o['Upside Impact %']);
      put('aDRM Impact ACV', o['aDRM Impact ACV']);
      put('aDRM Impact %', o['aDRM Impact %']);
      return row;
    });
    return tagFresh(rows);
  }

  // ── adaptCacv: summary.cacv[] → ext cacv raw rows [{values,labels, _saBucket}] + _fresh ──
  function adaptCacv(summaryCacv, saBucketOf) {
    var bucket = typeof saBucketOf === 'function' ? saBucketOf : function () { return 'OTHER'; };
    var src = Array.isArray(summaryCacv) ? summaryCacv : [];
    var rows = src.map(function (c) {
      var product = c['Logical Product'] || '';
      var saLabel = c['Solution Area'] || '';
      var values = {
        Logical_Product_ID: product,
        Solution_Area_ID: saLabel,
        Month: c['Month'] || '',
        Monthly_CACV_EUR_Budget_Current_Year_Financial_Restricted: c['Monthly cACV (EUR)']
      };
      var labels = {
        Logical_Product_ID: product,
        Solution_Area_ID: saLabel
      };
      var r = { values: values, labels: labels };
      r._saBucket = bucket(saLabel);
      return r;
    });
    return tagFresh(rows);
  }

  // ── adaptConsumption: summary.consumption[] → ext 2단계 reshape ───────────
  //   입력: summary.consumption 배열(관례상 1개 원소) = [{subscription:{byMetric,metricList,saIds}, usageBased}]
  //   반환: { snapshotRows, trendByMetricId:{<metricId>:trendRows[]}, usageBased }
  //     snapshotRows: ONE360_CONSUMPTION 핸들러가 돌려줄 [{values:{MetricID,MetricText,Solution_Area,_ActualMeasured,_Licensed}, _saBucket, _saId}]
  //     trendByMetricId[metricId]: ONE360_CONSUMPTION_TREND 핸들러가 돌려줄 [{values:{CalendarMonthYYYYMM,No_Utilized_Max_,No_Entitled_Max_,MetricID}}]
  //     usageBased: summary 그대로(= ext ONE360_BTP_CREDIT shape).
  //   deps: { saBucketOf, normalizeSaId, year }
  function adaptConsumption(summaryConsumptionArr, deps) {
    deps = deps || {};
    var bucket = typeof deps.saBucketOf === 'function' ? deps.saBucketOf : function () { return 'OTHER'; };
    var normSa = typeof deps.normalizeSaId === 'function' ? deps.normalizeSaId : function (x) { return x; };
    var year = deps.year || new Date().getFullYear();

    var arr = Array.isArray(summaryConsumptionArr) ? summaryConsumptionArr : [];
    var entry = arr[0] || {};
    var subscription = entry.subscription || { byMetric: {}, metricList: [], saIds: [] };
    var usageBased = entry.usageBased || { source: 'one360-btp-credit', ok: false, balanceTrend: [], serviceByMonth: [], lineItems: [] };
    var byMetric = subscription.byMetric || {};

    var snapshotRows = [];
    var trendByMetricId = {};

    Object.keys(byMetric).forEach(function (metricId) {
      var m = byMetric[metricId] || {};
      var saLabel = m.solutionArea || '';
      // (1) snapshot 행 — 메트릭 카드 기본 수치(폴백) + 분할조회 pairing 키(_saId).
      snapshotRows.push({
        values: {
          MetricID: metricId,
          MetricText: m.label || metricId,
          Solution_Area_ID: saLabel,      // 렌더/버킷 판정용 라벨
          Solution_Area: saLabel,
          _ActualMeasured: m.currentUsed == null ? null : m.currentUsed,
          _Licensed: m.currentLicensed == null ? null : m.currentLicensed,
          Status: m.status == null ? '' : m.status
        },
        _saBucket: bucket(saLabel),
        _saId: normSa(saLabel, year)
      });
      // (2) per-metric trend 행배열 — months[] 를 순회해 월별 포인트.
      var months = Array.isArray(m.months) ? m.months : [];
      var measured = m.measured || {};
      var subscribed = m.subscribed || {};
      var trendRows = months.map(function (ym) {
        return {
          values: {
            CalendarMonthYYYYMM: ym,
            No_Utilized_Max_: measured[ym] == null ? null : measured[ym],
            No_Entitled_Max_: subscribed[ym] == null ? null : subscribed[ym],
            MetricID: metricId
          }
        };
      });
      trendByMetricId[metricId] = tagFresh(trendRows);
    });

    tagFresh(snapshotRows);
    return { snapshotRows: snapshotRows, trendByMetricId: trendByMetricId, usageBased: usageBased };
  }

  return {
    queryCache: queryCache,
    flagsForProfile: flagsForProfile,
    adaptContracts: adaptContracts,
    adaptOpps: adaptOpps,
    adaptCacv: adaptCacv,
    adaptConsumption: adaptConsumption,
    DEFAULT_CACHE_URL: DEFAULT_CACHE_URL
  };
});
