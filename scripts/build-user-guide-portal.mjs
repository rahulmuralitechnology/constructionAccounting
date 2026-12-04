import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const OUT_ROOT = path.resolve('recordings/user-guide');
const META_DIR = path.join(OUT_ROOT, '.meta');
const MANIFEST_PATH = path.join(OUT_ROOT, 'manifest.json');
const HTML_PATH = path.join(OUT_ROOT, 'index.html');

mkdirSync(OUT_ROOT, { recursive: true });
mkdirSync(META_DIR, { recursive: true });

const files = readdirSync(META_DIR)
  .filter((f) => f.endsWith('.json'))
  .sort();

const guides = files
  .map((file) => JSON.parse(readFileSync(path.join(META_DIR, file), 'utf8')))
  .sort((a, b) => a.number - b.number);

let totalDurationSec = 0;
let totalSteps = 0;
let fieldCount = 0;
let selectCount = 0;
let actionCount = 0;

for (const g of guides) {
  totalDurationSec += Number(g.durationSec || 0);
  for (const s of g.steps || []) {
    totalSteps += 1;
    if (s.kind === 'field') fieldCount += 1;
    else if (s.kind === 'select') selectCount += 1;
    else if (s.kind === 'action') actionCount += 1;
  }
}

const manifest = {
  generatedAt: new Date().toISOString(),
  companyName: 'Kaveri InfraBuild Projects Pvt. Ltd.',
  totalGuides: guides.length,
  totalSteps,
  counts: {
    fieldsExplained: fieldCount,
    dropdownsExplained: selectCount,
    actionsExplained: actionCount,
  },
  totalDurationSec: Math.round(totalDurationSec * 10) / 10,
  guides,
};

writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');

