'use strict';
// state-filter-regression.test.js — 2026-12-08 회귀: State 필터 코드 비교로 케이스 0건 (case bug.log)
//   케이스 조회는 display_value=true → state_code = 라벨('In Progress'). 숫자 코드일 때만 코드 비교해야 한다.
const fs = require('fs');
const path = require('path');
const IS_IOS = fs.existsSync(path.join(__dirname, '..', 'popup.html'));
const sp = fs.readFileSync(IS_IOS ? path.join(__dirname, '..', 'sidepanel.js') : path.join(__dirname, 'sidepanel', 'sidepanel.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const src = sp.slice(sp.indexOf('async function applyComponentFilter'), sp.indexOf('\n}\n', sp.indexOf('async function applyComponentFilter')) + 3);
async function run(checked, rows) {
  let out = null;
  const fn = new Function('ctx', `
    const document = { querySelectorAll: (sel) => sel.startsWith('.status-chk') ? ctx.checked.map(v => ({ value: v }))
      : sel.startsWith('.comp-chk') ? [{ value: 'BDC' }, { value: 'BTP' }, { value: 'OTHER' }] : [],
      getElementById: () => ({ textContent: '' }) };
    const COMPONENTS = { BDC: ['DS'], BTP: ['BC'] };
    let _rawCases = ctx.rows, currentCases = [], _selectedAccount = null, _accountDetailTab = 'cases', _searchGen = 0, _unifiedGen = 0, myEmail = null, myUserId = null;
    const loadMyUser = async () => {}, updateFavouriteBtn = () => {}, showView = () => {}, setProgress = () => {};
    const renderCaseList = (f) => { ctx.out = f; };
    const t = (k) => k, tf = (k, v) => String(v && v.n), escHtml = (s) => s;
    ${src}
    return applyComponentFilter();`);
  const ctx = { checked, rows, out: null };
  await fn(ctx);
  return ctx.out || [];
}
(async () => {
  const rows = [
    { number: 'A', state: 'In Progress', state_code: 'In Progress' },     // display_value=true 실제 형태
    { number: 'B', state: 'Awaiting Info', state_code: 'Awaiting Info' },
    { number: 'C', state: 'Closed', state_code: 'Closed' },
    { number: 'D', state: '진행 중', state_code: '2' },                      // 코드가 있는 형태(display 텍스트 무관)
  ];
  const r = await run(['2', '9'], rows);
  t('display_value 라벨 형태 케이스가 0건으로 사라지지 않음(In Progress·Awaiting Info 포함)', r.some(x => x.number === 'A') && r.some(x => x.number === 'B'));
  t('미선택 상태(Closed)는 제외', !r.some(x => x.number === 'C'));
  t('숫자 코드 형태는 코드로 비교(표시 텍스트 언어 무관)', r.some(x => x.number === 'D'));
  console.log(`\n결과: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
