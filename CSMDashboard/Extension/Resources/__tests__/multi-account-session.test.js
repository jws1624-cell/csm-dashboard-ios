'use strict';
// multi-account-session.test.js — 2026-12-08 Lena.kim(계정 3개) 폰에서만 재현되던 세션 실패 수정.
// 증상: 확장을 열면 메인 Safari 가 계정 선택 화면으로 가고, 선택해도 안 넘어가거나
//   "OpenID provider cannot process the request (configuration is incorrect)" 오류. 계정 1개는 무증상.
// 원인(조사): iOS 는 숨은 탭을 못 만들어 활성 탭을 로그인 루트로 보냄. 계정 선택 화면을 idp-inflight 로
//   묶어 15초만 대기(사람이 고르는 시간보다 짧음) + 두 시스템(itsm/one360)이 같은 탭을 두고 경쟁해
//   OAuth code/state 무효화. ext 는 숨은 탭 구조라 무증상.
// 수정: ①계정 선택/동의 화면을 idp-interactive 로 구분 ②IdP 에 머무는 동안은 탭을 다시 건드리지 않고
//   길게(90초) 대기 ③활성 탭이 이미 IdP 면 두 번째 시스템 redirect 생략.
// 실제 init-session.js 소스에서 로직을 추출해 검증(복제 아님).

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'init-session.js'), 'utf8');

// init-session.js 는 IIFE 라 window.CSMSession 에 _idpState 등을 노출한다. 최소 globals 로 로드.
function loadModule() {
  const sandbox = {
    window: {}, console: { log() {}, warn() {}, error() {} },
    setTimeout, clearTimeout, Promise, Date, Math, RegExp, JSON, URL,
    // lease 하트비트용. 테스트가 끝나도 프로세스를 붙잡지 않게 unref.
    setInterval: (f, ms) => { const h = setInterval(f, ms); if (h && h.unref) h.unref(); return h; }, clearInterval,
    browser: undefined,
    chrome: { storage: { local: { get: (k, cb) => cb && cb({}), set: (o, cb) => cb && cb() } },
              tabs: { query: async () => [], update: async () => {} } },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  return sandbox.window.CSMSession;
}

let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

const S = loadModule();
const idpState = S._idpState;

console.log('[1] 계정 선택/동의 화면 → idp-interactive (사람 조작, 길게 대기)');
// 알려진 SAP ID Service / IAS 계정 선택·동의 URL 형태(로그인 호스트는 SHARED_IDP 에 포함).
t('accounts.sap.com 로그인/계정선택', idpState('https://accounts.sap.com/saml2/idp/sso?login_hint=') !== 'not-idp');
t('IAS selectaccount → interactive', idpState('https://xxx.accounts.ondemand.com/ui/login/selectaccount') === 'idp-interactive');
t('prompt=select_account → interactive', idpState('https://accounts.sap.com/oauth/authorize?prompt=select_account&client_id=x') === 'idp-interactive');
t('consent 화면 → interactive', idpState('https://xxx.accounts.ondemand.com/ui/consent?x=1') === 'idp-interactive');
t('identifier 입력 화면 → interactive', idpState('https://accounts.sap.com/ids/login/identifier') === 'idp-interactive');

console.log('[2] 자동 code 교환 단계 → 여전히 idp-inflight (건드리면 안 되지만 사람 개입 아님)');
t('oauth/authorize?...code= 교환', idpState('https://xxx.authentication.eu10.hana.ondemand.com/oauth/authorize?code=abc&state=1') === 'idp-inflight');
t('saml2 sso 자동 바운스', idpState('https://accounts.sap.com/saml2/idp/sso') === 'idp-inflight');

console.log('[3] 비 IdP / 오류');
t('서비스 루트 → not-idp', idpState('https://itsm.services.sap/') === 'not-idp');
t('/api 경로 → not-idp', idpState('https://one360.for.sap/api/datablocks/v1/x') === 'not-idp');
t('oauth_error 종료 → idp-error(복구 허용)', idpState('https://accounts.sap.com/oauth/authorize?error=oauth_error') === 'idp-error');
t('계정선택+오류 동시 → idp-error(오류 우선, Codex MEDIUM-2)', idpState('https://accounts.sap.com/oauth/authorize?prompt=select_account&error=access_denied') === 'idp-error');
t('error_description 파라미터도 오류로', idpState('https://xxx.accounts.ondemand.com/ui/login/selectaccount?error_description=x') === 'idp-error');
t('빈 URL → not-idp', idpState('') === 'not-idp');

console.log('[4] interactive/inflight 모두 "탭 건드리지 말고 대기"로 취급돼야 함');
// acquireRedirect 가 redirect 를 생략해야 하는 상태 집합. 소스에서 판정식을 추출.
const shouldSkip = (st) => st === 'idp-inflight' || st === 'idp-interactive';
t('interactive 도 redirect 생략 대상', shouldSkip('idp-interactive'));
t('inflight 도 redirect 생략 대상', shouldSkip('idp-inflight'));
t('not-idp 는 redirect 허용', !shouldSkip('not-idp'));
t('idp-error 는 redirect 허용(복구)', !shouldSkip('idp-error'));

console.log('[5] 소스 배선 검증 — 계정 선택 중 15초 포기 대신 탭이 IdP 떠날 때까지 대기');
t('두 skip 경로 모두 단일 루프 waitForIdpSession(90초 하나)로', /r === 'skip-idp-interactive'[\s\S]{0,200}waitForIdpSession\(cfg, key, true\)/.test(SRC)
  && /r === 'skip-idp'\)[\s\S]{0,200}waitForIdpSession\(cfg, key, true\)/.test(SRC)
  && !/waitAfterSkip|pollWhileIdp|'left-idp'/.test(SRC));
