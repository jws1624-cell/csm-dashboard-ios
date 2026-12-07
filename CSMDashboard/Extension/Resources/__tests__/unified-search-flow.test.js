// unified-search-flow.test.js — 통합검색 속도/표시 + 고객사 전환 표시 + 하단 빈 스크롤 회귀 테스트.
// 2026-12-08 사용자 보고 3건:
//   0) 숫자 검색(1172796 등)이 수십 초 무반응, 결과 없음. 원인(실측):
//      · 숫자면 로컬 korea-accounts.json 만 봄 → ITSM 에 있는 고객(Jubilant Pharmova, 1.6초)도 "결과 없음"
//      · 케이스 numberLIKE<q> 가 61.6초 → 타임아웃. 이게 끝나야 화면이 그려짐
//      · 상세 화면을 보던 중이면 loading 표시가 상세 뒤에 묻힘(ext: 진행 중 새 검색은 조용히 무시)
//   1) 고객사 전환 시 이전 고객사 탭 내용이 새 데이터가 올 때까지 남음
//   2) ONE360 탭 아래에 로딩 스켈레톤(72px×8)이 남아 데이터 아래 빈 화면까지 스크롤
// 브라우저 전역 함수라 require 불가 → 실제 sidepanel.js 소스에서 함수를 꺼내 평가한다.
// 사용: node unified-search-flow.test.js [sidepanel.js 경로]  (기본: ext. iOS 는 경로 인자로 같은 테스트 실행)
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const FILE = process.argv[2] || path.join(__dirname, '..', 'sidepanel.js'); // iOS 사본(원본: csm-dashboard-ext/unified-search-flow.test.js)
const src = fs.readFileSync(FILE, 'utf8');
const IS_EXT = !/CSMDashboard-iOS/.test(FILE);

