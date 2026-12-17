'use strict';
// watchlist-raw-identity.test.js — Watch List 표시/토글이 sys_id 참조 항목에서도 정확해야 한다.
// 사용자 보고(2026-12-17): 1712600 은 내가 watch 중인데 👁 꺼짐 + 패널 "나 + 추가", 하다 보면 맞다가 다시 틀어짐.
//   원인: watch_list 를 display_value=true 로 받아 sys_user 참조가 "Woosuk Jung (I070866)" 로 오는데,
//   나 판정을 이메일 local-part('woosuk.jung') 포함 여부로만 해 불일치. 토글 후엔 로컬값이 이메일
//   문자열로 바뀌어 잠깐 맞음 → 재조회 시 다시 틀어짐.
//   더 위험: PATCH 에 표시값(이름)을 그대로 보내 다른 사람 sys_id 참조를 텍스트로 망가뜨릴 수 있음.
// 실측(1712600): value "fcd540e6db42bb0082154cb115961991,37a7c0aa1b4afb001ead7403dd4bcb49"
//               display "Woosuk Jung (I070866), Lily Gu (I076726)"
// 사용 경로: SIDEPANEL 환경변수로 대상 파일 지정(기본 ext sidepanel/sidepanel.js) — iOS 도 같은 테스트로 검사.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const FILE = process.env.SIDEPANEL || path.join(__dirname, '..', 'sidepanel.js');
const src = fs.readFileSync(FILE, 'utf8');
function body(name) {
  const m = src.match(new RegExp(`\\n(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} 본문을 찾지 못함 (${FILE})`);
  return m[0];
}
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

const ME = { email: 'woosuk.jung@sap.com', sysId: 'fcd540e6db42bb0082154cb115961991', name: 'Woosuk Jung (I070866)' };
const LILY = '37a7c0aa1b4afb001ead7403dd4bcb49';
const FNS = ['splitWatch', 'isMeWatchEntry', 'watchListHasMe', 'pairWatchEntries', 'myWatchIdentity',
  'fetchWatchList', 'syncWatchUi', 'updateWatchList', 'toggleWatchSelf', 'removeFromWatchList', 'addToWatchList'];

function makeEnv(server) {
  // server: { [sysId]: { value, display } } — PATCH 시 value 갱신, display 는 sys_id→이름 매핑으로 재계산
  const NAMES = { [ME.sysId]: ME.name, [LILY]: 'Lily Gu (I076726)', 'u3': 'Third User (I000003)' };
  const patches = [];
  const env = {
    myEmail: ME.email, myUserId: ME.sysId, myUserName: ME.name,
    selectedCase: null, currentCases: [],
    getStr: (v) => (v && typeof v === 'object') ? (v.display_value || v.value || '') : (v || ''),
    t: (k) => k, alert: () => {}, showToast: () => {}, console: { warn() {}, log() {} },
    loadMyUser: async () => {},
    document: { querySelectorAll: () => [], querySelector: () => null, getElementById: () => null },
    itsmFetch: async (p) => {
      const pi = p.indexOf('__PATCH__');
      const sysId = p.match(/sn_customerservice_case\/([0-9a-z]+)/)[1];
      if (pi >= 0) {
        const bodyObj = JSON.parse(p.slice(pi + 9));
        patches.push({ sysId, watch_list: bodyObj.watch_list });
        server[sysId].value = bodyObj.watch_list;
        server[sysId].display = bodyObj.watch_list.split(',').filter(Boolean).map(x => NAMES[x] || x).join(', ');
        return { result: {} };
      }
      const all = /sysparm_display_value=all/.test(p);
      const w = server[sysId];
      return { result: { watch_list: all ? { value: w.value, display_value: w.display } : w.display } };
    },
  };
  const fns = new Function('env', `with (env) { ${FNS.map(body).join('\n')}; return { ${FNS.join(',')} }; }`)(env);
  return { env, fns, patches, server };
}

(async () => {
  console.log('[1] 나 판정 — 이메일·sys_id·표시이름 모두');
  {
    const { fns } = makeEnv({});
    t('표시값 "Woosuk Jung (I070866), Lily Gu (I076726)" → 나 포함', fns.watchListHasMe('Woosuk Jung (I070866), Lily Gu (I076726)', ME));
    t('raw sys_id 목록 → 나 포함', fns.watchListHasMe(`${ME.sysId},${LILY}`, ME));
    t('이메일 텍스트 → 나 포함', fns.watchListHasMe('woosuk.jung@sap.com, Lily Gu (I076726)', ME));
    t('대소문자 무시', fns.watchListHasMe('WOOSUK.JUNG@SAP.COM', ME));
    t('Lily 만 → 나 아님', !fns.watchListHasMe('Lily Gu (I076726)', ME));
    t('다른 woosuk.jung2@sap.com 은 나 아님(부분일치 금지)', !fns.watchListHasMe('woosuk.jung2@sap.com', ME));
    t('빈 목록 → false', !fns.watchListHasMe('', ME));
    const pairs = fns.pairWatchEntries(`${ME.sysId},${LILY}`, 'Woosuk Jung (I070866), Lily Gu (I076726)');
    t('raw/display 짝맞춤', pairs.length === 2 && pairs[1].raw === LILY && pairs[1].label === 'Lily Gu (I076726)');
    const mis = fns.pairWatchEntries(`${ME.sysId},${LILY}`, 'A, B, C');
    t('개수 불일치 시 label=raw 폴백', mis[1].label === LILY);
  }

  console.log('[2] 목록 👁 = 표시 전용(클릭 동작 없음, 2026-12-17 사용자 결정)');
  {
    const strip = (x) => x.replace(/(^|\s)\/\/.*$/gm, '$1');
    const code = strip(src);
    t('toggleWatch(목록 👁 클릭 토글) 제거', !/function toggleWatch\(/.test(code) && !/toggleWatch\(c/.test(code));
    t('👁 는 <span> (button 아님)', /<span class="watch-btn /.test(code) && !/<button class="watch-btn /.test(code));
    t("클릭 핸들러가 .watch-btn 을 가로채지 않음(케이스 열림)", !/closest\('\.watch-btn'\)/.test(code) && !/contains\('watch-btn'\)/.test(code));
    const { fns, env } = makeEnv({ s1: { value: `${ME.sysId},${LILY}`, display: 'Woosuk Jung (I070866), Lily Gu (I076726)' } });
    const c = { sys_id: 's1', watch_list: 'old' }; env.currentCases = [c];
    const ind = { classList: { _s: new Set(), toggle(x, on) { on ? this._s.add(x) : this._s.delete(x); }, contains(x) { return this._s.has(x); } }, setAttribute() {}, title: '' };
    env.document.querySelectorAll = () => [ind];
    fns.syncWatchUi('s1', { raw: `${ME.sysId},${LILY}`, display: 'Woosuk Jung (I070866), Lily Gu (I076726)' });
    t('패널 변경 후 목록 👁 표시 동기화(sys_id 참조도 켜짐)', ind.classList.contains('watching') && c.watch_list_raw === `${ME.sysId},${LILY}`);
  }

  console.log('[3] 패널 — 나 토글 / 다른 사람 삭제 / 검색 추가 모두 raw');
  {
    const { fns, patches, env } = makeEnv({ s1: { value: `${ME.sysId},${LILY}`, display: 'Woosuk Jung (I070866), Lily Gu (I076726)' } });
    env.selectedCase = { sys_id: 's1', watch_list: 'Woosuk Jung (I070866), Lily Gu (I076726)' };
    await fns.removeFromWatchList(LILY);
    t('Lily 삭제 PATCH = 내 sys_id 만', patches[0] && patches[0].watch_list === ME.sysId);
    t('삭제 후 selectedCase 표시/raw 동기화', env.selectedCase.watch_list === ME.name && env.selectedCase.watch_list_raw === ME.sysId);
    await fns.addToWatchList({ sysId: 'u3', email: 'third@sap.com', name: 'Third User (I000003)' });
    t('검색 추가 = sys_id 로', patches[1] && patches[1].watch_list === `${ME.sysId},u3`);
    await fns.addToWatchList({ sysId: 'u3', email: 'third@sap.com', name: 'Third User (I000003)' });
    t('이미 있으면 PATCH 안 함', patches.length === 2);
    await fns.toggleWatchSelf();
    t('나 해제 = u3 만 남음', patches[2] && patches[2].watch_list === 'u3');
    t('모든 PATCH 에 표시이름 없음', patches.every(p => !/\(I0/.test(p.watch_list)));
  }

  console.log('[4] 레거시 이메일 항목 보존');
  {
    const { fns, patches, env } = makeEnv({ s2: { value: `woosuk.jung@sap.com,${ME.sysId},ext@cust.com`, display: 'woosuk.jung@sap.com, Woosuk Jung (I070866), ext@cust.com' } });
    env.selectedCase = { sys_id: 's2', watch_list: '' };
    await fns.toggleWatchSelf();
    t('나(이메일+sys_id 중복) 해제 → 외부 이메일만 남음', patches[0] && patches[0].watch_list === 'ext@cust.com');
  }

  console.log('[5] 소스 가드');
  {
    const strip = (s) => s.replace(/(^|\s)\/\/.*$/gm, '$1');
    const code = strip(src);
    t("이메일 local-part 부분일치 판정 제거(split('@')[0] 로 watch 판정 금지)", !/watch[\s\S]{0,200}split\('@'\)\[0\]/.test(code.slice(code.indexOf('function buildCaseItemHtml'), code.indexOf('function buildCaseItemHtml') + 400)));
    t('패널 재조회는 display_value=all', /function fetchWatchList[\s\S]{0,400}sysparm_display_value=all/.test(code));
    t('loadMyUser 는 sys_id/name/email 확보', /sys_user\/\$\{uid\}\?sysparm_fields=sys_id,name,email/.test(code));
  }

  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
