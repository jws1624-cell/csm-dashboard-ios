// downtime-payload.js — Downtime Events datablock POST 바디 빌더 (version = one360-request-profiles appVersion)
// 역공학 근거: 다운타임이벤트.har (2026-11-22 라이브 캡처) — ONE360 Cloud Availability 탭
//            하단 downtime event 테이블 요청. datablock cb39593b, LG Innotek 254행 200 검증.
//
// ⚠️ ai360-payload.js와 동일 패턴: 계열 C 파라미터(IP_ACCOUNT_SELECTION / IP_DASHBOARD_TYPE),
//    키는 `parameter`(not name). background.js의 makeParams/makeFilterBlock과 섞지 않는다.
//
// Solution Area 필터는 buildDowntimeRequest(crmId, saCodes)의 saCodes로 교체 가능.
//   상단 Component 필터(BDC→SADA.YYYY, BTP→SABTP.YYYY)와 연동하기 위함. 미지정 시 ['SADA.2026'].
//
// 브라우저(background.js, importScripts)와 node(테스트) 양쪽에서 로드된다.

(function (root) {
  'use strict';

  var DOWNTIME_DB = 'cb39593b-ac15-4371-9619-daa82bededb0';
  // ONE360 앱 버전 = one360-request-profiles.js appVersion 단일 정본. 로드 순서와 무관하게 요청 생성 시점에 읽는다.
  function appVersion() {
    var b = (typeof module !== 'undefined' && module.exports) ? require('./one360-request-profiles') : root.One360RequestProfiles;
    if (!b || !b.appVersion) throw new Error('ONE360_APP_VERSION_MISSING: one360-request-profiles.js not loaded');
    return String(b.appVersion);
  }

  // 테이블 호출 columns. CUSTOMER_ID는 스코프 라벨용(테이블 미노출).
  // 🚀 1단계 조회: 이벤트 레벨 SOLUTION_AREA/SUB_SOLUTION_AREA/SYSTEM_ROLE 포함 → 테넌트 드릴다운 불필요.
  //    SUB_SOLUTION_AREA(제품군)를 하단 테이블 핵심 컬럼으로 표시(SA는 상단 Component 필터).
  var DOWNTIME_COLUMNS = [
    'EVENT_ID', 'EVENT_TYPE_CONS', 'EVENT_PHASE', 'START_TST_GMT', 'END_TST_GMT',
    'FORMATTED_EVENT_DURATION', 'EVENT_STATUS', 'DOWNTIME_TYPE_CODE', 'SLA_RELEVANT',
    'DATA_CENTER', 'COUNT_TENANT', 'CUSTOMER_ID',
    'SOLUTION_AREA', 'SUB_SOLUTION_AREA', 'SYSTEM_ROLE',
  ];

  // CRM ID 10자리 패딩.
  function padCrm(crmId) {
    return String(crmId == null ? '' : crmId).replace(/^0+/, '').padStart(10, '0');
  }

  // Event ID → SPC 공지 상세 딥링크 (har 원문 돋보기 링크 형식, SPC 인증 필요).
  function spcUrl(eventId) {
    return eventId ? 'https://notif.spc.ondemand.com/open?evt=' + encodeURIComponent(eventId) : '';
  }

  // 계열 C 파라미터 1개. ★ 키는 `parameter` (not `name`).
  function dtParam(parameter, values, idx) {
    return {
      parameter: parameter,
      values: values,
      properties: { immutable: false },
      isDatablockParameterValues: false,
      isNucleusParameterValue: true,
      nucleusParameterId: 'p_downtime_' + idx,
    };
  }

  // 단일 nucleus 필터 항목.
  function dtFilterItem(c) {
    return {
      properties: { showInFrontend: true, immutable: false },
      column: c.column,
      operator: c.operator,
      values: c.values,
      cachedLabels: {},
      isDatablockFilter: false,
      connectionOperator: 'AND',
      isNucleusFilter: true,
      filterBlockId: 'runtimeFilterBlock',
      isEntryKeyFilter: false,
      isFilledFromContext: true,
    };
  }

  function dtFilterBlock(conds) {
    if (!conds || !conds.length) return [];
    return [{
      connectionOperator: 'AND',
      operator: 'AND',
      properties: { immutable: false, showInFrontend: true },
      values: conds.map(dtFilterItem),
      filterBlockId: 'runtimeFilterBlock',
      isFilledFromContext: false,
    }];
  }

  function sortStep(column, direction) {
    return { column: column, direction: direction || 'ASC', alwaysApply: true, properties: {}, isDatablockSortStep: false };
  }

  // buildDowntimeRequest(crmId) → { datablockId, version, payload }.
  // 🚀 SOLUTION_AREA_ID 서버 필터 제거: 전체 SA(BDC+BTP+Other)를 1회 조회 후
  //    Component(BDC/BTP/Other) 토글은 클라이언트 필터(이벤트 SOLUTION_AREA 기준)로 처리.
  //    다른 ONE360 탭(Contract/Consumption)과 동일한 '1회 로드 + 클라 필터' 패턴 — SA 토글 즉각 반응, 재조회 0.
  //    (saCodes 인자는 하위호환으로 받되 무시)
  // 🔧 2026-12-09: 단일 호출 500행 상한 → 대형 고객(삼성 1년=1000행)은 잘림. offset 페이징(background 가 반복).
  //   서버 기간은 1년 고정(리포트 분기 뷰와 캐시 공유) — 상단 1/3/6개월은 클라이언트 필터(filterRowsByPeriod).
  var PAGE_SIZE = 500;
  var MAX_PAGES = 10; // 5000행 상한(초과 시 truncated 표시)
  function buildDowntimeRequest(crmId, saCodes, opts) { // eslint-disable-line no-unused-vars
    var padded = padCrm(crmId);
    var offset = (opts && Number(opts.offset) > 0) ? Math.floor(Number(opts.offset)) : 0;
    // 🔧 2026-12-09(사용자 지적): 고정 '최근 1년'은 Report 분기 선택(현재+과거 4분기)의 가장 오래된 분기 앞부분을
    //   잘랐다(12/9 기준 2025-Q4 의 10/1~12/8 누락 → 0건 오판). 시작일 = 가장 오래된 선택 분기 1일(fetchFromDay).
    var fromDay = (opts && /^\d{4}-\d{2}-\d{2}$/.test(String(opts.fromDay || ''))) ? String(opts.fromDay) : null;
    return {
      datablockId: DOWNTIME_DB,
      version: appVersion(),
      payload: {
        filters: dtFilterBlock([
          { column: 'START_DATE', operator: 'GT_EQ', values: [fromDay || '${exp:currentDay-1y}'] },
        ]),
        sortSteps: [sortStep('START_TST_GMT', 'DESC')],
        parameterValues: [
          dtParam('IP_ACCOUNT_SELECTION', [padded], 'acct'),
          dtParam('IP_DASHBOARD_TYPE', ['SINGLE_CUSTOMER'], 'type'),
        ],
        columns: DOWNTIME_COLUMNS,
        offset: offset,
        limit: PAGE_SIZE,
      },
    };
  }

  // 조회 시작일 = 현재 분기 시작월 - 12개월의 1일 = Report 분기 선택지(현재+과거 4분기) 중 가장 오래된 분기 시작.
  //   (report-builder.js quarterRange 와 같은 규칙 — 둘이 어긋나면 downtime-period.test.js 가 잡는다.)
  function fetchFromDay(now) {
    var base = now instanceof Date ? now : new Date();
    var y = base.getFullYear(), qStartM = Math.floor(base.getMonth() / 3) * 3; // 0-based
    var d = new Date(y - 1, qStartM, 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
  }

  // 상단 periodSelect(일수) → 시작일 'YYYY-MM-DD'(GMT — START_TST_GMT 와 같은 기준). 잘못된 값이면 null(필터 없음).
  function periodFromDay(days, now) {
    var n = Number(days);
    if (!Number.isFinite(n) || n <= 0) return null;
    var base = now instanceof Date ? now : new Date();
    var d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()) - n * 86400000);
    return d.toISOString().slice(0, 10);
  }
  function _start(r) { var v = (r && r.values) || r || {}; return String(v.START_TST_GMT || ''); }
  function filterRowsByPeriod(rows, fromDay) {
    if (!fromDay) return (rows || []).slice();
    return (rows || []).filter(function (r) { var s = _start(r); return s && s.slice(0, 10) >= fromDay; });
  }
  // 한 이벤트가 제품(System Role)·DC 별로 여러 행 → 요약 집계는 EVENT_ID 고유 수.
  function uniqueEventCount(rows) {
    var seen = {}, n = 0;
    (rows || []).forEach(function (r, i) {
      var v = (r && r.values) || r || {};
      var k = v.EVENT_ID ? 'id:' + v.EVENT_ID : 'row:' + i;
      if (!seen[k]) { seen[k] = 1; n++; }
    });
    return n;
  }

  // 🚀 테넌트 드릴다운 폐지: 제품군은 1단계 조회의 SUB_SOLUTION_AREA/SYSTEM_ROLE로 충분.
  //    (buildTenantsRequest / TENANT_COLUMNS 제거 — 과거 2단계 Impacted Tenants 조회용이었음)

  var api = {
    DOWNTIME_DB: DOWNTIME_DB,
    DOWNTIME_COLUMNS: DOWNTIME_COLUMNS,
    padCrm: padCrm,
    spcUrl: spcUrl,
    buildDowntimeRequest: buildDowntimeRequest,
    PAGE_SIZE: PAGE_SIZE,
    MAX_PAGES: MAX_PAGES,
    periodFromDay: periodFromDay,
    fetchFromDay: fetchFromDay,
    filterRowsByPeriod: filterRowsByPeriod,
    uniqueEventCount: uniqueEventCount,
  };

  // node (테스트) + 브라우저(background.js importScripts / sidepanel window) 양쪽 export.
  Object.defineProperty(api, 'DOWNTIME_VERSION', { enumerable: true, get: appVersion }); // 호환: 값은 profiles appVersion
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DowntimePayload = api;
})(typeof self !== 'undefined' ? self : this);
