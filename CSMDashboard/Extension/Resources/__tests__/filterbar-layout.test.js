'use strict';
// filterbar-layout.test.js — 필터 영역 2줄 절약 + 언어 선적용 (2026-12-08)
const fs = require('fs');
const path = require('path');
const IS_IOS = fs.existsSync(path.join(__dirname, '..', 'popup.html'));
const root = IS_IOS ? path.join(__dirname, '..') : path.join(__dirname, 'sidepanel');
const html = fs.readFileSync(path.join(root, IS_IOS ? 'popup.html' : 'index.html'), 'utf8');
const sp = fs.readFileSync(path.join(root, 'sidepanel.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const row = (html.match(/<div class="filter-row search-row">([\s\S]*?)<\/div>/) || [])[1] || '';
t('1행: 검색창 + 기간 + 조회 + 건수', /id="accountInput"/.test(row) && /id="periodSelect"/.test(row) && /id="btnSearch"/.test(row) && /id="resultCount"/.test(row));
t('필터는 value 로 동작(State 숫자·Component 키·기간 일수)', /class="status-chk" value="2"/.test(html) && /class="comp-chk" value="BDC"/.test(html) && /<option value="90"/.test(html));
{ // iOS 도 Contract(Current/Future) 필터(2026-12-08 사용자 보고: iOS 에 없음)
  const comp = (html.match(/<span class="filter-label">Component:<\/span>([\s\S]*?)<\/div>/) || [])[1] || '';
  t('3행: Component + Contract 한 줄', /comp-chk/.test(comp) && /Contract:/.test(comp) && /pcf-chk/.test(comp));
  t('Contract 필터는 Item_Past_Current_Future 값으로 동작 + 변경 시 재렌더', /selectedPcf\(\)/.test(sp) && /Item_Past_Current_Future/.test(sp) && /querySelectorAll\('\.pcf-chk'\)\.forEach/.test(sp));
}
const init = sp.slice(sp.indexOf('async function init() {'), sp.indexOf('async function init() {') + 900);
t('init 맨 앞에서 언어 적용(applyI18n) + 1.5초 안전 타임아웃', /applyI18n\(\)/.test(init) && /setTimeout\(res, 1500\)/.test(init));
t('건수 표기 하드코딩 없음(console 로그 제외)', !sp.split('\n').some(l => /\.length\}건`/.test(l) && !/console\./.test(l)));
// Codex 3차 리뷰 반영
const acf = sp.slice(sp.indexOf('async function applyComponentFilter'), sp.indexOf('async function applyComponentFilter') + 1600);
t('State 필터: state_code 가 숫자 코드면 코드 비교, 아니면(display_value 라벨) 라벨 비교', /if \(\/\^\\d\+\$\/\.test\(code\)\) return stateCodes\.includes\(code\);/.test(acf));
const ai = sp.slice(sp.indexOf('function applyI18n()'), sp.indexOf('function applyI18n()') + 700);
t('applyI18n: 자식 요소(배지) 보존 — 첫 텍스트 노드만 교체', /el\.children && el\.children\.length/.test(ai));
t('언어 직접 변경 후 늦은 저장소 콜백이 덮어쓰지 않음(_uiLangUserSet)', /_uiLangUserSet = true;/.test(sp) && (sp.match(/if \(!_uiLangUserSet\)|if \(_uiLangUserSet\) return;/g) || []).length >= 2);
t('언어 변경 시 보던 cACV/Consumption 재렌더(AI Insight 새 언어 재요청)', /_uiLangUserSet = true;[\s\S]{0,400}renderCACV\(\)[\s\S]{0,200}renderConsumption\(\)/.test(sp));
t('searchError·cacheAuthFailToast 키 존재', /searchError: '검색 오류'/.test(sp) && /cacheAuthFailToast:/.test(sp));
t('오류 화면 상세도 localizeError', /split\('\\n'\)\.map\(localizeError\)/.test(sp));
console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
