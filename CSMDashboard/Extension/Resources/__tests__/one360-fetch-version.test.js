// one360-fetch-version.test.js — ONE360 fetch-data ?version= 단일 변수 가드.
// version = ONE360 앱(a65523c8) 배포 번호(블록별 값 아님). 그 번호 시점의 블록 정의를 고른다.
// 정본 = Resources/one360-request-profiles.js 의 appVersion 한 곳. 다른 파일에 숫자를 쓰지 않는다.
// 사이트 버전이 바뀌면: 블록별 metadata 비교 + 실데이터 resultset 비교 후 appVersion 과 EXPECTED 만 올린다(/skill_mass_update).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const EXPECTED = '555'; // 2026-12-19 사이트 현재 앱 버전
const SRC = { profiles: 'one360-request-profiles.js', compat: 'one360-datablock-compat.js', btp: 'btp-credit-payload.js', downtime: 'downtime-payload.js', fetcher: 'sidepanel.js' };
const P = require('../' + SRC.profiles), C = require('../' + SRC.compat), B = require('../' + SRC.btp), D = require('../' + SRC.downtime);
assert.strictEqual(P.appVersion, EXPECTED, 'profiles appVersion');
for (const [n, p] of Object.entries(P.profiles)) assert.ok(!('version' in p.request), 'profile ' + n + ' 에 개별 version 금지');
assert.strictEqual(C.appVersion(), EXPECTED, 'compat appVersion');
assert.strictEqual(C.buildRequest('account', { accountId: '163611' }).version, EXPECTED, 'buildRequest version');
assert.ok(C.buildMetadataProbe().url.includes('version=' + EXPECTED + '&'), 'metadata probe');
assert.strictEqual(B.BTP_CREDIT_VERSION, EXPECTED, 'btp');
assert.strictEqual(D.DOWNTIME_VERSION, EXPECTED, 'downtime');
const LIT = /(VERSION\s*=\s*['"]\d{3}['"]|version\s*[:=]\s*['"]\d{3}['"]|[?&]version=\d{3}(?!\d))/;
for (const [k, f] of Object.entries(SRC)) {
  fs.readFileSync(path.join(__dirname, '..', f), 'utf8').split('\n').forEach((line, i) => {
    if (/originalUrl|guValidation|"source"|"version": "546"/.test(line)) return; // 이력(provenance) 기록
    if (LIT.test(line)) assert.fail(f + ':' + (i + 1) + ' 버전 숫자 하드코딩: ' + line.trim().slice(0, 120));
  });
}
console.log('PASS one360-fetch-version: appVersion 단일 정본 = ' + EXPECTED + ' (profiles/compat/btp/downtime/fetcher)');
