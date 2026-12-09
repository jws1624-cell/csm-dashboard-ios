'use strict';
// view-restore.test.js — iOS 사이드패널 재로드/SSO 재인증 후 "보던 화면" 복원 (D 포팅, Chrome 원본 이식).
// 사용자 보고: 장시간 방치 → 고객사 클릭 → SSO 완주 → 보던 고객사·탭 대신 초기화면(담당자 목록).
//   원인: iOS 엔 ext 의 보던화면 복원(pickRestorableView/persistLastView/restoreLastView)이 없어
//   재로드 시 메모리의 _selectedAccount/_accountDetailTab 이 소실.
// ext 와의 차이: ① storage.session 미지원 → browserAPI.storage.local(영속, 30분 at 가드가 유일 방어선)
//   ② _unifiedGen 없음 → 세대가드는 _searchGen 하나만  ③ report 탭 없음 → RESTORABLE_TABS 에서 제외.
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

(async () => {
  // ── [1] pickRestorableView: 복원 가능 판정(순수함수) ────────────────
  console.log('[1] 저장된 화면 복원 판정');
  const pick = new Function(`${body('pickRestorableView')}; return pickRestorableView;`)();
  const now = 1_000_000_000;
  const ok = { crmId: '0000163611', name: 'Samsung', tab: 'cacv', at: now - 60_000 };
  t('30분 이내 저장 → 복원', JSON.stringify(pick(ok, now)) === JSON.stringify({ crmId: '0000163611', name: 'Samsung', tab: 'cacv' }));
  t('30분 초과 → null', pick({ ...ok, at: now - 31 * 60_000 }, now) === null);
  t('저장 없음 → null', pick(null, now) === null && pick(undefined, now) === null);
  t('crmId 없음 → null', pick({ ...ok, crmId: '' }, now) === null);
  t('알 수 없는 탭 → cases 로 보정', pick({ ...ok, tab: 'bogus' }, now).tab === 'cases');
  t('미래 시각(시계 이상) → null', pick({ ...ok, at: now + 10 * 60_000 }, now) === null);
  t('name 없으면 null 유지', pick({ ...ok, name: undefined }, now).name === null);
  // iOS 고유: report 탭은 iOS 에 없으므로 복원 목록에서 제외 → cases 로 보정.
  t('iOS: report 탭 → cases 로 보정(iOS 엔 report 없음)', pick({ ...ok, tab: 'report' }, now).tab === 'cases');
  t('iOS: downtime/ai360/opp 는 유효 탭', pick({ ...ok, tab: 'downtime' }, now).tab === 'downtime'
    && pick({ ...ok, tab: 'ai360' }, now).tab === 'ai360' && pick({ ...ok, tab: 'opp' }, now).tab === 'opp');

  // ── [2] persistLastView 저장/삭제 배선 ──────────────────────────────
  console.log('[2] 저장/삭제 배선');
  const persist = strip(body('persistLastView'));
  t('persistLastView: 고객사 있으면 browserAPI.storage.local.set(lastView)', /browserAPI\.storage\.local\.set\(\{\s*lastView:/.test(persist));
  t('persistLastView: 고객사 없으면 remove(lastView)', /browserAPI\.storage\.local\.remove\('lastView'\)/.test(persist));
  t('persistLastView: 저장값에 _accountDetailTab·at 포함', /tab:\s*_accountDetailTab/.test(persist) && /at:\s*Date\.now\(\)/.test(persist));
  const rdc = strip(body('resetDetailContext'));
  t('resetDetailContext 가 persistLastView 호출(모든 고객사 전환/해제 경로 공통)', /persistLastView\(\)/.test(rdc));
  // 실제 실행: 상태별 set/remove
  const runPersist = (state) => {
    const calls = [];
    const fn = new Function('ctx', `
      let _selectedAccount = ctx.sel, _accountDetailTab = ctx.tab;
      const browserAPI = { storage: { local: {
        set: (o) => { ctx.calls.push(['set', o]); return Promise.resolve(); },
        remove: (k) => { ctx.calls.push(['remove', k]); return Promise.resolve(); } } } };
      ${body('persistLastView')}
      persistLastView();`);
    fn({ ...state, calls });
    return calls;
  };
  const c1 = runPersist({ sel: { crmId: '0000163611', name: 'Samsung' }, tab: 'cacv' });
  t('실행: 고객사 선택 → set {crmId,name,tab}', c1.length === 1 && c1[0][0] === 'set'
    && c1[0][1].lastView.crmId === '0000163611' && c1[0][1].lastView.tab === 'cacv');
  const c2 = runPersist({ sel: null, tab: 'cases' });
  t('실행: 고객사 해제 → remove', c2.length === 1 && c2[0][0] === 'remove' && c2[0][1] === 'lastView');
  // 탭 클릭 경로: _lastDetailTab = _accountDetailTab; 다음에 persistLastView() 가 와야 함
  const idx = src.indexOf('_lastDetailTab = _accountDetailTab;');
  const tabClick = strip(src.slice(idx, idx + 400));
  t('상세 탭 클릭 시 persistLastView 호출', /_lastDetailTab = _accountDetailTab;[\s\S]{0,250}persistLastView\(\)/.test(tabClick));

  // ── [3] init 복원 배선 + restoreLastView 실행 ───────────────────────
  console.log('[3] init 복원');
  const init = strip(body('init'));
  t('init: 시작탭 렌더 후 restoreLastView 호출', /renderAccountList\(ids\)[\s\S]*?restoreLastView\(\)/.test(init));
  const restore = strip(body('restoreLastView'));
  t('restoreLastView: browserAPI.storage.local.get(lastView) → pickRestorableView', /browserAPI\.storage\.local\.get\('lastView'\)/.test(restore) && /pickRestorableView\(/.test(restore));
  t('restoreLastView: _lastDetailTab 복원 후 doSearch', /_lastDetailTab = v\.tab;[\s\S]{0,120}doSearch\(\[v\.crmId\]/.test(restore));
  // iOS 세대가드는 _searchGen 하나만(_unifiedGen 없음)
  t('restoreLastView: 세대가드 _searchGen 만(_unifiedGen 없음)', /if \(_selectedAccount \|\| _searchGen !== g0\)\s*return/.test(restore));
  t('restoreLastView: _unifiedGen 참조하지 않음', !/_unifiedGen/.test(restore));
  // 실행: 복원/미복원
  const runRestore = async (saved, sel = null, userSearch = false) => {
    const calls = [];
    const fn = new Function('ctx', `
      let _selectedAccount = ctx.sel, _lastDetailTab = 'cases', _searchGen = 0;
      const browserAPI = { storage: { local: { get: async () => { if (ctx.userSearch) _searchGen++; return { lastView: ctx.saved }; }, remove: async () => ctx.calls.push(['remove']) } } };
      const doSearch = (ids, name) => ctx.calls.push(['doSearch', ids, name, _lastDetailTab]);
      ${body('pickRestorableView')}
      ${body('restoreLastView')}
      return restoreLastView();`);
    await fn({ saved, sel, calls, userSearch });
    return calls;
  };
  const r1 = await runRestore({ crmId: '0000163611', name: 'Samsung', tab: 'cacv', at: Date.now() - 1000 });
  t('실행: 최근 저장 → cacv 탭으로 Samsung 재조회', JSON.stringify(r1) === JSON.stringify([['doSearch', ['0000163611'], 'Samsung', 'cacv']]));
  const r2 = await runRestore({ crmId: '1', tab: 'cacv', at: Date.now() - 40 * 60_000 });
  t('실행: 오래된 저장 → 복원 안 함 + 삭제', r2.length === 1 && r2[0][0] === 'remove');
  const r3 = await runRestore({ crmId: '1', tab: 'cacv', at: Date.now() - 1000 }, { crmId: '2' });
  t('실행: 이미 다른 고객사 보는 중 → 복원 안 함', r3.length === 0);
  const r4 = await runRestore({ crmId: '1', tab: 'cacv', at: Date.now() - 1000 }, null, true);
  t('실행: storage 읽는 사이 사용자가 검색 시작(_searchGen 증가) → 복원 안 함', r4.length === 0);

  console.log(`\n결과: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
