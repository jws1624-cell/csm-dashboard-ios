'use strict';
// contract-ux.test.js (iOS) — Chrome 의 Contract 탭 UX 개선을 iOS 로 포팅.
//   드릴다운 제거 → 2줄 카드(제품명+칩 / 기간·D-nn + Order·Initial). 만료 배지 노랑 1단계.
//   Order/Initial 은 ICP 딥링크(target=_blank, Opp 링크와 동일 동작). 수량 칩 폭 고정 정렬.
//   순수 헬퍼: contractExpiryBadge / contractAcv / contractTcv / sortContractsByExpiry / contractOrderUrl.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }

function load(fnName) {
  const re = new RegExp(`function ${fnName}\\([\\s\\S]*?\\n\\}`);
  const m = sp.match(re);
  assert.ok(m, `${fnName} 정의 필요`);
  const consts = [];
  const icp = sp.match(/const CONTRACT_ICP_BASE = [^\n]+/);
  if (icp) consts.push(icp[0]);
  const ctx = {};
  vm.runInNewContext(consts.join('\n') + '\n' + m[0] + `\nthis.fn = ${fnName};`, ctx);
  return ctx.fn;
}

console.log('[1] contractExpiryBadge — 노랑 1단계');
{
  const fn = load('contractExpiryBadge');
  const today = '2026-01-01';
  const b = fn('2026-04-01', today);
  t('≤180일 → caution(노랑), D-nn 텍스트만', b && b.tone === 'caution' && /^D-\d+$/.test(b.text));
  t('D-120 노랑', fn('2026-05-01', today).tone === 'caution');
  t('D-180 노랑', fn('2026-06-30', today).tone === 'caution');
  t('아주 임박해도 warn(빨강) 아님', (fn('2026-01-05', today).tone || '') !== 'warn');
  t('D-181 배지 없음', fn('2026-07-01', today) === null);
  t('먼 미래 null', fn('2027-01-01', today) === null);
  t('이미 만료 null', fn('2025-12-01', today) === null);
  t('빈값 null', fn('', today) === null);
  t('물음표 null', fn('?', today) === null);
  const d0 = fn('2026-01-01', '2026-01-01');
  t('D-0 노랑', d0 && d0.tone === 'caution' && d0.text === 'D-0');
}

console.log('[2] contractAcv / contractTcv — 0 보존(??)');
{
  const acv = load('contractAcv'), tcv = load('contractTcv');
  t('ACV 0 유효(결측 오판 X)', acv({ Active_ACV_Restricted: 0, ACV: 999 }) === 0);
  t('ACV Active 없으면 ACV', acv({ ACV: 500 }) === 500);
  t('ACV 둘 다 없으면 0', acv({}) === 0);
  t('TCV 0 보존', tcv({ TCV_Restricted: 0, TCV: 999 }) === 0);
  t('TCV 폴백', tcv({ TCV: 700 }) === 700);
}

console.log('[3] sortContractsByExpiry — 임박 먼저, 빈 날짜 뒤로');
{
  const fn = load('sortContractsByExpiry');
  const out = fn([
    { v: { Contract_End_Date_Item_: '2026-12-01' } },
    { v: { Contract_End_Date_Item_: '' } },
    { v: { Contract_End_Date_Item_: '2026-03-01' } },
    { v: { Contract_End_Date_Item_: '2026-07-01' } },
  ]);
  const dates = out.map(x => x.v.Contract_End_Date_Item_);
  t('가장 임박 먼저', dates[0] === '2026-03-01');
  t('중간', dates[1] === '2026-07-01' && dates[2] === '2026-12-01');
  t('빈 날짜 맨 뒤', dates[3] === '');
}

