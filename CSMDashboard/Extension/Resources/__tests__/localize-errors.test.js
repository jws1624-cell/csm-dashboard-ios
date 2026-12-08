'use strict';
// localize-errors.test.js — background 한국어 오류 → 언어 설정 메시지 (2026-12-09, 가이드 캡처 중 발견)
const fs = require('fs'); const path = require('path');
const { i18nPrelude } = require('./test-i18n-prelude');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const body = (n) => sp.match(new RegExp(`function ${n}\\([\\s\\S]*?\\n\\}`))[0];
let pass = 0, fail = 0; const t = (n, c) => { if (c) pass++; else { fail++; console.log('  ✗ FAIL:', n); } };
const mk = (lang) => new Function(`${i18nPrelude(sp, lang)}\n${body('localizeError')}\nreturn localizeError;`)();
const en = mk('en'), ja = mk('ja');
const hangul = /[가-힣]/;
const bg = sp; // iOS: 오류 생성도 sidepanel.js(in-page fetch)
const msgs = [...new Set((bg.match(/new Error\(['`]([^'`]*[가-힣][^'`]*)['`]/g) || []).map(x => x.slice(11, -1).replace(/\$\{[^}]+\}/g, '30')))]
  .filter(x => !/^업로드/.test(x));
msgs.forEach(x => { t(`en: ${x.slice(0, 40)}`, !hangul.test(en('LG Innotek Co., Ltd.: ' + x))); t(`ja: ${x.slice(0, 40)}`, !hangul.test(ja(x))); });
t('접두어 보존', en('LG Innotek Co., Ltd.: ITSM 세션 확보 실패 — Chrome에서 SAP SSO 로그인 상태를 확인하세요.').startsWith('LG Innotek Co., Ltd.: Could not establish') && /Safari/.test(en('ITSM 세션 확보 실패')));
t('쿨다운 초 유지', /\(12s\)/.test(en('ONE360 SSO 재시도 쿨다운(12초) — 잠시 후 다시 시도하세요.')));
// Codex LOW 픽스처: 삼항/중첩/콜론 원인 보존
t('ITSM fetch 네트워크 오류 → en', en('ITSM fetch 네트워크 오류: Failed to fetch') === 'ITSM network error: Failed to fetch');
t('중첩: 바깥·원인 모두 번역', !hangul.test(en('ONE360 세션 확인 실패: ONE360 SSO 재시도 쿨다운(12초) — 잠시 후 다시 시도하세요.')) && /\(12s\)/.test(en('ONE360 세션 확인 실패: ONE360 SSO 재시도 쿨다운(12초) — 잠시 후 다시 시도하세요.')));
t('콜론 뒤 원인 보존', en('ITSM 세션 확보 실패: Failed to fetch').endsWith(': Failed to fetch'));
t('기존 타임아웃 동작 유지', /30/.test(en('ITSM 응답 없음(30초)')) && !hangul.test(en('ITSM 응답 없음(30초)')));
const html = fs.readFileSync(path.join(__dirname, '..', 'popup.html'), 'utf8');
t('설정 제목·툴팁 i18n 마크업', /class="settings-title" data-i18n="settingsTitle"/.test(html) && /id="btnSettings"[^>]*data-i18n-title="settingsTitle"/.test(html) && /data-i18n-title="settingsResetOwnersTitle"/.test(html));
t('settingsTitle/settingsResetOwnersTitle 4개 언어', ['settingsTitle', 'settingsResetOwnersTitle'].every(k => (sp.match(new RegExp(`\\b${k}:`, 'g')) || []).length === 4));
t('applyI18n 이 data-i18n-title 처리', /data-i18n-title[\s\S]{0,80}el\.title = t\(el\.dataset\.i18nTitle\)/.test(body('applyI18n')));
console.log(`background 메시지 ${msgs.length}개 검사\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
