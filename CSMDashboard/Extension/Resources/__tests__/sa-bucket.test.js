'use strict';
// SA 버킷 분류(saBucketOf/saMatches) 테스트 — sidepanel.js 실제 소스를 추출해 검증.
// 'BAIP - Technology Foundation'(실제 BTP)을 BDC로 오분류하던 버그 회귀 방지. relay SA_SIGNATURES 정합.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(__dirname + '/../sidepanel.js', 'utf8');

// sidepanel.js에서 함수 소스 1개를 이름으로 떼어낸다(최상단 `function NAME(` ~ 균형 중괄호).
function extractFn(name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.ok(start !== -1, `${name} 함수를 sidepanel.js에서 찾지 못함`);
  let i = source.indexOf('{', start);
  let depth = 0;
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') { depth--; if (depth === 0) { i++; break; } }
  }
  return source.slice(start, i);
}

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(extractFn('saBucketOf') + '\n' + extractFn('saMatches') + '\nthis.saBucketOf=saBucketOf; this.saMatches=saMatches;', sandbox);
const { saBucketOf, saMatches } = sandbox;

test('saBucketOf: BAIP 텍스트형 분류 (BTP 오분류 회귀 방지)', () => {
  assert.equal(saBucketOf('BAIP - Technology Foundation'), 'BTP'); // ← 과거 BDC로 오분류
  assert.equal(saBucketOf('BAIP - Data & AI'), 'BDC');
  assert.equal(saBucketOf('SADA.2026'), 'BDC');
  assert.equal(saBucketOf('SABTP.2026'), 'BTP');
  assert.equal(saBucketOf('Supply Chain Management'), 'OTHER');
  assert.equal(saBucketOf('Finance and Spend Management'), 'OTHER');
});

test('saMatches: BAIP - Technology Foundation 은 BTP(BDC로 안 샘)', () => {
  assert.equal(saMatches('BAIP - Technology Foundation', { bdc: false, btp: true, other: false }), true);
  assert.equal(saMatches('BAIP - Technology Foundation', { bdc: true, btp: false, other: false }), false);
  assert.equal(saMatches('BAIP - Data & AI', { bdc: true, btp: false, other: false }), true);
  assert.equal(saMatches('BAIP - Data & AI', { bdc: false, btp: true, other: false }), false);
  assert.equal(saMatches('Supply Chain Management', { bdc: false, btp: false, other: true }), true);
});
