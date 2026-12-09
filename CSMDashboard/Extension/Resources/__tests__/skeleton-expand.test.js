'use strict';
// skeleton-expand.test.js (iOS) — 라이브 조회 로딩 표시를 '…로딩 중' 텍스트에서 '구조 스켈레톤'으로.
//   배경: ext 에 showSectionLoading 을 넣어 Contract/cACV/AI360/Downtime 로더가 스켈레톤+경과초를 보이게 함.
//   iOS 차이: 경과초 ticker 가 없다(startLoadingTicker 부재) → '스켈레톤 + 정적 로딩 캡션'으로 포팅.
//   대상 5곳(iOS 는 Consumption 도 텍스트라 포함): Contract/cACV/AI360/Downtime/Consumption. Opp 제외.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

// ── [1] 소스 가드 ─────────────────────────────────────────────────
console.log('[1] 소스 가드');
// 하드코딩 로딩문구 직접대입이 사라졌는가(5곳).
const badHard = sp.match(/body\.textContent\s*=\s*'(계약 정보|cACV 정보|AI360 정보|사용량 정보) 로딩 중\.\.\.'/g) || [];
t('하드코딩 "…로딩 중" 직접대입 제거(Contract/cACV/AI360/Consumption)', badHard.length === 0);
const badDowntime = sp.match(/body\.textContent\s*=\s*t\('loadDowntime'\)\s*\+\s*'\.\.\.'/g) || [];
t('Downtime 텍스트 대입 제거', badDowntime.length === 0);

t('showSectionLoading 정의 존재', /function showSectionLoading\s*\(/.test(sp));
const ssm = sp.match(/function showSectionLoading[\s\S]*?\n\}/);
t('showSectionLoading 본문 추출', !!ssm);
if (ssm) {
  const bodySrc = ssm[0];
  t('스켈레톤 컨테이너 클래스', /section-skeleton/.test(bodySrc));
  t('로딩 캡션 클래스', /section-loading-caption/.test(bodySrc));
  t('skeletonRowsHtml 재사용', /skeletonRowsHtml/.test(bodySrc));
  // iOS 는 ticker 가 없다 → showSectionLoading 이 startLoadingTicker 를 부르지 않아야 함(정적).
  t('iOS: ticker 미호출(정적 캡션)', !/startLoadingTicker/.test(bodySrc));
}
for (const key of ['loadContract', 'loadCacv', 'loadAi360', 'loadDowntime', 'loadConsumption']) {
  t(`${key} 로더가 showSectionLoading 사용`, new RegExp(`showSectionLoading\\([^)]*t\\('${key}'\\)`).test(sp));
}

// ── [2] DOM 실행: showSectionLoading 이 스켈레톤+캡션을 넣는다 ──────────
console.log('[2] DOM 실행');
function runShowSectionLoading(label, bodyStub) {
  const ctx = {
    skeletonRowsHtml: (n) => Array.from({ length: n }, (_, i) => `<div class="skeleton-item" data-i="${i}"></div>`).join(''),
    body: bodyStub,
    __label: label,
  };
  const code = ssm[0] + '\nthis.__run = () => showSectionLoading(this.body, this.__label);';
  vm.runInNewContext(code, ctx);
  ctx.__run();
  return bodyStub;
}
{
  const bodyStub = { innerHTML: '', querySelector: () => null };
  runShowSectionLoading('loadContract', bodyStub);
  t('실행: body 에 스켈레톤 행 삽입', /skeleton-item/.test(bodyStub.innerHTML));
  t('실행: 로딩 캡션 삽입', /section-loading-caption/.test(bodyStub.innerHTML));
  t('실행: 캡션에 라벨 텍스트(정적)', /loadContract\.\.\./.test(bodyStub.innerHTML));
}
{
  // null body 방어
  let threw = false;
  try { runShowSectionLoading('loadCacv', null); } catch (_) { threw = true; }
  t('실행: null body 방어(throw 안 함)', !threw);
}

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
