'use strict';
// search-delegation.test.js (iOS) — 자동완성 드롭다운 클릭을 이벤트 위임으로(ext 동일 버그 포팅).
//   버그: handleAccountInput 이 텍스트 입력 시 고객사 후보를 ac.innerHTML 재설정으로 추가 → 통합검색 항목
//   click 리스너 소실(재부착은 :not(.autocomplete-unified) 제외). 텍스트 입력 시 통합검색 클릭 무반응.
//   수정: 개별 리스너 제거 → ac 에 click 1개 + handleAutocompleteClick(target, deps) 분기.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

function loadHandler() {
  const m = sp.match(/function handleAutocompleteClick[\s\S]*?\n\}/);
  assert.ok(m, 'handleAutocompleteClick 정의 필요');
  const ctx = {};
  vm.runInNewContext(m[0] + '\nthis.fn = handleAutocompleteClick;', ctx);
  return ctx.fn;
}
function mkItem({ unified = false, direct = false, q = '', crmid = '', name = '' } = {}) {
  const classes = new Set(['autocomplete-item']);
  if (unified) classes.add('autocomplete-unified');
  const el = { dataset: { q, direct: direct ? '1' : undefined, crmid, name }, classList: { contains: (c) => classes.has(c) } };
  el.closest = (sel) => (sel === '.autocomplete-item') ? el : null;
  return el;
}
function mkDeps() {
  const calls = [];
  const ac = { _hidden: false, classList: { add: () => { ac._hidden = true; } } };
  const input = { value: '' };
  return {
    calls, ac, input,
    getAc: () => ac, getInput: () => input,
    searchUnified: (q) => calls.push(['searchUnified', q]),
    searchCaseDirectly: (q) => calls.push(['searchCaseDirectly', q]),
    doSearch: (ids, name) => calls.push(['doSearch', ids, name]),
  };
}

console.log('[1] 위임 분기');
{
  const fn = loadHandler();
  const d = mkDeps();
  fn(mkItem({ unified: true, q: 'onee' }), d);
  t('통합검색 항목 → searchUnified(q) + 닫힘', JSON.stringify(d.calls) === JSON.stringify([['searchUnified', 'onee']]) && d.ac._hidden);
}
{
  const fn = loadHandler();
  const d = mkDeps();
  fn(mkItem({ unified: true, direct: true, q: 'CS123456' }), d);
  t('케이스 직접(data-direct=1) → searchCaseDirectly(q)', JSON.stringify(d.calls) === JSON.stringify([['searchCaseDirectly', 'CS123456']]) && d.ac._hidden);
}
{
  const fn = loadHandler();
  const d = mkDeps();
  fn(mkItem({ crmid: '0000163611', name: 'Samsung (주)' }), d);
  t('고객사 후보 → doSearch([crmid], name) + 입력창 세팅 + 닫힘',
    JSON.stringify(d.calls) === JSON.stringify([['doSearch', ['0000163611'], 'Samsung']]) && d.input.value === 'Samsung' && d.ac._hidden);
}
{
  const fn = loadHandler();
  const d = mkDeps();
  const bare = { dataset: {}, classList: { contains: () => false }, closest: () => null };
  fn(bare, d);
  t('항목 밖 클릭 → no-op', d.calls.length === 0 && !d.ac._hidden);
}

console.log('[2] 소스 가드');
{
  const m = sp.match(/async function handleAccountInput[\s\S]*?\n\}/);
  const f = m ? m[0] : '';
  t('handleAccountInput 에 unified 개별 리스너 없음', !/\.autocomplete-unified'\)\.addEventListener\('click'/.test(f));
  t('handleAccountInput 에 후보 개별 리스너 없음', !/querySelectorAll\('\.autocomplete-item:not\(\.autocomplete-unified\)'\)/.test(f));
}
t('init 에 autocomplete 위임 click 리스너', /getElementById\('autocomplete'\)\.addEventListener\('click'/.test(sp));
t('케이스 패턴 항목에 data-direct 표식', /data-direct="1"/.test(sp));

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
