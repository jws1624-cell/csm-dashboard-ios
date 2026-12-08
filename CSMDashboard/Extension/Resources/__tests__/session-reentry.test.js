'use strict';
// Safari 확장 세션 재오픈/제어 결함 8종(Codex 리뷰 High) 수정 검증.
// 종전 itsm-sso-pure.test.js 는 init-session.js "로직을 복제"해 검증했으나(Codex 지적),
// 이 테스트는 **실제 init-session.js 소스를 shim 환경에서 로드**해 직접 검증한다.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'init-session.js'), 'utf8');

// init-session.js 를 격리된 컨텍스트에서 로드하는 하네스.
// opts 로 tabs/fetch/storage 를 주입해 각 시나리오를 통제한다.
function loadSession(opts = {}) {
  const store = opts.store || {};
  const storageCalls = { get: 0, set: 0, remove: 0 };
  const browserAPI = {
    tabs: {
      query: opts.tabsQuery || (async () => [{ id: 1, url: opts.activeUrl || '' }]),
      update: opts.tabsUpdate || (async () => {}),
    },
    storage: {
      local: {
        get: (key, cb) => { storageCalls.get++; const r = {}; if (key in store) r[key] = store[key]; cb(r); },
        set: (obj, cb) => { storageCalls.set++; Object.assign(store, obj); cb && cb(); },
        remove: (key, cb) => { storageCalls.remove++; delete store[key]; cb && cb(); },
      },
    },
  };
  const listeners = {};
  const win = {
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
  };
  const sandbox = {
    window: win,
    browser: browserAPI,
    chrome: browserAPI,
    fetch: opts.fetch || (async () => ({ status: 200, type: 'basic', text: async () => '', headers: { get: () => 'application/json' }, url: '' })),
    setTimeout, clearTimeout, console, URL,
    // lease 하트비트용. 테스트가 끝나도 프로세스를 붙잡지 않게 unref.
    setInterval: (f, ms) => { const h = setInterval(f, ms); if (h && h.unref) h.unref(); return h; }, clearInterval,
    AbortController: typeof AbortController !== 'undefined' ? AbortController : undefined,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'init-session.js' });
  return { S: win.CSMSession, win, store, storageCalls, listeners, browserAPI };
}

let pass = 0;
async function test(name, fn) { await fn(); pass++; console.log('  ✓', name); }

