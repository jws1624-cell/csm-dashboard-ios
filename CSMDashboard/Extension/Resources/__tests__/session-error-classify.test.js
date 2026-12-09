'use strict';
// session-error-classify.test.js (iOS) — showError 의 세션에러 분류 버그 수정.
//   버그(실측): 세션 만료 후 g_ck 가 TTL 로 남은 '죽은 세션'은 itsmFetch 가 'ITSM 인증 실패'(errItsmAuth)를
//     throw 하는데, showError 의 isSessionError 가 이 문자열을 세션에러로 분류 안 해 자동 재연결
//     (ensureSession→retryCurrentView)이 안 걸렸다. → 사용자가 수동으로 두 번 눌러야 복구("biztech i 두 번").
//   토큰 '없음'('ITSM 세션 없음')은 '세션 없음' 으로 매칭돼 복구됐으나, 토큰 '죽음'('인증 실패')은 누락 → 비대칭.
//   수정: isSessionError 판정을 isSessionErrorDetail(detail) 순수 함수로 추출 + '인증 실패' 포함.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

function loadFn() {
  const m = sp.match(/function isSessionErrorDetail\([\s\S]*?\n\}/);
  assert.ok(m, 'isSessionErrorDetail 순수 함수 필요(추출)');
  const ctx = {};
  vm.runInNewContext(m[0] + '\nthis.fn = isSessionErrorDetail;', ctx);
  return ctx.fn;
}

console.log('[1] 죽은 세션(인증 실패) → 세션에러로 분류(핵심 수정)');
{
  const fn = loadFn();
  // itsmFetch 가 실제로 throw 하는 문자열들(localizeErrors 매핑 전 원문).
  t("'ITSM 인증 실패' → 세션에러(버그 수정)", fn('조회 실패: ITSM 인증 실패') === true);
  t("'ITSM 세션 없음' → 세션에러(기존 동작 유지)", fn('ITSM 세션 없음') === true);
  t("'ITSM 세션 확보 실패 …' → 세션에러", fn('ITSM 세션 확보 실패 — Safari 에서 …') === true);
  t("'ITSM 세션 만료' → 세션에러", fn('ITSM 세션 만료') === true);
  t("'401' → 세션에러", fn('REST 401') === true);
  t("'403' → 세션에러", fn('ITSM 403 — 권한 없음') === true);
  t("'ONE360 …' → 세션에러", fn('ONE360 401: …') === true);
  t("'SSO' → 세션에러", fn('ONE360 SSO 실패') === true);
}

console.log('[2] 세션과 무관한 에러 → 분류 안 함(오탐 방지)');
{
  const fn = loadFn();
  t("일반 네트워크 타임아웃은 세션에러 아님", fn('응답 없음(90초) — 서버 지연') === false);
  t("빈/널 detail → false", fn('') === false && fn(null) === false && fn(undefined) === false);
  t("매핑 안 되는 임의 메시지 → false", fn('데이터 파싱 오류') === false);
}

console.log('[3] 소스 가드 — showError 가 추출 함수를 사용 + 인증 실패 포함');
{
  t('isSessionErrorDetail 정의 존재', /function isSessionErrorDetail\(/.test(sp));
  t("'인증 실패' 분류 포함", /isSessionErrorDetail[\s\S]*?인증 실패/.test(sp) || /인증 실패[\s\S]*?function isSessionErrorDetail/.test(sp) === false && /인증 실패/.test((sp.match(/function isSessionErrorDetail\([\s\S]*?\n\}/)||[''])[0]));
  // showError 가 더이상 인라인 판정을 쓰지 않고 추출 함수를 호출
  const se = sp.match(/function showError\([\s\S]*?\n\}/);
  t('showError 가 isSessionErrorDetail 호출', se && /isSessionErrorDetail\(/.test(se[0]));
}

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
