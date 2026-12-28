import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const RECORDINGS_ROOT = path.resolve('recordings');
const GUIDE_MANIFEST_PATH = path.join(RECORDINGS_ROOT, 'user-guide', 'manifest.json');
const CHAPTERS_MANIFEST_PATH = path.join(RECORDINGS_ROOT, 'all-chapters', 'manifest.json');
const OUT_HTML_PATH = path.join(RECORDINGS_ROOT, 'index.html');

function readJson(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`Missing manifest: ${filePath}`);
  }
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function readOptionalText(filePath) {
  return existsSync(filePath) ? readFileSync(filePath, 'utf8') : '';
}

const guideManifest = readJson(GUIDE_MANIFEST_PATH);
const chapterManifest = readJson(CHAPTERS_MANIFEST_PATH);

const rawGuides = Array.isArray(guideManifest.guides) ? guideManifest.guides : [];
const rawChapters = Array.isArray(chapterManifest.chapters) ? chapterManifest.chapters : [];

if (rawGuides.length < 26 || rawChapters.length < 26) {
  throw new Error(
    `Expected at least 26 guides and 26 chapters, found ${rawGuides.length} guides and ${rawChapters.length} chapters.`,
  );
}

const userGuides = rawGuides.map((g) => {
  const vttDisk = path.join(RECORDINGS_ROOT, 'user-guide', g.vttFile);
  return {
    uid: `guide:${g.id}`,
    suite: 'user-guide',
    suiteLabel: 'User Guide',
    number: g.number,
    id: g.id,
    title: g.title,
    category: g.category,
    role: g.role || 'Owner & Accountant',
    companyName:
      g.companyName || guideManifest.companyName || 'Kaveri InfraBuild Projects Pvt. Ltd.',
    routes: g.routes || [],
    durationSec: Number(g.durationSec || 0),
    videoFile: `user-guide/${g.videoFile}`,
    vttFile: `user-guide/${g.vttFile}`,
    srtFile: `user-guide/${g.srtFile}`,
    vttContent: readOptionalText(vttDisk),
    steps: g.steps || [],
  };
});

const qaChapters = rawChapters.map((c) => {
  const vttDisk = path.join(RECORDINGS_ROOT, 'all-chapters', c.vttFile);
  return {
    uid: `chapter:${c.id}`,
    suite: 'all-chapters',
    suiteLabel: 'QA E2E Suite',
    number: c.number,
    id: c.id,
    title: c.title,
    category: c.category,
    role: 'Owner / Accountant / Auditor',
    companyName: 'Staging Verification Suite',
    routes: c.routes || [],
    durationSec: Number(c.durationSec || 0),
    videoFile: `all-chapters/${c.videoFile}`,
    vttFile: `all-chapters/${c.vttFile}`,
    srtFile: `all-chapters/${c.srtFile}`,
    vttContent: readOptionalText(vttDisk),
    steps: (c.steps || []).map((s) => ({
      kind: s.kind || 'positive',
      label: s.title || '',
      sampleValue: s.status || 'passed',
      why: s.narration || '',
      narration: s.narration || '',
      status: s.status || 'passed',
      startMs: s.startMs || 0,
      endMs: s.endMs || 0,
    })),
  };
});

const allRecordings = [...userGuides, ...qaChapters];
const totalDurationSec =
  Math.round(allRecordings.reduce((acc, item) => acc + Number(item.durationSec || 0), 0) * 10) / 10;