(async () => {
  // ── #6: oauth_error 등 종료 상태는 skip-idp 가 아니다 ──
  console.log('#6 IdP 종료오류 vs 진행중 구분 (idpState):');
  await test('authorize(진행중) → idp-inflight', () => {
    const { S } = loadSession();
    assert.strictEqual(S._idpState('https://x.authentication.eu10.hana.ondemand.com/oauth/authorize?client_id=a'), 'idp-inflight');
  });
  await test('oauth_error(종료) → idp-error (redirect 허용)', () => {
    const { S } = loadSession();
    assert.strictEqual(S._idpState('https://x.authentication.eu10.hana.ondemand.com/oauth_error'), 'idp-error');
  });
  await test('saml2/idp/sso(진행중) → idp-inflight', () => {
    const { S } = loadSession();
    assert.strictEqual(S._idpState('https://centralit.accounts.ondemand.com/saml2/idp/sso'), 'idp-inflight');
  });
  await test('비 IdP 도메인 → not-idp', () => {
    const { S } = loadSession();
    assert.strictEqual(S._idpState('https://itsm.services.sap/now'), 'not-idp');
  });

  // ── #7: sys_user 403 → current_user 로 ACL거부(인증됨) vs 인증실패 구분 ──
  console.log('#7 sys_user 403: current_user 인증 증거로 구분:');
  await test('403 + current_user 성공(uid 있음) → valid, 토큰 유지', async () => {
    const fetch = async (url) => {
      if (url.includes('login.do')) return { status: 200, type: 'basic', text: async () => "var g_ck='REALGCK01';", headers: { get: () => 'text/html' }, url };
      if (url.includes('sys_user')) return { status: 403, type: 'basic', text: async () => 'ACL', headers: { get: () => 'application/json' }, url };
      if (url.includes('current_user')) return { status: 200, type: 'basic', json: async () => ({ result: { user_sys_id: 'U1', user_name: 'me' } }), text: async () => '{}', headers: { get: () => 'application/json' }, url };
      return { status: 200, type: 'basic', text: async () => '{}', headers: { get: () => 'application/json' }, url };
    };
    const { S } = loadSession({ fetch });
    const res = await S._itsmProbe(S._SYSTEMS.itsm);
    assert.strictEqual(res.state, 'valid', 'current_user로 인증 확인되면 valid');
    assert.strictEqual(S.getToken('itsm'), 'REALGCK01', '토큰 유지');
  });
  await test('403 + current_user 도 실패(익명 g_ck) → invalid, 토큰 폐기', async () => {
    // Codex P1 재현: 미로그인 login.do 도 익명 g_ck 를 준다. 이때 403을 valid로 단정하면 안 됨.
    const fetch = async (url) => {
      if (url.includes('login.do')) return { status: 200, type: 'basic', text: async () => "g_ck='ANON0001';", headers: { get: () => 'text/html' }, url };
      if (url.includes('sys_user')) return { status: 403, type: 'basic', text: async () => 'User Not Authenticated', headers: { get: () => 'application/json' }, url };
      if (url.includes('current_user')) return { status: 401, type: 'basic', json: async () => ({}), text: async () => '', headers: { get: () => 'application/json' }, url };
      return { status: 200, type: 'basic', text: async () => '{}', headers: { get: () => null }, url };
    };
    const { S } = loadSession({ fetch });
    const res = await S._itsmProbe(S._SYSTEMS.itsm);
    assert.strictEqual(res.state, 'invalid', '인증 증거 없으면 invalid(익명 g_ck valid 오판 방지)');
    assert.strictEqual(S.getToken('itsm'), null, '익명 토큰 폐기');
  });
  await test('403 + current_user 가 로그인 HTML(비 JSON) → invalid', async () => {
    const fetch = async (url) => {
      if (url.includes('login.do')) return { status: 200, type: 'basic', text: async () => "g_ck='ANON';", headers: { get: () => 'text/html' }, url };
      if (url.includes('sys_user')) return { status: 403, type: 'basic', text: async () => '', headers: { get: () => 'application/json' }, url };
      if (url.includes('current_user')) return { status: 200, type: 'basic', json: async () => { throw new Error('not json'); }, text: async () => '<html>login</html>', headers: { get: () => 'text/html' }, url };
      return { status: 200, type: 'basic', text: async () => '{}', headers: { get: () => null }, url };
    };
    const { S } = loadSession({ fetch });
    const res = await S._itsmProbe(S._SYSTEMS.itsm);
    assert.strictEqual(res.state, 'invalid', 'current_user가 HTML이면 미인증');
    assert.strictEqual(S.getToken('itsm'), null);
  });
  await test('sys_user 401 → invalid, 토큰 폐기 (진짜 끊김)', async () => {
    const fetch = async (url) => {
      if (url.includes('login.do')) return { status: 200, type: 'basic', text: async () => "g_ck='X';", headers: { get: () => 'text/html' }, url };
      if (url.includes('sys_user')) return { status: 401, type: 'basic', text: async () => '', headers: { get: () => 'application/json' }, url };
      return { status: 200, type: 'basic', text: async () => '{}', headers: { get: () => null }, url };
    };
    const { S } = loadSession({ fetch });
    const res = await S._itsmProbe(S._SYSTEMS.itsm);
    assert.strictEqual(res.state, 'invalid');
    assert.strictEqual(S.getToken('itsm'), null, '401은 세션끊김 → 토큰 폐기');
  });
  await test('sys_user 200 정상 → valid (회귀)', async () => {
    const fetch = async (url) => {
      if (url.includes('login.do')) return { status: 200, type: 'basic', text: async () => "g_ck='GOOD1234';", headers: { get: () => 'text/html' }, url };
      if (url.includes('sys_user')) return { status: 200, type: 'basic', text: async () => '{"result":[]}', headers: { get: () => 'application/json' }, url };
      return { status: 200, type: 'basic', text: async () => '{}', headers: { get: () => 'application/json' }, url };
    };
    const { S } = loadSession({ fetch });
    const res = await S._itsmProbe(S._SYSTEMS.itsm);
    assert.strictEqual(res.state, 'valid');
    assert.strictEqual(S.getToken('itsm'), 'GOOD1234');
  });

  // ── #1: cross-instance 리다이렉트 lease ──
  console.log('#1 cross-instance lease (두 인스턴스가 같은 탭 동시 redirect 방지):');
  await test('공유 store에서 한 인스턴스만 lease 획득', async () => {
    const store = {};
    const a = loadSession({ store });
    const b = loadSession({ store });  // 같은 store = 같은 Safari storage 공유(두 popup)
    const [ga, gb] = await Promise.all([a.S._acquireRedirectLease(), b.S._acquireRedirectLease()]);
    assert.strictEqual(ga && gb, false, '둘 다 true 일 수 없다(동시 redirect 방지)');
    assert.ok(ga || gb, '적어도 하나는 획득');
  });
  await test('lease 해제 후 다른 인스턴스가 재획득 가능', async () => {
    const store = {};
    const a = loadSession({ store });
    const b = loadSession({ store });
    assert.strictEqual(await a.S._acquireRedirectLease(), true);
    assert.strictEqual(await b.S._acquireRedirectLease(), false, 'a 보유 중 b 양보');
    await a.S._releaseRedirectLease();
    assert.strictEqual(await b.S._acquireRedirectLease(), true, '해제 후 b 획득');
  });
  // 2026-12-08 Lena 폰 실측: Safari 를 닫으면 popup 이 죽지만 iOS 에선 pagehide/unload 해제가 실행되지 않아
  //   lease 가 TTL(과거 120초) 동안 남음 → 새 popup 은 lease 를 못 얻어 redirect 없이 프로브만 반복
  //   ("Safari 가 이동조차 안 함", 25회+ 401 뒤에야 redirect). 하트비트: 보유자가 주기적으로 갱신,
  //   갱신이 LEASE_STALE_MS(8초) 끊기면 죽은 것으로 보고 즉시 인계.
  await test('죽은 popup 이 남긴 lease(갱신 8초+ 끊김)는 새 인스턴스가 즉시 인계', async () => {
    const store = { _csmRedirectLease: { owner: 'inst-dead', nonce: 'dead:1', ts: Date.now() - 9000 } };
    const b = loadSession({ store });
    assert.strictEqual(await b.S._acquireRedirectLease(), true, '8초 넘게 갱신 없는 lease 는 stale');
  });
  await test('살아 있는(최근 갱신된) 다른 인스턴스 lease 는 양보', async () => {
    const store = { _csmRedirectLease: { owner: 'inst-alive', nonce: 'alive:1', ts: Date.now() - 1000 } };
    const b = loadSession({ store });
    assert.strictEqual(await b.S._acquireRedirectLease(), false, '1초 전 갱신 = 살아 있음');
  });
  await test('stale 판정 기준 8초, 하트비트 주기 2초', async () => {
    const { S } = loadSession();
    assert.strictEqual(S._LEASE_STALE_MS, 8000);
    assert.strictEqual(S._LEASE_HEARTBEAT_MS, 2000);
  });
  await test('보유자 하트비트: 갱신하면 ts 가 새로워져 오래 기다려도(계정 선택 90초) 뺏기지 않음', async () => {
    const store = {};
    const a = loadSession({ store });
    assert.strictEqual(await a.S._acquireRedirectLease(), true);
    store._csmRedirectLease.ts = Date.now() - 7000;        // 7초 경과(곧 stale)
    await a.S._renewRedirectLease();                      // 하트비트 1회
    assert.ok(Date.now() - store._csmRedirectLease.ts < 1000, '갱신 후 ts 최신');
    const b = loadSession({ store });
    assert.strictEqual(await b.S._acquireRedirectLease(), false, '갱신된 lease 는 양보');
  });
  await test('남의 lease 는 renew 해도 바뀌지 않음', async () => {
    const old = Date.now() - 5000;
    const store = { _csmRedirectLease: { owner: 'inst-other', nonce: 'o:1', ts: old } };
    const a = loadSession({ store });
    await a.S._renewRedirectLease();
    assert.strictEqual(store._csmRedirectLease.ts, old, '소유자 아니면 갱신 금지');
  });
  // Codex 3차(HIGH-3): 늦게 끝난 갱신이 해제된 lease 를 되살리면 안 된다.
  await test('해제와 갱신이 겹쳐도 해제된 lease 가 되살아나지 않음', async () => {
    const store = {};
    const a = loadSession({ store });
    assert.strictEqual(await a.S._acquireRedirectLease(), true);
    await Promise.all([a.S._releaseRedirectLease(), a.S._renewRedirectLease()]);
    assert.strictEqual(store._csmRedirectLease, undefined, '해제 후 lease 없음');
    await a.S._renewRedirectLease();
    assert.strictEqual(store._csmRedirectLease, undefined, '해제 뒤 갱신은 아무 것도 쓰지 않음');
  });
  // Codex 3차(HIGH-1): 다른 인스턴스가 인계하면 이전 보유자는 즉시 권한 상실.
  await test('인계당한 보유자는 stillHoldLease=false, 갱신해도 상대 lease 안 덮음', async () => {
    const store = {};
    const a = loadSession({ store });
    assert.strictEqual(await a.S._acquireRedirectLease(), true);
    assert.strictEqual(await a.S._stillHoldLease(), true, '보유 중');
    store._csmRedirectLease.ts = Date.now() - 9000;           // a 가 멈춰 8초+ 갱신 없음
    const b = loadSession({ store });
    assert.strictEqual(await b.S._acquireRedirectLease(), true, 'b 인계');
    const bNonce = store._csmRedirectLease.nonce;
    assert.strictEqual(await a.S._stillHoldLease(), false, 'a 는 권한 상실');
    await a.S._renewRedirectLease();
    assert.strictEqual(store._csmRedirectLease.nonce, bNonce, 'a 의 늦은 갱신이 b 를 덮지 않음');
  });
  // Codex 3차(LOW): 시계가 뒤로 가 lease 시각이 미래면 영원히 양보하지 않게 stale 처리.
  await test('미래 시각 lease(시계 역행)는 stale 로 인계', async () => {
    const store = { _csmRedirectLease: { owner: 'inst-x', nonce: 'x:1', ts: Date.now() + 60000 } };
    const b = loadSession({ store });
    assert.strictEqual(await b.S._acquireRedirectLease(), true);
  });
  // Codex 3차 HIGH-2 실동작: 계정 선택 후 서비스(콜백)로 돌아왔는데 세션이 몇 초 늦게 잡히는 경우,
  //   콜백 도중 반복 리다이렉트로 OAuth code 를 깨뜨리면 안 된다 → 3초 settle 후 1회만.
  await test('콜백 중 세션 지연: 복구 리다이렉트는 settle(3초) 뒤 1회만 (실동작, ~6초)', async () => {
    const t0 = Date.now();
    const updates = [];
    const { S } = loadSession({
      tabsQuery: async () => [{ id: 1, url: (Date.now() - t0 < 1000)
        ? 'https://xxx.accounts.ondemand.com/ui/login/selectaccount'   // 처음 1초: 계정 선택 중
        : 'https://itsm.services.sap/navpage.do' }],                  // 이후: 서비스로 복귀(콜백)
      tabsUpdate: async (id, o) => { updates.push(Date.now() - t0); },
    });
    S.registerSystem({ key: 'tcb', loginUrl: 'https://itsm.services.sap/', needsToken: false,
      ssoDomainsRe: S.makeSsoDomainsRe(['itsm\\.services\\.sap']),
      probe: async () => ({ state: (Date.now() - t0 > 6000) ? 'valid' : 'invalid' }) });
    const ok = await S.ensureSession('tcb');
    assert.strictEqual(ok, true, '결국 세션 확보');
    assert.strictEqual(updates.length, 1, '리다이렉트 정확히 1회 (반복 금지): ' + JSON.stringify(updates));
    assert.ok(updates[0] >= 1000 + 2900, '서비스 복귀(1초) 후 3초 settle 뒤에만: ' + updates[0]);
  });
  // Codex 3차 HIGH-1 실동작: 기다리는 동안 다른 인스턴스가 lease 를 인계하면 이전 보유자는 리다이렉트 금지.
  await test('대기 중 lease 를 인계당하면 리다이렉트 0회 (실동작, ~6초)', async () => {
    const t0 = Date.now();
    const updates = [];
    const store = {};
    const { S } = loadSession({
      store,
      tabsQuery: async () => [{ id: 1, url: (Date.now() - t0 < 1000)
        ? 'https://xxx.accounts.ondemand.com/ui/login/selectaccount'
        : 'https://itsm.services.sap/navpage.do' }],
      tabsUpdate: async () => { updates.push(Date.now() - t0); },
    });
    S.registerSystem({ key: 'tlost', loginUrl: 'https://itsm.services.sap/', needsToken: false,
      ssoDomainsRe: S.makeSsoDomainsRe(['itsm\\.services\\.sap']),
      probe: async () => ({ state: (Date.now() - t0 > 6000) ? 'valid' : 'invalid' }) });
    // 1.5초 시점에 다른 인스턴스가 lease 를 차지(살아 있는 새 보유자)
    setTimeout(() => { store._csmRedirectLease = { owner: 'inst-other', nonce: 'other:1', ts: Date.now() }; }, 1500).unref();
    const keepAlive = setInterval(() => { if (store._csmRedirectLease && store._csmRedirectLease.owner === 'inst-other') store._csmRedirectLease.ts = Date.now(); }, 500);
    keepAlive.unref();
    const ok = await S.ensureSession('tlost');
    clearInterval(keepAlive);
    assert.strictEqual(ok, true);
    assert.strictEqual(updates.length, 0, '권한 잃은 뒤 리다이렉트 금지: ' + JSON.stringify(updates));
    assert.strictEqual(store._csmRedirectLease.owner, 'inst-other', '상대 lease 를 덮거나 지우지 않음');
  });
  // Codex 4차 HIGH: lease 확인 뒤 tabs.query 가 끼어 있는 동안 권한을 잃으면, 리다이렉트를 걸면 안 된다.
  await test('tabs.query 도중 lease 를 잃으면 리다이렉트 0회, 프로브만으로 대기 (실동작)', async () => {
    const t0 = Date.now();
    const updates = [];
    const store = {};
    const { S } = loadSession({
      store,
      tabsQuery: async () => {
        // 탭 조회 순간 다른 인스턴스가 살아 있는 lease 로 인계
        store._csmRedirectLease = { owner: 'inst-other', nonce: 'other:9', ts: Date.now() };
        return [{ id: 1, url: 'https://itsm.services.sap/' }];
      },
      tabsUpdate: async () => { updates.push(Date.now() - t0); },
    });
    S.registerSystem({ key: 'tq', loginUrl: 'https://itsm.services.sap/', needsToken: false,
      ssoDomainsRe: S.makeSsoDomainsRe(['itsm\\.services\\.sap']),
      probe: async () => ({ state: (Date.now() - t0 > 2000) ? 'valid' : 'invalid' }) });
    const ok = await S.ensureSession('tq');
    assert.strictEqual(updates.length, 0, '권한 상실 후 리다이렉트 금지: ' + JSON.stringify(updates));
    assert.strictEqual(ok, true, '리다이렉트 없이 프로브로 세션 확보(상대 인스턴스가 로그인)');
    assert.strictEqual(store._csmRedirectLease.owner, 'inst-other', '상대 lease 보존');
  });
  // Codex 4차 LOW: 획득 도중 해제해도 하트비트 타이머가 남지 않는다.
  await test('획득과 해제가 겹쳐도 lease 와 하트비트가 남지 않음', async () => {
    const store = {};
    const a = loadSession({ store });
    await Promise.all([a.S._acquireRedirectLease(), a.S._releaseRedirectLease()]);
    // 추가 해제 없이 곧바로 확인해야 "큐 안의 해제가 하트비트를 끈다"는 수정이 실제로 검증된다(Codex 4차 LOW).
    assert.strictEqual(store._csmRedirectLease, undefined, '겹친 해제로 lease 제거');
    assert.strictEqual(a.S._heartbeatActive(), false, '겹친 해제만으로 하트비트 꺼짐');
  });
  // 2026-12-08 본인 폰 실측: 메인 탭이 다른 SAP 앱의 XSUAA 도메인 정적 페이지(진행 신호 없음)에 있으면
  //   과거엔 idp-inflight 로 보고 90초 동안 탭을 안 건드림 → "ITSM 으로 이동 자체가 안 됨". 이제 바로 이동.
  await test('IdP 도메인 정적 페이지(진행 신호 없음)면 바로 ITSM 으로 리다이렉트 (실동작)', async () => {
    const t0 = Date.now();
    const updates = [];
    const { S } = loadSession({
      tabsQuery: async () => [{ id: 1, url: 'https://sapit-forme-prod.authentication.eu11.hana.ondemand.com/apple-touch-icon.png' }],
      tabsUpdate: async (id, o) => { updates.push({ at: Date.now() - t0, url: o.url }); },
    });
    S.registerSystem({ key: 'tstuck', loginUrl: 'https://itsm.services.sap/', needsToken: false,
      ssoDomainsRe: S.makeSsoDomainsRe(['itsm\\.services\\.sap']),
      probe: async () => ({ state: updates.length && (Date.now() - t0 > 1500) ? 'valid' : 'invalid' }) });
    const ok = await S.ensureSession('tstuck');
    assert.strictEqual(ok, true);
    assert.strictEqual(updates.length, 1, '리다이렉트 1회: ' + JSON.stringify(updates));
    assert.ok(updates[0].at < 1000, '즉시(1초 안) 리다이렉트: ' + updates[0].at);
    assert.strictEqual(updates[0].url, 'https://itsm.services.sap/');
  });
  await test('진행 신호 있는 주소에 멈춰 있으면 5초 뒤 1회 리다이렉트 (실동작, ~7초)', async () => {
    const t0 = Date.now();
    const updates = [];
    const { S } = loadSession({
      tabsQuery: async () => [{ id: 1, url: 'https://sapit-forme-prod.authentication.eu11.hana.ondemand.com/login' }],
      tabsUpdate: async () => { updates.push(Date.now() - t0); },
    });
    S.registerSystem({ key: 'tinf', loginUrl: 'https://itsm.services.sap/', needsToken: false,
      ssoDomainsRe: S.makeSsoDomainsRe(['itsm\\.services\\.sap']),
      probe: async () => ({ state: updates.length && (Date.now() - t0 > updates[0] + 1000) ? 'valid' : 'invalid' }) });
    const ok = await S.ensureSession('tinf');
    assert.strictEqual(ok, true);
    assert.strictEqual(updates.length, 1, '1회만: ' + JSON.stringify(updates));
    assert.ok(updates[0] >= 4500 && updates[0] < 8000, '약 5초 뒤: ' + updates[0]);
  });
  await test('pagehide 리스너 등록됨 (컨텍스트 소멸 시 lease 해제)', () => {
    const { listeners } = loadSession();
    assert.ok((listeners.pagehide || []).length >= 1, 'pagehide 리스너가 있어야');
  });

  // ── #3: fetch 타임아웃 (AbortController) ──
  console.log('#3 프로브 fetch 타임아웃:');
  await test('fetchWithTimeout 은 느린 fetch 를 abort 한다', async () => {
    let aborted = false;
    const fetch = (url, opts) => new Promise((resolve, reject) => {
      if (opts && opts.signal) {
        opts.signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
      }
      // 영원히 resolve 안 함 → 타임아웃만이 끝낼 수 있음
    });
    const { S } = loadSession({ fetch });
    await assert.rejects(() => S._fetchWithTimeout('https://x/', {}, 30), /aborted|abort/i);
    assert.strictEqual(aborted, true, 'signal.abort 이 호출돼야');
  });
  await test('readAs 지정 시 body 정지(text 안 끝남)도 타임아웃으로 끝난다', async () => {
    // 헤더는 즉시 오지만 body(text())가 영영 안 끝나는 서버 재현 → signal.abort 가 body도 끊어야.
    let aborted = false;
    const fetch = (url, opts) => {
      const resp = {
        status: 200, type: 'basic',
        headers: { get: () => 'application/json' },
        text: () => new Promise((_, rej) => { if (opts && opts.signal) opts.signal.addEventListener('abort', () => { aborted = true; rej(new Error('aborted')); }); }),
      };
      return Promise.resolve(resp);
    };
    const { S } = loadSession({ fetch });
    // body 읽기가 abort 로 거부되면 fetchWithTimeout 은 body=null 로 복귀(내부 try/catch) → resp 반환.
    const got = await S._fetchWithTimeout('https://x/', {}, 30, 'text');
    assert.ok(got && got.resp, 'resp 는 반환');
    assert.strictEqual(got.body, null, 'body 정지는 null 로 귀결(영구 pending 아님)');
    assert.strictEqual(aborted, true, 'body 읽기 signal.abort 호출돼야');
  });

  // ── 회귀: classifyProbe 핵심 (기존 계약 유지) ──
  console.log('회귀: classifyProbe (기존 계약 불변):');
  await test('200+json → valid', () => { const { S } = loadSession(); assert.strictEqual(S._classifyProbe({ status: 200, contentType: 'application/json' }), 'valid'); });
  await test('200+text/html → invalid', () => { const { S } = loadSession(); assert.strictEqual(S._classifyProbe({ status: 200, contentType: 'text/html' }), 'invalid'); });
  await test('opaqueredirect → login-redirect', () => { const { S } = loadSession(); assert.strictEqual(S._classifyProbe({ status: 0, type: 'opaqueredirect' }), 'login-redirect'); });
  await test('401 → invalid', () => { const { S } = loadSession(); assert.strictEqual(S._classifyProbe({ status: 401 }), 'invalid'); });

  console.log(`\n✅ 전체 ${pass}개 테스트 통과`);
})().catch((e) => { console.error('\n❌ 테스트 실패:', e.message, '\n', e.stack); process.exit(1); });
