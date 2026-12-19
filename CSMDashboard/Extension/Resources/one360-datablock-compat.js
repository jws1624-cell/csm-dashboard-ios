'use strict';
// Pure compatibility layer. HTTP, cookies and authentication remain with callers.
// Request objects originate in captured HAR/current widget profiles; only values
// with explicit scope bindings are substituted. No generic legacy-UUID rewrite.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./one360-request-profiles'));
  } else {
    root.One360DatablockCompat = factory(root.One360RequestProfiles);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bundle) {
  if (!bundle || !bundle.profiles) throw new Error('ONE360_PROFILE_BUNDLE_MISSING');
  var clone = function (x) { return JSON.parse(JSON.stringify(x)); };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  function fail(code, message) {
    var e = new Error(code + ': ' + message); e.code = code; return e;
  }
  function pad(value) {
    var s = String(value == null ? '' : value);
    if (!/^\d+$/.test(s)) throw fail('ONE360_SCOPE_INVALID', 'numeric CRM/GU ID required');
    return s.replace(/^0+/, '').padStart(10, '0');
  }
  // ONE360 앱 버전(?version=) 단일 정본 = bundle.appVersion. 블록별 값 아님 — 모든 요청/metadata probe 가 이 값을 쓴다.
  function appVersion() {
    if (!bundle.appVersion) throw fail('ONE360_APP_VERSION_MISSING', 'one360-request-profiles appVersion');
    return String(bundle.appVersion);
  }
  function profile(name) {
    var p = bundle.profiles[name];
    if (!p || !p.request) throw fail('ONE360_PROFILE_UNVERIFIED', name);
    if (p.semanticVerified === false) throw fail('ONE360_PROFILE_UNVERIFIED', name + ' measure semantics not verified');
    return p;
  }
  function resolveSaIds(value) {
    var taxonomy = bundle.taxonomy || {};
    var key = String(value || 'all').toLowerCase();
    if (taxonomy[key]) return taxonomy[key].slice();
    if ((taxonomy.all || []).includes(value)) return [value];
    throw fail('ONE360_SA_UNVERIFIED', String(value));
  }
  function filterItems(payload) {
    return (payload.filters || []).flatMap(function (f) { return f.values || []; });
  }
  function removeFilters(payload, columns) {
    payload.filters = (payload.filters || []).map(function (f) {
      var copy = Object.assign({}, f);
      copy.values = (f.values || []).filter(function (v) { return !columns.includes(v.column); });
      return copy;
    }).filter(function (f) { return f.values.length > 0; });
  }
  function buildRequest(name, context) {
    context = context || {};
    var p = profile(name);
    var request = clone(p.request);
    request.version = appVersion();
    var body = request.payload;
    var accountId = context.accountId != null ? pad(context.accountId) : null;
    var guId = context.guAccountId != null ? pad(context.guAccountId) : null;
    var isGu = context.isGuMode === true;
    if (isGu && !p.allowGu) throw fail('ONE360_SCOPE_UNVERIFIED', name + ' GU_CUSTOMER');
    if (Array.isArray(context.saIds) && context.saIds.length === 0) throw fail('ONE360_SCOPE_INVALID', name + ' empty SA scope');
    if (isGu) removeFilters(body, ['CUSTOMER_ID']);
    var selection = isGu ? guId || accountId : accountId;
    var accountParam = (body.parameterValues || []).find(function (v) { return v.parameter === 'IP_ACCOUNT_SELECTION'; });
    if (accountParam) {
      if (!selection) throw fail('ONE360_SCOPE_INVALID', name + ' accountId required');
      accountParam.values = [selection];
    } else if (p.requiresAccount && !selection) {
      throw fail('ONE360_SCOPE_INVALID', name + ' accountId required');
    }
    (body.parameterValues || []).forEach(function (v) {
      if (v.parameter === 'IP_DASHBOARD_TYPE') v.values = [isGu ? 'GU_CUSTOMER' : 'SINGLE_CUSTOMER'];
      if (v.parameter === 'IP_CURRENCY' && context.currency) v.values = [context.currency];
      if (v.parameter === 'TARGET_CURRENCY1' && context.currency) v.values = [context.currency];
    });
    // Current UI forceToUndefined resolves to omission, never the literal text.
    body.parameterValues = (body.parameterValues || []).filter(function (v) {
      return v.parameter !== 'IP_AUTH_SCENARIO';
    });
    if (context.saIds === null) {
      if (!p.allowAllSa) throw fail('ONE360_SCOPE_UNVERIFIED', name + ' all-SA');
      removeFilters(body, ['SOLUTION_AREA_ID', 'SOLUTION_AREA_KEY', 'SUB_SOLUTION_AREA_ID', 'SUB_SOLUTION_AREA_KEY']);
    }
    if (context.metricId === null) {
      if (!p.allowAllMetrics) throw fail('ONE360_SCOPE_UNVERIFIED', name + ' all metrics');
      removeFilters(body, ['METRIC_ID']);
    }
    if (context.quarters === null) removeFilters(body, ['YEAR_QUARTER', 'CLOSING_YEAR_QUARTER']);
    filterItems(body).forEach(function (v) {
      if (v.column === 'CUSTOMER_ID' && selection) v.values = [selection];
      if (v.column === 'GLOBAL_ULTIMATE_ID' && guId) v.values = [guId];
      if (['account_reference_crm_account_id', 'account_reference_sap_top_view_parent_id'].includes(v.column) && selection) v.values = [selection];
      if (['SOLUTION_AREA_ID', 'SOLUTION_AREA_KEY'].includes(v.column) && Array.isArray(context.saIds)) v.values = context.saIds.slice();
      if (v.column === 'METRIC_ID' && context.metricId != null) v.values = [String(context.metricId)];
      if (v.column === 'ITEM_PAST_CURRENT_FUTURE' && Array.isArray(context.periods)) v.values = context.periods.slice();
      if (['YEAR_QUARTER', 'CLOSING_YEAR_QUARTER'].includes(v.column) && Array.isArray(context.quarters)) v.values = context.quarters.slice();
      if (['month', 'MONTH'].includes(v.column) && v.operator === 'GT_EQ' && context.year != null) {
        var year = String(context.year);
        if (!/^\d{4}$/.test(year)) throw fail('ONE360_SCOPE_INVALID', 'four-digit cACV year required');
        v.values = [year + '-01-01'];
      }
    });
    if (p.paginate) {
      var verifiedSize = p.pageSize || body.limit;
      if (!verifiedSize) throw fail('ONE360_PAGINATION_UNVERIFIED', name + ' page size');
      if (context.pageSize && context.pageSize > verifiedSize) throw fail('ONE360_PAGINATION_UNVERIFIED', name + ' requested page size exceeds verified size');
      body.limit = context.pageSize || verifiedSize;
      body.offset = context.offset || 0;
    }
    return request;
  }
  function buildMetadataProbe(name) {
    var p = profile(name || 'account');
    var request = p.request;
    return {
      host: request.host, appId: request.appId,
      datablockId: request.datablockId, version: appVersion(),
      method: 'GET',
      url: 'https://' + request.host + '/api/datablocks/v1/apps/' + request.appId +
        '/datablocks?version=' + appVersion() + '&ids=' + request.datablockId
    };
  }
  function normalizeRows(name, rows, context) {
    context = context || {};
    var p = profile(name);
    if (!Array.isArray(rows)) throw fail('ONE360_SCHEMA_MISMATCH', name + ' rows must be an array');
    var result = rows.map(function (row) {
      var raw = row && (row.values || row);
      if (!raw || typeof raw !== 'object') throw fail('ONE360_SCHEMA_MISMATCH', name + ' invalid row');
      (p.requiredFields || []).forEach(function (key) {
        if (!has(raw, key)) throw fail('ONE360_SCHEMA_MISMATCH', name + ' missing ' + key);
      });
      if (Array.isArray(context.saIds) && p.responseSaField) {
        if (!has(raw, p.responseSaField)) throw fail('ONE360_SCHEMA_MISMATCH', name + ' missing response SA identity ' + p.responseSaField);
        if (!context.saIds.includes(raw[p.responseSaField])) throw fail('ONE360_SCOPE_MISMATCH', name + ' response solution area does not match request');
      }
      if (context.isGuMode) (p.requiredGuFields || ['GLOBAL_ULTIMATE_ID']).forEach(function (key) {
        if (!has(raw, key)) throw fail('ONE360_SCOPE_MISMATCH', name + ' missing GU identity ' + key);
      });
      if (Array.isArray(context.periods) && raw.ITEM_PAST_CURRENT_FUTURE && !context.periods.includes(raw.ITEM_PAST_CURRENT_FUTURE)) {
        throw fail('ONE360_SCOPE_MISMATCH', name + ' response contract phase does not match request');
      }
      var expected = context.isGuMode ? context.guAccountId || context.accountId : context.accountId;
      var identity = raw.CUSTOMER_ID;
      if (identity && expected && !context.isGuMode && pad(identity) !== pad(expected)) {
        throw fail('ONE360_SCOPE_MISMATCH', name + ' response customer does not match request');
      }
      if (context.isGuMode && raw.GLOBAL_ULTIMATE_ID && expected && pad(raw.GLOBAL_ULTIMATE_ID) !== pad(expected)) {
        throw fail('ONE360_SCOPE_MISMATCH', name + ' response GU does not match request');
      }
      if (context.metricId != null && raw.METRIC_ID != null && String(raw.METRIC_ID) !== String(context.metricId)) {
        throw fail('ONE360_SCOPE_MISMATCH', name + ' response metric does not match request');
      }
      var values = Object.assign({}, raw);
      var labels = Object.assign({}, row.labels || {});
      Object.keys(p.aliases || {}).forEach(function (legacy) {
        var current = p.aliases[legacy];
        if (has(raw, current)) values[legacy] = raw[current];
        if (has(labels, current)) labels[legacy] = labels[current];
      });
      if (name === 'account') {
        labels.CRMAccountID = raw.CUSTOMER;
        labels.SAPViewTopParent = raw.GLOBAL_ULTIMATE;
      }
      if (name === 'contracts') {
        if (has(raw, 'MATERIAL')) labels.MaterialID = raw.MATERIAL;
        if (has(raw, 'SALES_DOCUMENT_TYPE')) labels.SalesDocumentType = raw.SALES_DOCUMENT_TYPE;
      }
      if (name === 'systems') {
        // Preserve the Data Center label from its own ID, never a system name.
        values.DataCenterExternalDescription = labels.DATA_CENTER_ID || '';
        labels.DataCenterExternalDescription = labels.DATA_CENTER_ID || '';
      }
      if (name === 'cacv') {
        if (!labels.Logical_Product_ID && raw.LOGICAL_PRODUCT) labels.Logical_Product_ID = raw.LOGICAL_PRODUCT;
        if (!labels.Solution_Area_ID && raw.SOLUTION_AREA) labels.Solution_Area_ID = raw.SOLUTION_AREA;
      }
      if (name === 'licenseSnapshot') {
        // Old _Used_1CSW is a 0..1 ratio. NO_UTILIZED is absolute measured units.
        if (has(raw, 'UTILIZATION_PERCENTAGE')) {
          values._Used_1CSW = raw.UTILIZATION_PERCENTAGE == null ? null : Number(raw.UTILIZATION_PERCENTAGE) / 100;
        }
      }
      if (name === 'licenseTrend') {
        var month = String(raw['year-month']);
        if (/^\d{6}$/.test(month)) values.CalendarMonthYYYYMM = month.slice(0, 4) + '-' + month.slice(4, 6) + '-01';
        else if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(month)) values.CalendarMonthYYYYMM = month;
        else throw fail('ONE360_SCHEMA_MISMATCH', name + ' unrecognized calendar month');
      }
      return Object.assign({}, row.values ? row : {}, { values: values, labels: labels, children: row.children || [] });
    });
    if (has(rows, '_fresh')) Object.defineProperty(result, '_fresh', { value: rows._fresh, enumerable: false });
    return result;
  }
  async function fetchRows(name, context, execute) {
    context = context || {};
    if (typeof execute !== 'function') throw fail('ONE360_EXECUTOR_REQUIRED', name);
    var p = profile(name);
    var all = [], offset = 0, previous = null, fresh = false;
    var maxPages = context.maxPages || 100;
    for (var page = 0; page < maxPages; page++) {
      var request = buildRequest(name, Object.assign({}, context, { offset: offset }));
      var rows = await execute(request);
      if (!Array.isArray(rows)) throw fail('ONE360_SCHEMA_MISMATCH', name + ' executor did not return rows');
      fresh = fresh || rows._fresh === true;
      var normalized = normalizeRows(name, rows, context);
      var fingerprint = JSON.stringify(rows);
      if (offset && fingerprint === previous && rows.length) {
        throw fail('ONE360_PAGINATION_STALLED', name + ' server repeated the previous page');
      }
      previous = fingerprint;
      all.push.apply(all, normalized);
      if (!p.paginate || rows.length < request.payload.limit) {
        if (fresh) Object.defineProperty(all, '_fresh', { value: true, enumerable: false });
        return all;
      }
      if (!p.paginationVerified) throw fail('ONE360_PAGINATION_UNVERIFIED', name + ' reached page limit');
      offset += rows.length;
    }
    throw fail('ONE360_PAGINATION_LIMIT', name + ' results exceed verified paging bound');
  }
  return {
    buildRequest: buildRequest, buildMetadataProbe: buildMetadataProbe,
    normalizeRows: normalizeRows, fetchRows: fetchRows,
    getProfile: profile, padCrmId: pad, resolveSaIds: resolveSaIds, appVersion: appVersion
  };
});
