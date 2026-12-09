'use strict';
// email-copy.test.js — 섹션 메일 복사(서식 유지 HTML + 차트 이미지) (2026-12-08)
const fs = require('fs');
const path = require('path');
const IS_IOS = fs.existsSync(path.join(__dirname, '..', 'popup.html'));
const root = IS_IOS ? path.join(__dirname, '..') : path.join(__dirname, 'sidepanel');
const EC = require(path.join(root, 'email-copy.js'));
const sp = fs.readFileSync(path.join(root, 'sidepanel.js'), 'utf8');
const html = fs.readFileSync(path.join(root, IS_IOS ? 'popup.html' : 'index.html'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

console.log('[1] 섹션 → 메일 HTML');
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const sec = { title: '계약 — Database Cloud', subtitle: 'SA 합계 €1', blocks: [
  { kind: 'kv', rows: [{ label: '합계', value: 'ACV €307,685 · TCV €430,045', tone: 'ok' }, { label: 'SAP HANA <b>', value: 'Qty 3,814' }] },
  { kind: 'text', text: '계약 4건 (클릭하여 상세)' },
  { kind: 'text', text: 'SAP BDC · €18,497' },
  { kind: 'chart', series: [{ label: 'BDC' }] },
  { kind: 'chart', compact: true, series: [{ label: 'mini' }] },
  { kind: 'table', columns: ['Month', 'Used'], rows: [['2026-10', '1,200']] } ] };
let img = 0;
const out = EC.sectionToEmailHtml(sec, (b) => (img++ === 0 ? PNG : 'javascript:alert(1)'), { skipText: /클릭하여/ });
t('제목·부제·kv 값 포함', out.includes('계약 — Database Cloud') && out.includes('SA 합계 €1') && out.includes('ACV €307,685 · TCV €430,045'));
t('kv 는 2열 표 + 인라인 스타일', /<table style="[^"]+"><tr><td style="[^"]+">합계<\/td><td style="[^"]*color:#2e7d32;/.test(out));
t('HTML 이스케이프(라벨의 <b>)', out.includes('SAP HANA &lt;b&gt;') && !out.includes('SAP HANA <b>'));
t('화면 전용 안내("클릭하여 상세") 제외', !out.includes('클릭하여'));
t('일반 텍스트 블록은 포함', out.includes('SAP BDC · €18,497'));
t('차트 = PNG data URI 이미지(메인 460px)', out.includes(`<img src="${PNG}" width="460"`));
t('PNG data URI 가 아닌 src 는 버림(주입 방지)', !out.includes('javascript:'));
t('표 블록 포함', out.includes('<th style=') && out.includes('2026-10'));
t('외부 CSS class 없음(메일 클라이언트용 인라인만)', !/class="/.test(out));

console.log('[2] Opp / Insight / 래퍼 / 텍스트판');
const opp = EC.oppToEmailHtml({ id: '306426721', url: 'https://x/#/Opportunity/306426721', type: 'Cloud', desc: 'CR13 <x>', drm: 'Upside', status: 'In process', acv: '€649,021.63', yq: '2026-Q4', closing: '2026-12-18' });
t('Opp: ID 링크·타입·필드 전부', /<a href="https:\/\/x\/#\/Opportunity\/306426721"[^>]*>306426721<\/a>/.test(opp) && opp.includes('Cloud') && opp.includes('€649,021.63') && opp.includes('2026-Q4') && opp.includes('2026-12-18'));
t('Opp: 설명 이스케이프', opp.includes('CR13 &lt;x&gt;'));
// 확장필드(owner/origin/phase/dealScore/upside/adrm) 포함 + DRM·Score 이중이스케이프 방지
const opp2 = EC.oppToEmailHtml({ id: '1', url: 'https://x/1', type: 'Cloud', desc: 'd', drm: 'Upside & More', dealScore: '100', status: 'In process', acv: '€100', closing: '2026-12-31', owner: 'Alice Lee', origin: 'Campaign', phase: 'E - Consider', upside: '€72,612 (71.8%)', adrm: '€0 (0%)' });
t('Opp: 확장필드 표시', opp2.includes('Alice Lee') && opp2.includes('Campaign') && opp2.includes('E - Consider') && opp2.includes('71.8%'));
t('Opp: DRM·Score 단일 이스케이프(이중 아님)', opp2.includes('Upside &amp; More · 100') && !opp2.includes('&amp;amp;'));
const ins = EC.insightToEmailHtml(['첫 줄입니다.', '둘째 줄입니다.'], '근거: ONE360');
t('Insight: 제목·줄·근거', ins.includes('AI Insight') && ins.includes('• 첫 줄입니다.') && ins.includes('근거: ONE360'));
t('Insight 없음 → 빈 문자열', EC.insightToEmailHtml([], 'x') === '');
const w = EC.wrapEmail(out, 'LG Innotek — Contract');
t('래퍼: 머리글 + 본문', w.startsWith('<div style=') && w.includes('LG Innotek — Contract'));
const plain = EC.htmlToPlain(w);
t('텍스트판: 태그 없음, 값 유지, 차트는 [chart]', !/<(div|table|tr|td|img|span|a)\b/i.test(plain) && plain.includes('ACV €307,685') && plain.includes('[chart]') && plain.includes('SAP HANA <b>'));

console.log('[3] 배선');
t('스크립트 로드', /<script src="email-copy\.js"><\/script>/.test(html));
t('클립보드: text/html + text/plain 동시 기록 + execCommand 폴백', /'text\/html': new Blob/.test(sp) && /'text\/plain': new Blob/.test(sp) && /execCommand\('copy'\)/.test(sp));
t('renderSection: section.copyable → 복사 버튼(드릴다운 클릭 전파 차단)', /if \(section\.copyable\)/.test(sp) && /e\.stopPropagation\(\)/.test(sp));
t('Contract 루트 섹션 copyable', /group: 'contract',\s*sa,\s*copyable: true/.test(sp));
t('Opp 카드마다 복사 버튼', /\.opp-item\[data-copy-idx\]/.test(sp) && /EmailCopy\.oppToEmailHtml\(o\)/.test(sp));
t('AI Insight 카드 우상단 = 탭 전체 복사(Insight + 섹션 + 차트)', /card\.appendChild\(makeCopyButton\(/.test(sp) && /EmailCopy\.insightToEmailHtml\(card\._lines/.test(sp));
t('차트 canvas 참조는 비열거(JSON 직렬화 무해)', /defineProperty\(block, '_canvas', \{ value: canvas, enumerable: false/.test(sp));
t('복사 문구 다국어', /copyForMail:/.test(sp) && /copiedForMail:/.test(sp));
console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
