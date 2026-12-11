// 섹션 오류 표시 통일(ext v1.53.14~15 이식, 2026-12-11): ONE360 섹션 6곳 공통 renderSectionError
//   (⚠️ {섹션} 조회 실패 + 번역된 원인 박스 + [재시도]). Opp 미번역·escHtml 누락(XSS) 제거.
const fs = require('fs'); const path = require('path');
let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ FAIL:', name); } }
const sp = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.css'), 'utf8');

const h = sp.match(/function renderSectionError\([\s\S]*?\n\}/); const hb = h ? h[0] : '';
t('renderSectionError 존재', !!h);
t('localizeError + escHtml 경유', /escHtml\(localizeError\(/.test(hb));
t('제목 sectionLoadFailed', /tf\('sectionLoadFailed'/.test(hb));
t('ITSM 오류와 같은 구조', /error-state section-error/.test(hb) && /error-title/.test(hb) && /error-detail/.test(hb));
t('[재시도] = t(retry) + btn-ghost', /t\('retry'\)/.test(hb) && /btn-ghost btn-sm/.test(hb) && /addEventListener\('click'/.test(hb));
const sites = { loadOpp: 'Opp', loadContract: 'Contract', loadCACV: 'cACV', loadAI360: 'AI360', loadDowntime: 'Downtime', loadConsumption: 'Consumption' };
for (const [fn, label] of Object.entries(sites)) {
  const m = sp.match(new RegExp(`async function ${fn}\\(\\)[\\s\\S]*?\\n\\}\\n`)); const b = m ? m[0] : '';
  t(`${fn}: renderSectionError(…'${label}'…, ${fn})`, new RegExp(`renderSectionError\\([^;]*'${label}',\\s*\\w+,\\s*${fn}\\)`).test(b));
}
t('Opp 원문 노출(escHtml 없음) 제거', !/Opp 로드 실패: \$\{e\.message\}/.test(sp));
const rai = sp.match(/function renderAI360\(\)[\s\S]*?\n\}\n/);
t('AI360 전부 실패 → 원인 보관', /settled\.every\(x => x\.status === 'rejected'\)\) data\.err =/.test(sp));
t('renderAI360: 전부 실패 → 공통 UI', rai && /_ai360All\.err\)\s*\{\s*renderSectionError\([\s\S]{0,120}'AI360', _ai360All\.err, loadAI360\)/.test(rai[0]));
const rdt = sp.match(/function renderDowntime\(\)[\s\S]*?\n\}\n/);
t('renderDowntime: 실패 캐시 → 공통 UI', rdt && /if \(failed\)[\s\S]{0,200}renderSectionError\(body, 'Downtime',[^;]*loadDowntime\)/.test(rdt[0]));
t('sectionLoadFailed ×4', (sp.match(/sectionLoadFailed:/g) || []).length === 4);
t('.section-error CSS', /\.section-error \{/.test(css));
console.log(`\nsection-error-unified(iOS): ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