function extract(name) {
  const m = src.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 함수를 ${FILE} 에서 찾지 못함`);
  // eslint-disable-next-line no-eval
  return eval('(' + m[0].replace(`function ${name}`, 'function') + ')');
}
function body(name) {
  const m = src.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  // 주석 제거 후 검사(주석의 "과거 numberLIKE" 같은 설명이 소스 검사에 걸리지 않게). 'https://' 는 보존.
  return m[0].replace(/(^|\s)\/\/.*$/gm, '$1');
}

let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

console.log(`대상: ${FILE}`);

// ── [0-a] 숫자 검색: ITSM customer_account CRM/ERP 정확 매칭 경로 ──
console.log('[0-a] 숫자 → ITSM 고객사 조회 경로');
{
  const crmAccountLookupPath = extract('crmAccountLookupPath');
  const p = crmAccountLookupPath('1172796');
  t('1172796 → 10자리 패딩 정확매칭(CRM 또는 ERP)', p && p.includes('u_sap_crm_bp_number=0001172796^ORnumber=0001172796'));
  t('정렬 포함(ITSM ACL 무정렬+작은limit 0건 함정 회피)', p && /ORDERBY/.test(p));
  t('선행 0 입력도 동일 패딩', crmAccountLookupPath('0001172796') === p);
  t('고객사 테이블 대상', p && p.startsWith('/api/now/table/customer_account?'));
  t('LIKE/CONTAINS 미사용(정확매칭만)', p && !/LIKE|CONTAINS|STARTSWITH/.test(p));
  t('11자리 이상 → null', crmAccountLookupPath('12345678901') === null);
  t('전부 0 → null', crmAccountLookupPath('0000') === null);
  t('숫자 아님 → null', crmAccountLookupPath('abc') === null);
}

// ── [0-b] 숫자 검색 케이스 쿼리: 61초 numberLIKE / account.nameLIKE → 정확 매칭 ──
//   실측 형식(2026-12-08): number = CS + 연도4 + 10자리(0패딩) 예 CS20260014067602
//                         correlation_display = 번호/연도, 번호 7자리(1671561/2026)·8자리(14067602/2026) 공존
//   과거 correlation 은 6~7자리만 → 8자리는 numberLIKE(61.7초)에만 의존했음. 정확 매칭으로 대체(0.8~1.7초).
console.log('[0-b] 숫자 케이스 쿼리 (정확 매칭, 앞자리0·연도생략 허용)');
{
  // 소스의 상수값을 그대로 읽어 전역에 둔다(추출 함수가 참조).
  global.CASE_FIRST_YEAR = Number((src.match(/const CASE_FIRST_YEAR = (\d{4})/) || [])[1]);
  t('CASE_FIRST_YEAR = 2020', global.CASE_FIRST_YEAR === 2020);
  const numericCaseQueries = extract('numericCaseQueries');
  const Y = 2026;
  const has = (qs, s) => qs.some(q => q === s);
  const q8 = numericCaseQueries('14067602', [], Y);
  const corr8 = q8.find(q => q.startsWith('correlation_displayIN')) || '';
  const num8 = q8.find(q => q.startsWith('numberIN')) || '';
  t('8자리 → correlation IN 올해(연도 생략 입력)', corr8.includes('14067602%2F2026'));
  t('8자리 → correlation IN 과거 연도까지(2024, 2020)', corr8.includes('14067602%2F2024') && corr8.includes('14067602%2F2020'));
  t('correlation 연도 하한 2020(2019 없음)', !corr8.includes('%2F2019'));
  t('8자리 → number IN CS+연도+10자리패딩(2026)', num8.includes('CS20260014067602'));
  t('과거 연도 CS번호도(CS2024…, Codex MEDIUM)', num8.includes('CS20240014067602'));
  t('앞자리 0 입력도 동일 쿼리', JSON.stringify(numericCaseQueries('014067602', [], Y)) === JSON.stringify(q8));
  const z = numericCaseQueries('0000012345', [], Y);
  t('0 붙인 짧은 번호(0000012345) → CS…0000012345 정확매칭(Codex MEDIUM)', z.some(q => q.startsWith('numberIN') && q.includes('CS20260000012345')));
  t('0 붙인 짧은 번호 → correlation 은 안 만듦(번호 6자리 미만)', !z.some(q => q.startsWith('correlation_displayIN')));
  t('7자리 → correlation IN', numericCaseQueries('1671561', [], Y).some(q => q.startsWith('correlation_displayIN') && q.includes('1671561%2F2026')));
  t('6자리 → correlation IN', numericCaseQueries('523091', [], Y).some(q => q.startsWith('correlation_displayIN') && q.includes('523091%2F2025')));
  t('CS 뺀 14자리(20260014067602) → number 정확', numericCaseQueries('20260014067602', [], Y).includes('numberINCS20260014067602'));
  t('연도는 인자(현재연도)에서 계산 — 2027년이면 2027 포함', numericCaseQueries('14067602', [], 2027).some(q => q.includes('14067602%2F2027')));
  t('LIKE 전혀 없음(numberLIKE 61.7초 실측)', !q8.concat(z).some(q => /LIKE/.test(q)));
  const withAcc = numericCaseQueries('1172796', [{ crmId: '0001172796', name: 'Jubilant Pharmova Limited' }], Y);
  t('고객사 매칭 시 account CRM IN 절(빠름)', withAcc.some(q => q.startsWith('account.u_sap_crm_bp_numberIN0001172796')));
  t('account.nameLIKE 없음', !withAcc.some(q => /account\.nameLIKE/.test(q)));
  t('5자리 이하 → 케이스번호 쿼리 없음', numericCaseQueries('12345', [], Y).length === 0);
  // 조회 버튼(Enter 동일): 6~7자리 숫자를 케이스로만 보내던 분기 제거(Codex HIGH, 사용자 재현: 1172796 결과 없음)
  t('조회 버튼에 6~7자리 → searchCaseDirectly 분기 없음', !/searchCaseDirectly \(6~7자리 케이스\)/.test(src) && !/if \(\/\^\\d\{6,7\}\$\/\.test\(q\)\) \{\s*console\.log\('\[CSM\] → searchCaseDirectly/.test(src));
  t('searchUnified 본문에 numberLIKE 없음', !/numberLIKE/.test(body('searchUnified')));
  t('searchUnified 본문에 account.nameLIKE 없음', !/account\.nameLIKE/.test(body('searchUnified')));
  t('searchUnified 가 숫자 검색 시 crmAccountLookupPath 사용', /crmAccountLookupPath\(/.test(body('searchUnified')));
}

// ── [0-c] 고객사 먼저, 케이스는 스켈레톤으로 이어서 ──
console.log('[0-c] 고객사 카드 먼저 + 케이스 스켈레톤');
{
  const s = body('searchUnified');
  t('고객사 확보 시 케이스 대기 중 상태로 먼저 렌더', /renderUnified\(accountHits, \[\], q, \{ casesPending: true \}\)/.test(s));
  const r = body('renderUnified');
  t('renderUnified 가 casesPending 이면 케이스 스켈레톤', /casesPending/.test(r) && /skeletonRowsHtml\(/.test(r));
  const skeletonRowsHtml = extract('skeletonRowsHtml');
  const h = skeletonRowsHtml(3);
  t('기존 .skeleton-item 재사용(3줄)', (h.match(/class="skeleton-item"/g) || []).length === 3);
}

// ── [0-d] 검색 시작 즉시 상세를 닫아 로딩이 보이게 ──
console.log('[0-d] 검색 시작 시 상세 닫기');
{
  const s = body('searchUnified');
  const idxLeave = s.indexOf('_selectedAccount = null');
  const idxLoading = s.indexOf("showView('loading')");
  t('searchUnified 가 loading 전에 _selectedAccount 해제', idxLeave > 0 && idxLeave < idxLoading);
}

// ── [0-e] ext: 진행 중 다른 검색어는 교체, 같은 검색어 반복만 무시 ──
if (IS_EXT) {
  console.log('[0-e] ext 검색 교체/중복 판정');
  const shouldIgnoreRepeatSearch = extract('shouldIgnoreRepeatSearch');
  t('진행 없음 → 실행', shouldIgnoreRepeatSearch(null, '1172796', 5) === false);
  t('같은 검색어 진행 중(현재 세대) → 무시', shouldIgnoreRepeatSearch({ q: '1172796', gen: 5 }, '1172796', 5) === true);
  t('다른 검색어 → 실행(교체, 과거엔 무시됐음)', shouldIgnoreRepeatSearch({ q: '1172796', gen: 5 }, '17753797', 5) === false);
  t('같은 검색어라도 이미 다른 검색에 밀린 세대 → 실행', shouldIgnoreRepeatSearch({ q: '1172796', gen: 4 }, '1172796', 5) === false);
  t('searchUnified 가 무조건 무시 분기 제거', !/if \(_searchInflight\) \{[^}]*return; \}/.test(body('searchUnified')));
  t('renderAccountList 가 통합검색 세대 확인(Codex MEDIUM: 검색 결과 덮어쓰기)', /startUnifiedGen = _unifiedGen/.test(body('renderAccountList')) && /_unifiedGen !== startUnifiedGen/.test(body('renderAccountList')));
  t('Cases 재진입 재조회는 현재 세대 검색 진행 중일 때만 보류(Codex MEDIUM)', /_searchInflight && _searchInflight\.gen === _unifiedGen/.test(src) && !/\} else if \(!_searchInflight\) \{/.test(src));
}

// ── [1] 고객사 전환: 탭 내용 즉시 비우기 + 스크롤 맨 위 ──
console.log('[1] 고객사 전환 시 이전 내용 제거');
{
  global.skeletonRowsHtml = extract('skeletonRowsHtml'); // placeholder 가 내부 호출
  const detailPanelPlaceholderHtml = extract('detailPanelPlaceholderHtml');
  const html = detailPanelPlaceholderHtml();
  t('placeholder 가 .overview-section-body 유지(로더가 body.textContent 사용)', /class="overview-section-body"/.test(html));
  t('placeholder 안에 스켈레톤', /class="skeleton-item"/.test(html));
  const d = body('doSearch');
  t('doSearch 가 clearDetailPanels 호출', /clearDetailPanels\(\)/.test(d));
  t('doSearch 가 resetMainScroll 호출', /resetMainScroll\(\)/.test(d));
  const c = body('clearDetailPanels');
  for (const id of ['contractTab', 'oppTab', 'cacvTab', 'consumptionTab', 'ai360Tab', 'downtimeTab']) {
    t(`clearDetailPanels 대상에 ${id}`, src.includes(`'${id}'`) && /DETAIL_PANEL_IDS/.test(c));
  }
}

// ── [2] 하단 빈 스크롤: ONE360 탭이 보이면 스켈레톤 숨김 ──
console.log('[2] 스켈레톤 표시 규칙');
{
  const isSkeletonListVisible = extract('isSkeletonListVisible');
  t('목록 로딩(고객 미선택) → 표시', isSkeletonListVisible('loading', false, 'cases') === true);
  t('고객 선택 + Cases 탭 로딩 → 표시', isSkeletonListVisible('loading', true, 'cases') === true);
  t('고객 선택 + ONE360 탭 로딩 → 숨김(탭 패널이 자체 placeholder)', isSkeletonListVisible('loading', true, 'consumption') === false);
  t('로딩 아님 → 숨김(과거 ext 는 cases 전환 시 스켈레톤 잔존)', isSkeletonListVisible('cases', true, 'cacv') === false);
  t('applyDetailTabVisibility 가 스켈레톤도 관리', /skeletonList'.*isSkeletonListVisible\(/.test(body('applyDetailTabVisibility')));
  t('탭 클릭 시 스크롤 맨 위', /_accountDetailTab = tab\.dataset\.tab;[\s\S]{0,400}resetMainScroll\(\)/.test(src));
}

if (!IS_EXT) {
  console.log('[iOS] 새 고객사 컨텍스트를 첫 await 전에 세움(Codex MEDIUM: 이전 고객 캐시 렌더)');
  const d = body('doSearch');
  const iSel = d.indexOf('_selectedAccount = { crmId: crmIds[0]');
  const iAwait = d.indexOf('await ');
  t('doSearch 가 첫 await 전에 _selectedAccount 를 새 고객으로', iSel > 0 && iSel < iAwait);
  t('컨텍스트 확정부 prevCrm 은 시작 시 캡처값 사용', /const prevCrm = _prevCrmAtStart/.test(d));
}

console.log('[3] Codex 재검증 후속');
{
  const d = body('doSearch');
  t('doSearch 가 이전 고객 케이스 목록 비움(_rawCases)', /_rawCases = \[\];/.test(d));
  t('doSearch 가 currentCases 비움', /currentCases = \[\];/.test(d));
  t('doSearch 가 _lastTargets 초기화(뒤에서 finalTargets 로 재설정)', /_lastTargets = null;/.test(d) && /_lastTargets = finalTargets/.test(d));
  t('케이스 목록 비우기가 첫 await 전', d.indexOf('_rawCases = [];') < d.indexOf('await '));
  if (IS_EXT) {
    const pa = body('patchAccountNames');
    t('ext 이름 보정이 통합검색 세대 확인(검색 카드 이름 덮어쓰기 방지)', /_unifiedGen !== startUnifiedGen/.test(pa));
    t('ext 이름 보정 호출에 세대 전달', /patchAccountNames\(missing, startKey, startUnifiedGen\)/.test(src));
  } else {
    const selectedAccountLabel = extract('selectedAccountLabel');
    global._selectedAccount = { crmId: '0001172796', name: null };
    t('iOS 이름 없으면 CRM 번호(null — Contract 방지)', selectedAccountLabel() === 'CRM 1172796');
    global._selectedAccount = { crmId: '0001172796', name: 'Jubilant Pharmova' };
    t('iOS 이름 있으면 이름', selectedAccountLabel() === 'Jubilant Pharmova');
    t('iOS 탭 제목에 _selectedAccount.name 직접 사용 없음', !/\$\{_selectedAccount\.name\} — /.test(src));
  }
}

console.log('[4] 상태 필터가 ONE360 탭을 Cases 로 빼앗지 않음(Codex)');
t('applyComponentFilter 가 고객사 ONE360 탭에선 렌더 생략', /if \(_selectedAccount && _accountDetailTab !== 'cases'\) return;\s*renderCaseList\(/.test(body('applyComponentFilter')));

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
