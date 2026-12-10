// email-copy.js — 섹션 내용을 "메일 본문에 그대로 붙여넣을 수 있는" HTML 로 만든다 (2026-12-08)
//   화면 데이터(섹션/블록 객체)에서 직접 생성 — DOM 스크래핑 아님. 메일 클라이언트는 외부 CSS 를 버리므로 전부 인라인 스타일.
//   차트는 Chart.js canvas → PNG data URI 이미지(imgOf 콜백이 제공). 순수 문자열 생성이라 Node 테스트 가능.
(function (root) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const FONT = "font-family:-apple-system,'Segoe UI','Malgun Gothic',Arial,sans-serif;";
  const S = {
    wrap: `${FONT}font-size:13px;color:#1f2933;line-height:1.5;`,
    heading: 'font-size:16px;font-weight:700;color:#0b4f9c;margin:0 0 10px;',
    card: 'border:1px solid #d9dee5;border-radius:6px;padding:10px 12px;margin:0 0 12px;',
    title: 'font-size:14px;font-weight:700;margin:0 0 4px;color:#1f2933;',
    sub: 'font-size:12px;color:#5b6675;margin:0 0 8px;',
    kvTable: 'border-collapse:collapse;width:100%;margin:4px 0;',
    kvTd: 'padding:4px 8px;border-bottom:1px solid #eef1f4;font-size:12px;vertical-align:top;',
    kvVal: 'padding:4px 8px;border-bottom:1px solid #eef1f4;font-size:12px;text-align:right;font-weight:600;',
    text: 'font-size:12px;margin:4px 0;color:#1f2933;',
    table: 'border-collapse:collapse;margin:4px 0;font-size:12px;',
    th: 'border:1px solid #d9dee5;background:#f3f5f8;padding:3px 6px;text-align:left;',
    td: 'border:1px solid #d9dee5;padding:3px 6px;',
    img: 'display:block;max-width:100%;margin:4px 0 8px;border:0;',
    insight: 'background:#f3f0ff;border:1px solid #ddd3ff;border-radius:6px;padding:10px 12px;margin:0 0 12px;font-size:12px;',
    insightTitle: 'font-weight:700;color:#5b3cc4;margin:0 0 4px;',
    src: 'color:#5b6675;font-size:11px;margin-top:6px;',
    opp: 'border:1px solid #d9dee5;border-radius:6px;padding:8px 10px;margin:0 0 8px;font-size:12px;',
    badge: 'display:inline-block;background:#e6f0fb;color:#0b4f9c;border-radius:3px;padding:0 5px;font-size:10px;font-weight:700;margin-left:6px;',
    label: 'color:#5b6675;margin-right:4px;',
  };
  const TONE_COLOR = { ok: '#2e7d32', warn: '#d32f2f', caution: '#e67e00', danger: '#c62828', err: '#c62828' };

  function kvHtml(rows) {
    return `<table style="${S.kvTable}">` + (rows || []).map(r => {
      const color = r.tone && TONE_COLOR[r.tone] ? `color:${TONE_COLOR[r.tone]};` : '';
      return `<tr><td style="${S.kvTd}">${esc(r.label)}</td><td style="${S.kvVal}${color}">${esc(r.value)}</td></tr>`;
    }).join('') + '</table>';
  }
  // 셀은 문자열, 또는 { text, url } (url 있으면 메일에서도 클릭 가능한 링크 — 텍스트·href 모두 esc).
  function cellHtml(c) {
    if (c && typeof c === 'object' && c.url) {
      return `<td style="${S.td}"><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.text)}</a></td>`;
    }
    return `<td style="${S.td}">${esc(c && typeof c === 'object' ? c.text : c)}</td>`;
  }
  function tableHtml(b) {
    const head = (b.columns || []).map(c => `<th style="${S.th}">${esc(c)}</th>`).join('');
    const body = (b.rows || []).map(r => `<tr>${r.map(cellHtml).join('')}</tr>`).join('');
    return `<table style="${S.table}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }
  // section = {title, subtitle, blocks:[kv|text|table|chart]}; imgOf(block) → data URI 또는 null
  //   opts.skipText: 이 정규식에 맞는 text 블록은 제외(예: "(클릭하여 상세)" 같은 화면 전용 안내)
  function sectionToEmailHtml(section, imgOf, opts = {}) {
    if (!section) return '';
    let h = `<div style="${S.card}">`;
    if (section.title) h += `<div style="${S.title}">${esc(section.title)}</div>`;
    if (section.subtitle) h += `<div style="${S.sub}">${esc(section.subtitle)}</div>`;
    (section.blocks || []).forEach(b => {
      if (!b) return;
      if (b.kind === 'kv') h += kvHtml(b.rows);
      // contractCard: 계약 1건 카드. 메일엔 헤더+메트릭+기간+Order 를 kv 행들로 펼쳐 포함(화면 카드와 동일 정보).
      else if (b.kind === 'contractCard') {
        const metrics = [b.qty ? `Qty ${b.qty}` : '', `ACV ${b.acv}`, `TCV ${b.tcv}`].filter(Boolean).join(' · ');
        const period = `${b.period}${b.badge ? ' · ' + b.badge.text : ''}`;
        const rows = [
          { label: b.name, value: metrics },
          { label: '기간', value: period, tone: b.badge ? b.badge.tone : undefined },
        ];
        if (b.order) rows.push({ label: 'Order', value: b.order });
        if (b.initialOrder) rows.push({ label: 'Initial Order', value: b.initialOrder });
        h += kvHtml(rows);
      }
      else if (b.kind === 'text') { if (!(opts.skipText && opts.skipText.test(b.text || ''))) h += `<div style="${S.text}">${esc(b.text)}</div>`; }
      else if (b.kind === 'table') h += tableHtml(b);
      else if (b.kind === 'chart') {
        const src = typeof imgOf === 'function' ? imgOf(b) : null;
        if (src && /^data:image\/png;base64,/.test(src)) {
          const w = b.compact ? 360 : 460;
          h += `<img src="${src}" width="${w}" style="${S.img}" alt="${esc((b.series && b.series[0] && b.series[0].label) || 'chart')}">`;
        }
      }
    });
    return h + '</div>';
  }
  function insightToEmailHtml(lines, source) {
    if (!Array.isArray(lines) || !lines.length) return '';
    return `<div style="${S.insight}"><div style="${S.insightTitle}">✨ AI Insight</div>`
      + lines.map(l => `<div>• ${esc(l)}</div>`).join('')
      + (source ? `<div style="${S.src}">${esc(source)}</div>` : '') + '</div>';
  }
  // o = {id, url, type, desc, drm, status, acv, yq, closing}
  function oppToEmailHtml(o) {
    const id = o.id ? (o.url ? `<a href="${esc(o.url)}" style="color:#0b4f9c;font-weight:700;">${esc(o.id)}</a>` : `<b>${esc(o.id)}</b>`) : '-';
    const f = (k, v) => `<span style="${S.label}">${esc(k)}</span>${esc(v || '-')}`;
    // 값 있는 필드만 넣는 선택적 라인(결측은 생략 — 화면 방어 렌더와 동일).
    const line = (pairs) => {
      const cells = pairs.filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => f(k, v));
      return cells.length ? `<div>${cells.join('&nbsp;&nbsp;')}</div>` : '';
    };
    const phaseBadge = o.phase ? `<span style="${S.badge}">${esc(o.phase)}</span>` : '';
    // drmCell 은 원문 문자열로 조합 — 최종 출력(line→f→esc)에서 한 번만 이스케이프(이중이스케이프 방지).
    const drmCell = o.drm ? (o.dealScore ? `${o.drm} · ${o.dealScore}` : o.drm) : '';
    return `<div style="${S.opp}"><div>${id}<span style="${S.badge}">${esc(o.type || '')}</span>${phaseBadge}</div>`
      + `<div style="margin:2px 0;">${esc(o.desc || '-')}</div>`
      + line([['ACV', o.acv], ['Closing', o.closing], ['YQ', o.yq]])
      + line([['DRM', drmCell], ['Status', o.status]])
      + line([['Owner', o.owner], ['Origin', o.origin]])
      + line([['Upside', o.upside], ['aDRM', o.adrm]])
      + `</div>`;
  }
  function wrapEmail(inner, heading) {
    return `<div style="${S.wrap}">` + (heading ? `<div style="${S.heading}">${esc(heading)}</div>` : '') + inner + '</div>';
  }
  // 일반 텍스트 판(메모장·텍스트 메일용): 태그 제거 + 줄바꿈 정리
  function htmlToPlain(html) {
    return String(html || '')
      .replace(/<img[^>]*>/gi, '[chart]\n')
      .replace(/<\/(div|tr|p)>/gi, '\n').replace(/<\/t[dh]>/gi, '\t').replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  const api = { sectionToEmailHtml, insightToEmailHtml, oppToEmailHtml, wrapEmail, htmlToPlain, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EmailCopy = api;
})(typeof self !== 'undefined' ? self : this);