console.log('[4] contractOrderUrl — ICP 딥링크(one360-extract 템플릿)');
{
  const fn = load('contractOrderUrl');
  const u1 = fn('240560798', 'order');
  t('일반 숫자 → ERP_PC', /crm-object-keyname=ERP_PC/.test(u1) && /crm-object-value=240560798/.test(u1));
  t('ICP 호스트+타입', /^https:\/\/icp\.hec\.net\.sap\//.test(u1) && /crm-object-type=BT156_PRVC/.test(u1));
  const u2 = fn('0012345', 'order');
  t('앞 0 2개+ → CRM_PC, 값 원본', /crm-object-keyname=CRM_PC/.test(u2) && /crm-object-value=0012345/.test(u2));
  const ui = fn('63700582', 'initial');
  t('Initial → CRM_PC + 10자리 zero-pad', /crm-object-keyname=CRM_PC/.test(ui) && /crm-object-value=0063700582/.test(ui));
  t('빈/없음 → 링크 없음', fn('', 'order') === '' && fn(null, 'initial') === '');
}

console.log('[5] 소스 가드 — renderContract 재작성');
{
  const start = sp.indexOf('function renderContract()');
  const next = sp.indexOf('\nasync function loadCACV', start);
  const f = sp.slice(start, next > start ? next : start + 4500);
  t('드릴다운(detail) 제거', !/detail:\s*\{/.test(f));
  t('만료 배지·정렬 헬퍼 사용', /contractExpiryBadge\(/.test(f) && /sortContractsByExpiry\(/.test(f));
  t('ACV 안전추출(|| 오판 제거)', /contractAcv\(/.test(f) && !/Active_ACV_Restricted \|\| c\.ACV/.test(f));
  t('contractCard 블록', /kind:\s*'contractCard'/.test(f));
  t('Order/Initial URL 구성', /contractOrderUrl\(c\.Order, 'order'\)/.test(f) && /contractOrderUrl\(c\.InitialOrder, 'initial'\)/.test(f));
  t('상태(Status) 제거', !/c\.Status/.test(f));
  t('Type(SalesDocumentType) 제거', !/SalesDocumentType/.test(f));
  t('SA 그룹 복사 유지', /copyable:\s*true/.test(f));
}

console.log('[6] 소스 가드 — renderContractCardBlock + switch + CSS');
{
  t('renderBlock 에 contractCard 분기', /case 'contractCard':/.test(sp));
  t('renderContractCardBlock 정의', /function renderContractCardBlock\(/.test(sp));
  const rs = sp.indexOf('function renderContractCardBlock(');
  const rn = sp.indexOf('\nfunction ', rs + 10);
  const rf = sp.slice(rs, rn > rs ? rn : rs + 3000);
  t('제품명+칩 같은 head 줄(2줄 압축)', /head\.appendChild\(nameEl\)[\s\S]*head\.appendChild\(chips\)/.test(rf));
  t('제품명 ellipsis title', /nameEl\.title = block\.name/.test(rf));
  t('수량 칩', /contract-chip-qty/.test(rf));
  t('Qty 없으면 placeholder', /contract-chip-empty/.test(rf));
  t('D-nn 기간 줄 인라인', /contract-dday/.test(rf));
  t('Order 링크 새 창', /target="_blank"/.test(rf) && /block\.orderUrl/.test(rf));
  t('별도 기간 줄 제거(meta 통합)', !/contract-card-period/.test(rf));

  const css = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.css'), 'utf8');
  t('카드 컨테이너 CSS', /\.contract-card\s*\{/.test(css));
  t('제품명 ellipsis', /\.contract-card-name[^}]*text-overflow:\s*ellipsis/.test(css));
  t('제품명 flex:1', /\.contract-card-name[^}]*flex:\s*1/.test(css));
  t('Qty 칩 폭 고정', /\.contract-chip-qty[^}]*min-width/.test(css));
  t('ACV 칩 폭 고정', /\.contract-chip-acv[^}]*min-width/.test(css));
  t('placeholder 투명', /\.contract-chip-empty[^}]*background:\s*transparent/.test(css));
  // iOS 는 --card-bg 없음 → .contract-card 배경이 --surface 이고 --card-bg 아님
  const cardCss = (css.match(/\.contract-card\s*\{[^}]*\}/) || [''])[0];
  t('iOS 카드 배경 --surface(--card-bg 아님)', /var\(--surface/.test(cardCss) && !/--card-bg/.test(cardCss));
}

console.log('[7] 소스 가드 — EmailCopy contractCard + caution 톤 (email-copy.js)');
{
  const ec = fs.readFileSync(path.join(__dirname, '..', 'email-copy.js'), 'utf8');
  t('sectionToEmailHtml 에 contractCard 분기', /b\.kind === 'contractCard'/.test(ec));
  const tc = ec.match(/const TONE_COLOR = \{[^}]*\}/);
  t('TONE_COLOR 에 caution', tc && /caution:\s*'#[0-9a-fA-F]{6}'/.test(tc[0]));
}

console.log('[8] 소스 가드 — renderKvBlock caution 톤 parity');
{
  const ks = sp.indexOf('function renderKvBlock(');
  const kn = sp.indexOf('\nfunction ', ks + 10);
  const kf = sp.slice(ks, kn > ks ? kn : ks + 1500);
  t('renderKvBlock 에 caution 톤', /caution/.test(kf));
}

console.log(`\n결과: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
