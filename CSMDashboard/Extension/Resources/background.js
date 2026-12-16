'use strict';

// Safari Extension에서는 browser API 사용 (chrome도 호환성으로 지원)
const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

const ITSM_BASE = 'https://itsm.services.sap';
const MCC_CATALOG_SYS_ID = 'fdac23381b5629105f03dcef9b4bcb7f';
const MCC_PORTAL_ID = '712616f01bc6295036ac10e69b4bcb80';

// ── g_ck 캐시 ─────────────────────────────────────────────────────────
let _gck = null;
let _gckExpiry = 0;

// 세션 확보 단계별 경과시간 로그 (어디서 지연되는지 파악용)
let _stageT0 = 0;
function stageStart() { _stageT0 = Date.now(); }
function tlog(msg) {
  const dt = _stageT0 ? `+${((Date.now() - _stageT0) / 1000).toFixed(1)}s` : '';
  console.log(`[bg ${dt}] ${msg}`);
}

async function getGck() {
  if (_gck && Date.now() < _gckExpiry) { tlog('g_ck 캐시 히트'); return _gck; }
  tlog('① login.do 요청 시작');
  let r;
  const t = Date.now();
  try {
    r = await fetch(`${ITSM_BASE}/login.do`, { credentials: 'include' });
  } catch (e) {
    throw new Error(`login.do fetch 실패: ${e.message}`);
  }
  tlog(`② login.do 응답 ${r.status} (${Date.now() - t}ms) ${r.url.slice(0, 50)}`);
  const html = await r.text();
  const m = html.match(/g_ck\s*=\s*['"]([^'"]+)['"]/);
  if (!m) {
    // 로그인 페이지로 리다이렉트된 경우
    const isLoginPage = html.includes('login') && html.includes('password');
    tlog(`③ g_ck 추출 실패 (로그인페이지=${isLoginPage})`);
    throw new Error(
      isLoginPage
        ? 'ITSM 세션 없음 — Safari에서 itsm.services.sap 탭을 열어 SSO 로그인 후 다시 시도하세요.'
        : `g_ck 추출 실패 (응답 ${r.status}, URL: ${r.url})`
    );
  }
  _gck = m[1];
  _gckExpiry = Date.now() + 15 * 60 * 1000;
  tlog('③ g_ck 획득 완료');
  return _gck;
}

// ── ITSM 세션 부트스트랩 ──────────────────────────────────────────────
let _bootstrapping = null;

function pushStatus(step) {
  browserAPI.runtime.sendMessage({ type: 'BOOTSTRAP_STATUS', step }).catch(() => {});
}

function bootstrapSession() {
  if (_bootstrapping) return _bootstrapping;
  _bootstrapping = new Promise(async (resolve) => {
    tlog('④ SSO 부트스트랩 시작');
    pushStatus('sso_start');

    // iOS Safari Extension은 탭 생성 불가 → 단순히 fetch로 재시도
    // Extension의 popup이 ITSM 도메인에서 실행되면 쿠키가 공유됨
    tlog('⑤ ITSM 세션 재확인 (fetch 재시도)');

    await new Promise(res => setTimeout(res, 1000)); // 1초 대기

    try {
      const r = await fetch(`${ITSM_BASE}/login.do`, { credentials: 'include' });
      const html = await r.text();
      const m = html.match(/g_ck\s*=\s*['"]([^'"]+)['"]/);

      if (m) {
        _gck = m[1];
        _gckExpiry = Date.now() + 15 * 60 * 1000;
        tlog('⑥ 부트스트랩 성공 — g_ck 획득');
        _bootstrapping = null;
        resolve(true);
        return;
      }
    } catch (e) {
      tlog(`⑥ 부트스트랩 실패: ${e.message}`);
    }

    tlog('⑥ 부트스트랩 실패 — 사용자가 Safari에서 ITSM에 로그인해야 함');
    _bootstrapping = null;
    resolve(false);
  });
  return _bootstrapping;
}

// ── ITSM GET ──────────────────────────────────────────────────────────
async function itsmGet(path, _retried = false) {
  if (!_retried) stageStart();
  let gck;
  try {
    gck = await getGck();
  } catch (e) {
    if (!_retried) {
      tlog(`g_ck 실패(${e.message.slice(0, 40)}) → 부트스트랩`);
      const ok = await bootstrapSession();
      if (ok) { await new Promise(res => setTimeout(res, 400)); return itsmGet(path, true); }
    }
    throw new Error('ITSM 세션 확보 실패 — Safari에서 SAP SSO 로그인 상태를 확인하세요.');
  }
  const t = Date.now();
  let r;
  try {
    r = await fetch(ITSM_BASE + path, {
      credentials: 'include',
      headers: { Accept: 'application/json', 'X-UserToken': gck }
    });
  } catch (e) {
    throw new Error(`ITSM fetch 네트워크 오류: ${e.message}`);
  }
  tlog(`REST ${r.status} (${Date.now() - t}ms) redirected=${r.redirected} type=${r.type} final=${(r.url || '').slice(0, 70)} req=${path.slice(0, 40)}`);
  if (r.status === 401) {
    _gck = null;
    if (!_retried) {
      tlog('REST 401 — SSO 부트스트랩 후 재시도');
      const ok = await bootstrapSession();
      if (ok) {
        await new Promise(res => setTimeout(res, 400));
        return itsmGet(path, true);
      }
    }
    throw new Error('ITSM 세션 확보 실패 — Safari에서 SAP SSO 로그인 상태를 확인하세요.');
  }
  if (r.status === 403) throw new Error('ITSM 403 — 권한 없음. ACL 확인 필요.');
  if (!r.ok) {
    const body = await r.text().catch(() => '');
    throw new Error(`ITSM ${r.status}: ${body.slice(0, 200)}`);
  }
  return r.json();
}

