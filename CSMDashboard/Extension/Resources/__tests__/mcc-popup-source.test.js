'use strict';
// Execute production popup functions, with mocked Safari session/HTTP/DOM only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
function production(name) {
  const re = new RegExp(`^(?:async )?function ${name}\\(`, 'm');
  const match = re.exec(source);
  assert.ok(match, `Missing production function ${name}`);
  const rest = source.slice(match.index);
  const next = /\n(?:async )?function \w+\(/.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}
function context(overrides = {}) {
  let token = 'valid-token';
  const calls = [], notices = [];
  const elements = new Map();
  const storage = overrides.storage || {};
  const ctx = {
    AbortController, mccSubmissionsInFlight: new Set(),
    browserAPI: { storage: { local: {
      get: async key => ({ [key]: storage[key] }),
      set: async rows => Object.assign(storage, rows),
      remove: async key => { delete storage[key]; }
    } } },
    URLSearchParams, crypto: { randomUUID: () => 'fixed-request-guid' },
    ITSM_BASE: 'https://itsm.services.sap', MCC_CATALOG_SYS_ID: 'catalog', MCC_PORTAL_ID: 'portal',
    console: { log() {}, warn() {}, error() {} },
    window: { CSMSession: {
      getToken: () => token,
      ensureSession: async () => { token = 'renewed-token'; return true; },
      invalidate: () => { token = null; }
    } },
    fetch: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.includes('xmlhttp.do')) return response(200, { isValid: true });
      if (url.includes('sysparm_fields=priority')) return response(200, { result: { priority: { value: '2', display_value: '2 - High' } } });
      return response(200, { result: { number: 'ESC1552626', sys_id: 'a'.repeat(32) } });
    },
    document: {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, { value: 'Edited ' + id, checked: id === 'mccAssignProcessor', disabled: false, textContent: '' });
        return elements.get(id);
      },
      querySelector(selector) { return selector.includes('mccAction') ? { value: 'assign_processor' } : null; }
    },
    selectedCase: null, showToast: (...args) => notices.push(args), t: key => key,
    ...overrides
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'mcc-core.js'), 'utf8'), ctx);
  for (const name of ['getStr', 'getReferenceId', 'isSessionBreakStatus', 'itsmRequest', 'parseMccValidation', 'getMccRecord',
    'ensureMccCaseDetail', 'buildMccEvidence', 'generateMccFields', 'configureMccActions', 'parseMccFields', 'stripHtml', 'fillMccForm', 'submitMcc', 'uploadAttachment']) {
    vm.runInContext(production(name), ctx);
  }
  return { ctx, calls, notices, elements, storage, setToken: value => { token = value; } };
}
function response(status, body, type = 'basic') {
  return { status, type, ok: status >= 200 && status < 300,
    text: async () => typeof body === 'string' ? body : JSON.stringify(body), json: async () => body };
}
const sample = { sys_id: 'b'.repeat(32), number: 'CS2026000001', account_sys_id: 'c'.repeat(32),
  priority: '3 - Medium', priority_code: '3', state_code: '2', _detail: {}, _journal: 'Complete journal' };
