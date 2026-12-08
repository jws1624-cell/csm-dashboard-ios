'use strict';
// session-retry-current-view.test.js — SSO 재연결 성공 후 "지금 보던 화면"을 다시 조회하는지 검사(2026-12-08).
// 사용자 보고: 고객사 Cases 탭 → ITSM 세션 없음 → SSO 완주 → 초기 화면(담당자 목록)이 먼저 뜬 뒤에야 Cases.
// 원인: showError 의 재연결 성공 분기가 `_lastQuery ? doSearchOrCase(_lastQuery) : location.reload()` 였다.
//   고객사 클릭 경로엔 검색어가 없어 팝업 전체 새로고침 → init 이 초기 화면부터 그림.
// 수정: retryCurrentView() — 보던 고객사 → 마지막 조회 대상 → 마지막 검색어 → (모두 없을 때만) 새로고침.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const strip = (s) => s.replace(/(^|\s)\/\/.*$/gm, '$1');
function body(name) {
  const m = src.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  return m[0];
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

// retryCurrentView 를 소스에서 꺼내 전역 상태를 주입해 실행
function runRetry(state) {
  const calls = [];
  const fn = new Function('ctx', `
    let _selectedAccount = ctx._selectedAccount, _lastTargets = ctx._lastTargets, _lastQuery = ctx._lastQuery;
    const doSearch = (ids, name) => ctx.calls.push(['doSearch', ids, name]);
    const doSearchOrCase = (q) => ctx.calls.push(['doSearchOrCase', q]);
    const location = { reload: () => ctx.calls.push(['reload']) };
    ${body('retryCurrentView')}
    retryCurrentView();
  `);
  fn(Object.assign({ calls }, state));
  return calls;
}

console.log('[1] 재연결 성공 후 다시 조회할 대상 우선순위');
t('보던 고객사가 있으면 그 고객사 재조회(새로고침 X)',
  JSON.stringify(runRetry({ _selectedAccount: { crmId: '0001099120', name: 'Hyundai Motor' }, _lastTargets: null, _lastQuery: 'old' }))
  === JSON.stringify([['doSearch', ['0001099120'], 'Hyundai Motor']]));
t('검색어가 남아 있어도 보던 고객사가 우선(엉뚱한 이전 검색 결과로 가지 않음)',
  runRetry({ _selectedAccount: { crmId: '1', name: 'A' }, _lastQuery: 'sk' })[0][0] === 'doSearch');
t('고객사 없고 마지막 조회 대상만 있으면 그것 재조회',
  JSON.stringify(runRetry({ _selectedAccount: null, _lastTargets: [{ crmId: '2', name: 'B' }, { crmId: '3', name: 'C' }], _lastQuery: null }))
  === JSON.stringify([['doSearch', ['2', '3'], undefined]]));
t('대상 없고 검색어만 있으면 재검색',
  JSON.stringify(runRetry({ _selectedAccount: null, _lastTargets: null, _lastQuery: '1172796' })) === JSON.stringify([['doSearchOrCase', '1172796']]));
t('아무것도 없을 때만 새로고침',
  JSON.stringify(runRetry({ _selectedAccount: null, _lastTargets: null, _lastQuery: null })) === JSON.stringify([['reload']]));

console.log('[2] showError 배선');
const se = strip(body('showError'));
t('재연결 성공 분기가 retryCurrentView 사용', /if \(success\)[\s\S]{0,200}retryCurrentView\(\)/.test(se));
t('"다시 시도" 버튼도 retryCurrentView 사용', /btn\.onclick = \(\) => \{\s*retryCurrentView\(\);/.test(se));
t('성공 분기에 _lastQuery ? … : location.reload() 패턴 없음', !/_lastQuery\)\s*\{\s*doSearchOrCase\(_lastQuery\);\s*\}\s*else\s*\{\s*location\.reload\(\);/.test(se));

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
