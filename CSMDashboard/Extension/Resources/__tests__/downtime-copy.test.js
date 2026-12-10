'use strict';
// downtime-copy.test.js (iOS) — Downtime 복사를 TSV(플랫 텍스트) → HTML 표(서식)로 교체(Chrome 동형).
//   버그: Downtime 만 attachCopy+TSV(탭구분 순수텍스트) → 메일/노트에 붙이면 탭 정렬 깨져 "플랫 문자열".
//     복사 아이콘도 📋 로 달랐다(다른 탭은 makeCopyButton HTML 복사).
//   수정: downtimeCopyHtml(rows) = EmailCopy.wrapEmail + kind:'table' → copyRichToClipboard(html+plain).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const ec = fs.readFileSync(path.join(__dirname, '..', 'email-copy.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

function loadEmailCopy() {
  const ctx = { self: {} };
  vm.runInNewContext(ec + '\nthis.EmailCopy=(typeof EmailCopy!=="undefined"?EmailCopy:self.EmailCopy);', ctx);
  assert.ok(ctx.EmailCopy && ctx.EmailCopy.wrapEmail, 'EmailCopy 로드');
  return ctx.EmailCopy;
}
function loadCopyFn() {
  const EmailCopy = loadEmailCopy();
  const pick = (re, label) => { const m = sp.match(re); assert.ok(m, `${label} 필요`); return m[0]; };
  const dtVal = pick(/function _dtVal\(.*\}/, '_dtVal');
  const dtTs = pick(/function _dtTs\(.*\}/, '_dtTs');
  const dtDur = pick(/function _dtDur\(.*\}/, '_dtDur');
  const s = sp.indexOf('function downtimeCopyHtml(');
  assert.ok(s >= 0, 'downtimeCopyHtml 필요');
  const n = sp.indexOf('\nfunction ', s + 10);
  const copyFn = sp.slice(s, n > s ? n : s + 1500);
  const ctx = { EmailCopy, self: {}, t: (k) => k, _selectedAccount: { name: 'ACME', crmId: '1' } };
  vm.runInNewContext(`${dtVal}\n${dtTs}\n${dtDur}\n${copyFn}\nthis.fn = downtimeCopyHtml;`, ctx);
  return ctx.fn;
}

const SAMPLE = [
  { values: { EVENT_ID: 'EVB123', EVENT_TYPE_CONS: 'Unplanned Event', DOWNTIME_TYPE_CODE: 'Disruption',
    SUB_SOLUTION_AREA: 'SAP Analytics Cloud', START_TST_GMT: '2026-07-01T09:00:00Z', END_TST_GMT: '2026-07-01T10:30:00Z',
    FORMATTED_EVENT_DURATION: '1h 30m', SLA_RELEVANT: 'Yes', DATA_CENTER: 'eu10' } },
  { values: { EVENT_ID: 'EVB999', EVENT_TYPE_CONS: 'Maintenance', DOWNTIME_TYPE_CODE: 'Planned',
    SUB_SOLUTION_AREA: 'SAP Datasphere', START_TST_GMT: '2026-06-15T22:00:00Z', END_TST_GMT: '2026-06-16T02:00:00Z',
    FORMATTED_EVENT_DURATION: '4h', SLA_RELEVANT: 'No', DATA_CENTER: 'us10' } },
];

console.log('[1] downtimeCopyHtml — HTML 표 생성');
{
  const fn = loadCopyFn();
  const html = fn(SAMPLE);
  t('HTML <table> (플랫 텍스트 아님)', /<table/.test(html) && /<th[ >]/.test(html) && /<td[ >]/.test(html));
  t('9개 컬럼 헤더', ['Event ID','Type','Downtime Type','Sub-Solution Area','Start','End','Duration','SLA','Data Center'].every(c => html.includes(c)));
  t('행 값 포함', html.includes('EVB123') && html.includes('EVB999') && html.includes('SAP Datasphere') && html.includes('eu10'));
  t('Event ID 가 SPC 딥링크(<a href>) — 복사에도 링크 보존', /<a href="[^"]*notif\.spc\.ondemand\.com[^"]*EVB123[^"]*"[^>]*>EVB123<\/a>/.test(html) && /EVB999<\/a>/.test(html));
  const plain = loadEmailCopy().htmlToPlain(html);
  t('평문 폴백에 값 보존 + 태그 없음', plain.includes('EVB123') && !/<table|<td/.test(plain));
  t('빈 rows → 빈 표(크래시 없음)', /<table/.test(fn([])));
}

console.log('[2] 소스 가드 — makeCopyButton + downtimeCopyHtml, TSV 제거');
{
  const start = sp.indexOf('function renderDowntime()');
  const next = sp.indexOf('\nfunction ', start + 6500); // renderDowntime 은 큰 함수 — 넉넉히
  const f = sp.slice(start, next > start ? next : start + 6500);
  t('makeCopyButton(HTML) 사용', /makeCopyButton\(\(\) => downtimeCopyHtml/.test(f));
  t('📋 attachCopy TSV 제거', !/attachCopy\(copyBtn/.test(f) && !/downtimeTsv\(/.test(f));
  t('downtimeCopyHtml 정의 존재', /function downtimeCopyHtml\(/.test(sp));
  t('downtimeTsv 정의 제거', !/function downtimeTsv\(/.test(sp));
}

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