let passed = 0;
async function test(name, run) { await run(); passed++; process.stdout.write('  ✓ ' + name + '\n'); }
(async () => {
  await test('MCC uses actual popup SessionManager and submits the edited fields unchanged', async () => {
    const { ctx, calls, notices } = context(); let closed = false;
    await ctx.submitMcc({ ...sample }, { remove() { closed = true; } });
    assert.equal(calls.length, 3);
    const post = calls[2];
    assert.equal(post.options.headers['X-UserToken'], 'valid-token');
    const body = JSON.parse(post.options.body);
    assert.equal(body.variables.business_impact, 'Edited mccBi');
    assert.equal(body.variables.request_title, 'Edited mccTitle');
    assert.equal(body.variables.upcoming, 'Edited mccDue');
    assert.equal(body.variables.assign_processor, 'true');
    assert.equal(body.variables.speed_up, 'false');
    assert.ok(closed); assert.ok(notices.some(n => n[0].includes('ESC1552626')));
  });
  await test('missing token is acquired using the existing manager', async () => {
    const { ctx, calls, setToken } = context(); setToken(null);
    await ctx.itsmRequest('/api/test', { method: 'POST', body: '{}' });
    assert.equal(calls[0].options.headers['X-UserToken'], 'renewed-token');
  });
  await test('explicit POST authentication rejection renews once', async () => {
    let count = 0;
    const { ctx, calls } = context({ fetch: async (url, options) => {
      calls.push({ url, options }); return response(++count === 1 ? 401 : 200, {});
    } });
    await ctx.itsmRequest('/api/test', { method: 'POST', body: '{}' });
    assert.equal(count, 2); assert.equal(calls[1].options.headers['X-UserToken'], 'renewed-token');
  });
  await test('network error and ambiguous POST response are never retried', async () => {
    let count = 0;
    const { ctx } = context({ fetch: async () => { count++; throw new Error('network lost'); } });
    await assert.rejects(ctx.itsmRequest('/api/test', { method: 'POST' }), /network lost/);
    assert.equal(count, 1);
    const second = context({ fetch: async () => { count++; return response(0, '', 'opaqueredirect'); } });
    await assert.rejects(second.ctx.itsmRequest('/api/test', { method: 'POST' }), /ITSM/);
    assert.equal(count, 2);
  });
  await test('validation rejects false, server errors, malformed and empty responses', () => {
    const { ctx } = context();
    for (const raw of ['{"isValid":false}', '{"hasError":true}', '<html>login</html>', '', '{}']) {
      assert.throws(() => ctx.parseMccValidation(raw), /MCC/);
    }
    assert.equal(ctx.parseMccValidation('<xml answer="{&quot;isValid&quot;:true}"/>').isValid, true);
  });
  await test('validation rejection stops before POST and preserves the editable form', async () => {
    let count = 0;
    const { ctx, elements, notices } = context({ fetch: async () => { count++; return response(200, { isValid: false }); } });
    await ctx.submitMcc({ ...sample }, { remove() { throw new Error('Must remain open'); } });
    assert.equal(count, 1); assert.equal(elements.get('mccSubmit').disabled, false);
    assert.ok(notices.some(n => n[1] === 'error'));
  });
  await test('empty required field or missing account prevents MCC POST', async () => {
    const { ctx, calls, elements } = context();
    ctx.document.getElementById('mccBi').value = ' ';
    await ctx.submitMcc({ ...sample }, { remove() {} }); assert.equal(calls.length, 0);
    elements.get('mccBi').value = 'Evidence';
    const second = context({ fetch: async () => response(200, { result: { account: '' } }) });
    await second.ctx.submitMcc({ ...sample, account_sys_id: '' }, { remove() {} });
    assert.ok(second.notices.some(n => n[0].includes('account')));
  });
  await test('success accepts documented ESC receipts and requires a real record sys_id', () => {
    const { ctx } = context();
    for (const result of [{ sys_id: '-1' }, { sys_id: 'a'.repeat(32) }, { number: 'invalid' }, { number: 'ESC1552626', sys_id: '-1' }]) {
      assert.throws(() => ctx.getMccRecord({ result }), /MCC/);
    }
    assert.equal(ctx.getMccRecord({ result: { number: 'ESC1552626', sys_id: 'a'.repeat(32) } }).number, 'ESC1552626');
  });
  await test('generation waits for the actual detail request and includes complete evidence', async () => {
    const { ctx } = context();
    const c = { ...sample, _detail: undefined, _journal: '' }; ctx.selectedCase = c;
    let release;
    c._detailPromise = new Promise(resolve => { release = () => {
      c._detail = { description: 'Full description', business_impact: 'Original impact', u_go_live_date: '2026-12-15' };
      c._journal = 'Full customer and SAP journal'; resolve(true);
    }; });
    let done = false;
    const waiting = ctx.ensureMccCaseDetail(c).then(() => { done = true; });
    await Promise.resolve(); assert.equal(done, false); release(); await waiting;
    const evidence = ctx.buildMccEvidence(c);
    assert.equal(evidence.description, 'Full description');
    assert.equal(evidence.existingBusinessImpact, 'Original impact');
    assert.equal(evidence.goLiveDate, '2026-12-15');
    assert.equal(evidence.journal, 'Full customer and SAP journal');
  });
  await test('generation refuses failed detail, changed case, and AI HTTP errors', async () => {
    const { ctx } = context({ getMccGenerateUrl: () => 'https://ai/api/mcc/generate', fetch: async () => response(500, { error: 'bridge failed' }) });
    const c = { ...sample }; ctx.selectedCase = c;
    await assert.rejects(ctx.generateMccFields(c), /500/);
    ctx.selectedCase = { sys_id: 'different' }; await assert.rejects(ctx.ensureMccCaseDetail(c), /case/i);
    ctx.selectedCase = c; c._detail = null; c._detailPromise = Promise.resolve(false);
    await assert.rejects(ctx.ensureMccCaseDetail(c), /detail/i);
  });
  await test('no invented deadline and incomplete AI draft is rejected', () => {
    const { ctx, elements } = context();
    ctx.fillMccForm({ title: 'title', businessImpact: 'impact', affectedProcess: 'process', howAffected: 'affected' });
    assert.equal(elements.get('mccDue').value, '');
    assert.throws(() => ctx.parseMccFields({ request_title: 'title', business_impact: 'impact' }, sample), /MCC/);
  });
  await test('account references accept value, link, or raw sys_id without guessing a name', () => {
    const { ctx } = context(); const id = 'c'.repeat(32);
    assert.equal(ctx.getReferenceId({ value: id }), id);
    assert.equal(ctx.getReferenceId({ link: 'https://itsm/api/table/' + id }), id);
    assert.equal(ctx.getReferenceId(id), id); assert.equal(ctx.getReferenceId('Customer name'), '');
  });
  await test('uncertain submission locks another click and keeps the draft intact', async () => {
    let count = 0;
    const { ctx, elements } = context({ fetch: async url => {
      count++;
      if (url.includes('xmlhttp.do')) return response(200, { isValid: true });
      throw new Error('Connection lost after POST');
    } });
    const c = { ...sample };
    await ctx.submitMcc(c, { remove() { throw new Error('Must keep draft'); } });
    assert.equal(c._mccSubmissionUnknown, true);
    assert.equal(elements.get('mccSubmit').disabled, true);
    await ctx.submitMcc(c, { remove() {} });
    assert.equal(count, 3); assert.equal(elements.get('mccBi').value, 'Edited mccBi');
  });
  await test('user-selected speedup and priority flags are preserved with Assign Processor', async () => {
    const { ctx, calls } = context();
    ctx.document.getElementById('mccSpeedup').checked = true;
    ctx.document.getElementById('mccVeryHigh').checked = true;
    await ctx.submitMcc({ ...sample }, { remove() {} });
    const variables = JSON.parse(calls.find(call => call.options.method === 'POST').options.body).variables;
    assert.equal(variables.assign_processor, 'true');
    assert.equal(variables.speed_up, 'true'); assert.equal(variables.raise_priority_to_very_high, 'true');
  });
  await test('attachment upload uses the same SessionManager without a content-type override', async () => {
    class FakeFormData { constructor() { this.fields = []; } append(...args) { this.fields.push(args); } }
    const { ctx, calls } = context({ FormData: FakeFormData });
    await ctx.uploadAttachment(sample.sys_id, { name: 'synthetic.txt' });
    assert.equal(calls[0].options.headers['X-UserToken'], 'valid-token');
    assert.equal(calls[0].options.headers['Content-Type'], undefined);
    assert.equal(calls[0].options.body.fields[1][1], sample.sys_id);
  });
  await test('actual generation request carries full evidence and accepts the shared seven fields', async () => {
    let payload;
    const fields = { request_title: 'Title', business_impact: '<p>Recorded impact</p>',
      affected_business_process: 'Recorded process', how_they_are_affected: 'Recorded effect',
      upcoming_due_dates: '', strategic_involvement: 'Not confirmed in the case record.', already_involved_parties: 'Support' };
    const { ctx } = context({ getMccGenerateUrl: () => 'https://ai/api/mcc/generate', fetch: async (url, options) => {
      payload = JSON.parse(options.body); return response(200, { fields });
    } });
    const c = { ...sample, _detail: { description: 'Full description', business_impact: 'Source business impact' } };
    ctx.selectedCase = c;
    const parsed = await ctx.generateMccFields(c);
    assert.equal(payload.journal, 'Complete journal'); assert.equal(payload.description, 'Full description');
    assert.equal(payload.existingBusinessImpact, 'Source business impact');
    assert.deepEqual(payload.requestedActions, { assignProcessor: true, speedup: false, veryHigh: false });
    assert.equal(parsed.businessImpact, '<p>Recorded impact</p>'); assert.equal(parsed.dueDates, '');
  });
  await test('closing the modal or selecting another case during preflight prevents POST', async () => {
    for (const close of [true, false]) {
      const controller = new AbortController(); let posts = 0;
      const { ctx } = context({ fetch: async (url, options) => {
        if (options.method === 'POST') posts++;
        if (close) controller.abort(new Error('Modal closed'));
        else ctx.selectedCase = { sys_id: 'different' };
        return response(200, { isValid: true });
      } });
      const c = { ...sample }; ctx.selectedCase = c;
      await ctx.submitMcc(c, { _mccAbortController: controller, remove() {} });
      assert.equal(posts, 0);
    }
  });
  await test('closing and reopening the popup cannot replay an uncertain MCC POST', async () => {
    const saved = {}; let posts = 0;
    const first = context({ storage: saved, fetch: async (url, options) => {
      if (options.method === 'POST') { posts++; throw new Error('Unknown result'); }
      return response(200, { hasError: false });
    } });
    await first.ctx.submitMcc({ ...sample }, { remove() {} });
    assert.equal(posts, 1); assert.equal(saved['mccSubmit:' + sample.sys_id].status, 'unknown');
    const reopened = context({ storage: saved, fetch: async () => { throw new Error('Must not fetch'); } });
    await reopened.ctx.submitMcc({ ...sample }, { remove() {} });
    assert.ok(reopened.notices.some(n => n[0].includes('ITSM')));
  });
  await test('approved edits are snapshotted before storage, lookup, or validation awaits', async () => {
    const { ctx, calls } = context();
    const storageGet = ctx.browserAPI.storage.local.get;
    ctx.browserAPI.storage.local.get = async key => {
      ctx.document.getElementById('mccBi').value = 'Changed after click';
      return storageGet(key);
    };
    await ctx.submitMcc({ ...sample }, { remove() {} });
    assert.equal(JSON.parse(calls[2].options.body).variables.business_impact, 'Edited mccBi');
  });
  await test('confirmed ESC receipt stays submitted if rendering the result fails', async () => {
    const { ctx, storage } = context();
    const c = { ...sample };
    await ctx.submitMcc(c, { remove() { throw new Error('Popup already gone'); } });
    assert.equal(c.mcc_escalated, true); assert.equal(c._mccSubmissionUnknown, undefined);
    assert.equal(storage['mccSubmit:' + sample.sys_id].status, 'submitted');
  });
  await test('draft review disables and clears VH only for raw priority 1; High 2 remains eligible', () => {
    const { ctx, elements } = context();
    ctx.document.getElementById('mccVeryHigh').checked = true;
    ctx.configureMccActions({ priority_code: '1' });
    assert.equal(elements.get('mccVeryHigh').disabled, true);
    assert.equal(elements.get('mccVeryHigh').checked, false);
    ctx.configureMccActions({ priority_code: '2' });
    assert.equal(elements.get('mccVeryHigh').disabled, false);
    elements.get('mccVeryHigh').checked = true;
    ctx.configureMccActions({ priority_code: '2' });
    assert.equal(elements.get('mccVeryHigh').checked, true);
  });
  await test('priority becoming Very High before POST requires review and preserves the approved action', async () => {
    let posts = 0;
    const { ctx, notices, elements, storage } = context({ fetch: async (url, options) => {
      if (options.method === 'POST') posts++;
      return response(200, { result: { priority: { value: '1', display_value: '1 - Very High' } } });
    } });
    ctx.document.getElementById('mccVeryHigh').checked = true;
    const c = { ...sample, priority_code: '2', priority: '2 - High' };
    await ctx.submitMcc(c, { remove() {} });
    assert.equal(posts, 0); assert.equal(c.priority_code, '1');
    assert.equal(elements.get('mccVeryHigh').checked, true);
    assert.equal(storage['mccSubmit:' + sample.sys_id], undefined);
    assert.ok(notices.some(n => /already Very High.*review/i.test(n[0])));
  });
  process.stdout.write(`PASS: ${passed} MCC popup production-source tests\n`);
})().catch(error => { console.error(error); process.exitCode = 1; });