const safeJson = JSON.stringify(manifest).replace(/</g, '\\u003c');

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SAAMS Accountings — Step-by-Step Beginner User Guide Academy</title>
  <style>
    :root {
      --bg: #0b1120;
      --panel: #111827;
      --panel-2: #1e293b;
      --border: #263244;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --amber: #f59e0b;
      --green: #10b981;
      --indigo: #818cf8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    header {
      padding: 20px 28px;
      border-bottom: 1px solid var(--border);
      background: linear-gradient(135deg, #0f172a, #172554);
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      align-items: center;
      justify-content: space-between;
    }
    h1 { margin: 0; font-size: 1.35rem; font-weight: 700; }
    .sub { color: var(--muted); font-size: 0.9rem; margin-top: 4px; }
    .kpis { display: flex; flex-wrap: wrap; gap: 10px; }
    .kpi {
      background: rgba(15, 23, 42, 0.72);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 8px 14px;
      min-width: 112px;
    }
    .kpi strong { display: block; font-size: 1.15rem; color: var(--accent); }
    .kpi span { font-size: 0.75rem; color: var(--muted); }
    .layout {
      display: grid;
      grid-template-columns: 360px 1fr;
      min-height: calc(100vh - 90px);
    }
    @media (max-width: 980px) { .layout { grid-template-columns: 1fr; } }
    aside {
      border-right: 1px solid var(--border);
      background: var(--panel);
      display: flex;
      flex-direction: column;
      max-height: calc(100vh - 90px);
    }
    @media (max-width: 980px) { aside { max-height: 440px; border-right: none; border-bottom: 1px solid var(--border); } }
    .filters {
      padding: 14px;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    input[type="search"] {
      width: 100%;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--panel-2);
      color: var(--text);
      font-size: 0.9rem;
    }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      border: 1px solid var(--border);
      background: transparent;
      color: var(--muted);
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 0.74rem;
      cursor: pointer;
    }
    .chip.active { background: var(--accent); color: #082f49; border-color: var(--accent); font-weight: 700; }
    .playlist { overflow-y: auto; flex: 1; padding: 8px; }
    .item {
      width: 100%;
      text-align: left;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 10px;
      padding: 10px 12px;
      color: var(--text);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-bottom: 4px;
    }
    .item:hover { background: rgba(56, 189, 248, 0.08); }
    .item.active { background: rgba(56, 189, 248, 0.14); border-color: rgba(56, 189, 248, 0.5); }
    .item-top { display: flex; justify-content: space-between; font-size: 0.74rem; color: var(--muted); }
    .item-title { font-size: 0.91rem; font-weight: 600; }
    main { padding: 24px 28px; overflow-y: auto; }
    .video-wrap {
      background: #020617;
      border: 1px solid var(--border);
      border-radius: 14px;
      overflow: hidden;
      max-width: 1060px;
      box-shadow: 0 18px 42px rgba(0,0,0,0.45);
    }
    video { width: 100%; display: block; max-height: 600px; background: #000; }
    .controls-bar {
      max-width: 1060px;
      margin-top: 14px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
    }
    .btn {
      background: var(--panel-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 7px 12px;
      font-size: 0.84rem;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn:hover { border-color: var(--accent); color: var(--accent); }
    .meta-panel {
      max-width: 1060px;
      margin-top: 18px;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px 20px;
    }
    .meta-panel h2 { margin: 0 0 6px; font-size: 1.2rem; }
    .route-list { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 16px; }
    .route-pill {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.75rem;
      background: var(--panel-2);
      border: 1px solid var(--border);
      padding: 3px 8px;
      border-radius: 6px;
      color: var(--accent);
    }
    .role-pill {
      font-size: 0.75rem;
      font-weight: 700;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(245, 158, 11, 0.16);
      color: #fbbf24;
      border: 1px solid rgba(245, 158, 11, 0.45);
    }
    .steps-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 10px;
      font-size: 0.86rem;
    }
    .steps-table th, .steps-table td {
      padding: 10px 10px;
      border-bottom: 1px solid var(--border);
      text-align: left;
      vertical-align: top;
    }
    .steps-table th { color: var(--muted); font-weight: 600; font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.04em; }
    .step-row { cursor: pointer; transition: background 120ms ease; }
    .step-row:hover { background: rgba(56, 189, 248, 0.08); }
    .kind-badge {
      display: inline-block;
      font-size: 0.68rem;
      font-weight: 800;
      letter-spacing: 0.05em;
      padding: 2px 7px;
      border-radius: 5px;
      text-transform: uppercase;
    }
    .k-section { background: rgba(56,189,248,0.16); color: #38bdf8; }
    .k-field { background: rgba(245,158,11,0.18); color: #fbbf24; }
    .k-select { background: rgba(16,185,129,0.18); color: #34d399; }
    .k-action { background: rgba(129,140,248,0.2); color: #a5b4fc; }
    .k-review { background: rgba(148,163,184,0.2); color: #cbd5e1; }
    .sample-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.79rem;
      background: var(--panel-2);
      padding: 2px 6px;
      border-radius: 5px;
      color: #f8fafc;
      display: inline-block;
    }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>SAAMS Accountings — Step-by-Step Interactive User Guide Academy</h1>
      <div class="sub">Cursor-guided beginner walkthroughs with realistic construction data (Kaveri InfraBuild Projects Pvt. Ltd.), field explanations, subtitles &amp; audio</div>
    </div>
    <div class="kpis" id="kpis"></div>
  </header>

  <div class="layout">
    <aside>
      <div class="filters">
        <input id="searchInput" type="search" placeholder="Search guide, field name, or sample value..." />
        <div class="chips" id="catChips"></div>
      </div>
      <div class="playlist" id="playlist"></div>
    </aside>

    <main>
      <div class="video-wrap">
        <video id="player" controls playsinline preload="metadata">
          <track id="subTrack" kind="subtitles" srclang="en" label="English" default />
        </video>
      </div>

      <div class="controls-bar">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn" id="prevBtn">&#9664; Previous Guide</button>
          <button class="btn" id="nextBtn">Next Guide &#9654;</button>
          <label class="btn" style="cursor:pointer;">
            <input type="checkbox" id="autoNext" checked /> Auto-Play Next
          </label>
          <label class="btn">
            Speed:
            <select id="speedSelect" style="background:transparent;color:inherit;border:none;font-weight:700;">
              <option value="0.75">0.75x</option>
              <option value="1" selected>1.0x</option>
              <option value="1.25">1.25x</option>
              <option value="1.5">1.5x</option>
            </select>
          </label>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a class="btn" id="dlMp4" download>Download MP4</a>
          <a class="btn" id="dlVtt" download>Subtitles (.vtt)</a>
          <a class="btn" id="dlSrt" download>Subtitles (.srt)</a>
        </div>
      </div>

      <div class="meta-panel" id="metaPanel"></div>
    </main>
  </div>

  <script>
    const DATA = ${safeJson};
    let activeCategory = 'All';
    let searchTerm = '';
    let currentIndex = 0;

    const kpisEl = document.getElementById('kpis');
    const chipsEl = document.getElementById('catChips');
    const playlistEl = document.getElementById('playlist');
    const metaEl = document.getElementById('metaPanel');
    const searchInput = document.getElementById('searchInput');
    const player = document.getElementById('player');
    const subTrack = document.getElementById('subTrack');
    const autoNext = document.getElementById('autoNext');
    const speedSelect = document.getElementById('speedSelect');

    function fmtTime(sec) {
      const s = Math.max(0, Math.round(sec));
      const m = Math.floor(s / 60);
      const r = s % 60;
      return m + ':' + String(r).padStart(2, '0');
    }

    function esc(str) {
      return String(str || '').replace(/[&<>"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));
    }

    kpisEl.innerHTML =
      '<div class="kpi"><strong>' + DATA.totalGuides + '</strong><span>Video Guides</span></div>' +
      '<div class="kpi"><strong>' + DATA.counts.fieldsExplained + '</strong><span>Fields Explained</span></div>' +
      '<div class="kpi"><strong>' + DATA.totalSteps + '</strong><span>Guided Steps</span></div>' +
      '<div class="kpi"><strong>' + fmtTime(DATA.totalDurationSec) + '</strong><span>Total Runtime</span></div>';

    const categories = ['All', ...Array.from(new Set(DATA.guides.map((g) => g.category)))];
    function renderChips() {
      chipsEl.innerHTML = '';
      for (const cat of categories) {
        const b = document.createElement('button');
        b.className = 'chip' + (cat === activeCategory ? ' active' : '');
        b.textContent = cat;
        b.onclick = () => { activeCategory = cat; renderPlaylist(); renderChips(); };
        chipsEl.appendChild(b);
      }
    }

    function filteredGuides() {
      const q = searchTerm.trim().toLowerCase();
      return DATA.guides.filter((g) => {
        if (activeCategory !== 'All' && g.category !== activeCategory) return false;
        if (!q) return true;
        return (
          g.title.toLowerCase().includes(q) ||
          g.category.toLowerCase().includes(q) ||
          g.role.toLowerCase().includes(q) ||
          (g.routes || []).some((r) => r.toLowerCase().includes(q)) ||
          (g.steps || []).some((s) =>
            (s.label || '').toLowerCase().includes(q) ||
            (s.sampleValue || '').toLowerCase().includes(q) ||
            (s.why || '').toLowerCase().includes(q)
          )
        );
      });
    }

    function selectGuide(guide) {
      const idx = DATA.guides.findIndex((x) => x.id === guide.id);
      if (idx >= 0) currentIndex = idx;
      player.src = guide.videoFile;
      subTrack.src = guide.vttFile;
      player.playbackRate = Number(speedSelect.value || '1');
      document.getElementById('dlMp4').href = guide.videoFile;
      document.getElementById('dlVtt').href = guide.vttFile;
      document.getElementById('dlSrt').href = guide.srtFile;

      const rows = (guide.steps || []).map((s) => {
        const badgeCls = 'k-' + (s.kind || 'review');
        const valHtml = s.sampleValue ? '<span class="sample-code">' + esc(s.sampleValue) + '</span>' : '<span style="color:var(--muted)">—</span>';
        const whyHtml = s.why ? esc(s.why) : '<span style="color:var(--muted)">' + esc(s.narration) + '</span>';
        return '<tr class="step-row" data-sec="' + (s.startMs / 1000).toFixed(1) + '">' +
          '<td><code>' + fmtTime(s.startMs / 1000) + '</code></td>' +
          '<td><span class="kind-badge ' + badgeCls + '">' + esc(s.kind) + '</span></td>' +
          '<td><strong>' + esc(s.label) + '</strong></td>' +
          '<td>' + valHtml + '</td>' +
          '<td>' + whyHtml + '</td>' +
        '</tr>';
      }).join('');

      metaEl.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">' +
          '<div><h2>Guide ' + String(guide.number).padStart(2, '0') + ': ' + esc(guide.title) + '</h2>' +
          '<div class="sub">' + esc(guide.category) + ' &bull; ' + fmtTime(guide.durationSec) + ' &bull; ' + (guide.steps || []).length + ' guided steps</div></div>' +
          '<span class="role-pill">Role: ' + esc(guide.role) + '</span>' +
        '</div>' +
        '<div class="route-list">' + (guide.routes || []).map((r) => '<span class="route-pill">' + esc(r) + '</span>').join('') + '</div>' +
        '<p class="sub" style="margin-bottom:6px;">Click any row below to jump straight to that field or step in the video:</p>' +
        '<table class="steps-table"><thead><tr><th>Time</th><th>Step</th><th>Field / Action</th><th>Sample Data Entered</th><th>Why This Detail Matters</th></tr></thead><tbody>' +
        rows + '</tbody></table>';

      metaEl.querySelectorAll('.step-row').forEach((tr) => {
        tr.addEventListener('click', () => {
          player.currentTime = Number(tr.getAttribute('data-sec') || '0');
          player.play().catch(() => {});
        });
      });

      renderPlaylist();
    }

    function renderPlaylist() {
      const list = filteredGuides();
      playlistEl.innerHTML = '';
      for (const g of list) {
        const cur = DATA.guides[currentIndex];
        const btn = document.createElement('button');
        btn.className = 'item' + (cur && cur.id === g.id ? ' active' : '');
        btn.innerHTML =
          '<div class="item-top"><span>Guide ' + String(g.number).padStart(2, '0') + ' &bull; ' + esc(g.category) + '</span><span>' + fmtTime(g.durationSec) + '</span></div>' +
          '<div class="item-title">' + esc(g.title) + '</div>';
        btn.onclick = () => selectGuide(g);
        playlistEl.appendChild(btn);
      }
    }

    document.getElementById('prevBtn').onclick = () => {
      if (currentIndex > 0) { selectGuide(DATA.guides[currentIndex - 1]); player.play().catch(() => {}); }
    };
    document.getElementById('nextBtn').onclick = () => {
      if (currentIndex < DATA.guides.length - 1) { selectGuide(DATA.guides[currentIndex + 1]); player.play().catch(() => {}); }
    };
    player.addEventListener('ended', () => {
      if (autoNext.checked && currentIndex < DATA.guides.length - 1) {
        selectGuide(DATA.guides[currentIndex + 1]);
        player.play().catch(() => {});
      }
    });
    speedSelect.onchange = () => { player.playbackRate = Number(speedSelect.value || '1'); };
    searchInput.oninput = (e) => { searchTerm = e.target.value; renderPlaylist(); };

    renderChips();
    if (DATA.guides.length > 0) selectGuide(DATA.guides[0]);
  </script>
</body>
</html>`;

writeFileSync(HTML_PATH, html, 'utf8');
console.log(
  `Built User Guide Academy: ${manifest.totalGuides} guides, ${manifest.totalSteps} guided steps, ${manifest.totalDurationSec}s total -> ${HTML_PATH}`,
);