// ── ITSM PATCH ────────────────────────────────────────────────────────
async function itsmPatch(path, body) {
  const gck = await getGck();
  const r = await fetch(ITSM_BASE + path, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-UserToken': gck },
    body: JSON.stringify(body)
  });
  if (r.status === 401) { _gck = null; throw new Error('ITSM 세션 만료'); }
  if (!r.ok) throw new Error(`ITSM PATCH ${r.status}`);
  return r.json();
}

// ── ITSM POST ─────────────────────────────────────────────────────────
async function itsmPost(path, body) {
  const gck = await getGck();
  const r = await fetch(ITSM_BASE + path, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-UserToken': gck },
    body: JSON.stringify(body)
  });
  if (r.status === 401) { _gck = null; throw new Error('ITSM 세션 만료'); }
  if (!r.ok) throw new Error(`ITSM POST ${r.status}`);
  return r.json();
}

// ── GlideAjax ─────────────────────────────────────────────────────────
async function glideAjax(params) {
  const gck = await getGck();
  const qs = new URLSearchParams({ ...params, sysparm_exclude_reference_link: 'true' });
  const r = await fetch(`${ITSM_BASE}/xmlhttp.do?${qs}`, {
    credentials: 'include',
    headers: { Accept: 'application/json', 'X-UserToken': gck }
  });
  if (!r.ok) throw new Error(`GlideAjax ${r.status}`);
  const text = await r.text();
  try { return JSON.parse(text); } catch { return text; }
}

// ── MCC 제출 ─────────────────────────────────────────────────────────
// 🔧 2026-12-16: 옛 MCC_SUBMIT 백그라운드 제출 경로 제거 — 보내는 곳이 없고(제출은 sidepanel submitMcc), CIM 고정·검증 실패 무시였다.

// ── 메시지 핸들러 ─────────────────────────────────────────────────────
browserAPI.runtime.onMessage.addListener((msg, _sender, sendResponse) => {

  // iframe SSO에서 g_ck 받아서 캐시에 저장
  if (msg.type === 'SET_GCK') {
    _gck = msg.gck;
    _gckExpiry = Date.now() + 15 * 60 * 1000;
    tlog(`[SET_GCK] iframe으로부터 g_ck 수신: ${_gck.slice(0, 8)}...`);
    sendResponse({ ok: true });
    return false;
  }

  // sidepanel에서 세션 무효화 요청 (재인증 트리거)
  if (msg.type === 'INVALIDATE_SESSION') {
    tlog('[INVALIDATE_SESSION] g_ck 캐시 무효화');
    _gck = null;
    _gckExpiry = 0;
    _bootstrapping = null;
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'ITSM_QUERY') {
    const { path } = msg;
    const patchIdx = path.indexOf('__PATCH__');
    if (patchIdx >= 0) {
      const apiPath = path.slice(0, patchIdx);
      const bodyStr = path.slice(patchIdx + 9);
      itsmPatch(apiPath, JSON.parse(bodyStr))
        .then(data => sendResponse({ ok: true, data }))
        .catch(e => { console.error('[bg] PATCH 오류:', e); sendResponse({ ok: false, error: e.message }); });
    } else {
      itsmGet(path)
        .then(data => sendResponse({ ok: true, data }))
        .catch(e => { console.error('[bg] GET 오류:', e); sendResponse({ ok: false, error: e.message }); });
    }
    return true;
  }

  if (msg.type === 'MCC_SUBMIT') {
    sendResponse({ ok: false, error: 'MCC_SUBMIT background path retired; submit from the panel MCC form.' });
    return false;
  }

  if (msg.type === 'ITSM_UPLOAD') {
    const { sysId, fileName, contentType, base64 } = msg;
    (async () => {
      const gck = await getGck();
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes], { type: contentType });
      const form = new FormData();
      form.append('table_name', 'sn_customerservice_case');
      form.append('table_sys_id', sysId);
      form.append('uploadFile', blob, fileName);
      const r = await fetch(`${ITSM_BASE}/api/now/attachment/upload`, {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json', 'X-UserToken': gck },
        body: form
      });
      if (r.status === 401) { _gck = null; throw new Error('ITSM 세션 만료'); }
      if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(`업로드 ${r.status}: ${t.slice(0,200)}`); }
      return r.json();
    })()
      .then(data => sendResponse({ ok: true, data }))
      .catch(e => { console.error('[bg] 업로드 오류:', e); sendResponse({ ok: false, error: e.message }); });
    return true;
  }

  if (msg.type === 'PING') {
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'DIAG') {
    (async () => {
      try {
        const body = await itsmGet('/api/now/table/sn_customerservice_case?sysparm_limit=1&sysparm_fields=number');
        sendResponse({
          ok: true,
          gck: (_gck ? _gck.slice(0, 8) + '…' : '(재추출)'),
          sample: body?.result?.[0]?.number || '(없음)'
        });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }
});
