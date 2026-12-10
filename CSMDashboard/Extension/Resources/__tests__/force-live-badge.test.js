'use strict';
// ext v1.53.8/1.53.9 이식(2026-12-10): ↻ forceLive + 캐시 HIT toast → 탭 ⚡ 배지.
//   iOS 는 캐시 질의가 sidepanel.js 안에 있어 _forceLiveCrmId 를 직접 참조(메시지 배선 불필요).
const fs = require('fs');
const path = require('path');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:])\/\/.*$/gm, '$1');
const src = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const sp = strip(src);
const css = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.css'), 'utf8');

const q = sp.match(/async function one360CacheQuery\([^)]*\)\s*\{([\s\S]{0,300})/);
t('one360CacheQuery: forceLive 고객이면 즉시 null', !!q && /if\s*\(_fl\(crmId\)\)[\s\S]{0,40}return null/.test(q[1]));
const c = sp.match(/async function one360ConsumptionCacheGet\([^)]*\)\s*\{([\s\S]{0,300})/);
t('consumption 단기캐시: forceLive 면 삭제 후 null', !!c && /if\s*\(_fl\(crmId\)\)[\s\S]{0,80}delete[\s\S]{0,40}return null/.test(c[1]));
const h = sp.match(/getElementById\('btnRefresh'\)\.onclick\s*=\s*\(\)\s*=>\s*\{([\s\S]*?)\n  \};/);
t('↻ 에서 _forceLiveCrmId 설정', !!h && /_forceLiveCrmId\s*=/.test(h[1]));
const r = sp.match(/function resetDetailContext\(\)\s*\{([\s\S]*?)\n\}/);
t('resetDetailContext: 다른 고객이면 forceLive 해제', !!r && /_forceLiveCrmId\s*=\s*null/.test(r[1]));
t('resetDetailContext: 배지 전부 해제', !!r && /clearCacheBadges\(\)/.test(r[1]));
t('toast 경로 제거', !/showCacheToast/.test(sp));
t('HIT 시 배지(현재 고객일 때만)', /if\s*\(out\)[^\n]*markCachedIfSelected\(section,\s*crmId\)/.test(sp) && /function markCachedIfSelected[\s\S]{0,120}_selectedAccount[^\n]*crmId\)\s*===\s*String\(crmId\)/.test(sp));

// Codex P1: iOS doSearch 는 같은 crmId 면 resetDetailContext 를 건너뜀 → ↻ 가 직접 리셋 후 플래그 설정.
t('↻: resetDetailContext 후 _forceLiveCrmId 설정(순서)', !!h && /resetDetailContext\(\);\s*_forceLiveCrmId\s*=/.test(h[1]));
// Codex P2: consumption 단기캐시 HIT 도 배지.
t('consumption 단기캐시 HIT 시 배지', !!c && /_ONE360_CONS_TTL_MS\)\s*\{[^}]*markCachedIfSelected\('consumption',\s*crmId\)/.test(sp));
const m = src.match(/function markTabCached\([\s\S]*?\n\}/);
t('markTabCached 존재', !!m);
if (m) {
  const tab = { title: 'Contract', dataset: {}, cls: new Set(), classList: { toggle(k, on) { on ? tab.cls.add(k) : tab.cls.delete(k); } } };
  const document = { querySelector: (s) => (s.includes('"contract"') ? tab : null) };
  const markTabCached = new Function('document', 'return ' + m[0])(document);
  markTabCached('contract', true); markTabCached('contract', true);
  t('HIT → 배지 + 툴팁 1회', tab.cls.has('cached') && tab.title === 'Contract (캐시됨)');
  markTabCached('contract', false);
  t('해제 → 원복', !tab.cls.has('cached') && tab.title === 'Contract');
}
t('CSS 배지', /\.account-detail-tab\.cached[^{]*::after\s*\{[^}]*content/.test(css));
console.log(`\nforce-live-badge: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
