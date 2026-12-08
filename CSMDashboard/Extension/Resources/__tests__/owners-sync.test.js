'use strict';
// owners-sync.test.js — DEFAULT_OWNERS(하드코딩) 가 담당자 SSOT 문서(~/.claude/commands/one360.md)의
//   "담당자별 CRM ID" 표와 일치하는지 검사한다. 2026-12-08: one360.md·relay·CLI 에는 Hyundai Autoever2
//   (50451167) 등이 반영됐는데 ext/iOS DEFAULT_OWNERS 만 빠져 담당자 탭에 안 보였다 → 이런 누락을 잡는다.
//   OWNERS_VERSION 이 목록 변경 때 함께 올라갔는지도 본다(안 올리면 기존 설치본 storage 에 병합 안 됨).
// 사용: node owners-sync.test.js [sidepanel.js 경로]  (기본: ext. iOS 는 경로 인자로 같은 테스트 실행)
//   one360.md 가 없는 환경(다른 PC/CI)은 건너뛴다(exit 0).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE = process.argv[2] || path.join(__dirname, '..', 'sidepanel.js'); // iOS 사본(원본: csm-dashboard-ext/owners-sync.test.js)
const MD = path.join(os.homedir(), '.claude', 'commands', 'one360.md');
if (!fs.existsSync(MD)) { console.log('⏭️  one360.md 없음 — 건너뜀'); process.exit(0); }

const src = fs.readFileSync(FILE, 'utf8');
const md = fs.readFileSync(MD, 'utf8');
const strip = (x) => String(x).replace(/^0+/, '');

// 코드: DEFAULT_OWNERS 배열 평가
const m = src.match(/const DEFAULT_OWNERS = (\[[\s\S]*?\n\]);/);
assert.ok(m, 'DEFAULT_OWNERS 를 찾지 못함');
// eslint-disable-next-line no-eval
const owners = eval(m[1]);
const ver = Number((src.match(/const OWNERS_VERSION = (\d+);/) || [])[1]);

// 문서: "## 담당자별 CRM ID" 표 → { 'Musig Kim': [ids] }
const sec = md.slice(md.indexOf('## 담당자별 CRM ID'));
const docOwners = {};
for (const line of sec.split('\n').slice(0, 15)) {
  const r = line.match(/^\|\s*([A-Za-z][^|]*?)\s*\|\s*([\d ]+)\s*\|/);
  if (r) docOwners[r[1].trim()] = r[2].trim().split(/\s+/).map(strip);
}

let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

console.log(`대상: ${FILE}`);
t('문서에서 담당자 표를 읽음', Object.keys(docOwners).length >= 5);
for (const [name, ids] of Object.entries(docOwners)) {
  const o = owners.find((x) => x.name === name);
  t(`${name}: 코드에 담당자 있음`, !!o);
  if (!o) continue;
  const code = o.ids.map(strip);
  const missing = ids.filter((i) => !code.includes(i));
  const extra = code.filter((i) => !ids.includes(i));
  t(`${name}: 문서와 고객 일치 (코드에 없음 [${missing}] / 문서에 없음 [${extra}])`, !missing.length && !extra.length);
}
t('OWNERS_VERSION >= 3 (v3: Autoever2 반영 때 bump)', ver >= 3);

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
