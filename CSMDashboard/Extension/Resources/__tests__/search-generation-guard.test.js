'use strict';
// P1 세션/탭 전환 레이스 수정 검증 — 검색 세대(_searchGen) 가드.
// sidepanel.js 의 가드 로직(await 재개 지점마다 _myGen !== _searchGen 중단)을 순수 모델로 복제해
// "늦게 끝난 이전 검색이 최신 컨텍스트/화면/탭을 덮어쓰지 않는다"를 검증한다.
// (실제 코드와 동일 규칙 — 수정 시 양쪽을 함께 바꾼다.) DOM 비의존, `node __tests__/xxx.test.js`.
//
// 배경(2026-12-06, Codex 진단): ① renderCaseList 가 await loadMyUser 뒤 가드 없이 showView('cases')
//   → 떠난 탭이 Cases 로 복귀. ② doSearch/searchUnified/searchCaseDirectly 가 await 뒤 세대검증 없이
//   _selectedAccount/_rawCases/_accountDetailTab 덮어씀 → 이전 검색이 최신 고객 덮어씀.
//   수정: 모든 검색 진입점이 ++_searchGen 으로 세대 발급, await 재개마다 검증 후에만 상태/DOM/탭 변경.
const assert = require('assert');

let pass = 0;
function test(name, fn) { fn(); pass++; console.log('  ✓', name); }

// ── 세대 가드 모델 ───────────────────────────────────────────────────────
// 전역 _searchGen 과, 각 검색이 진입 시 캡처한 _myGen 을 흉내낸다.
function makeWorld() {
  return {
    searchGen: 0,          // 전역 최신 세대
    selectedAccount: null, // doSearch 가 쓰는 컨텍스트
    rawCases: null,
    detailTab: 'cases',
    currentTab: 'cases',   // 화면에 실제 보이는 탭(showView 가 바꿈)
  };
}

// 한 검색의 실행: 진입 시 세대 발급 → (await 흉내) → 가드 통과 시에만 커밋.
// steps: [{ afterAwait: true, commit: fn(world) }] 를 순서대로, 각 커밋 전 가드.
function runSearch(world, commitFn) {
  const myGen = ++world.searchGen;      // 입구에서 세대 증가(doSearch/searchUnified/searchCaseDirectly 공통)
  return {
    myGen,
    // await 재개 후 커밋 시도: 최신 세대일 때만 commitFn 실행.
    resume() {
      if (myGen !== world.searchGen) return 'aborted'; // 더 새 검색이 시작됨 → 중단
      commitFn(world);
      return 'committed';
    },
  };
}

// ── P1-2: 이전 검색이 최신 고객을 덮어쓰지 않는다 ─────────────────────────
console.log('[P1-2] 세대 가드: 늦게 끝난 이전 검색 중단');
test('X검색 시작 → Y검색 시작 → X 늦게 완료 → X 커밋 중단(최신 Y 보존)', () => {
  const w = makeWorld();
  const sX = runSearch(w, (world) => { world.selectedAccount = 'X'; });
  const sY = runSearch(w, (world) => { world.selectedAccount = 'Y'; });
  // Y 먼저 완료
  assert.strictEqual(sY.resume(), 'committed');
  assert.strictEqual(w.selectedAccount, 'Y');
  // X 나중 완료 → 세대 낡음 → 중단(덮어쓰기 금지)
  assert.strictEqual(sX.resume(), 'aborted');
  assert.strictEqual(w.selectedAccount, 'Y', '이전 검색 X가 최신 Y를 덮지 않음');
});

test('X검색 → X 먼저 완료 → Y검색 → Y 완료: 정상 순서는 둘 다 커밋', () => {
  const w = makeWorld();
  const sX = runSearch(w, (world) => { world.selectedAccount = 'X'; });
  assert.strictEqual(sX.resume(), 'committed');
  assert.strictEqual(w.selectedAccount, 'X');
  const sY = runSearch(w, (world) => { world.selectedAccount = 'Y'; });
  assert.strictEqual(sY.resume(), 'committed');
  assert.strictEqual(w.selectedAccount, 'Y');
});

test('단일 검색은 항상 커밋(회귀: 가드가 정상 검색을 막지 않음)', () => {
  const w = makeWorld();
  const s = runSearch(w, (world) => { world.rawCases = ['c1']; });
  assert.strictEqual(s.resume(), 'committed');
  assert.deepStrictEqual(w.rawCases, ['c1']);
});

// ── P1-1: 늦은 Cases 렌더가 현재 탭을 Cases로 되돌리지 않는다 ──────────────
console.log('[P1-1] 세대 가드: 늦은 Cases 렌더가 탭 복귀 안 시킴');

// renderCaseList 모델: await(loadMyUser) 뒤 가드 통과해야만 showView('cases')(탭 변경) 실행.
function renderCaseListModel(world, myGen, opts) {
  opts = opts || {};
  // await loadMyUser() 지점 — 이 사이 사용자가 탭 이동했다고 가정하고 호출측이 world 를 바꿔둠.
  if (myGen !== world.searchGen) return 'aborted-after-await';
  // (렌더 수행) 최종 showView('cases') 직전 재검증
  if (myGen !== world.searchGen) return 'aborted-before-showview';
  world.currentTab = 'cases';
  world.detailTab = 'cases';
  return 'rendered-cases';
}

test('Cases 로드 중(await) 사용자가 Contract 탭 이동 → 늦은 Cases 렌더 중단(탭 안 뺏김)', () => {
  const w = makeWorld();
  const s = runSearch(w, () => {}); // Cases 검색 세대 발급
  // 사용자가 Contract 탭으로 이동: 탭 클릭이 새 컨텍스트 세대를 발급(또는 로더 진입)했다고 가정
  w.currentTab = 'contract'; w.detailTab = 'contract';
  w.searchGen++; // 탭 이동/새 로드가 세대를 전진시킴
  const r = renderCaseListModel(w, s.myGen);
  assert.strictEqual(r, 'aborted-after-await');
  assert.strictEqual(w.currentTab, 'contract', '떠난 Cases 렌더가 Contract 탭을 덮지 않음');
});

test('Cases 로드 중 탭 이동 없음 → 정상적으로 Cases 렌더(회귀)', () => {
  const w = makeWorld();
  const s = runSearch(w, () => {});
  const r = renderCaseListModel(w, s.myGen);
  assert.strictEqual(r, 'rendered-cases');
  assert.strictEqual(w.currentTab, 'cases');
});

// ── 세대 공유: unified/doSearch/caseDirect 가 하나의 _searchGen 을 공유 ──────
console.log('[공유] 모든 검색 진입점이 같은 세대 체계 공유');
test('searchUnified 뒤 doSearch → 이전 unified 중단', () => {
  const w = makeWorld();
  const unified = runSearch(w, (world) => { world.rawCases = ['unified']; });
  const direct = runSearch(w, (world) => { world.rawCases = ['doSearch']; });
  assert.strictEqual(direct.resume(), 'committed');
  assert.strictEqual(unified.resume(), 'aborted');
  assert.deepStrictEqual(w.rawCases, ['doSearch'], '최신 doSearch 결과 보존');
});

console.log(`\n✅ 전체 ${pass}개 테스트 통과`);
