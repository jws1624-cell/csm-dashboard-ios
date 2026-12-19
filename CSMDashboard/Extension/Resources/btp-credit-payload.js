// btp-credit-payload.js — ONE360 BTP Credit datablock POST 바디 빌더 (version = one360-request-profiles appVersion)
// royalty(reporting.ondemand.com XLSX) 대체: ONE360 BTP Credits datablock 2종을 ext 본인
//   크롬 SSO 쿠키로 직접 조회한다. downtime-payload.js 패턴 미러.
//
// 정본(맥북 one360-extract.js fetchBtpCredit + one360-btp-*.json):
//   BTP_BALANCE_DB  = 0894a192-5f82-442d-94a1-7596b252fcc5 (월별 잔액 추이)
//   BTP_SERVICE_DB  = 903419c1-8a36-485a-8c48-97b1f149f1c2 (서비스별 소비, 최신 billed month 스냅샷)
//   version 548, host one360.for.sap.
//
// ⚠️ payload 정본의 parameterValues/filters 는 계열 C(parameter 키, nucleus*). background.js의
//    makeParams/makeFilterBlock 과 섞지 않는다. padCrm(10자리 zero-pad) 재사용.
//
// 🚨 service payload 의 BILL_MONTH / SOLUTION_AREA_ID 연도는 하드코딩 금지 — 동적 생성한다.
//    안전한 2단계: balance 먼저 조회 → 응답 bill-month-1 최대값에서 최신 billed month(YYYYMM) 추출
//    → service 에 전달. balance 가 비면 현재월-1 폴백(billMonth 없으면 핸들러가 skip 판단).
//
// 브라우저(background.js importScripts) + node(테스트) 양쪽 로드.

