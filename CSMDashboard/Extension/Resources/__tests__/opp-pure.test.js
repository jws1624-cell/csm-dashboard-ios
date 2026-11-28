// opp-pure.test.js — Opp 탭 이식 소스 가드 (크롬 ai360/downtime 테스트 패턴 미러)
// 실행: node __tests__/opp-pure.test.js
// one360GetOpp의 payload는 in-page fetch라 순수 추출이 어려워, 소스 가드로 핵심 상수/배선을 검증한다.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const RES = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(RES, 'sidepanel.js'), 'utf8');
const html = fs.readFileSync(path.join(RES, 'popup.html'), 'utf8');
const css = fs.readFileSync(path.join(RES, 'sidepanel.css'), 'utf8');

let failed = 0;
function check(name, cond) {
  if (cond) { console.log('  ✓', name); }
  else { console.error('  ✗', name); failed++; }
}

console.log('[opp-pure] sidepanel.js');
// 함수 정의
check('renderOpp 정의', /function renderOpp\s*\(/.test(js));
check('loadOpp 정의', /async function loadOpp\s*\(/.test(js));
check('one360GetOpp 정의', /async function one360GetOpp\s*\(/.test(js));
check('HARMONY_OPP_URL 상수', /const HARMONY_OPP_URL\s*=/.test(js));
check('_oppAll 상태변수', /let _oppAll\s*=\s*null/.test(js));

// loadOpp은 background sendMessage가 아니라 in-page one360GetOpp를 호출
check('loadOpp → one360GetOpp 호출', /const res = await one360GetOpp\(/.test(js));
check('loadOpp에 ONE360_OPP sendMessage 없음', !/sendMessage\(\s*\{\s*type:\s*['"]ONE360_OPP['"]/.test(js));

// Public getters use the verified profiles and retain each renderer's aliases.
const Compat = require('../one360-datablock-compat');
const getter = js.slice(js.indexOf('async function one360GetOpp('), js.indexOf('async function one360GetConsumption('));
check('public getter queries three sources concurrently', getter.includes('Promise.all(['));
for (const [key, type] of [['oppCloud', 'Cloud'], ['oppOnprem', 'OnPrem'], ['oppService', 'Service']]) {
  check(`${type} public profile path`, getter.includes(`one360ProfileRows('${key}'`) && getter.includes(`mapOpp(rows, '${type}')`));
  const req = Compat.buildRequest(key, { accountId: '163611', saIds: null, quarters: null });
  const selection = req.payload.parameterValues.find(v => v.parameter === 'IP_ACCOUNT_SELECTION');
  check(`${type} customer scoped`, selection && selection.values[0] === '0000163611');
  check(`${type} verified paging`, req.payload.limit === Compat.getProfile(key).pageSize && req.payload.limit > 0);
  const profile = Compat.getProfile(key);
  check(`${type} data verified`, profile.dataVerified === true);
  check(`${type} renderer ID alias`, profile.aliases[type === 'Service' ? 'Opportunity_ID' : 'OpportunityID'] === 'OPPORTUNITY_ID');
  check(`${type} renderer DRM alias`, profile.aliases[type === 'Service' ? 'DRM_Category' : 'DRMCategory'] === 'DRM_CATEGORY');
}
check('opportunity failures stay explicit', getter.includes('ok: false, error: e.message'));
check('freshness retained across combined sources', getter.includes('results.some(r => r.fresh)'));

// 라우팅 배선
check('탭 클릭 디스패처에 opp→loadOpp', /_accountDetailTab === 'opp'\)\s*loadOpp\(\)/.test(js));
check('applyDetailTabVisibility set oppTab', /set\('oppTab',\s*hasAccount && tab === 'opp'\)/.test(js));
check('캐시 무효화에 _oppAll 포함', /_contractAll = _oppAll = _cacvAll = _consumptionAll[^;]*= null/.test(js));

console.log('[opp-pure] popup.html');
check('data-tab="opp" 버튼', /data-tab="opp"/.test(html));
check('id="oppTab" 패널', /id="oppTab"/.test(html));

console.log('[opp-pure] sidepanel.css');
check('.opp-item 규칙', /\.opp-item\s*\{/.test(css));
check('.opp-list 규칙', /\.opp-list\s*\{/.test(css));
check('.opp-id-link 규칙', /\.opp-id-link\s*\{/.test(css));

console.log(failed === 0 ? '\n[opp-pure] ALL PASS' : `\n[opp-pure] ${failed} FAILED`);
process.exit(failed ? 1 : 0);
