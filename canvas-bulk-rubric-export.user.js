// ==UserScript==
// @name         Canvas: Bulk Rubric Export
// @namespace    mschurmann
// @version      1.9
// @description  From the Gradebook, export rubric scores for many assignments at once (same CSV layout as the SpeedGrader rubric export), bundled into one zip.
// @match        https://*/courses/*/gradebook
// @match        https://*/courses/*/gradebook?*
// @match        https://*/courses/*/gradebook#*
// @exclude      https://*/courses/*/gradebook/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js
// @downloadURL  https://mschurmann1.github.io/webwork_canvas_grades/canvas-bulk-rubric-export.user.js
// @updateURL    https://mschurmann1.github.io/webwork_canvas_grades/canvas-bulk-rubric-export.user.js
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // Gradebook only: never on SpeedGrader or any other page under /gradebook/.
  if (!/^\/courses\/\d+\/gradebook\/?$/.test(location.pathname)) return;
  const courseId = (location.pathname.match(/\/courses\/(\d+)/) || [])[1];
  if (!courseId) return;

  const DEFAULT_FILTER = 'UPLOAD';
  const STORE_KEY = 'bulkRubricExportFilter';

  // ---------- Canvas API helpers ----------

  async function getJSON(url) {
    const res = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const text = (await res.text()).replace(/^while\(1\);/, '');
    return { data: JSON.parse(text), link: res.headers.get('Link') || '' };
  }

  // Follows Canvas pagination (Link: <...>; rel="next").
  async function getAll(url) {
    const out = [];
    let next = url;
    while (next) {
      const { data, link } = await getJSON(next);
      out.push(...data);
      const m = link.split(',').find((p) => /rel="next"/.test(p));
      next = m ? m.match(/<([^>]+)>/)[1] : null;
    }
    return out;
  }

  // ---------- CSV building ----------

  const csvCell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csvRow = (arr) => arr.map(csvCell).join(',');

  const num = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toString());

  function buildCsv(assignment, submissions) {
    const criteria = assignment.rubric || [];
    const header = ['Student Name', 'Student ID', 'Posted Score', 'Attempt Number', 'Comments'];
    criteria.forEach((c) => header.push(`Rating: ${c.description}`, `Points: ${c.description}`));
    const lines = [csvRow(header)];

    const sorted = submissions
      .filter((s) => s.user)
      .sort((a, b) => (a.user.sortable_name || '').localeCompare(b.user.sortable_name || ''));

    for (const sub of sorted) {
      const u = sub.user;
      const row = [
        u.name,
        u.login_id || u.sis_user_id || '',
        num(sub.score ?? 0),
        num(sub.attempt),
        (sub.submission_comments || []).map((c) => c.comment).filter(Boolean).join(' | '),
      ];
      const ra = sub.rubric_assessment;
      if (ra) {
        for (const c of criteria) {
          const a = ra[c.id] || {};
          let rating = '';
          if (a.rating_id) {
            const r = (c.ratings || []).find((x) => x.id === a.rating_id);
            rating = r ? r.description : '';
          }
          if (!rating && a.points !== undefined && a.points !== null) {
            const r = (c.ratings || []).find((x) => Number(x.points) === Number(a.points));
            rating = r ? r.description : '';
          }
          row.push(rating, num(a.points));
        }
      }
      lines.push(csvRow(row));
    }
    return lines.join('\r\n') + '\r\n';
  }

  // Matches the SpeedGrader export naming: "Assignment (Course)" with every run of
  // non letters/digits turned into a single underscore.
  const safeName = (s) => s.replace(/[^A-Za-z0-9]+/g, '_');

  // ---------- UI ----------

  function makePanel(courseName, assignments) {
    const panel = document.createElement('div');
    Object.assign(panel.style, {
      position: 'fixed', right: '16px', bottom: '16px', zIndex: 99999, width: '380px',
      background: '#fff', border: '1px solid #c7cdd1', borderRadius: '8px',
      boxShadow: '0 4px 14px rgba(0,0,0,0.2)', fontSize: '13px', display: 'none',
    });

    const head = document.createElement('div');
    Object.assign(head.style, { padding: '10px 12px', borderBottom: '1px solid #e5e5e5', fontWeight: '700' });
    head.textContent = 'Bulk Rubric Export';
    panel.appendChild(head);

    const body = document.createElement('div');
    body.style.padding = '10px 12px';
    panel.appendChild(body);

    const filter = document.createElement('input');
    filter.type = 'text';
    filter.placeholder = 'Filter assignment names';
    try { filter.value = localStorage.getItem(STORE_KEY) ?? DEFAULT_FILTER; } catch (e) { filter.value = DEFAULT_FILTER; }
    Object.assign(filter.style, { width: '100%', boxSizing: 'border-box', padding: '5px 7px', marginBottom: '6px' });
    body.appendChild(filter);

    const controls = document.createElement('div');
    controls.style.marginBottom = '6px';
    const selAll = document.createElement('a'); selAll.href = '#'; selAll.textContent = 'Select all shown';
    const selNone = document.createElement('a'); selNone.href = '#'; selNone.textContent = 'Clear';
    selNone.style.marginLeft = '12px';
    controls.append(selAll, selNone);
    body.appendChild(controls);

    const list = document.createElement('div');
    Object.assign(list.style, { maxHeight: '260px', overflowY: 'auto', border: '1px solid #eee', padding: '4px 6px' });
    body.appendChild(list);

    const rows = assignments.map((a) => {
      const label = document.createElement('label');
      Object.assign(label.style, { display: 'block', padding: '2px 0', cursor: 'pointer' });
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.style.marginRight = '6px';
      label.append(cb, a.name);
      list.appendChild(label);
      return { a, cb, label };
    });

    const go = document.createElement('button');
    go.type = 'button';
    Object.assign(go.style, {
      marginTop: '8px', width: '100%', padding: '9px', fontWeight: '700', color: '#fff',
      background: '#0c2340', border: 'none', borderRadius: '6px', cursor: 'pointer',
    });
    body.appendChild(go);

    const status = document.createElement('div');
    Object.assign(status.style, { marginTop: '6px', color: '#555', whiteSpace: 'pre-wrap' });
    body.appendChild(status);

    const visible = () => rows.filter((r) => r.label.style.display !== 'none');
    const chosen = () => rows.filter((r) => r.cb.checked);
    const updateButton = () => {
      const n = chosen().length;
      go.textContent = n ? `Export ${n} rubric${n === 1 ? '' : 's'} as zip` : 'Select assignments';
      go.disabled = !n;
      go.style.opacity = n ? '1' : '0.5';
    };
    const applyFilter = () => {
      const q = filter.value.trim().toLowerCase();
      try { localStorage.setItem(STORE_KEY, filter.value); } catch (e) { /* ignore */ }
      rows.forEach((r) => { r.label.style.display = !q || r.a.name.toLowerCase().includes(q) ? 'block' : 'none'; });
    };

    filter.addEventListener('input', applyFilter);
    selAll.addEventListener('click', (e) => { e.preventDefault(); visible().forEach((r) => { r.cb.checked = true; }); updateButton(); });
    selNone.addEventListener('click', (e) => { e.preventDefault(); rows.forEach((r) => { r.cb.checked = false; }); updateButton(); });
    rows.forEach((r) => r.cb.addEventListener('change', updateButton));
    applyFilter();
    updateButton();

    go.addEventListener('click', async () => {
      const picks = chosen().map((r) => r.a);
      go.disabled = true;
      const zip = new JSZip();
      const failures = [];
      for (let i = 0; i < picks.length; i++) {
        const a = picks[i];
        status.textContent = `Fetching ${i + 1} of ${picks.length}: ${a.name}`;
        try {
          const subs = await getAll(
            `/api/v1/courses/${courseId}/assignments/${a.id}/submissions` +
            '?include[]=rubric_assessment&include[]=user&include[]=submission_comments&per_page=100'
          );
          zip.file(`${safeName(`${a.name} (${courseName})`)}.csv`, buildCsv(a, subs));
        } catch (err) {
          failures.push(`${a.name}: ${err.message}`);
          console.warn('[Bulk rubric export]', a.name, err);
        }
      }
      const saved = picks.length - failures.length;
      if (saved) {
        status.textContent = 'Building zip…';
        const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${safeName(courseName)}_rubric_exports.zip`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
      status.textContent = failures.length
        ? `Saved ${saved}. Failed ${failures.length}:\n${failures.join('\n')}`
        : `Saved ${saved} rubric export${saved === 1 ? '' : 's'} in one zip.`;
      updateButton();
    });

    document.body.appendChild(panel);
    return panel;
  }

  const FLOAT_STYLE = { position: 'fixed', right: '16px', bottom: '16px', left: 'auto', top: 'auto', marginLeft: '0' };

  function makeToggle(panel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Bulk Rubric Export';
    Object.assign(btn.style, {
      zIndex: 99998, padding: '7px 12px', fontSize: '13px',
      fontWeight: '700', color: '#fff', background: '#0c2340', border: 'none',
      borderRadius: '6px', boxShadow: '0 2px 6px rgba(0,0,0,0.25)', cursor: 'pointer',
      whiteSpace: 'nowrap', alignSelf: 'center', display: 'none',
    }, FLOAT_STYLE);
    document.body.appendChild(btn);
    let inline = false;

    // Inline: open the panel just below the button. Floating: open it above the button.
    btn.addEventListener('click', () => {
      const open = panel.style.display !== 'none';
      if (open) {
        panel.style.display = 'none';
        btn.textContent = 'Bulk Rubric Export';
        if (!inline) btn.style.bottom = '16px';
        return;
      }
      if (inline) {
        const r = btn.getBoundingClientRect();
        Object.assign(panel.style, { left: `${Math.max(8, r.left)}px`, top: `${r.bottom + 6}px`, right: 'auto', bottom: 'auto' });
      } else {
        Object.assign(panel.style, { right: '16px', bottom: '16px', left: 'auto', top: 'auto' });
      }
      panel.style.display = 'block';
      if (!inline) btn.style.bottom = `${panel.offsetHeight + 24}px`;
      btn.textContent = 'Close Rubric Export';
    });

    // Sit on the same line as "Gradebook ▾", just to its right. The button stays a
    // child of the page body and is positioned over that spot, so Canvas's own
    // layout is left untouched. Canvas draws the toolbar a moment after the page
    // loads, so keep checking for up to 15 seconds.
    const GAP = 16;
    let anchor = null;
    const place = () => {
      if (!anchor || !anchor.isConnected) {
        anchor = document.querySelector('.gradebook-menus button[id^="Menu__label"]') ||
                 document.querySelector('.gradebook-menus button');
      }
      if (!anchor) return false;
      const r = anchor.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      Object.assign(btn.style, {
        position: 'absolute',
        left: `${r.right + window.scrollX + GAP}px`,
        top: `${r.top + window.scrollY + (r.height - btn.offsetHeight) / 2}px`,
        right: 'auto', bottom: 'auto', marginLeft: '0',
      });
      btn.style.display = 'inline-block';
      inline = true;
      return true;
    };
    let tries = 0;
    const timer = setInterval(() => {
      if (place()) {
        clearInterval(timer);
        console.log('[Bulk rubric export] button placed next to the Gradebook menu');
        window.addEventListener('resize', place);
        // Canvas sometimes shifts the toolbar after loading; keep the button with it.
        setInterval(place, 1500);
      } else if (++tries > 30) {
        clearInterval(timer);
        console.log('[Bulk rubric export] Gradebook menu not found; button not shown');
      }
    }, 500);
  }

  async function init() {
    try {
      const [{ data: course }, assignments] = await Promise.all([
        getJSON(`/api/v1/courses/${courseId}`),
        getAll(`/api/v1/courses/${courseId}/assignments?per_page=100&order_by=position`),
      ]);
      const withRubrics = assignments.filter((a) => Array.isArray(a.rubric) && a.rubric.length);
      console.log(`[Bulk rubric export] ${withRubrics.length} assignments with rubrics found`);
      if (!withRubrics.length) return;
      makeToggle(makePanel(course.name, withRubrics));
    } catch (err) {
      console.warn('[Bulk rubric export] could not load assignments', err);
    }
  }

  init();
})();