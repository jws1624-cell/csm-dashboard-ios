// iOS Safari Extension 통합 세션 매니저 (window.CSMSession)
// ─────────────────────────────────────────────────────────────────────────
// 왜: 확장은 popup WebView에서 fetch(credentials:'include')로 Safari 공유 쿠키를 쓴다.
// 그래서 모든 fetch 결과가 "그 순간 Safari 상태(활성 탭/쿠키/SSO 진행 단계)"에 종속된다.
// 확장 열 때 어떤 페이지가 열려있고 어느 작업 중이었냐에 따라 동작이 갈리던 불안정을 없애기 위해,
// ITSM/ONE360 세션 확보를 하나의 매니저로 통합한다.
//   - 유효성 판정: redirect:'manual' 프로브 + classifyProbe (valid|invalid|login-redirect)
//   - 확보(로그인 유도): 전역 _redirectOwner로 활성 탭 상호 조정(상대 도메인/IdP면 안 뺏음)
//   - 대기(폴링): 시스템별 단일 Promise 공유 + 경량 프로브 1초 폴링(최대 90초)
// init-session.js가 popup.html에서 먼저 로드되므로 코어를 여기 두고 window.CSMSession으로 노출한다.
// ONE360 config는 datablock 헬퍼가 있는 sidepanel.js에서 registerSystem으로 주입한다.
(function () {
  'use strict';

  const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

  // 하위호환: 기존 코드가 window._gck를 직접 참조하므로 shim으로 동기화 유지.
  window._gck = null;
  window._gckExpiry = 0;

  // 양쪽 시스템이 공유하는 SAP SSO IdP 도메인.
  // accounts.sap.com = SAP ID Service, *.accounts.ondemand.com = IAS,
  // *.authentication.*.hana.ondemand.com = XSUAA.
  const SHARED_IDP = '(accounts\\.sap\\.com|[^/]*\\.accounts\\.ondemand\\.com|[^/]*\\.authentication\\.[^/]*\\.hana\\.ondemand\\.com)';
  // 활성 탭이 IdP에 있으면 OAuth authorization-code 교환이 "진행 중"이라는 뜻.
  // 이때 tabs.update로 로그인 루트를 다시 때리면 일회용 code/state가 무효화돼
  // "code invalid / 400 oauth_error"로 SSO가 깨진다 → IdP 도메인에서는 절대 redirect 금지.
  const IDP_RE = new RegExp('://' + SHARED_IDP + '\\b', 'i');
  // #6: IdP 도메인이어도 "종료된 오류 상태"(oauth_error 등)는 진행 중 OAuth가 아니다.
  //   이런 페이지에서 skip-idp로 15초 헛폴링만 하면 영영 복구 못 함(재오픈/재시도해도 로그인 루트로
  //   안 감). 오류 종료 신호가 보이면 skip 하지 말고 로그인 루트 redirect를 허용해 복구한다.
  const IDP_ERROR_RE = /(oauth_error|\/error\b|error=|login_error|saml2\/error)/i;
  // 진행 중 OAuth의 신뢰 신호(authorization code 교환 단계). 이게 있으면 확실히 "진행 중".
  const IDP_INFLIGHT_RE = /(\/oauth\/authorize|\/saml2\/idp\/sso|\/authorize\b|\/login\b|code=|SAMLRequest=)/i;
  // 활성 탭이 IdP인데 OAuth가 "진행 중"인지(건드리면 안 됨) vs "종료/오류"(redirect로 복구)인지 판정.
  function idpState(url) {
    if (!url || !IDP_RE.test(url)) return 'not-idp';
    if (IDP_ERROR_RE.test(url)) return 'idp-error';     // 종료된 오류 → redirect 허용
    return 'idp-inflight';                               // 진행 중(authorize/sso/login 등) → redirect 금지
  }

  // redirect로 유도한 SSO가 끝날 때까지 "끈기있게" 기다린다 — 그래야 사용자 개입 없이
  // 완료 즉시 호출부(one360Fetch/itsmFetch)가 그 자리에서 자동 조회한다.
  // OAuth 리다이렉트 체인(one360→XSUAA→IAS→복귀)이 느린 날 20초를 넘길 수 있어, 20초면
  // 완료 직전에 폴링이 포기해 "실패"로 떨어진다(사용자가 겪은 'redirect 후 바로 오류'의 원인).
  // 사람 입력이 없더라도 네트워크/리다이렉트 지연을 넉넉히 흡수하도록 90초로 둔다.
  const SESSION_TIMEOUT_MS = 90000; // redirect를 실제로 건 뒤 SSO 완료 대기 상한
  // 활성 탭이 IdP(OAuth 진행 중)라 redirect를 생략한 경우의 짧은 대기.
  // 진행 중 OAuth가 곧 끝날 수 있으니 잠깐은 기다리되, redirect로 유도한 게 아니므로
  // 90초를 끌면 안 된다(헛폴링 플러드). 짧게 보고 포기 → 사용자가 실제 조회를 누르면 재확보.
  const IDP_WAIT_MS = 15000;        // skip-idp 폴링 상한
  const POLL_INTERVAL_MS = 500;     // 폴링 간격
  const TOKEN_TTL_MS = 15 * 60 * 1000;
  // #3: 프로브 fetch에 상한을 둔다. 상한이 없으면 응답이 안 오는 요청 하나가 _probePromise /
  //   _ssoPromise 를 영구 pending 으로 만들고, 그러면 _acquireChain 전체가 멈춰 다음 시스템도
  //   진행 못 한다. AbortController 로 각 네트워크 호출을 제한한다.
  const PROBE_FETCH_TIMEOUT_MS = 10000;
  // AbortController 지원 환경에서만 타임아웃을 건다. 미지원이면 그냥 fetch (하위호환).
  // #3: 헤더만이 아니라 body 소비까지 같은 타이머/signal 로 보호한다. fetch() 는 헤더 수신 후
  //   resolve 하므로, 여기서 타이머를 끄면 뒤이은 resp.text()/json() 이 서버가 body 를 멈출 때
  //   영구 pending 이 된다. readAs 를 주면 body 까지 읽은 뒤에야 타이머를 해제하고 {resp, body} 반환.
  async function fetchWithTimeout(url, opts, timeoutMs, readAs) {
    if (typeof AbortController === 'undefined') {
      const resp = await fetch(url, opts);
      if (!readAs) return resp;
      let body = null;
      try { body = readAs === 'json' ? await resp.json() : await resp.text(); } catch (_) {}
      return { resp, body };
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, timeoutMs || PROBE_FETCH_TIMEOUT_MS);
    try {
      const resp = await fetch(url, Object.assign({}, opts, { signal: ctrl.signal }));
      if (!readAs) return resp;          // body 안 읽는 호출(기존 호환): 헤더까지만 보호
      let body = null;
      try { body = readAs === 'json' ? await resp.json() : await resp.text(); } catch (_) {}
      return { resp, body };             // body 소비까지 타이머 살아있음
    } finally {
      clearTimeout(timer);
    }
  }
  // ONE360처럼 토큰 없이 쿠키만 쓰는 시스템의 "프로브 성공 TTL"(낙관 캐시).
  // 진짜 토큰이 아니라 "최근에 valid였다"는 낙관 추정이므로 ITSM(15분)보다 짧게.
  // 이 구간엔 프로브를 생략하고 바로 조회 → 조회 결과가 세션끊김이면 즉시 폐기(invalidate)+1회 재확보.
  const PROBE_OK_TTL_MS = 5 * 60 * 1000;

  // ── 세션 판정 순수 규칙 ────────────────────────────────────────────────
  // probe 결과를 'valid' | 'invalid' | 'login-redirect' 로 분류. (Node 단위테스트 대상)
  // redirect:'manual'이면 리다이렉트는 opaqueredirect(status 0)로 오므로 "세션 없음"으로 본다.
  function classifyProbe(o) {
    const status = o.status, type = o.type, finalUrl = o.finalUrl;
    const ssoDomainsRe = o.ssoDomainsRe, contentType = o.contentType;
    const bodyLooksLikeLogin = o.bodyLooksLikeLogin;
    // 1) redirect:'manual' → opaqueredirect / status 0 = 로그인 리다이렉트 = 세션없음
    if (type === 'opaqueredirect' || status === 0) return 'login-redirect';
    // 2) 3xx가 그대로 노출되는 환경 = 세션없음
    if (status >= 300 && status < 400) return 'login-redirect';
    // 3) 최종 URL이 로그인/IdP 도메인(단 /api/ 제외)이면 = 세션없음 (follow 됐을 때 안전망)
    if (finalUrl && ssoDomainsRe && ssoDomainsRe.test(finalUrl) && !/\/api\//.test(finalUrl)) return 'login-redirect';
    // 4) 2xx
    if (status >= 200 && status < 300) {
      if (contentType && /text\/html/i.test(contentType)) return 'invalid'; // 로그인 HTML
      if (bodyLooksLikeLogin) return 'invalid';
      return 'valid';
    }
    // 5) 400/401/403/405 등 = 세션없음 (GET not supported 400, 인증실패 포함)
    return 'invalid';
  }

  // 자기 1차 도메인 + 상대 시스템 도메인(들) + 공유 IdP 를 하나의 정규식으로.
  function makeSsoDomainsRe(domains) {
    return new RegExp('://(' + domains.join('|') + '|' + SHARED_IDP + ')\\b', 'i');
  }

  // ── 시스템 config 레지스트리 ───────────────────────────────────────────
  const SYSTEMS = Object.create(null);
  function registerSystem(cfg) {
    cfg.token = cfg.token || { value: null, expiry: 0 };
    cfg._ssoPromise = null;
    cfg._probePromise = null;
    SYSTEMS[cfg.key] = cfg;
  }

  // ── 진행상태 리포터 ────────────────────────────────────────────────────
  // 세션 확보는 Safari 상태(활성 탭/SSO)에 의존해 길게는 90초가 걸린다. 그 사이 확장 popup이
  // "빈 스켈레톤"으로 멈춘 듯 보이던 문제를 메우려고, 세션 단계를 sidepanel로 쏴 setProgress에 띄운다.
  // init-session.js와 sidepanel.js는 같은 popup WebView(window 공유)라 runtime.sendMessage 왕복 대신
  // 직접 콜백이 확실하다. report는 세션 로직에 영향 0이어야 하므로 미등록/예외에도 절대 throw 안 함.
  // phase: 'probing' | 'redirecting' | 'skip-idp' | 'waiting' | 'done' | 'failed'
  let _progressReporter = null;
  function setProgressReporter(fn) { _progressReporter = typeof fn === 'function' ? fn : null; }
  function phaseToMsgKey(phase) {
    switch (phase) {
      case 'probing':     return 'sessionChecking';
      case 'redirecting': return 'ssoIdp';
      case 'skip-idp':    return 'ssoIdp';
      case 'waiting':     return 'itsmReturn';
      case 'done':        return '';
      case 'failed':      return '';
      default:            return '';
    }
  }
  function report(key, phase) {
    if (!_progressReporter) return;
    try { _progressReporter(key, phaseToMsgKey(phase), phase); } catch (_) { /* 세션 로직 보호 */ }
  }

  // 전역 확보 체인 — 활성 탭은 Safari에 하나뿐이므로, 두 시스템이 동시에 탭을 뺏으면 핑퐁이 난다.
  // 확보(redirect+폴링)를 이 체인에 "직렬"로 붙여 한 번에 하나의 시스템만 활성 탭을 redirect한다.
  // ITSM 먼저 요청됐으면 ITSM 쿠키를 받은 뒤 ONE360로 넘어감. URL/소유권 판단 불필요.
  // 단 _acquireChain 은 "이 popup 인스턴스 안에서만" 직렬화한다. 이미 떠있는 패널 위에 패널을
  // 또 열면 각 popup 은 자기 _acquireChain 을 새로 가지므로, 둘이 같은 활성 탭을 동시에 redirect 할
  // 수 있다 → 아래 cross-instance lease 로 그걸 막는다(#1).
  let _acquireChain = Promise.resolve();

  // ── #1: cross-instance 리다이렉트 lease ────────────────────────────────
  // 왜: popup 재오픈 시 두 번째 인스턴스가 첫 인스턴스의 진행 중인 로그인 내비게이션을 덮어써
  //   둘 다 세션을 못 잡던 문제. Safari 확장의 모든 popup 은 browser.storage.local 을 공유하므로
  //   이걸 "활성 탭을 redirect 할 권리" 락으로 쓴다. 한 순간 하나의 인스턴스만 redirect 하도록 보장.
  // 설계: CAS(compare-and-set) 비슷하게 — 유효한(만료 안 된) 락이 있으면 획득 실패 → redirect 생략하고
  //   폴링으로 상대 인스턴스의 로그인 완료를 기다림. 컨텍스트가 죽어 해제 못 한 stale 락은 TTL 로 회수.
  const REDIRECT_LEASE_KEY = '_csmRedirectLease';
  // TTL 은 "확보 전체 소요 상한"보다 넉넉히 길어야 한다. 프로브가 느리면 보유 시간이 폴링 deadline
  // (SESSION_TIMEOUT_MS)을 넘길 수 있으므로(프로브 왕복 + 폴링), 그보다 크게 잡아 보유 중 만료로
  // 다른 인스턴스가 끼어들어 redirect 가 겹치는 일(Codex #5)을 막는다. 죽은 popup 의 stale 회수는
  // 폴링이 재획득을 주기적으로 시도하므로 과도하게 길어도 교착되지 않는다.
  const REDIRECT_LEASE_TTL_MS = SESSION_TIMEOUT_MS + 30000; // 폴링 상한 + 넉넉한 왕복 여유
  // 이 popup 인스턴스의 고유 id — 자기 락 식별/해제용. 매 획득 시 nonce 를 새로 발급해
  // "누가 마지막에 썼나"를 토큰으로 판별한다(진짜 CAS 가 없는 storage 환경의 차선).
  const _instanceId = 'inst-' + Math.random().toString(36).slice(2) + '-' + Date.now();
  let _leaseNonce = 0;
  function _storageGet(key) {
    return new Promise((resolve) => {
      try {
        const p = browserAPI.storage.local.get(key, (o) => resolve(o || {}));
        if (p && typeof p.then === 'function') p.then((o) => resolve(o || {}), () => resolve({}));
      } catch (_) { resolve({}); }
    });
  }
  function _storageSet(obj) {
    return new Promise((resolve) => {
      try {
        const p = browserAPI.storage.local.set(obj, () => resolve());
        if (p && typeof p.then === 'function') p.then(() => resolve(), () => resolve());
      } catch (_) { resolve(); }
    });
  }
  function _storageRemove(key) {
    return new Promise((resolve) => {
      try {
        const p = browserAPI.storage.local.remove(key, () => resolve());
        if (p && typeof p.then === 'function') p.then(() => resolve(), () => resolve());
      } catch (_) { resolve(); }
    });
  }
  const _sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 락 획득 시도. 성공하면 true(= 내가 redirect 해도 됨), 실패하면 false(= 다른 인스턴스가 진행 중).
  // 진짜 CAS 가 없으므로 (get→유효락이면 양보 / set(고유 nonce)→jitter 지연→재확인) 으로 수렴시킨다.
  // 두 인스턴스가 거의 동시에 write 하면 나중에 쓴 쪽의 nonce 가 남아 그 쪽만 true, 다른 쪽은 false.
  async function acquireRedirectLease() {
    const now = Date.now();
    const cur = (await _storageGet(REDIRECT_LEASE_KEY))[REDIRECT_LEASE_KEY];
    if (cur && cur.owner && cur.ts && (now - cur.ts) < REDIRECT_LEASE_TTL_MS && cur.owner !== _instanceId) {
      return false; // 다른 인스턴스가 유효 락 보유(만료 전) → 양보
    }
    const nonce = _instanceId + ':' + (++_leaseNonce) + ':' + Date.now() + ':' + Math.random().toString(36).slice(2);
    await _storageSet({ [REDIRECT_LEASE_KEY]: { owner: _instanceId, nonce, ts: Date.now() } });
    // 경합 창 축소: 짧은 랜덤 지연 후 재확인. 동시 write 가 있었다면 나중 write 가 이 값을 덮으므로
    // nonce 가 내 것이 아니게 된다 → 그 경우 양보. (완전한 상호배제는 아니나 실사용 경합을 크게 줄임.)
    await _sleep(10 + Math.floor(Math.random() * 40));
    const after = (await _storageGet(REDIRECT_LEASE_KEY))[REDIRECT_LEASE_KEY];
    return !!(after && after.nonce === nonce);
  }
  async function releaseRedirectLease() {
    const cur = (await _storageGet(REDIRECT_LEASE_KEY))[REDIRECT_LEASE_KEY];
    if (cur && cur.owner === _instanceId) await _storageRemove(REDIRECT_LEASE_KEY);
  }
  // 컨텍스트 소멸(popup 닫힘) 시 자기 락을 흘리지 않도록 해제. storage 는 공유라 남으면 TTL 까지
  // 다른 인스턴스가 양보하게 되므로, 가능한 즉시 푼다. (best-effort — pagehide 가 비동기 완료를 보장
  // 못 할 수 있어 TTL 회수를 안전망으로 둔다.)
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => { releaseRedirectLease(); });
    window.addEventListener('unload', () => { releaseRedirectLease(); });
  }

  // ── ITSM 전용 프로브: login.do(manual)에서 g_ck 추출 → sys_user(manual) 프로브 ──
  async function itsmProbe(cfg) {
    let resp, html = '';
    try {
      // #3: login.do 는 body(html)에서 g_ck 를 뽑으므로 body 소비까지 타임아웃으로 보호.
      const got = await fetchWithTimeout('https://itsm.services.sap/login.do', { credentials: 'include', redirect: 'manual' }, PROBE_FETCH_TIMEOUT_MS, 'text');
      resp = got.resp; html = got.body || '';
    } catch (e) {
      return { state: 'invalid' };
    }
    // login.do 자체가 302(opaqueredirect)면 로그인 안 됨
    if (resp.type === 'opaqueredirect' || resp.status === 0 || (resp.status >= 300 && resp.status < 400)) {
      cfg.token.value = null; cfg.token.expiry = 0; window._gck = null; window._gckExpiry = 0;
      return { state: 'login-redirect' };
    }
    const m = html && html.match(/g_ck\s*=\s*['"]([^'"]+)['"]/);
    if (!m) {
      cfg.token.value = null; cfg.token.expiry = 0; window._gck = null; window._gckExpiry = 0;
      return { state: 'invalid' };
    }
    const gck = m[1];
    // g_ck는 미로그인 login.do에도 익명으로 들어있으므로, 보호 API 프로브로 진짜 세션인지 검증.
    let probe;
    try {
      probe = await fetchWithTimeout('https://itsm.services.sap/api/now/table/sys_user?sysparm_limit=1&sysparm_fields=sys_id', {
        credentials: 'include', redirect: 'manual',
        headers: { Accept: 'application/json', 'X-UserToken': gck },
      }, PROBE_FETCH_TIMEOUT_MS);
    } catch (e) {
      cfg.token.value = null; cfg.token.expiry = 0; window._gck = null; window._gckExpiry = 0;
      return { state: 'invalid' };
    }
    // #7: sys_user 프로브가 403이면 두 가지가 섞인다 — (a) 세션 끊김(인증 실패), (b) 세션은
    //   유효하나 그 사용자가 sys_user 테이블에 ACL 없음. 403만으로는 구분 불가하다(ServiceNow는
    //   미인증도 "403 User Not Authenticated"를 준다). 더구나 login.do는 **미로그인 상태에도 익명
    //   g_ck**를 담으므로(223행 주석), g_ck 존재만으로 인증을 단정하면 안 된다(=이전 수정의 오류).
    //   → 별도의 "인증 증거"로 current_user(모든 인증 사용자에게 허용되는 경량 API)를 확인해
    //     ACL 거부(인증됨)와 인증 실패를 가른다.
    if (probe.status === 403) {
      let authed = false;
      try {
        const got = await fetchWithTimeout('https://itsm.services.sap/api/now/ui/user/current_user', {
          credentials: 'include', redirect: 'manual',
          headers: { Accept: 'application/json', 'X-UserToken': gck },
        }, PROBE_FETCH_TIMEOUT_MS, 'json');
        const who = got.resp;
        if (who.status >= 200 && who.status < 300) {
          const ct = who.headers && who.headers.get ? who.headers.get('content-type') : null;
          // 로그인 HTML이 아니라 JSON이고, 실제 사용자 식별자가 있으면 "인증됨" 확정.
          if (ct && /json/i.test(ct)) {
            const body = got.body;
            const uid = body && body.result && (body.result.user_sys_id || body.result.user_name || body.result.sys_id);
            authed = !!uid;
          }
        }
      } catch (_) { authed = false; }
      if (authed) {
        cfg.token.value = gck; cfg.token.expiry = Date.now() + TOKEN_TTL_MS;
        window._gck = gck; window._gckExpiry = cfg.token.expiry;
        console.log('[CSMSession] itsm sys_user 403(ACL)이나 current_user로 인증 확인 — g_ck 유지:', gck.slice(0, 8) + '...');
        return { state: 'valid' };
      }
      // 인증 증거 없음 → 진짜 미인증. 토큰 폐기하고 로그인 유도.
      cfg.token.value = null; cfg.token.expiry = 0; window._gck = null; window._gckExpiry = 0;
      console.log('[CSMSession] itsm 403 + current_user 실패 → 미인증으로 판정, 토큰 폐기');
      return { state: 'invalid' };
    }
    const state = classifyProbe({
      status: probe.status, type: probe.type, finalUrl: probe.url,
      ssoDomainsRe: cfg.ssoDomainsRe,
      contentType: probe.headers && probe.headers.get ? probe.headers.get('content-type') : null,
    });
    if (state === 'valid') {
      cfg.token.value = gck; cfg.token.expiry = Date.now() + TOKEN_TTL_MS;
      window._gck = gck; window._gckExpiry = cfg.token.expiry; // shim 동기화
      console.log('[CSMSession] itsm 세션 유효 - g_ck 확정:', gck.slice(0, 8) + '...');
    } else {
      cfg.token.value = null; cfg.token.expiry = 0; window._gck = null; window._gckExpiry = 0;
      console.log('[CSMSession] itsm 세션 미유효(프로브', probe.status, '/', probe.type, ')');
    }
    return { state };
  }

  // ── 확보: 활성 탭을 loginUrl로 redirect ────────────────────────────────
  // 세션 invalid라 여기 왔으므로 원칙은 "활성 탭을 로그인 루트로 보내 쿠키를 새로 받는다".
  // 단 하나의 예외: 활성 탭이 IdP(OAuth code 교환 진행 중)이면 redirect가 그 흐름을 깨므로 생략.
  //   - 자기/상대 시스템 도메인(itsm/one360)은 400 에러·stale 페이지일 수 있어 그냥 redirect (안 하면 갇힘).
  //   - IdP 도메인만 "진행 중"의 신뢰 가능한 신호 → 생략하고 폴링으로 완료를 기다린다.
  // 동시성(ITSM↔ONE360 핑퐁)은 상위 _acquireChain 직렬화가 보장한다.
  // 반환: 'redirected'(실제 redirect함) | 'skip-idp'(OAuth 진행중이라 생략) | 'no-redirect'(탭없음/실패).
  // 이 구분이 중요한 이유: redirect를 실제로 걸지 않았으면 폴링해도 새 쿠키가 들어올 길이 없어
  // 90초 폴링은 sys_user(401)만 난사하는 헛짓이 된다. 호출부(ensureSession)가 이에 맞춰 폴링을 조절.
  async function acquireRedirect(cfg) {
    let tab;
    try {
      const tabs = await browserAPI.tabs.query({ active: true, currentWindow: true });
      tab = tabs && tabs[0];
    } catch (e) {
      console.log('[CSMSession] tabs.query 실패 - redirect 생략:', e && e.message);
      return 'no-redirect';
    }
    if (!tab) { console.log('[CSMSession] 활성 탭 없음 - redirect 생략'); return 'no-redirect'; }
    // #6: IdP 진행 중(authorize/sso)이면 건드리지 않는다(code invalid 400 방지).
    //   단 oauth_error 등 "종료된 오류 상태"는 진행 중이 아니므로 redirect 로 복구한다.
    if (idpState(tab.url || '') === 'idp-inflight') {
      console.log('[CSMSession] ' + cfg.key + ': 활성 탭이 IdP(OAuth 진행 중) - redirect 생략, 짧게 대기', (tab.url || '').slice(0, 70));
      report(cfg.key, 'skip-idp');
      return 'skip-idp';
    }
    try {
      report(cfg.key, 'redirecting');
      await browserAPI.tabs.update(tab.id, { url: cfg.loginUrl });
      console.log('[CSMSession] ' + cfg.key + ': Safari를 ' + cfg.loginUrl + ' 으로 리다이렉트(SSO 유도)');
    } catch (e) {
      console.error('[CSMSession] ' + cfg.key + ' redirect 실패:', e && e.message);
      return 'no-redirect';
    }
    return 'redirected';
  }

  // ── 대기: 경량 프로브 폴링 ─────────────────────────────────────────────
  function pollUntilValid(cfg, deadline) {
    return new Promise((resolve) => {
      const tick = async () => {
        let res;
        try { res = await cfg.probe(cfg); } catch (_) { res = { state: 'invalid' }; }
        if (res.state === 'valid') return resolve(true);
        if (Date.now() >= deadline) return resolve(false);
        setTimeout(tick, POLL_INTERVAL_MS);
      };
      setTimeout(tick, POLL_INTERVAL_MS);
    });
  }

  // ── 유일 진입점 ────────────────────────────────────────────────────────
  function getToken(key) {
    const cfg = SYSTEMS[key];
    // needsToken 게이트 유지: ONE360의 낙관 캐시 센티넬('probe-ok')이 헤더로 유출되면 안 됨.
    if (!cfg || !cfg.needsToken) return null;
    return (cfg.token.value && Date.now() < cfg.token.expiry) ? cfg.token.value : null;
  }

  // 세션 캐시 즉시 폐기. 조회가 세션끊김(401 등)을 만났을 때 재확보 직전에 호출.
  // ITSM이면 g_ck shim도 동기화해 다음 itsmFetch가 캐시를 재사용하지 않게 한다.
  function invalidate(key) {
    const cfg = SYSTEMS[key];
    if (!cfg) return;
    cfg.token.value = null; cfg.token.expiry = 0;
    if (key === 'itsm') { window._gck = null; window._gckExpiry = 0; }
  }

  async function ensureSession(key) {
    const cfg = SYSTEMS[key];
    if (!cfg) { console.warn('[CSMSession] 미등록 시스템:', key); return false; }
    // 1) 세션 캐시 유효 → 즉시. ITSM은 진짜 g_ck 토큰, ONE360는 프로브 성공 낙관 캐시('probe-ok').
    //    둘 다 cfg.token{value,expiry}로 대칭 처리(needsToken 게이트는 getToken만 적용).
    if (cfg.token.value && Date.now() < cfg.token.expiry) return true;
    // 1.5) 이미 확보(redirect+폴링)가 진행 중이면 중복 프로브 없이 그 결과를 기다린다.
    //      확장 로드 시 itsmFetch가 동시 10여 개 들어오면 각자 probe(401)를 찍어 콘솔이
    //      401로 도배되던 문제의 핵심 — 진행 중이면 다시 확인하지 말고 수렴시킨다.
    if (cfg._ssoPromise) return cfg._ssoPromise;
    // 2) 경량 프로브로 현 상태 판정. 동시 진입은 _probePromise로 묶어 probe도 1회만.
    report(key, 'probing');
    let res;
    try {
      if (!cfg._probePromise) {
        cfg._probePromise = Promise.resolve()
          .then(() => cfg.probe(cfg))
          .finally(() => { cfg._probePromise = null; });
      }
      res = await cfg._probePromise;
    } catch (_) { res = { state: 'invalid' }; }
    if (res.state === 'valid') { report(key, 'done'); return true; }
    // 2.5) 프로브를 기다리는 사이 다른 호출이 확보를 시작했을 수 있다 → 그걸 공유.
    if (cfg._ssoPromise) return cfg._ssoPromise;
    // 3) 세션없음 → 전역 체인에 직렬로 붙여 확보(redirect+폴링). 시스템당 Promise 1개 공유.
    //    같은 시스템 동시 호출은 cfg._ssoPromise로 수렴, 다른 시스템은 _acquireChain으로 순차 실행.
    if (!cfg._ssoPromise) {
      const run = _acquireChain.then(async () => {
        // #8: 큐에서 대기하는 동안(앞선 시스템 확보, 또는 다른 popup 의 로그인) 세션이 이미 valid 로
        //   바뀌었을 수 있다. 큐를 빠져나와 redirect 를 걸기 "직전에" 캐시+경량 프로브로 재확인한다.
        //   유효하면 불필요한 redirect(과거 실패 근거로 또 로그인 루트로 보내는 것)를 생략.
        if (cfg.token.value && Date.now() < cfg.token.expiry) return true;
        try {
          const recheck = await cfg.probe(cfg);
          if (recheck && recheck.state === 'valid') return true;
        } catch (_) { /* 재확인 실패는 무시하고 평소 확보로 진행 */ }

        // #1: cross-instance lease — 다른 popup 인스턴스가 이미 활성 탭을 로그인으로 보내는 중이면
        //   내가 또 redirect 해서 그 흐름을 덮지 않는다. 락을 못 얻으면 redirect 없이 폴링하되,
        //   폴링 중 주기적으로 lease 재획득을 시도한다 → 상대가 해제/만료(죽은 popup 포함)하면 내가
        //   이어받아 redirect 해 "현재 요청"을 자동 복구한다(Codex #1: 양보 후 영구 실패 방지).
        let holdsLease = false;
        try { holdsLease = await acquireRedirectLease(); } catch (_) { holdsLease = true; /* lease 실패 시 보수적으로 진행 */ }
        if (!holdsLease) {
          report(key, 'waiting');
          const deadline = Date.now() + SESSION_TIMEOUT_MS;
          while (Date.now() < deadline) {
            // 상대 인스턴스의 로그인이 완료되면 공유 쿠키로 내 프로브도 valid 가 된다.
            let st;
            try { st = await cfg.probe(cfg); } catch (_) { st = { state: 'invalid' }; }
            if (st && st.state === 'valid') return true;
            // 상대가 lease 를 놓았으면(해제/만료) 내가 이어받아 redirect.
            let got = false;
            try { got = await acquireRedirectLease(); } catch (_) { got = false; }
            if (got) {
              try {
                const r2 = await acquireRedirect(cfg);
                if (r2 === 'redirected') return await pollUntilValid(cfg, Date.now() + SESSION_TIMEOUT_MS);
                if (r2 === 'skip-idp')  return await pollUntilValid(cfg, Date.now() + IDP_WAIT_MS);
                return false;
              } finally { try { await releaseRedirectLease(); } catch (_) {} }
            }
            await _sleep(POLL_INTERVAL_MS);
          }
          return false;
        }
        try {
          const r = await acquireRedirect(cfg);
          // redirect를 실제로 건 경우에만 SSO 완료를 길게(90초) 기다린다.
          if (r === 'redirected') { report(key, 'waiting'); return await pollUntilValid(cfg, Date.now() + SESSION_TIMEOUT_MS); }
          // IdP OAuth 진행 중이라 생략한 경우: 곧 끝날 수 있으니 짧게만(15초) 보고 포기.
          if (r === 'skip-idp')  { report(key, 'waiting'); return await pollUntilValid(cfg, Date.now() + IDP_WAIT_MS); }
          // 탭없음/실패: redirect를 못 걸었으니 폴링해도 새 쿠키가 안 들어온다 → 즉시 실패.
          return false;
        } finally {
          // 확보 끝나면(성공/실패 무관) 락 해제 → 다음 시스템/인스턴스가 활성 탭을 쓸 수 있게.
          try { await releaseRedirectLease(); } catch (_) {}
        }
      }).then((ok) => { report(key, ok ? 'done' : 'failed'); return ok; },
              (e) => { report(key, 'failed'); throw e; });
      // 한 시스템 확보 실패가 다음 시스템을 막지 않도록 체인은 항상 이어감.
      _acquireChain = run.then(() => {}, () => {});
      cfg._ssoPromise = run.finally(() => { cfg._ssoPromise = null; });
    }
    return cfg._ssoPromise;
  }

  // ── ITSM config 등록 (ONE360은 sidepanel.js에서 등록) ──────────────────
  registerSystem({
    key: 'itsm',
    // 로그인 유도는 루트로 보낸다. ServiceNow 딥링크(/now/cwf/agent/home/list)로 GET 하면
    // 세션 없을 때 "HTTP Status 400 – HTTP method GET is not supported by this URL"을 뱉는다.
    // 루트(itsm.services.sap/)가 SSO 로그인 플로우를 정상 트리거(sap-fetch entryUrl과 동일).
    loginUrl: 'https://itsm.services.sap/',
    // 자기(itsm) + 상대(one360) + 공유 IdP → 활성 탭이 one360/IdP면 ITSM이 뺏지 않음.
    ssoDomainsRe: makeSsoDomainsRe(['itsm\\.services\\.sap', 'one360\\.for\\.sap']),
    needsToken: true,
    probe: itsmProbe,
  });

  // ── 공개 API ───────────────────────────────────────────────────────────
  window.CSMSession = {
    registerSystem, ensureSession, getToken, invalidate,
    SHARED_IDP, makeSsoDomainsRe,
    PROBE_OK_TTL_MS,                 // 토큰 없는 시스템(ONE360) 프로브 성공 낙관 캐시 TTL
    setProgressReporter,             // 세션 확보 단계를 sidepanel setProgress로 전달
    _classifyProbe: classifyProbe,   // 테스트/디버깅용
    _phaseToMsgKey: phaseToMsgKey,
    _idpState: idpState,             // #6 테스트용: IdP 진행중/오류/비IdP 판정
    _acquireRedirectLease: acquireRedirectLease, // #1 테스트용
    _releaseRedirectLease: releaseRedirectLease, // #1 테스트용
    _instanceId,                     // #1 테스트용: 인스턴스 식별
    _fetchWithTimeout: fetchWithTimeout,         // #3 테스트용
    _itsmProbe: itsmProbe,           // #7 테스트용
    _SYSTEMS: SYSTEMS,
  };

  // ── 하위호환 shim: 기존 window.retriggerSso(callback) 시그니처 유지 ──────
  // sidepanel.js의 showError 등 레거시 경로가 아직 이걸 부를 수 있으므로 ensureSession('itsm')에 위임.
  window.retriggerSso = function (callback) {
    ensureSession('itsm').then((ok) => { if (callback) callback(ok); });
  };

  // 로드 시 선제 ITSM 프로브는 하지 않는다. ONE360만 쓰려고 확장을 열었는데도
  // ITSM 세션을 잡으려다(그리고 활성 탭이 ONE360라 redirect 못 걸고) 500ms 폴링이
  // 90초간 sys_user(401)를 난사하던 원인. ITSM 세션은 첫 ITSM 조회 때 itsmFetch가
  // ensureSession('itsm')으로 lazy 확보하므로 여기서 미리 할 필요가 없다.

})();
