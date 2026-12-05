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
    setTimeout, clearTimeout, console,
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
