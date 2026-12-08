// ==UserScript==
// @name         WeBWorK Scoring Tools: Download All Files
// @namespace    mschurmann
// @version      2.1
// @description  Adds a button to the WeBWorK Scoring Tools page that bundles every scoring CSV the page links to into one zip file.
// @require      https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js
// @match        *://*/webwork2/*/instructor/scoring*
// @match        *://*/webwork2/*/instructor/scoringDownload*
// @downloadURL  https://mschurmann1.github.io/webwork_canvas_grades/webwork-download-all-scoring-files.user.js
// @updateURL    https://mschurmann1.github.io/webwork_canvas_grades/webwork-download-all-scoring-files.user.js
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // Short pause between requests so the server is not hit all at once.
  const DELAY_MS = 150;

  // Collect every link on the page that points to a scoring file.
  function findFileLinks() {
    const seen = new Set();
    return Array.from(document.querySelectorAll('a[href]')).filter((a) => {
      const href = a.href;
      const looksLikeScoringFile =
        /scoringDownload/i.test(href) ||
        /getFile=[^&]+\.csv/i.test(href) ||
        /\.csv(\?|#|$)/i.test(href);
      if (!looksLikeScoringFile || seen.has(href)) return false;
      seen.add(href);
      return true;
    });
  }

  // Work out a sensible file name from the link.
  function fileNameFor(a) {
    try {
      const url = new URL(a.href);
      const getFile = url.searchParams.get('getFile');
      if (getFile) return getFile.split('/').pop();
      const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
      if (/\.csv$/i.test(last)) return last;
    } catch (e) { /* fall through */ }
    const text = (a.textContent || '').trim().replace(/^download\s+/i, '');
    return /\.csv$/i.test(text) ? text : 'webwork_scoring.csv';
  }

  async function fetchOne(a) {
    const response = await fetch(a.href, { credentials: 'same-origin' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    // A login or error page comes back as HTML instead of a CSV.
    if (/^\s*<(!doctype|html)/i.test(text)) {
      throw new Error('Got a web page instead of a CSV (session may have expired)');
    }
    return text;
  }

  function saveBlob(blob, name) {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
  }

  // Name the zip after the totals file when there is one (e.g. MAT_1213_..._totals.zip).
  function zipNameFor(batch) {
    const totals = batch.map(fileNameFor).find((n) => /totals\.csv$/i.test(n));
    if (totals) return totals.replace(/\.csv$/i, '.zip');
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    return `webwork_scoring_${stamp}.zip`;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Which kind of file a link is: per set "scr", per set "ful", or the totals file.
  function kindOf(a) {
    const name = fileNameFor(a).toLowerCase();
    if (name.endsWith('scr.csv')) return 'scr';
    if (name.endsWith('ful.csv')) return 'ful';
    return 'totals';
  }

  // Remember checkbox choices between visits (wrapped in case storage is blocked).
  const STORE_KEY = 'wwDownloadAllKinds';
  function loadKinds() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || { scr: true, ful: true, totals: true }; }
    catch (e) { return { scr: true, ful: true, totals: true }; }
  }
  function saveKinds(k) { try { localStorage.setItem(STORE_KEY, JSON.stringify(k)); } catch (e) { /* ignore */ } }

  function addButton() {
    const allLinks = findFileLinks();
    const kinds = loadKinds();
    let links = allLinks.filter((a) => kinds[kindOf(a)]);

    const panel = document.createElement('div');
    Object.assign(panel.style, {
      position: 'fixed', top: '12px', right: '12px', zIndex: 99999,
      background: '#fff', border: '1px solid #ccc', borderRadius: '8px',
      boxShadow: '0 2px 8px rgba(0,0,0,0.2)', padding: '10px 12px',
      fontSize: '13px', fontFamily: 'inherit',
    });

    const boxes = document.createElement('div');
    boxes.style.marginBottom = '8px';
    [['scr', 'scr files'], ['ful', 'ful files'], ['totals', 'totals file']].forEach(([key, text]) => {
      const count = allLinks.filter((a) => kindOf(a) === key).length;
      const lab = document.createElement('label');
      lab.style.marginRight = '10px';
      lab.style.cursor = 'pointer';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!kinds[key];
      cb.style.marginRight = '4px';
      cb.addEventListener('change', () => {
        kinds[key] = cb.checked;
        saveKinds(kinds);
        links = allLinks.filter((a) => kinds[kindOf(a)]);
        refresh();
      });
      lab.append(cb, `${text} (${count})`);
      boxes.appendChild(lab);
    });
    panel.appendChild(boxes);

    const button = document.createElement('button');
    button.type = 'button';
    Object.assign(button.style, {
      display: 'block', width: '100%', padding: '9px 14px', fontSize: '14px',
      fontWeight: '600', color: '#fff', border: 'none', borderRadius: '6px',
    });
    panel.appendChild(button);
    document.body.appendChild(panel);

    const labelText = () => `Download ${links.length} file${links.length === 1 ? '' : 's'} as zip`;
    function refresh() {
      if (!allLinks.length) {
        button.textContent = 'No scoring files on this page yet';
        button.title = 'Score the selected sets first; the download links appear after scoring.';
      } else {
        button.textContent = labelText();
        button.title = links.map(fileNameFor).join('\n');
      }
      button.disabled = links.length === 0;
      button.style.background = links.length ? '#0c2340' : '#888';
      button.style.cursor = links.length ? 'pointer' : 'default';
    }
    refresh();

    button.addEventListener('click', async () => {
      const batch = links.slice();
      button.disabled = true;
      const zip = new JSZip();
      const used = new Set();
      const failures = [];
      for (let i = 0; i < batch.length; i++) {
        button.textContent = `Fetching ${i + 1} of ${batch.length}…`;
        let name = fileNameFor(batch[i]);
        // Avoid two entries with the same name inside the zip.
        for (let n = 2; used.has(name); n++) name = name.replace(/(\.csv)?$/i, `_${n}.csv`);
        try {
          zip.file(name, await fetchOne(batch[i]));
          used.add(name);
        } catch (err) {
          failures.push(`${name}: ${err.message}`);
          console.warn('[WW download all]', name, err);
        }
        await sleep(DELAY_MS);
      }
      if (used.size) {
        button.textContent = 'Building zip…';
        const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
        saveBlob(blob, zipNameFor(batch));
      }
      if (failures.length) {
        button.textContent = `Zip saved, ${failures.length} failed (see console)`;
        button.style.background = '#b33';
        console.warn('[WW download all] Failed files:\n' + failures.join('\n'));
      } else {
        button.textContent = `Saved ${used.size} file${used.size === 1 ? '' : 's'} in one zip`;
        button.style.background = '#2e7d32';
      }
      setTimeout(refresh, 6000);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', addButton);
  } else {
    addButton();
  }
})();