(function (root) {
  'use strict';

  var BTP_BALANCE_DB = '0894a192-5f82-442d-94a1-7596b252fcc5';
  var BTP_SERVICE_DB = '903419c1-8a36-485a-8c48-97b1f149f1c2';
  // ONE360 앱 버전 = one360-request-profiles.js appVersion 단일 정본. 로드 순서와 무관하게 요청 생성 시점에 읽는다.
  function appVersion() {
    var b = (typeof module !== 'undefined' && module.exports) ? require('./one360-request-profiles') : root.One360RequestProfiles;
    if (!b || !b.appVersion) throw new Error('ONE360_APP_VERSION_MISSING: one360-request-profiles.js not loaded');
    return String(b.appVersion);
  }

  var BALANCE_COLUMNS = [
    'ORDER_ID', 'AGREEMENT_ID', 'bill-month-1', 'BILL_START_DATE', 'BILL_END_DATE',
    'TOTAL_CLOUD_CREDIT_FINANCIAL_RESTRICTION', 'OPENING_BALANCE_FINANCIAL_RESTRICTION',
    'USED_CLOUD_CREDIT_FINANCIAL_RESTRICTION', 'CLOSING_BALANCE_FINANCIAL_RESTRICTION',
    'OVERAGE_FINANCIAL_RESTRICTION',
  ];
  var SERVICE_COLUMNS = ['RATED_AMOUNT_EUR', 'SERVICE_SHORT_NAME'];

  // CRM ID 10자리 zero-pad (payload account 정본: 0001234020). 멱등.
  function padCrm(crmId) {
    return String(crmId == null ? '' : crmId).replace(/^0+/, '').padStart(10, '0');
  }

  // 계열 C parameterValue 1개. ★ 키는 `parameter` (not `name`).
  function creditParam(parameter, values, idx) {
    return {
      isDatablockParameterValues: false,
      parameter: parameter,
      properties: { immutable: false },
      values: values,
      isNucleusParameterValue: true,
      nucleusParameterId: 'nucleus_id_credit_' + idx,
    };
  }

  // 단일 nucleus 필터 항목.
  function creditFilterItem(c, idx) {
    return {
      cachedLabels: {},
      column: c.column,
      isDatablockFilter: false,
      operator: c.operator,
      properties: { immutable: !!c.immutable, showInFrontend: c.showInFrontend !== false },
      values: c.values,
      connectionOperator: 'AND',
      isNucleusFilter: true,
      nucleusFilterId: 'nucleus_id_cf_' + idx,
      filterBlockId: 'runtimeFilterBlock',
      resolveOnly: false,
      isEntryKeyFilter: false,
      isFilledFromContext: c.isFilledFromContext !== false,
    };
  }

  function creditFilterBlock(conds) {
    if (!conds || !conds.length) return [];
    return [{
      connectionOperator: 'AND',
      operator: 'AND',
      properties: { immutable: false, showInFrontend: true },
      values: conds.map(creditFilterItem),
      filterBlockId: 'runtimeFilterBlock',
      isFilledFromContext: false,
    }];
  }

  function sortStep(column, direction) {
    return { alwaysApply: false, column: column, direction: direction || 'ASC', isDatablockSortStep: false, properties: {} };
  }

  // buildBtpBalanceRequest(crmId) → { datablockId, version, payload }.
  //   필터 BILL_END_DATE GT_EQ ${exp:currentMonth-13M}, sort bill-month-1 DESC.
  function buildBtpBalanceRequest(crmId) {
    var padded = padCrm(crmId);
    return {
      datablockId: BTP_BALANCE_DB,
      version: appVersion(),
      payload: {
        filters: creditFilterBlock([
          { column: 'BILL_END_DATE', operator: 'GT_EQ', values: ['${exp:currentMonth-13M}'],
            immutable: true, showInFrontend: false },
        ]),
        sortSteps: [sortStep('bill-month-1', 'DESC')],
        parameterValues: [
          creditParam('IP_CURRENCY', ['EUR'], 1),
          creditParam('IP_DASHBOARD_TYPE', ['SINGLE_CUSTOMER'], 2),
          creditParam('IP_AUTH_SCENARIO', [padded], 3),
          creditParam('IP_ACCOUNT_SELECTION', [padded], 4),
        ],
        columns: BALANCE_COLUMNS,
      },
    };
  }

  // buildBtpServiceRequest(crmId, saCode, billMonth) → { datablockId, version, payload }.
  //   필터 SOLUTION_AREA_ID IN [saCode] + BILL_MONTH IN [billMonth], sort RATED_AMOUNT_EUR DESC.
  //   saCode/billMonth 는 호출측에서 동적 생성(balance 최신월 기준). 하드코딩 금지.
  function buildBtpServiceRequest(crmId, saCode, billMonth) {
    var padded = padCrm(crmId);
    return {
      datablockId: BTP_SERVICE_DB,
      version: appVersion(),
      payload: {
        filters: creditFilterBlock([
          { column: 'SOLUTION_AREA_ID', operator: 'IN', values: [saCode],
            immutable: true, showInFrontend: true },
          { column: 'BILL_MONTH', operator: 'IN', values: [billMonth],
            immutable: false, showInFrontend: true, isFilledFromContext: false },
        ]),
        sortSteps: [sortStep('RATED_AMOUNT_EUR', 'DESC')],
        parameterValues: [
          creditParam('IP_ACCOUNT_SELECTION', [padded], 13),
          creditParam('IP_DASHBOARD_TYPE', ['SINGLE_CUSTOMER'], 14),
          creditParam('IP_CURRENCY', ['EUR'], 16),
        ],
        columns: SERVICE_COLUMNS,
      },
    };
  }

  // balanceTrend rows → 최신 billed month (YYYYMM) 추출. bill-month-1 은 YYYY-MM-DD/YYYYMM/YYYY-MM
  //   등 형식이 섞일 수 있어 숫자만 추려 앞 6자리(YYYYMM)로 정규화한 최대값을 쓴다. 없으면 ''.
  function latestBilledMonth(balanceRows) {
    if (!Array.isArray(balanceRows) || !balanceRows.length) return '';
    var months = balanceRows
      .map(function (r) {
        var v = (r && r.values) ? r.values : r;
        var raw = v && (v['bill-month-1'] != null ? v['bill-month-1'] : v.BILL_END_DATE);
        return String(raw == null ? '' : raw).replace(/\D/g, '').slice(0, 6);
      })
      .filter(function (m) { return m.length === 6; });
    if (!months.length) return '';
    return months.sort().slice(-1)[0];
  }

  // billMonth(YYYYMM) → SOLUTION_AREA_ID (SABTP.YYYY). billMonth 없으면 현재 연도 폴백.
  function saCodeForMonth(billMonth) {
    var y = (billMonth && String(billMonth).length >= 4)
      ? String(billMonth).slice(0, 4)
      : String(new Date().getFullYear());
    return 'SABTP.' + y;
  }

  // 현재월-1 (YYYYMM) 폴백 — balance 가 비어 최신월을 모를 때.
  function prevMonthYm(now) {
    var d = now ? new Date(now.getTime()) : new Date();
    d.setMonth(d.getMonth() - 1);
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    return String(y) + m;
  }

  var api = {
    BTP_BALANCE_DB: BTP_BALANCE_DB,
    BTP_SERVICE_DB: BTP_SERVICE_DB,
    BALANCE_COLUMNS: BALANCE_COLUMNS,
    SERVICE_COLUMNS: SERVICE_COLUMNS,
    padCrm: padCrm,
    buildBtpBalanceRequest: buildBtpBalanceRequest,
    buildBtpServiceRequest: buildBtpServiceRequest,
    latestBilledMonth: latestBilledMonth,
    saCodeForMonth: saCodeForMonth,
    prevMonthYm: prevMonthYm,
  };

  Object.defineProperty(api, 'BTP_CREDIT_VERSION', { enumerable: true, get: appVersion }); // 호환: 값은 profiles appVersion
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BtpCreditPayload = api;
})(typeof self !== 'undefined' ? self : this);