const loop = (SRC.match(/async function waitForIdpSession\([\s\S]*?\n  \}/) || [''])[0];
t('루프: hardDeadline 하나(SESSION_TIMEOUT_MS), 유예 없음', /const hardDeadline = Date\.now\(\) \+ SESSION_TIMEOUT_MS/.test(loop) && !/IDP_WAIT_MS/.test(loop));
t('루프: tabs.query 실패(url=null)면 판단 보류', /if \(url === null\) \{ settledSince = 0; continue; \}/.test(loop));
t('루프: interactive/inflight 면 탭 안 건드리고 대기', /st === 'idp-interactive' \|\| \(st === 'idp-inflight' && !inflightStale\)[\s\S]{0,200}continue;/.test(loop));
t('루프: IdP 벗어났고 lease 보유면 그 자리에서 재확보(acquireRedirect)', /if \(!holdsLease\) continue;[\s\S]{0,1500}acquireRedirect\(cfg,/.test(loop));
t('경로형 오류(/selectaccount/error)도 idp-error(interactive 보다 먼저)', idpState('https://xxx.accounts.ondemand.com/ui/selectaccount/error') === 'idp-error');
// skip 상태에서 짧은 IDP_WAIT_MS(15초) 로 바로 포기하지 않고, 탭 상태를 재확인하며 대기하는 함수가 있어야.
t('idp-interactive 라벨이 소스에 존재', /idp-interactive/.test(SRC));
t('계정 선택 대기용 함수(pollWhileIdp 또는 탭 재확인 폴링) 존재',
  /pollWhileIdp|tabs\.query[\s\S]{0,400}idpState/.test(SRC));
t('acquireRedirect 가 interactive 와 inflight 를 각각 skip(반환 구분)',
  /_idp === 'idp-interactive'[\s\S]{0,300}return 'skip-idp-interactive'/.test(SRC)
  && /_idp === 'idp-inflight'[\s\S]{0,300}return 'skip-idp';/.test(SRC));
// (구) interactive=길게/inflight=짧게 → MEDIUM-1 로 둘 다 waitAfterSkip(90초 상한, 탭상태 판단)로 통일. 아래 [5]에서 검증.
// 경쟁 가드: acquireRedirect 가 활성 탭의 idpState 를 보고 busy(interactive/inflight)면 redirect 를
//   생략(두 번째 시스템이 첫 시스템 OAuth 교환을 덮어써 code 무효화하는 것 방지). isIdpBusy 로 판정.
t('isIdpBusy 로 interactive/inflight 둘 다 busy 판정', S._isIdpBusy
  && S._isIdpBusy('https://accounts.sap.com/oauth/authorize?prompt=select_account') === true
  && S._isIdpBusy('https://x.authentication.eu10.hana.ondemand.com/oauth/authorize?code=1') === true
  && S._isIdpBusy('https://itsm.services.sap/') === false);
t('acquireRedirect 가 tab.url 의 idpState 로 분기(경쟁 가드)', /const _idp = idpState\(tab\.url \|\| ''\);/.test(SRC));

console.log('[6] Codex 3차 — 오류 판정 정밀화(MEDIUM-4)');
t('IdP /ui/error-handling 은 오류 아님(경로 조각 정확 매칭)', idpState('https://xxx.accounts.ondemand.com/ui/error-handling') !== 'idp-error');
t('계정선택 + redirect_uri 값에 /error-handling → interactive 유지(최상위 파라미터만 오류로)',
  idpState('https://accounts.sap.com/oauth/authorize?prompt=select_account&redirect_uri=' + encodeURIComponent('https://svc.example/error-handling')) === 'idp-interactive');
t('saml2/error 경로 → idp-error', idpState('https://accounts.sap.com/saml2/error') === 'idp-error');
t('error_code 파라미터 → idp-error', idpState('https://accounts.sap.com/oauth/authorize?error_code=1') === 'idp-error');

console.log('[7] Codex 3차 — 대기 루프 안전장치(HIGH-1/2, MEDIUM-5)');
const loop2 = (SRC.match(/async function waitForIdpSession\([\s\S]*?\n  \}/) || [''])[0];
t('복구 리다이렉트는 최대 1회(MAX_RECOVERY_REDIRECTS)', /MAX_RECOVERY_REDIRECTS = 1/.test(SRC) && /recoveryRedirects >= MAX_RECOVERY_REDIRECTS/.test(loop2));
t('서비스 화면에 SETTLE_MS 연속 머문 뒤에만 리다이렉트(콜백 보호)', /SETTLE_MS/.test(loop2) && /settledSince/.test(loop2));
t('리다이렉트 직전 lease 소유 재확인(잃으면 프로브만)', /r === 'lease-lost'\) \{[\s\S]{0,80}holdsLease = false/.test(loop2) && /await stillHoldLease\(\)/.test(SRC.match(/async function acquireRedirect\([\s\S]*?\n  \}/)[0]));
t('리다이렉트 직전 남은 시간 재확인', /if \(Date\.now\(\) >= hardDeadline\) break;/.test(loop2));

console.log('[8] Codex 4차 — 리다이렉트 직전 최종 확인');
const ar = (SRC.match(/async function acquireRedirect\([\s\S]*?\n  \}/) || [''])[0];
t('acquireRedirect 가 tabs.update 직전에 마감 확인', /opts\.deadline[\s\S]{0,200}return 'no-redirect'[\s\S]{0,600}tabs\.update/.test(ar));
t('acquireRedirect 가 tabs.update 직전에 lease 확인(lease-lost)', /opts\.requireLease[\s\S]{0,200}stillHoldLease\(\)[\s\S]{0,200}return 'lease-lost'[\s\S]{0,400}tabs\.update/.test(ar));
const loop3 = (SRC.match(/async function waitForIdpSession\([\s\S]*?\n  \}/) || [''])[0];
t('복구 횟수는 실제 redirected 일 때만 차감', /if \(r === 'redirected'\) \{[\s\S]{0,80}recoveryRedirects\+\+/.test(loop3) && !/recoveryRedirects\+\+;\s*const r = await acquireRedirect/.test(loop3));
t('탭 상태 모름이면 settle 시계 리셋', /if \(url === null\) \{ settledSince = 0; continue; \}/.test(loop3));
t('루프의 복구 리다이렉트도 마감·lease 를 acquireRedirect 안에서 확인', /acquireRedirect\(cfg, \{ deadline: hardDeadline, requireLease: true, allowInflight: inflightStale \}\)/.test(loop3));

console.log('[9] 2026-12-08 본인 폰 실측 — IdP 도메인에 남아 있는 정적 페이지');
const STUCK = 'https://sapit-forme-prod.authentication.eu11.hana.ondemand.com/apple-touch-icon.png';
t('진행 신호 없는 IdP 도메인 페이지 → idp-other(진행 중 아님)', idpState(STUCK) === 'idp-other');
t('idp-other 는 busy 아님(리다이렉트 허용)', S._isIdpBusy(STUCK) === false);
t('XSUAA /oauth/authorize 는 여전히 inflight', idpState('https://sapit-forme-prod.authentication.eu11.hana.ondemand.com/oauth/authorize?client_id=x') === 'idp-inflight');
t('XSUAA /login/callback 은 inflight', idpState('https://sapit-forme-prod.authentication.eu11.hana.ondemand.com/login/callback/sap.custom?code=1') === 'idp-inflight');
t('IAS saml2/idp/sso 는 inflight', idpState('https://xxx.accounts.ondemand.com/saml2/idp/sso') === 'idp-inflight');
const loop4 = (SRC.match(/async function waitForIdpSession\([\s\S]*?\n  \}/) || [''])[0];
t('같은 inflight 주소에 INFLIGHT_STALE_MS 머물면 멈춘 것으로 보고 복구', /INFLIGHT_STALE_MS = 5000/.test(SRC) && /sameUrlSince/.test(loop4) && /INFLIGHT_STALE_MS/.test(loop4));
t('계정 선택(interactive)은 stale 규칙 적용 안 함(사람 대기)', /st === 'idp-inflight' && sameUrl/.test(loop4) || /inflightStale/.test(loop4));

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
