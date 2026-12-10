'use strict';
// ext v1.53.11 이식(2026-12-10): 고객 오픈 시 4섹션 캐시 일괄 프리페치 + 캐시 HIT 메모(5분).
//   relay 배치는 한 고객 4섹션을 함께 캐시 → 한 섹션 HIT 면 나머지도 HIT. 오픈 즉시 ⚡ 전부 표시.
const fs = require('fs');
const path = require('path');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:])\/\/.*$/gm, '$1');
const sp = strip(fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8'));

const q = sp.match(/async function one360CacheQuery\([\s\S]*?\n\}/);
const b = q ? q[0] : '';
t('메모 조회', /_one360CacheMemo\.get\(/.test(b));
t('HIT 메모 저장', /_one360CacheMemo\.set\(/.test(b));
t('forceLive 가 메모보다 먼저', b.indexOf('_fl(crmId)') > -1 && b.indexOf('_fl(crmId)') < b.indexOf('_one360CacheMemo.get('));
t('메모 HIT 도 배지', /memo[\s\S]{0,200}markCachedIfSelected\(section,\s*crmId\)/.test(b));
const f = sp.match(/function prefetchOne360Cache\([\s\S]*?\n\}/);
const fb = f ? f[0] : '';
t('prefetchOne360Cache 존재', !!f);
t('↻ 고객 제외', /if\s*\(_fl\(crmId\)\)\s*return/.test(fb));
for (const s of ['contract', 'opp', 'cacv']) t(`${s} 캐시전용 질의`, new RegExp(`one360CacheQuery\\(crmId,\\s*'${s}',\\s*\\{\\}\\)`).test(fb));
t('consumption 캐시 질의', /one360ConsumptionCacheGet\(crmId\)/.test(fb));
t('라이브 조회 없음', !/one360ProfileRows|one360Fetch\(/.test(fb));
t('새 고객 오픈 시 프리페치', /if\s*\(_prevCrmAtStart !== crmIds\[0\]\)\s*\{\s*resetDetailContext\(\);\s*prefetchOne360Cache\(crmIds\[0\]\);/.test(sp));
// Codex P2: ↻ 고객 메모 제거 + ↻ 중 늦은 HIT 가 배지 켜지 않음.
t('↻ 시 그 고객 메모 제거', /if\s*\(_fl\(crmId\)\)\s*\{[^}]*_evictOne360Memo\(crmId\)[^}]*return null/.test(b));
const mk = sp.match(/function markCachedIfSelected\([\s\S]*?\n\}/);
t('배지는 ↻ 고객 제외', !!mk && /!_fl\(crmId\)/.test(mk[0]));
console.log(`\ncache-prefetch: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
