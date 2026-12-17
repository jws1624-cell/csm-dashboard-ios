'use strict';
// favourite-render-nonblocking.test.js — Favourite 탭 클릭 시 목록이 즉시 그려져야 한다.
// 사용자 보고(2026-12-17): iOS Favourite 탭이 "클릭이 안 됨".
//   원인: renderFavouriteList 가 로컬 저장소 렌더 전에 `await loadMyUser()` →
//   itsmFetch → ensureSession('itsm')(세션 없으면 90초+) 을 기다려 showView('account') 가 지연.
//   watch 표시(myEmail)는 백그라운드 상태 갱신(watch_list 조회) 시점에만 필요하다.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
function body(name) {
  const m = src.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함`);
  return m[0];
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const tick = () => new Promise(r => setTimeout(r, 0));

function makeEnv({ favourites, loadMyUserImpl }) {
  const calls = { showView: [], itsmFetch: [], built: [] };
  const list = {
    innerHTML: '',
    querySelectorAll: () => [],
    querySelector: (sel) => {
      const m = sel.match(/data-sysid="([^"]+)"/);
      return m ? { set outerHTML(v) { calls.built.push(v); } } : null;
    },
  };
  const env = {
    selectedOwnerKey: 'favourite',
    myEmail: null,
    _favourites: favourites,
    loadFavourites: async () => env._favourites,
    loadMyUser: () => loadMyUserImpl(env),
    document: { getElementById: (id) => (id === 'accountList' ? list : null) },
    showView: (m) => calls.showView.push(m),
    t: (k) => k, escHtml: (s) => String(s),
    buildCaseItemHtml: (c) => `<case ${c.sys_id} watching=${!!(env.myEmail && (c.watch_list || '').includes(env.myEmail.split('@')[0]))}>`,
    bindFavCaseEvents: () => {},
    normalizeCase: (c) => c,
    getStr: (v) => (v && typeof v === 'object' ? (v.display_value ?? '') : (v ?? '')),
    saveFavourites: () => {},
    itsmFetch: async (p) => { calls.itsmFetch.push(p); return { result: [{ sys_id: 'S1', watch_list: 'me@sap.com', state: 'Open' }] }; },
    console: { log() {} },
  };
  const names = Object.keys(env);
  // 함수 안의 전역 참조를 env 로 묶는다(selectedOwnerKey/myEmail 은 getter/setter 로 공유).
  const fn = new Function('env', `
    with (env) { ${body('renderFavouriteList')}; return renderFavouriteList; }
  `)(env);
  return { env, fn, calls, list, names };
}

(async () => {
  console.log('[1] 세션 대기 중에도 즉시 렌더');
  {
    let release;
    const { env, fn, calls } = makeEnv({
      favourites: [{ type: 'account', crmId: '1', name: 'LG' }, { type: 'case', sysId: 'S1', number: 'CS1' }],
      loadMyUserImpl: () => new Promise(r => { release = r; }), // 영원히 대기(ensureSession 90초)
    });
    const p = fn();
    await tick(); await tick();
    t('loadMyUser 미완료 상태에서도 showView(account) 호출', calls.showView.includes('account'));
    // 백그라운드 갱신은 myEmail 확보 후 watch 계산 → 아직 재렌더 없음
    t('myEmail 미확보 시 백그라운드 재렌더 대기', calls.built.length === 0);
    env.myEmail = 'me@sap.com'; release();
    await p; await tick(); await tick();
    t('myEmail 확보 후 백그라운드 갱신이 watching=true 로 재렌더', calls.built.some(h => h.includes('watching=true')));
  }

  console.log('[2] 계정만 있으면 loadMyUser 불필요');
  {
    let called = 0;
    const { fn, calls } = makeEnv({
      favourites: [{ type: 'account', crmId: '1', name: 'LG' }],
      loadMyUserImpl: () => { called++; return new Promise(() => {}); },
    });
    await fn();
    t('계정만 → 즉시 showView(account)', calls.showView.includes('account'));
    t('계정만 → loadMyUser 호출 안 함', called === 0);
  }

  console.log('[3] 빈 즐겨찾기');
  {
    const { fn, calls, list } = makeEnv({ favourites: [], loadMyUserImpl: () => new Promise(() => {}) });
    await fn();
    t('빈 목록 → favEmpty 즉시 표시', list.innerHTML.includes('favEmpty') && calls.showView.includes('account'));
  }

  console.log('[4] 소스 가드');
  {
    const b = body('renderFavouriteList').replace(/(^|\s)\/\/.*$/gm, '$1');
    const firstRender = b.indexOf('list.innerHTML');
    const blockingAwait = b.search(/await loadMyUser\(\)/);
    t('첫 렌더 전에 await loadMyUser 없음', blockingAwait === -1 || blockingAwait > firstRender);
  }

  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
