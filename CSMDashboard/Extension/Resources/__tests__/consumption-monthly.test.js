'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const compat = require('../one360-datablock-compat');

test('Safari public trend getter preserves historical max units and months', async () => {
  const source = fs.readFileSync(__dirname + '/../sidepanel.js', 'utf8');
  const start = source.indexOf('async function one360GetConsumptionTrend(');
  const end = source.indexOf('// ONE360 Cloud Reporting royalty', start);
  const sandbox = {
    one360ProfileRows: (key, context) => compat.fetchRows(key, context, async request => {
      assert.match(request.datablockId, /^20c1a073/);
      assert.ok(!request.payload.columns.includes('REPORT_DATE'));
      return [{ values: { CUSTOMER_ID: '0001234020', METRIC_ID: 'CY475', 'year-month': '2026-06-01', NO_UTILIZED_MAX: 18123, NO_ENTITLED_MAX: 48089 } }];
    }),
  };
  vm.runInNewContext(source.slice(start, end) + ';this.invoke=one360GetConsumptionTrend;', sandbox);
  const result = await sandbox.invoke('0001234020', 'SADA.2026', 'CY475');
  assert.equal(result.ok, true);
  assert.equal(result.rows[0].values.No_Utilized_Max_, 18123);
  assert.equal(result.rows[0].values.CalendarMonthYYYYMM, '2026-06-01');
});