const payload = {
  generatedAt: new Date().toISOString(),
  totalVideos: allRecordings.length,
  totalDurationSec,
  guideSummary: {
    count: userGuides.length,
    totalSteps: guideManifest.totalSteps || userGuides.reduce((n, g) => n + g.steps.length, 0),
    durationSec: guideManifest.totalDurationSec || 0,
    fieldsExplained: guideManifest.counts?.fieldsExplained || 0,
    dropdownsExplained: guideManifest.counts?.dropdownsExplained || 0,
    actionsExplained: guideManifest.counts?.actionsExplained || 0,
  },
  qaSummary: {
    count: qaChapters.length,
    totalCases: chapterManifest.counts?.totalCases || 0,
    positive: chapterManifest.counts?.positive || 0,
    negative: chapterManifest.counts?.negative || 0,
    edge: chapterManifest.counts?.edge || 0,
    durationSec: chapterManifest.totalDurationSec || 0,
  },
  items: allRecordings,
};

const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');

mkdirSync(RECORDINGS_ROOT, { recursive: true });

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SAAMS Accountings — Complete Video Portal (All ${payload.totalVideos} Recordings)</title>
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
      --rose: #f43f5e;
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
      padding: 18px 28px;
      border-bottom: 1px solid var(--border);
      background: linear-gradient(135deg, #0f172a, #172554);
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      align-items: center;
      justify-content: space-between;
    }
    h1 { margin: 0; font-size: 1.35rem; font-weight: 700; }
    .sub { color: var(--muted); font-size: 0.88rem; margin-top: 4px; }
    .kpis { display: flex; flex-wrap: wrap; gap: 10px; }
    .kpi {
      background: rgba(15, 23, 42, 0.72);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 8px 14px;
      min-width: 118px;
    }
    .kpi strong { display: block; font-size: 1.12rem; color: var(--accent); }
    .kpi span { font-size: 0.74rem; color: var(--muted); }

    .toolbar {
      padding: 12px 28px;
      border-bottom: 1px solid var(--border);
      background: #0f172a;
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      justify-content: space-between;
    }
    .tabs, .view-modes { display: flex; flex-wrap: wrap; gap: 8px; }
    .tab-btn {
      border: 1px solid var(--border);
      background: var(--panel-2);
      color: var(--muted);
      border-radius: 999px;
      padding: 6px 14px;
      font-size: 0.84rem;
      font-weight: 600;
      cursor: pointer;
    }
    .tab-btn.active {
      background: var(--accent);
      color: #082f49;
      border-color: var(--accent);
    }

    .layout {
      display: grid;
      grid-template-columns: 370px 1fr;
      min-height: calc(100vh - 150px);
    }
    .layout.grid-view {
      grid-template-columns: 1fr;
    }
    @media (max-width: 980px) { .layout { grid-template-columns: 1fr; } }

    aside {
      border-right: 1px solid var(--border);
      background: var(--panel);
      display: flex;
      flex-direction: column;
      max-height: calc(100vh - 150px);
    }
    .layout.grid-view aside { display: none; }
    @media (max-width: 980px) {
      aside { max-height: 440px; border-right: none; border-bottom: 1px solid var(--border); }
    }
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
      font-size: 0.88rem;
    }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      border: 1px solid var(--border);
      background: transparent;
      color: var(--muted);
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 0.73rem;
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
    .item-top { display: flex; justify-content: space-between; font-size: 0.72rem; color: var(--muted); gap: 8px; }
    .item-title { font-size: 0.89rem; font-weight: 600; }
    .suite-tag {
      font-size: 0.68rem;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 4px;
    }
    .st-guide { background: rgba(245,158,11,0.16); color: #fbbf24; }
    .st-qa { background: rgba(129,140,248,0.2); color: #a5b4fc; }

    main { padding: 22px 28px; overflow-y: auto; }
    .video-wrap {
      background: #020617;
      border: 1px solid var(--border);
      border-radius: 14px;
      overflow: hidden;
      max-width: 1080px;
      box-shadow: 0 18px 42px rgba(0,0,0,0.45);
    }
    video { width: 100%; display: block; max-height: 610px; background: #000; }
    .controls-bar {
      max-width: 1080px;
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
      max-width: 1080px;
      margin-top: 18px;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px 20px;
    }
    .meta-panel h2 { margin: 0 0 6px; font-size: 1.18rem; }
    .route-list { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 16px; }
    .route-pill {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.74rem;
      background: var(--panel-2);
      border: 1px solid var(--border);
      padding: 3px 8px;
      border-radius: 6px;
      color: var(--accent);
    }
    .role-pill {
      font-size: 0.74rem;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
      background: rgba(245, 158, 11, 0.16);
      color: #fbbf24;
      border: 1px solid rgba(245, 158, 11, 0.45);
    }
    .steps-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 10px;
      font-size: 0.85rem;
    }
    .steps-table th, .steps-table td {
      padding: 10px;
      border-bottom: 1px solid var(--border);
      text-align: left;
      vertical-align: top;
    }
    .steps-table th {
      color: var(--muted);
      font-weight: 600;
      font-size: 0.74rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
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
    .k-positive { background: rgba(16,185,129,0.18); color: #34d399; }
    .k-negative { background: rgba(244,63,94,0.18); color: #fb7185; }
    .k-edge { background: rgba(129,140,248,0.2); color: #a5b4fc; }
    .sample-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.78rem;
      background: var(--panel-2);
      padding: 2px 6px;
      border-radius: 5px;
      color: #f8fafc;
      display: inline-block;
    }

    .grid-section { display: none; }
    .layout.grid-view .theatre-section { display: none; }
    .layout.grid-view .grid-section { display: block; }
    .grid-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 18px;
      align-items: center;
    }
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 16px;
    }
    .video-card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      justify-content: space-between;
    }
    .video-card video {
      border-radius: 8px;
      max-height: 190px;
    }
    .card-meta { font-size: 0.78rem; color: var(--muted); }
    .card-title { font-size: 0.96rem; font-weight: 700; margin: 2px 0; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>SAAMS Accountings — Complete Recording Library (${payload.totalVideos} Videos)</h1>
      <div class="sub">All 26 Cursor-Guided Beginner User Guides &amp; 26 Full Positive/Negative/Edge E2E Recordings with Audio &amp; Subtitles</div>
    </div>
    <div class="kpis" id="kpis"></div>
  </header>

  <div class="toolbar">
    <div class="tabs" id="suiteTabs"></div>
    <div class="view-modes" id="viewModes"></div>
  </div>

  <div class="layout" id="layoutRoot">
    <aside>
      <div class="filters">
        <input id="searchInput" type="search" placeholder="Search title, category, route, field, or explanation..." />
        <div class="chips" id="catChips"></div>
      </div>
      <div class="playlist" id="playlist"></div>
    </aside>

    <main>
      <div class="theatre-section">
        <div class="video-wrap">
          <video id="player" controls playsinline preload="metadata">
            <track id="subTrack" kind="subtitles" srclang="en" label="English" default />
          </video>
        </div>

        <div class="controls-bar">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn" id="prevBtn">&#9664; Previous</button>
            <button class="btn" id="nextBtn">Next &#9654;</button>
            <label class="btn" style="cursor:pointer;">
              <input type="checkbox" id="autoNext" checked /> Auto-Play Next
            </label>
            <label class="btn" style="cursor:pointer;">
              <input type="checkbox" id="subToggle" checked /> Subtitles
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
      </div>

      <div class="grid-section">
        <div class="grid-controls">
          <input id="gridSearch" type="search" placeholder="Filter all recordings in this grid..." style="max-width:420px;" />
          <div class="chips" id="gridChips"></div>
        </div>
        <div class="cards-grid" id="cardsGrid"></div>
      </div>
    </main>
  </div>

  <script>
    const DATA = ${safeJson};
    let activeSuite = 'user-guide';
    let activeCategory = 'All';
    let viewMode = 'theatre';
    let searchTerm = '';
    let currentUid = DATA.items[0] ? DATA.items[0].uid : '';
    let activeBlobUrl = null;

    const layoutRoot = document.getElementById('layoutRoot');
    const kpisEl = document.getElementById('kpis');
    const suiteTabsEl = document.getElementById('suiteTabs');
    const viewModesEl = document.getElementById('viewModes');
    const chipsEl = document.getElementById('catChips');
    const gridChipsEl = document.getElementById('gridChips');
    const playlistEl = document.getElementById('playlist');
    const metaEl = document.getElementById('metaPanel');
    const cardsGridEl = document.getElementById('cardsGrid');
    const searchInput = document.getElementById('searchInput');
    const gridSearchInput = document.getElementById('gridSearch');
    const player = document.getElementById('player');
    const subTrack = document.getElementById('subTrack');
    const autoNext = document.getElementById('autoNext');
    const subToggle = document.getElementById('subToggle');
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
      '<div class="kpi"><strong>' + DATA.totalVideos + '</strong><span>Total Videos</span></div>' +
      '<div class="kpi"><strong>' + DATA.guideSummary.count + ' / ' + DATA.guideSummary.totalSteps + '</strong><span>Guides &amp; Steps</span></div>' +
      '<div class="kpi"><strong>' + DATA.qaSummary.count + ' / ' + DATA.qaSummary.totalCases + '</strong><span>QA E2E &amp; Cases</span></div>' +
      '<div class="kpi"><strong>' + fmtTime(DATA.totalDurationSec) + '</strong><span>Total Runtime</span></div>';

    const suites = [
      { id: 'user-guide', label: 'User Guides (' + DATA.guideSummary.count + ')' },
      { id: 'all-chapters', label: 'QA Pos/Neg/Edge (' + DATA.qaSummary.count + ')' },
      { id: 'all', label: 'All Recordings (' + DATA.totalVideos + ')' },
    ];

    function renderToolbar() {
      suiteTabsEl.innerHTML = '';
      for (const s of suites) {
        const b = document.createElement('button');
        b.className = 'tab-btn' + (activeSuite === s.id ? ' active' : '');
        b.textContent = s.label;
        b.onclick = () => {
          activeSuite = s.id;
          activeCategory = 'All';
          const list = filteredItems();
          if (list.length > 0 && !list.some((x) => x.uid === currentUid)) {
            selectItem(list[0], false);
          }
          renderAll();
        };
        suiteTabsEl.appendChild(b);
      }

      viewModesEl.innerHTML = '';
      for (const vm of [
        { id: 'theatre', label: 'Theatre Player' },
        { id: 'grid', label: 'All Videos Grid' },
      ]) {
        const b = document.createElement('button');
        b.className = 'tab-btn' + (viewMode === vm.id ? ' active' : '');
        b.textContent = vm.label;
        b.onclick = () => {
          viewMode = vm.id;
          layoutRoot.classList.toggle('grid-view', viewMode === 'grid');
          renderAll();
        };
        viewModesEl.appendChild(b);
      }
    }

    function suiteItems() {
      if (activeSuite === 'all') return DATA.items;
      return DATA.items.filter((item) => item.suite === activeSuite);
    }

    function filteredItems() {
      const q = searchTerm.trim().toLowerCase();
      return suiteItems().filter((item) => {
        if (activeCategory !== 'All' && item.category !== activeCategory) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.role.toLowerCase().includes(q) ||
          (item.routes || []).some((r) => r.toLowerCase().includes(q)) ||
          (item.steps || []).some((s) =>
            (s.label || '').toLowerCase().includes(q) ||
            (s.sampleValue || '').toLowerCase().includes(q) ||
            (s.why || '').toLowerCase().includes(q)
          )
        );
      });
    }

    function renderChipsInto(container) {
      const categories = ['All', ...Array.from(new Set(suiteItems().map((x) => x.category)))];
      container.innerHTML = '';
      for (const cat of categories) {
        const b = document.createElement('button');
        b.className = 'chip' + (cat === activeCategory ? ' active' : '');
        b.textContent = cat;
        b.onclick = () => { activeCategory = cat; renderAll(); };
        container.appendChild(b);
      }
    }

    function applySubtitleTrack(item) {
      if (activeBlobUrl) {
        URL.revokeObjectURL(activeBlobUrl);
        activeBlobUrl = null;
      }
      if (item.vttContent) {
        const blob = new Blob([item.vttContent], { type: 'text/vtt' });
        activeBlobUrl = URL.createObjectURL(blob);
        subTrack.src = activeBlobUrl;
      } else {
        subTrack.src = item.vttFile;
      }
      const mode = subToggle.checked ? 'showing' : 'disabled';
      for (let i = 0; i < player.textTracks.length; i += 1) {
        player.textTracks[i].mode = mode;
      }
    }

    function selectItem(item, autoplay) {
      currentUid = item.uid;
      player.src = item.videoFile;
      applySubtitleTrack(item);
      player.playbackRate = Number(speedSelect.value || '1');
      document.getElementById('dlMp4').href = item.videoFile;
      document.getElementById('dlVtt').href = item.vttFile;
      document.getElementById('dlSrt').href = item.srtFile;

      const isGuide = item.suite === 'user-guide';
      const rows = (item.steps || []).map((s) => {
        const badgeCls = 'k-' + (s.kind || 'review');
        const valHtml = s.sampleValue
          ? '<span class="sample-code">' + esc(s.sampleValue) + '</span>'
          : '<span style="color:var(--muted)">—</span>';
        const descHtml = s.why ? esc(s.why) : '<span style="color:var(--muted)">' + esc(s.narration) + '</span>';
        return '<tr class="step-row" data-sec="' + (s.startMs / 1000).toFixed(1) + '">' +
          '<td><code>' + fmtTime(s.startMs / 1000) + '</code></td>' +
          '<td><span class="kind-badge ' + badgeCls + '">' + esc(s.kind) + '</span></td>' +
          '<td><strong>' + esc(s.label) + '</strong></td>' +
          '<td>' + valHtml + '</td>' +
          '<td>' + descHtml + '</td>' +
        '</tr>';
      }).join('');

      const prefix = isGuide ? 'Guide ' : 'Chapter ';
      const col3 = isGuide ? 'Sample Data Entered' : 'Status';
      const col4 = isGuide ? 'Why This Detail Matters' : 'Narration / Assertion';

      metaEl.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">' +
          '<div><h2>' + prefix + String(item.number).padStart(2, '0') + ': ' + esc(item.title) + '</h2>' +
          '<div class="sub">' + esc(item.suiteLabel) + ' &bull; ' + esc(item.category) + ' &bull; ' + fmtTime(item.durationSec) + ' &bull; ' + (item.steps || []).length + ' steps</div></div>' +
          '<span class="role-pill">' + esc(item.role) + '</span>' +
        '</div>' +
        '<div class="route-list">' + (item.routes || []).map((r) => '<span class="route-pill">' + esc(r) + '</span>').join('') + '</div>' +
        '<p class="sub" style="margin-bottom:6px;">Click any row below to jump straight to that moment in the video:</p>' +
        '<table class="steps-table"><thead><tr><th>Time</th><th>Type</th><th>Field / Action</th><th>' + col3 + '</th><th>' + col4 + '</th></tr></thead><tbody>' +
        rows + '</tbody></table>';

      metaEl.querySelectorAll('.step-row').forEach((tr) => {
        tr.addEventListener('click', () => {
          player.currentTime = Number(tr.getAttribute('data-sec') || '0');
          player.play().catch(() => {});
        });
      });

      if (autoplay) {
        player.play().catch(() => {});
      }
      renderPlaylist();
    }

    function renderPlaylist() {
      const list = filteredItems();
      playlistEl.innerHTML = '';
      for (const item of list) {
        const isGuide = item.suite === 'user-guide';
        const btn = document.createElement('button');
        btn.className = 'item' + (item.uid === currentUid ? ' active' : '');
        btn.innerHTML =
          '<div class="item-top">' +
            '<span class="suite-tag ' + (isGuide ? 'st-guide' : 'st-qa') + '">' + (isGuide ? 'GUIDE ' : 'QA ') + String(item.number).padStart(2, '0') + '</span>' +
            '<span style="flex:1">' + esc(item.category) + '</span>' +
            '<span>' + fmtTime(item.durationSec) + '</span>' +
          '</div>' +
          '<div class="item-title">' + esc(item.title) + '</div>';
        btn.onclick = () => selectItem(item, true);
        playlistEl.appendChild(btn);
      }
    }

    function renderGrid() {
      if (viewMode !== 'grid') return;
      const list = filteredItems();
      cardsGridEl.innerHTML = '';
      for (const item of list) {
        const isGuide = item.suite === 'user-guide';
        const card = document.createElement('div');
        card.className = 'video-card';
        card.innerHTML =
          '<div>' +
            '<div class="item-top" style="margin-bottom:6px;">' +
              '<span class="suite-tag ' + (isGuide ? 'st-guide' : 'st-qa') + '">' + (isGuide ? 'GUIDE ' : 'QA E2E ') + String(item.number).padStart(2, '0') + '</span>' +
              '<span>' + esc(item.category) + ' &bull; ' + fmtTime(item.durationSec) + '</span>' +
            '</div>' +
            '<div class="card-title">' + esc(item.title) + '</div>' +
            '<div class="card-meta">' + (item.steps || []).length + ' steps &bull; ' + esc(item.role) + '</div>' +
          '</div>' +
          '<video controls preload="metadata" src="' + esc(item.videoFile) + '"></video>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<button class="btn open-theatre">Open in Theatre</button>' +
            '<a class="btn" href="' + esc(item.videoFile) + '" download>MP4</a>' +
          '</div>';
        card.querySelector('.open-theatre').onclick = () => {
          viewMode = 'theatre';
          layoutRoot.classList.remove('grid-view');
          selectItem(item, true);
          renderAll();
        };
        cardsGridEl.appendChild(card);
      }
    }

    function renderAll() {
      renderToolbar();
      renderChipsInto(chipsEl);
      renderChipsInto(gridChipsEl);
      renderPlaylist();
      renderGrid();
    }

    function stepAdjacent(delta) {
      const list = filteredItems();
      const idx = list.findIndex((x) => x.uid === currentUid);
      const next = list[idx + delta];
      if (next) selectItem(next, true);
    }

    document.getElementById('prevBtn').onclick = () => stepAdjacent(-1);
    document.getElementById('nextBtn').onclick = () => stepAdjacent(1);
    player.addEventListener('ended', () => {
      if (autoNext.checked) stepAdjacent(1);
    });
    speedSelect.onchange = () => { player.playbackRate = Number(speedSelect.value || '1'); };
    subToggle.onchange = () => {
      const mode = subToggle.checked ? 'showing' : 'disabled';
      for (let i = 0; i < player.textTracks.length; i += 1) {
        player.textTracks[i].mode = mode;
      }
    };
    searchInput.oninput = (e) => {
      searchTerm = e.target.value;
      gridSearchInput.value = searchTerm;
      renderAll();
    };
    gridSearchInput.oninput = (e) => {
      searchTerm = e.target.value;
      searchInput.value = searchTerm;
      renderAll();
    };

    if (DATA.items.length > 0) selectItem(DATA.items[0], false);
    renderAll();
  </script>
</body>
</html>`;

writeFileSync(OUT_HTML_PATH, html, 'utf8');
console.log(
  `Built Unified Recordings Portal: ${payload.totalVideos} videos (${payload.guideSummary.count} User Guides + ${payload.qaSummary.count} QA E2E), ${payload.totalDurationSec}s total -> ${OUT_HTML_PATH}`,
);
