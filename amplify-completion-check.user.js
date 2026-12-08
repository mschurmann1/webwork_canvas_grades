// ==UserScript==
// @name         Amplify Completion Check
// @namespace    mschurmann.amplify
// @version      1.1.0
// @description  Reads each student on an Amplify (Desmos) Classroom teacher dashboard and checks whether they completed a set percent of the activity's screens.
// @author       Matthew Schurmann
// @match        https://classroom.amplify.com/dashboard/*
// @match        https://teacher.desmos.com/dashboard/*
// @downloadURL  https://mschurmann1.github.io/webwork_canvas_grades/amplify-completion-check.user.js
// @updateURL    https://mschurmann1.github.io/webwork_canvas_grades/amplify-completion-check.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  /* ---------- Settings (remembered in this browser) ---------- */
  const KEY = 'amplifyCompletionCheck.settings';
  const DEFAULTS = { threshold: 80, questionsOnly: true, includeHidden: false, badges: true };
  function loadSettings() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (e) { return Object.assign({}, DEFAULTS); }
  }
  function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  let settings = loadSettings();

  /* ---------- Reading the Summary grid ---------- */
  // Cell codes: h = hidden screen, . = no work, - = visited (screen has no question),
  // C = correct, X = incorrect, S = submitted / answered (no answer key)
  function cellCode(c) {
    if (c.classList.contains('hidden-step')) return 'h';
    if (c.classList.contains('no-student-work')) return '.';
    if (c.querySelector('.no-input-decorator')) return '-';
    if (c.querySelector('.correct-decorator')) return 'C';
    if (c.querySelector('.incorrect-decorator')) return 'X';
    if (c.querySelector('.work-submitted-decorator')) return 'S';
    return 'o'; // some other kind of work shown
  }

  function readDashboard() {
    const rows = [...document.querySelectorAll('.student-grid-row')];
    if (!rows.length) return null;

    const screens = [...document.querySelectorAll('.dashboard-miniscreen')].map((m, i) => ({
      index: i,
      title: (m.querySelector('.miniscreen-title')?.innerText || '').replace(/^\d+/, '').trim() || 'Screen ' + (i + 1),
      hidden: m.classList.contains('hidden'),
      hasQuestion: false
    }));

    const students = rows.map(r => ({
      name: (r.querySelector('.student-name')?.innerText || '').trim(),
      done: !!r.querySelector('.student-done-indicator'),
      absent: !!r.querySelector('.icon-v2-absent-person'),
      codes: [...r.querySelectorAll('.grid-cell')].map(cellCode)
    }));

    // A screen counts as a question screen when any student's cell shows an
    // answer marker (correct, incorrect, submitted). Screens that only ever
    // show the "no input" dash are title or instruction screens.
    students.forEach(s => s.codes.forEach((c, i) => {
      if (screens[i] && /[CXSo]/.test(c)) screens[i].hasQuestion = true;
    }));
    // If nobody has answered anything yet, fall back to counting every screen.
    const anyQuestion = screens.some(s => s.hasQuestion);

    const counted = screens.filter(s =>
      (settings.includeHidden || !s.hidden) &&
      (!settings.questionsOnly || !anyQuestion || s.hasQuestion)
    ).map(s => s.index);

    students.forEach(s => {
      s.worked = counted.filter(i => s.codes[i] && s.codes[i] !== '.' && s.codes[i] !== 'h').length;
      s.total = counted.length;
      s.pct = s.total ? Math.round((s.worked / s.total) * 1000) / 10 : 0;
      s.missing = counted.filter(i => !s.codes[i] || s.codes[i] === '.' || s.codes[i] === 'h')
        .map(i => screens[i].title);
      if (s.worked === 0) s.status = 'Not started';
      else if (s.pct >= settings.threshold) s.status = 'Complete';
      else s.status = 'Incomplete';
    });

    // Flag duplicate names (a student who joined under two accounts).
    const byName = {};
    students.forEach(s => { const k = s.name.toLowerCase(); (byName[k] = byName[k] || []).push(s); });
    Object.values(byName).forEach(list => {
      if (list.length > 1) {
        const best = list.reduce((a, b) => (b.pct > a.pct ? b : a));
        list.forEach(s => { s.duplicate = true; s.bestOfDuplicates = s === best; });
      }
    });

    const title = (document.title || '').replace(/\s*•\s*Teacher Dashboard\s*$/, '');
    return { title, screens, counted, students };
  }

  /* ---------- Panel UI ---------- */
  const COLORS = { 'Complete': '#1b7f3b', 'Incomplete': '#b26a00', 'Not started': '#b3261e' };

  const style = document.createElement('style');
  style.textContent = `
  #acc-btn{position:fixed;right:18px;bottom:18px;z-index:99999;background:#0c2340;color:#fff;border:none;border-radius:20px;padding:10px 16px;font:600 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)}
  #acc-btn:hover{background:#f15a22}
  #acc-panel{position:fixed;right:18px;bottom:64px;z-index:99999;width:520px;max-height:75vh;display:none;flex-direction:column;background:#fff;color:#222;border:1px solid #ccc;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.25);font:13px system-ui,sans-serif}
  #acc-panel header{background:#0c2340;color:#fff;padding:10px 12px;border-radius:10px 10px 0 0;display:flex;justify-content:space-between;align-items:center}
  #acc-panel header b{font-size:14px}
  #acc-panel .acc-x{background:none;border:none;color:#fff;font-size:18px;cursor:pointer}
  #acc-panel .acc-controls{padding:8px 12px;border-bottom:1px solid #eee;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center}
  #acc-panel .acc-controls input[type=number]{width:56px}
  #acc-panel .acc-summary{padding:6px 12px;color:#444}
  #acc-panel .acc-tablewrap{overflow:auto;padding:0 12px 8px}
  #acc-panel table{border-collapse:collapse;width:100%}
  #acc-panel th,#acc-panel td{padding:4px 6px;border-bottom:1px solid #eee;text-align:left;vertical-align:top}
  #acc-panel th{position:sticky;top:0;background:#f5f5f5;cursor:pointer}
  #acc-panel .acc-status{font-weight:600}
  #acc-panel .acc-note{color:#777;font-size:11px}
  #acc-panel footer{padding:8px 12px;border-top:1px solid #eee;display:flex;gap:8px}
  #acc-panel footer button{padding:5px 10px;border:1px solid #0c2340;background:#fff;color:#0c2340;border-radius:6px;cursor:pointer}
  #acc-panel footer button:hover{background:#0c2340;color:#fff}
  .acc-badge{display:inline-block;margin-left:6px;padding:0 6px;border-radius:8px;color:#fff;font:600 11px/16px system-ui,sans-serif;vertical-align:middle}
  `;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'acc-btn';
  btn.textContent = 'Check Completion';
  document.body.appendChild(btn);

  const panel = document.createElement('div');
  panel.id = 'acc-panel';
  panel.innerHTML = `
    <header><b>Completion Check</b><button class="acc-x" title="Close">×</button></header>
    <div class="acc-controls">
      <label>Complete at <input type="number" id="acc-th" min="1" max="100" step="1"> % of screens</label>
      <label><input type="checkbox" id="acc-q"> Question screens only</label>
      <label><input type="checkbox" id="acc-hid"> Include hidden screens</label>
      <label><input type="checkbox" id="acc-badges"> Badges in grid</label>
    </div>
    <div class="acc-summary"></div>
    <div class="acc-tablewrap"><table><thead><tr>
      <th data-k="name">Student</th><th data-k="pct">Screens</th><th data-k="status">Status</th><th data-k="done">Marked done</th>
    </tr></thead><tbody></tbody></table></div>
    <footer><button id="acc-refresh">Refresh</button><button id="acc-csv">Download CSV</button><button id="acc-copy">Copy incomplete names</button></footer>`;
  document.body.appendChild(panel);

  const $ = sel => panel.querySelector(sel);
  $('#acc-th').value = settings.threshold;
  $('#acc-q').checked = settings.questionsOnly;
  $('#acc-hid').checked = settings.includeHidden;
  $('#acc-badges').checked = settings.badges;

  let data = null;
  let sortKey = 'name', sortDir = 1;

  function esc(t) { return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function render() {
    data = readDashboard();
    const tbody = $('tbody');
    if (!data) {
      $('.acc-summary').textContent = 'No student grid found. Open the Summary tab of the teacher dashboard, then click Refresh.';
      tbody.innerHTML = '';
      clearBadges();
      return;
    }
    const counts = { 'Complete': 0, 'Incomplete': 0, 'Not started': 0 };
    data.students.forEach(s => counts[s.status]++);
    const countedTitles = data.counted.map(i => data.screens[i].title);
    $('.acc-summary').innerHTML =
      `<b>${esc(data.title)}</b><br>` +
      `Counting ${data.counted.length} of ${data.screens.length} screens. ` +
      `<span style="color:${COLORS.Complete}">${counts.Complete} complete</span>, ` +
      `<span style="color:${COLORS.Incomplete}">${counts.Incomplete} incomplete</span>, ` +
      `<span style="color:${COLORS['Not started']}">${counts['Not started']} not started</span>.` +
      `<div class="acc-note" title="${esc(countedTitles.join('\n'))}">Hover here to see which screens are counted.</div>`;

    const list = [...data.students].sort((a, b) => {
      const va = a[sortKey], vb = b[sortKey];
      return (typeof va === 'string' ? va.localeCompare(vb) : (va - vb)) * sortDir;
    });
    tbody.innerHTML = list.map(s => `
      <tr title="${esc(s.missing.length ? 'Missing: ' + s.missing.join(', ') : 'All counted screens worked')}">
        <td>${esc(s.name)}${s.duplicate ? `<div class="acc-note">${s.bestOfDuplicates ? 'Duplicate name: this account has the most work' : 'Duplicate name: another account has more work'}</div>` : ''}${s.absent ? '<div class="acc-note">Never joined</div>' : ''}</td>
        <td>${s.worked} / ${s.total} (${s.pct}%)</td>
        <td class="acc-status" style="color:${COLORS[s.status]}">${s.status}</td>
        <td>${s.done ? 'Yes' : ''}</td>
      </tr>`).join('');
    applyBadges();
  }

  function clearBadges() { document.querySelectorAll('.acc-badge').forEach(b => b.remove()); }
  function applyBadges() {
    clearBadges();
    if (!settings.badges || !data) return;
    const rows = [...document.querySelectorAll('.student-grid-row')];
    rows.forEach((r, i) => {
      const s = data.students[i];
      const nameEl = r.querySelector('.student-name');
      if (!s || !nameEl) return;
      const b = document.createElement('span');
      b.className = 'acc-badge';
      b.style.background = COLORS[s.status];
      b.textContent = Math.round(s.pct) + '%';
      b.title = s.status + ' (' + s.worked + ' / ' + s.total + ' screens)';
      nameEl.appendChild(b);
    });
  }

  function csvCell(v) { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function downloadCSV() {
    if (!data) render();
    if (!data) return;
    const head = ['Activity', 'Last Name', 'First Name', 'Screens Worked', 'Screens Counted', 'Percent', 'Status', 'Marked Done', 'Never Joined', 'Duplicate Name', 'Missing Screens'];
    const lines = [head.join(',')].concat(data.students.map(s => {
      const parts = s.name.split(',');
      const last = parts[0].trim(), first = parts.slice(1).join(',').trim();
      return [data.title, last, first, s.worked, s.total, s.pct, s.status, s.done ? 'Yes' : '', s.absent ? 'Yes' : '',
        s.duplicate ? (s.bestOfDuplicates ? 'Yes (most work)' : 'Yes') : '', s.missing.join('; ')].map(csvCell).join(',');
    }));
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (data.title || 'amplify-activity').replace(/[^\w .]+/g, ' ').trim() + ' completion.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function copyIncomplete() {
    if (!data) render();
    if (!data) return;
    const names = data.students
      .filter(s => s.status !== 'Complete' && !(s.duplicate && !s.bestOfDuplicates))
      .map(s => s.name + '\t' + s.status + '\t' + s.pct + '%');
    navigator.clipboard.writeText(names.join('\n')).then(() => {
      const b = $('#acc-copy'); const t = b.textContent; b.textContent = 'Copied ' + names.length; setTimeout(() => b.textContent = t, 1500);
    });
  }

  function updateSettings() {
    const th = Math.min(100, Math.max(1, parseFloat($('#acc-th').value) || DEFAULTS.threshold));
    settings = { threshold: th, questionsOnly: $('#acc-q').checked, includeHidden: $('#acc-hid').checked, badges: $('#acc-badges').checked };
    saveSettings(settings);
    render();
  }

  btn.addEventListener('click', () => {
    const open = panel.style.display === 'flex';
    panel.style.display = open ? 'none' : 'flex';
    if (!open) render();
  });
  $('.acc-x').addEventListener('click', () => { panel.style.display = 'none'; });
  $('#acc-refresh').addEventListener('click', render);
  $('#acc-csv').addEventListener('click', downloadCSV);
  $('#acc-copy').addEventListener('click', copyIncomplete);
  ['#acc-th', '#acc-q', '#acc-hid', '#acc-badges'].forEach(id => $(id).addEventListener('change', updateSettings));
  panel.querySelectorAll('th').forEach(th => th.addEventListener('click', () => {
    const k = th.dataset.k;
    sortDir = (sortKey === k) ? -sortDir : 1;
    sortKey = k;
    render();
  }));
})();
