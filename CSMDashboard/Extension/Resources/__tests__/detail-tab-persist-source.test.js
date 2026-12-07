'use strict';
// detail-tab-persist-source.test.js — 고객사 전환 시 "보던 상세 탭 유지" (크롬 v1.38.x 동작 이식, 2026-12-08)
// 사용자 보고: iOS 는 고객사를 바꾸면 항상 Cases 로 돌아감. 크롬은 마지막으로 직접 고른 탭(_lastDetailTab)을 복원.
// 실제 sidepanel.js 소스를 검사한다(로직 복제 아님).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const strip = (s) => s.replace(/(^|\s)\/\/.*$/gm, '$1');
function body(name) {
  const m = src.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  return strip(m[0]);
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

const d = body('doSearch');

console.log('[1] 마지막으로 직접 고른 탭 기억');
t('_lastDetailTab 전역 선언(기본 cases)', /let _lastDetailTab = 'cases';/.test(src));
t('탭 클릭 시 _lastDetailTab 기록', /_accountDetailTab = tab\.dataset\.tab;[\s\S]{0,200}_lastDetailTab = _accountDetailTab;/.test(src));

console.log('[2] doSearch 단일 고객 → 기억한 탭 복원, 다중 → cases');
t('시작 시 단일이면 _lastDetailTab 복원', /_accountDetailTab = crmIds\.length === 1 \? _lastDetailTab : 'cases';/.test(d));
const standalone = (d.match(/^\s*_accountDetailTab = 'cases';\s*$/mg) || []).length;
t('cases 강제 대입은 다중 고객사 분기 1곳뿐', standalone === 1
  && /_selectedAccount = null;\s*resetDetailContext\(\);\s*_accountDetailTab = 'cases';/.test(d));
t('조회 시작 탭 캡처(_targetTab)', /const _targetTab = _accountDetailTab;/.test(d));

console.log('[3] 완료 시 ONE360 탭이면 케이스 렌더 대신 그 탭 로드');
t('ONE360 탭 분기에서 loading 탈출 + 탭 표시', /_currentView = 'cases';[\s\S]{0,80}applyDetailTabVisibility\(\);/.test(d));
t('복원 탭 그대로 + 조회 중 탭 클릭 없을 때만 로드(이중 로드 방지, Codex)', /_accountDetailTab === _targetTab && _detailTabClickSeq === _tabClickSeqAtStart\) loadDetailTab\(_accountDetailTab\)/.test(d));
t('탭 클릭 횟수 기록', /_detailTabClickSeq\+\+;/.test(src) && /const _tabClickSeqAtStart = _detailTabClickSeq;/.test(d));
t('cases 탭이면 기존대로 applyComponentFilter', /applyComponentFilter\(_myGen\)/.test(d));
const iBranch = d.indexOf("_accountDetailTab !== 'cases'");
const iFilter = d.indexOf('applyComponentFilter(_myGen)');
t('탭 분기가 applyComponentFilter 앞에서 결정', iBranch > 0 && iBranch < iFilter);

console.log('[4] Codex 후속');
const ci = d.indexOf('const prevCrm = _prevCrmAtStart');
const install = d.slice(ci, ci + 600);
t('컨텍스트 확정부에서 resetDetailContext 재호출 없음(조회 중 시작된 탭 dedup 보존)', ci > 0 && !/resetDetailContext\(\)/.test(install.split('} else {')[0]));
t('Cases 재진입: 받아 둔 _rawCases 우선 렌더(재조회 X)', /if \(_rawCases\.length\) applyComponentFilter\(\);\s*else if \(currentCases\.length\) renderCaseList\(currentCases\);/.test(strip(src)));
t('renderCaseList 가 세대 + 현재 탭 확인(늦은 렌더가 탭 빼앗기 방지)', /staleGen = \(\) => _gen !== _searchGen \|\| \(!!_selectedAccount && _accountDetailTab !== 'cases'\)/.test(body('renderCaseList')));
t('applyComponentFilter 가 ONE360 탭에선 Cases 로 전환 안 함', /if \(_selectedAccount && _accountDetailTab !== 'cases'\) return;\s*renderCaseList\(/.test(body('applyComponentFilter')));

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
