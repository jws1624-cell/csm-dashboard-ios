'use strict';
// test-i18n-prelude.js — 함수 추출 테스트용 i18n 전주부: sidepanel.js 의 STRINGS(+STRINGS_X 병합)·t·tf·localizeError 를
//   그대로 꺼내 new Function 안에 넣는다(실제 문구로 검증). withLang 이 주어지면 _uiLang 도 선언.
function i18nPrelude(src, withLang) {
  const a = src.indexOf('const STRINGS = {');
  const b = src.indexOf('function t(key) {');
  const c = src.indexOf('\n}\n', src.indexOf('function localizeError(')) + 3;
  if (a < 0 || b < 0 || c < 3) throw new Error('i18n 블록을 찾지 못함');
  let block = src.slice(a, c);
  // 블록 안에 이미 `let _uiLang = 'ko';` 가 있다 — 언어 지정 시 그 초기값만 바꾼다. 미지정(외부 선언)이면 선언을 제거.
  block = withLang ? block.replace(/let _uiLang = '[a-z]+';/, `let _uiLang = ${JSON.stringify(withLang)};`)
                   : block.replace(/let _uiLang = '[a-z]+';/, '');
  return block;
}
module.exports = { i18nPrelude };
