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
  // 🔧 2026-12-08(Codex MEDIUM-2): 명시적 "종료 오류" 파라미터. interactive 신호(prompt=…)와 한 URL 에
  //   함께 올 수 있어(authorize?prompt=select_account&error=access_denied), interactive 판정보다 먼저 본다.
  //   이게 있으면 사람이 고르는 중이 아니라 "끝난 오류" → redirect 로 복구해야 한다.
  //   파라미터형(?error=, ?error_description=) + 경로형(/error, …/selectaccount/error, saml2/error) 모두 포함.
  //   경로형을 빼먹으면 /ui/selectaccount/error 가 interactive 로 잡혀 90초 헛대기(Codex 재검증).
  const IDP_TERMINAL_ERROR_RE = /([?&](error|error_description|error_code)=|oauth_error|login_error|\/error\b|\/errors?\/|saml2\/error)/i;
  // 진행 중 OAuth의 신뢰 신호(authorization code 교환 단계). 이게 있으면 확실히 "진행 중".
  // 🔧 2026-12-08(본인 폰 실측): 이 신호가 "있을 때만" 진행 중으로 본다. 과거엔 IdP 도메인이면 무조건 진행 중
  //   (idpState 기본값)이라, 다른 SAP 앱의 XSUAA 도메인 정적 페이지(sapit-forme-prod.authentication…/apple-touch-icon…)
  //   가 탭에 남아 있으면 90초 동안 ITSM 으로 이동하지 않았다. 신호 없는 IdP 페이지는 'idp-other' → 바로 이동.
  const IDP_INFLIGHT_RE = /(\/oauth\/(authorize|token)\b|\/saml2?\/|\/sso\b|\/authorize\b|\/login\b|\/callback\b|\/mfa\b|\/otp\b|\/tfa\b|[?&]code=|SAMLRequest=|SAMLResponse=|RelayState=)/i;
  // 진행 신호가 있어도 같은 주소에 이 시간 넘게 머물면 멈춘 것으로 본다(실제 교환은 1~3초 안에 주소가 바뀜).
  //   계정 선택(idp-interactive)은 사람 대기라 적용하지 않는다. 사용자 요청으로 15초→5초.
  const INFLIGHT_STALE_MS = 5000;
  // 🔧 2026-12-08: "사람이 조작 중"인 IdP 화면(계정 선택·동의·아이디 입력). 계정이 여럿이면 SAP ID
  //   Service/IAS 가 계정 선택을 띄우는데, 과거엔 이를 idp-inflight 로 묶어 15초만 기다리다 포기했다
  //   (사람이 고르는 시간보다 짧음). 이 상태는 자동 바운스가 아니라 사람 입력 대기이므로 길게 기다려야.
  const IDP_INTERACTIVE_RE = /(selectaccount|select_account|\/consent\b|\/ids\/login\/identifier|\/identifier\b|prompt=(select_account|login|consent))/i;
  // 활성 탭이 IdP인데: 종료된 오류 / 사람 조작 대기(계정선택·동의) / 자동 OAuth 진행 중 인지 판정.
  //   idp-error  → redirect 로 복구 허용
  //   idp-interactive → 사람이 고르는 중, 탭 건드리지 말고 길게 대기
  //   idp-inflight → 자동 code 교환 중, 탭 건드리지 말고 짧게(곧 끝남) 대기
  // 🔧 2026-12-08(Codex 3차 MEDIUM-4): 정규식으로 URL 전체를 훑으면 /ui/error-handling 이나
  //   redirect_uri 값 안의 "/error…" 까지 오류로 잡혀 계정 선택 보호가 풀린다. URL 을 분해해
  //   ① 경로 조각이 정확히 error/errors/oauth_error/login_error 이거나 saml2/error 이거나
  //   ② 최상위 쿼리 파라미터에 error/error_code/error_description 이 있을 때만 "종료 오류".
  //   URL 파서가 없는 환경이면 기존 정규식으로 폴백.
  const TERMINAL_ERROR_SEGMENTS = new Set(['error', 'errors', 'oauth_error', 'login_error']);
  const TERMINAL_ERROR_PARAMS = ['error', 'error_code', 'error_description'];
  function isTerminalIdpError(url) {
    let u = null;
    try { if (typeof URL === 'function') u = new URL(url); } catch (_) { u = null; }
    if (!u) return IDP_TERMINAL_ERROR_RE.test(url);
    const segs = u.pathname.split('/').filter(Boolean).map((x) => x.toLowerCase());
    if (segs.some((x) => TERMINAL_ERROR_SEGMENTS.has(x))) return true;
    for (let i = 0; i + 1 < segs.length; i++) if (segs[i] === 'saml2' && segs[i + 1] === 'error') return true;
    return TERMINAL_ERROR_PARAMS.some((k) => u.searchParams.has(k));
  }
  function idpState(url) {
    if (!url || !IDP_RE.test(url)) return 'not-idp';
    if (isTerminalIdpError(url)) return 'idp-error';             // 종료된 오류(interactive 신호와 공존 가능) → 먼저 판정, redirect 복구
    if (IDP_INTERACTIVE_RE.test(url)) return 'idp-interactive'; // 계정선택/동의/아이디입력 — 사람 대기
    if (IDP_INFLIGHT_RE.test(url)) return 'idp-inflight';         // 진행 신호 있음(authorize/sso/login 등) → redirect 금지
    return 'idp-other';                                           // IdP 도메인이지만 진행 신호 없음(정적/잔존 페이지) → redirect 허용
  }
  // IdP 에 머무는 상태(진행 중 or 사람 조작) — 둘 다 "활성 탭을 다시 건드리면 안 됨".
  function isIdpBusy(url) { const st = idpState(url); return st === 'idp-inflight' || st === 'idp-interactive'; }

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
  // phase: 'probing' | 'redirecting' | 'skip-idp' | 'account-select' | 'waiting' | 'done' | 'failed'
  let _progressReporter = null;
  function setProgressReporter(fn) { _progressReporter = typeof fn === 'function' ? fn : null; }
  function phaseToMsgKey(phase) {
    switch (phase) {
      case 'probing':     return 'sessionChecking';
      case 'redirecting': return 'ssoIdp';
      case 'skip-idp':    return 'ssoIdp';
      case 'account-select': return 'ssoAccountSelect'; // 🔧 2026-12-08: 다계정 선택 안내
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
  // 🔧 2026-12-08(Lena 폰 실측): 고정 120초 TTL → 하트비트 방식으로 교체.
  //   iOS 에서 Safari 를 닫으면 popup 이 죽지만 pagehide/unload 해제가 실행되지 않아 lease 가 120초 남았다.
  //   그동안 새 popup 은 lease 를 못 얻어 redirect 없이 프로브만 반복("Safari 가 이동조차 안 함").
  //   이제 보유자가 LEASE_HEARTBEAT_MS(2초)마다 ts 를 갱신하고, 갱신이 LEASE_STALE_MS(8초) 끊기면
  //   보유자가 죽은 것으로 보고 다른 인스턴스가 즉시 인계한다. 살아 있는 보유자는 계정 선택 90초를
  //   기다리는 동안에도 계속 갱신하므로 lease 를 뺏기지 않는다(Codex: 대기 중 lease 만료 문제도 해소).
  const LEASE_STALE_MS = 8000;
  const LEASE_HEARTBEAT_MS = 2000;
  const REDIRECT_LEASE_TTL_MS = LEASE_STALE_MS; // 하위호환 이름(판정 기준 = 마지막 갱신 후 경과)
  let _leaseHeartbeat = null;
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
  // 🔧 2026-12-08(Codex 3차 HIGH-1/HIGH-3): lease 작업(획득·갱신·해제·소유확인)을 이 인스턴스 안에서
  //   한 줄로 직렬화한다(_leaseOps). 그리고 "지금 내가 쥔 lease 의 nonce"(_myLeaseNonce)를 로컬에 둔다.
  //   - 해제하면 _myLeaseNonce=null → 그 뒤 늦게 도착한 갱신은 아무 것도 쓰지 않는다(해제된 lease 부활 금지).
  //   - 갱신/소유확인은 storage 의 nonce 가 내 nonce 와 같을 때만 성공 → 다른 인스턴스가 인계했으면
  //     즉시 권한 상실(늦은 갱신이 상대 lease 를 덮지 않음, 상실 후 리다이렉트 금지).
  //   인스턴스 간 완전한 상호배제는 storage 에 CAS 가 없어 불가 — 살아 있는 보유자가 2초마다 갱신하는 한
  //   인계(8초 stale) 자체가 일어나지 않으므로 실사용 경합은 보유자가 장시간 멈춘 경우로 한정된다.
  let _myLeaseNonce = null;
  let _leaseOps = Promise.resolve();
  function _withLeaseLock(fn) {
    const run = _leaseOps.then(fn, fn);
    _leaseOps = run.then(() => {}, () => {});
    return run;
  }
  // stale 판정: 마지막 갱신 후 LEASE_STALE_MS 경과, 또는 시각이 미래(시계 역행 — 영원히 양보하지 않게).
  function _leaseIsLive(cur, now) {
    if (!cur || !cur.owner || !cur.ts) return false;
    const age = now - cur.ts;
    if (age < -1000) return false; // 미래 시각 → stale
    return age < LEASE_STALE_MS;
  }
  // 락 획득 시도. 성공하면 true(= 내가 redirect 해도 됨), 실패하면 false(= 다른 인스턴스가 진행 중).
  // 진짜 CAS 가 없으므로 (get→살아있는 남의 락이면 양보 / set(고유 nonce)→jitter 지연→재확인) 으로 수렴.
  function acquireRedirectLease() {
    return _withLeaseLock(async () => {
      const cur = (await _storageGet(REDIRECT_LEASE_KEY))[REDIRECT_LEASE_KEY];
      if (_leaseIsLive(cur, Date.now()) && cur.owner !== _instanceId) return false;
      const nonce = _instanceId + ':' + (++_leaseNonce) + ':' + Date.now() + ':' + Math.random().toString(36).slice(2);
      await _storageSet({ [REDIRECT_LEASE_KEY]: { owner: _instanceId, nonce, ts: Date.now() } });
      await _sleep(10 + Math.floor(Math.random() * 40));
      const after = (await _storageGet(REDIRECT_LEASE_KEY))[REDIRECT_LEASE_KEY];
      const won = !!(after && after.nonce === nonce);
      if (won) { _myLeaseNonce = nonce; startLeaseHeartbeat(); }
      return won;
    });
  }
  // 하트비트 갱신: 내 nonce 가 아직 storage 에 있을 때만 ts 갱신. 아니면 권한 상실 처리.
  function renewRedirectLease() {
    return _withLeaseLock(async () => {
      if (!_myLeaseNonce) { stopLeaseHeartbeat(); return false; }
      const cur = (await _storageGet(REDIRECT_LEASE_KEY))[REDIRECT_LEASE_KEY];
      if (cur && cur.nonce === _myLeaseNonce) {
        await _storageSet({ [REDIRECT_LEASE_KEY]: Object.assign({}, cur, { ts: Date.now() }) });
        return true;
      }
      _myLeaseNonce = null; // 인계당함/외부 해제 → 권한 상실
      stopLeaseHeartbeat();
      return false;
    });
  }
  // 리다이렉트 직전 소유 확인(HIGH-1). 잃었으면 false → 호출부는 프로브만.
  function stillHoldLease() {
    return _withLeaseLock(async () => {
      if (!_myLeaseNonce) return false;
      const cur = (await _storageGet(REDIRECT_LEASE_KEY))[REDIRECT_LEASE_KEY];
      if (cur && cur.nonce === _myLeaseNonce) return true;
      _myLeaseNonce = null;
      stopLeaseHeartbeat();
      return false;
    });
  }
  function startLeaseHeartbeat() {
    stopLeaseHeartbeat();
    _leaseHeartbeat = setInterval(() => { renewRedirectLease().catch(() => {}); }, LEASE_HEARTBEAT_MS);
  }
  function stopLeaseHeartbeat() {
    if (_leaseHeartbeat) { clearInterval(_leaseHeartbeat); _leaseHeartbeat = null; }
  }
  // 해제: 하트비트를 먼저 끄고, 직렬 큐에서(진행 중이던 갱신이 끝난 뒤) 내 nonce 일 때만 지운다.
  function releaseRedirectLease() {
    stopLeaseHeartbeat();
    return _withLeaseLock(async () => {
      stopLeaseHeartbeat();   // 큐 앞의 획득이 방금 하트비트를 켰을 수 있다(Codex 4차 LOW) → 여기서도 끈다
      const mine = _myLeaseNonce;
      _myLeaseNonce = null;
      if (!mine) return;
      const cur = (await _storageGet(REDIRECT_LEASE_KEY))[REDIRECT_LEASE_KEY];
      if (cur && cur.nonce === mine) await _storageRemove(REDIRECT_LEASE_KEY);
    });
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
  // opts.allowInflight: 활성 탭이 진행 주소에 INFLIGHT_STALE_MS 이상 멈춰 있어 호출부가 "멈춤"으로 판정 → inflight 라도 이동
  // opts.deadline: 이 시각이 지났으면 내비게이션하지 않음(Codex 4차: 느린 tabs.query 후 마감 넘긴 리다이렉트 금지)
  // opts.requireLease: tabs.update 직전에 lease 가 아직 내 것인지 확인. 잃었으면 'lease-lost'
  //   (Codex 4차 HIGH: 확인과 update 사이 tabs.query 동안 인계당해도 리다이렉트되던 문제).
  async function acquireRedirect(cfg, opts = {}) {
    console.log('[CSMSession][DIAG] acquireRedirect 진입 ' + cfg.key + ', loginUrl=' + cfg.loginUrl);
    let tab;
    try {
      const tabs = await browserAPI.tabs.query({ active: true, currentWindow: true });
      tab = tabs && tabs[0];
      console.log('[CSMSession][DIAG] tabs.query 결과 count=' + (tabs ? tabs.length : 'null') + ' url=' + (tab && tab.url ? tab.url.slice(0,60) : '(none)'));
    } catch (e) {
      console.log('[CSMSession] tabs.query 실패 - redirect 생략:', e && e.message);
      return 'no-redirect';
    }
    if (!tab) { console.log('[CSMSession] 활성 탭 없음 - redirect 생략'); return 'no-redirect'; }
    // #6: IdP 진행 중(authorize/sso)이면 건드리지 않는다(code invalid 400 방지).
    //   단 oauth_error 등 "종료된 오류 상태"는 진행 중이 아니므로 redirect 로 복구한다.
    // 🔧 2026-12-08: 계정 선택/동의(idp-interactive)도 건드리면 안 되지만 "사람 대기"라 더 길게 봐야 한다.
    //   반환으로 두 경우를 구분 → 호출부가 대기 전략(짧게 vs 탭 벗어날 때까지)을 달리한다.
    // 🔧 2026-12-08 경쟁 가드: 활성 탭이 이미 IdP 에 "머무는 중"(계정선택/자동진행)이면, 이건 보통
    //   먼저 확보를 시작한 다른 시스템(예: ITSM)의 OAuth 교환이 진행 중이라는 뜻이다. 여기서 두 번째
    //   시스템(ONE360)이 tabs.update 로 다른 로그인 루트를 때리면 첫 시스템의 일회용 code/state 가
    //   무효화돼 "OpenID configuration is incorrect"(실측 오류)가 난다. busy 면 redirect 하지 말고 대기.
    const _idp = idpState(tab.url || '');
    if (_idp === 'idp-interactive') {
      console.log('[CSMSession] ' + cfg.key + ': 활성 탭이 IdP 계정선택/동의 - 사람 대기, redirect 생략', (tab.url || '').slice(0, 70));
      report(cfg.key, 'account-select');
      return 'skip-idp-interactive';
    }
    if (_idp === 'idp-other') {
      console.log('[CSMSession] ' + cfg.key + ': 활성 탭이 IdP 도메인이지만 진행 신호 없음(잔존 페이지) - redirect 진행', (tab.url || '').slice(0, 70));
    }
    if (_idp === 'idp-inflight' && opts.allowInflight) {
      console.log('[CSMSession] ' + cfg.key + ': 활성 탭이 같은 진행 주소에 멈춰 있음 - redirect 진행', (tab.url || '').slice(0, 70));
    } else if (_idp === 'idp-inflight') {
      console.log('[CSMSession] ' + cfg.key + ': 활성 탭이 IdP(OAuth 진행 중) - redirect 생략, 짧게 대기', (tab.url || '').slice(0, 70));
      report(cfg.key, 'skip-idp');
      return 'skip-idp';
    }
    // ── 내비게이션 직전 최종 확인 ──
    if (opts.deadline && Date.now() >= opts.deadline) {
      console.log('[CSMSession] ' + cfg.key + ': 대기 마감 지남 - redirect 생략');
      return 'no-redirect';
    }
    if (opts.requireLease) {
      let mine = false;
      try { mine = await stillHoldLease(); } catch (_) { mine = false; }
      if (!mine) {
        console.log('[CSMSession] ' + cfg.key + ': lease 를 다른 인스턴스가 인계 - redirect 생략(프로브만)');
        return 'lease-lost';
      }
      if (opts.deadline && Date.now() >= opts.deadline) return 'no-redirect';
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
        console.log('[CSMSession][DIAG] ' + cfg.key + ' pollUntilValid tick: ' + (res && res.state) + ' left=' + Math.round((deadline - Date.now()) / 1000) + 's');
        if (res.state === 'valid') return resolve(true);
        if (Date.now() >= deadline) return resolve(false);
        setTimeout(tick, POLL_INTERVAL_MS);
      };
      setTimeout(tick, POLL_INTERVAL_MS);
    });
  }

  // 🔧 2026-12-08(재설계 + Codex 3차): IdP 대기를 단일 90초 루프로 한다. 매 tick(0.5초) 현재 탭 상태로 재평가.
  //   - 계정 선택/자동 진행(idp-interactive/inflight) 중엔 탭을 절대 건드리지 않는다.
  //   - 탭이 IdP 를 벗어났는데 세션이 아직 없으면, 그건 대개 "서비스로 돌아오는 OAuth 콜백 중"이다.
  //     여기서 바로 리다이렉트하면 일회용 code 를 깨뜨린다(Codex HIGH-2: 1초 간격 4회 재리다이렉트 재현).
  //     → 서비스 화면에 SETTLE_MS(3초) 연속 머물러도 세션이 안 잡힐 때만, 그리고 딱 한 번만 복구 리다이렉트.
  //       종료 오류(idp-error)는 콜백이 아니므로 settle 없이 바로 복구.
  //   - 복구 리다이렉트를 한 번 걸었으면 이후엔 프로브만(다시 건드리지 않음).
  //   - 리다이렉트 직전마다 lease 소유를 재확인(HIGH-1: 인계당한 뒤 리다이렉트 금지)하고 남은 시간도
  //     재확인(MEDIUM-5: deadline 직전 마지막 리다이렉트 금지).
  //   - tabs.query 실패(url=null, 모름)는 판단 보류.
  const SETTLE_MS = 3000;
  const MAX_RECOVERY_REDIRECTS = 1;
  async function waitForIdpSession(cfg, key, holdsLease) {
    const hardDeadline = Date.now() + SESSION_TIMEOUT_MS;
    let recoveryRedirects = 0;
    let settledSince = 0; // 탭이 IdP 밖(서비스)에 연속으로 머문 시작 시각
    let lastUrl = null, sameUrlSince = 0; // 같은 주소에 머문 시작 시각(진행 주소 정체 감지)
    while (Date.now() < hardDeadline) {
      await _sleep(POLL_INTERVAL_MS);
      let res; try { res = await cfg.probe(cfg); } catch (_) { res = { state: 'invalid' }; }
      if (res && res.state === 'valid') return true;

      let url = null; // null = tabs.query 실패(모름)
      try { const tabs = await browserAPI.tabs.query({ active: true, currentWindow: true }); url = (tabs && tabs[0] && tabs[0].url) || ''; }
      catch (_) { url = null; }
      if (url === null) console.log('[CSMSession][DIAG] ' + key + ' waitForIdp tick: tabs.query 실패(모름)');
      if (url === null) { settledSince = 0; continue; } // 모름 → 판단 보류 + 연속 settle 무효(Codex 4차)
      const st = idpState(url);
      const sameUrl = url === lastUrl;
      if (!sameUrl) { lastUrl = url; sameUrlSince = Date.now(); }
      const inflightStale = st === 'idp-inflight' && sameUrl && (Date.now() - sameUrlSince >= INFLIGHT_STALE_MS);
      console.log('[CSMSession][DIAG] ' + key + ' waitForIdp tick: st=' + st + ' holdsLease=' + holdsLease + ' redirects=' + recoveryRedirects + ' left=' + Math.round((hardDeadline - Date.now()) / 1000) + 's url=' + url.slice(0, 70));
      if (st === 'idp-interactive' || (st === 'idp-inflight' && !inflightStale)) {
        settledSince = 0;                         // 아직 IdP → 콜백 대기 시계 리셋
        if (st === 'idp-interactive') report(key, 'account-select');
        continue;
      }
      // 여기 = IdP 밖(서비스/탭없음) 또는 종료 오류. 세션은 아직 invalid.
      if (!holdsLease) continue;                         // 다른 인스턴스 주도 → 공유 쿠키로 곧 valid 될 수 있어 프로브만
      if (recoveryRedirects >= MAX_RECOVERY_REDIRECTS) continue; // 이미 한 번 걸었음 → 프로브만
      if (st !== 'idp-error' && !inflightStale) {   // 종료 오류·멈춘 진행 주소는 콜백이 아니므로 settle 없이 복구
        if (!settledSince) settledSince = Date.now();
        if (Date.now() - settledSince < SETTLE_MS) continue;   // 콜백이 끝날 시간을 준다
      }
      if (Date.now() >= hardDeadline) break;                   // 남은 시간 재확인(마지막 순간 리다이렉트 금지)
      // 마감·lease 최종 확인은 acquireRedirect 안, tabs.update 바로 앞에서 한다(그 사이 tabs.query 가 끼므로).
      const r = await acquireRedirect(cfg, { deadline: hardDeadline, requireLease: true, allowInflight: inflightStale });
      if (r === 'redirected') {
        recoveryRedirects++;                                   // 실제로 건 경우만 기회 차감(Codex 4차)
        report(key, 'waiting');
      } else if (r === 'lease-lost') {
        holdsLease = false;                                    // 인계당함 → 이후 프로브만
      }
      settledSince = 0;
    }
    return false;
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
    if (cfg._ssoPromise) { console.log('[CSMSession][DIAG] ' + key + ' 진행 중인 확보에 합류(새로 시도 안 함)'); return cfg._ssoPromise; }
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
    console.log('[CSMSession][DIAG] ' + key + ' 프로브 invalid → 확보 단계 진입 시도, _ssoPromise=' + (!!cfg._ssoPromise));
    // 2.5) 프로브를 기다리는 사이 다른 호출이 확보를 시작했을 수 있다 → 그걸 공유.
    if (cfg._ssoPromise) return cfg._ssoPromise;
    // 3) 세션없음 → 전역 체인에 직렬로 붙여 확보(redirect+폴링). 시스템당 Promise 1개 공유.
    //    같은 시스템 동시 호출은 cfg._ssoPromise로 수렴, 다른 시스템은 _acquireChain으로 순차 실행.
    if (!cfg._ssoPromise) {
      console.log('[CSMSession][DIAG] ' + key + ' _acquireChain 에 run 등록');
      const run = _acquireChain.then(async () => {
        console.log('[CSMSession][DIAG] ' + key + ' run 실행 시작(큐 진입)');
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
        console.log('[CSMSession][DIAG] ' + key + ' recheck 통과 → lease 획득 시도');
        let holdsLease = false;
        try { holdsLease = await acquireRedirectLease(); } catch (e) { holdsLease = true; console.log('[CSMSession][DIAG] lease 예외 → 보수적 진행:', e && e.message); }
        console.log('[CSMSession][DIAG] ' + key + ' holdsLease=' + holdsLease);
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
            try {
              const cur = (await _storageGet(REDIRECT_LEASE_KEY))[REDIRECT_LEASE_KEY];
              console.log('[CSMSession][DIAG] ' + key + ' lease대기 tick: got=' + got + ' 보유자=' + (cur ? (cur.owner === _instanceId ? '나' : cur.owner) : '없음') + ' 갱신경과=' + (cur ? Math.round((Date.now() - cur.ts) / 1000) + 's' : '-') + ' left=' + Math.round((deadline - Date.now()) / 1000) + 's');
            } catch (_) {}
            if (got) {
              try {
                const r2 = await acquireRedirect(cfg, { requireLease: true });
                if (r2 === 'redirected' || r2 === 'lease-lost') return await pollUntilValid(cfg, Date.now() + SESSION_TIMEOUT_MS);
                if (r2 === 'skip-idp-interactive' || r2 === 'skip-idp') return await waitForIdpSession(cfg, key, true);
                return false;
              } finally { try { await releaseRedirectLease(); } catch (_) {} }
            }
            await _sleep(POLL_INTERVAL_MS);
          }
          return false;
        }
        try {
          const r = await acquireRedirect(cfg, { requireLease: true });
          // redirect를 실제로 건 경우에만 SSO 완료를 길게(90초) 기다린다.
          if (r === 'redirected') { report(key, 'waiting'); return await pollUntilValid(cfg, Date.now() + SESSION_TIMEOUT_MS); }
          // 직전에 lease 를 인계당함 → 다른 인스턴스가 로그인을 주도. 탭은 건드리지 않고 공유 쿠키로 세션을 기다린다.
          if (r === 'lease-lost') { report(key, 'waiting'); return await pollUntilValid(cfg, Date.now() + SESSION_TIMEOUT_MS); }
          // 🔧 2026-12-08: IdP 생략(계정 선택=사람 대기 / 자동 진행 중) 모두 단일 루프 waitForIdpSession 으로 —
          //   매 tick 탭 상태로 재평가(90초 상한), 탭이 IdP 떠났는데 세션 미확보면 lease 보유 시 그 자리에서 재확보.
          if (r === 'skip-idp-interactive') { report(key, 'account-select'); return await waitForIdpSession(cfg, key, true); }
          if (r === 'skip-idp')  { report(key, 'waiting'); return await waitForIdpSession(cfg, key, true); }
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
    _isIdpBusy: isIdpBusy,           // 🔧 2026-12-08 테스트용: interactive/inflight(=busy) 판정
    _acquireRedirectLease: acquireRedirectLease, // #1 테스트용
    _releaseRedirectLease: releaseRedirectLease, // #1 테스트용
    _renewRedirectLease: renewRedirectLease,     // 🔧 2026-12-08 하트비트 테스트용
    _stillHoldLease: stillHoldLease,             // 🔧 2026-12-08 소유 확인 테스트용
    _heartbeatActive: () => !!_leaseHeartbeat,   // 🔧 2026-12-08 하트비트 잔존 테스트용
    _LEASE_STALE_MS: LEASE_STALE_MS,
    _LEASE_HEARTBEAT_MS: LEASE_HEARTBEAT_MS,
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
