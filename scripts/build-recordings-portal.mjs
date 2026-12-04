import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const OUT_ROOT = path.resolve('recordings/all-chapters');
const META_DIR = path.join(OUT_ROOT, '.meta');
const MANIFEST_PATH = path.join(OUT_ROOT, 'manifest.json');
const HTML_PATH = path.join(OUT_ROOT, 'index.html');

mkdirSync(OUT_ROOT, { recursive: true });
mkdirSync(META_DIR, { recursive: true });

const files = readdirSync(META_DIR)
  .filter((f) => f.endsWith('.json'))
  .sort();

const chapters = files
  .map((file) => JSON.parse(readFileSync(path.join(META_DIR, file), 'utf8')))
  .sort((a, b) => a.number - b.number);

let totalDurationSec = 0;
let positiveCount = 0;
let negativeCount = 0;
let edgeCount = 0;

for (const ch of chapters) {
  totalDurationSec += Number(ch.durationSec || 0);
  for (const step of ch.steps || []) {
    if (step.kind === 'positive') positiveCount += 1;
    else if (step.kind === 'negative') negativeCount += 1;
    else if (step.kind === 'edge') edgeCount += 1;
  }
}

const manifest = {
  generatedAt: new Date().toISOString(),
  totalChapters: chapters.length,
  totalDurationSec: Math.round(totalDurationSec * 10) / 10,
  counts: {
    positive: positiveCount,
    negative: negativeCount,
    edge: edgeCount,
    totalCases: positiveCount + negativeCount + edgeCount,
  },
  chapters,
};

writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');

const safeJson = JSON.stringify(manifest).replace(/</g, '\\u003c');

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SAAMS Accountings — Complete 26-Chapter E2E Video Suite</title>
  <style>
    :root {
      --bg: #0b1120;
      --panel: #111827;
      --panel-2: #1e293b;
      --border: #263244;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --pos: #10b981;
      --neg: #f43f5e;
      --edge: #818cf8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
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
      min-width: 110px;
    }
    .kpi strong { display: block; font-size: 1.15rem; }
    .kpi span { font-size: 0.75rem; color: var(--muted); }
    .layout {
      display: grid;
      grid-template-columns: 360px 1fr;
      min-height: calc(100vh - 90px);
    }
    @media (max-width: 960px) {
      .layout { grid-template-columns: 1fr; }
    }
    aside {
      border-right: 1px solid var(--border);
      background: var(--panel);
      display: flex;
      flex-direction: column;
      max-height: calc(100vh - 90px);
    }
    @media (max-width: 960px) {
      aside { max-height: 420px; border-right: none; border-bottom: 1px solid var(--border); }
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
      font-size: 0.9rem;
    }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      border: 1px solid var(--border);
      background: transparent;
      color: var(--muted);
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 0.75rem;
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
    .item.active { background: rgba(56, 189, 248, 0.16); border-color: var(--accent); }
    .item-top { display: flex; justify-content: space-between; font-size: 0.78rem; color: var(--accent); font-weight: 600; }
    .item-title { font-size: 0.9rem; font-weight: 600; }
    .item-meta { font-size: 0.75rem; color: var(--muted); }
    main { padding: 24px 28px; overflow-y: auto; }
    .player-wrap {
      background: #000;
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid var(--border);
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
    }
    video { width: 100%; max-height: 62vh; display: block; }
    .controls-bar {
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
      text-decoration: none;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn:hover { border-color: var(--accent); }
    .btn.primary { background: var(--accent); color: #082f49; border-color: var(--accent); font-weight: 700; }
    .details { margin-top: 20px; }
    .routes { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 18px; }
    .route-pill {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 0.76rem;
      background: var(--panel-2);
      border: 1px solid var(--border);
      padding: 3px 8px;
      border-radius: 6px;
      color: #cbd5e1;
    }
    .cases { display: grid; gap: 10px; }
    .case-card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 14px;
      border-left-width: 4px;
    }
    .case-card.positive { border-left-color: var(--pos); }
    .case-card.negative { border-left-color: var(--neg); }
    .case-card.edge { border-left-color: var(--edge); }
    .badge {
      display: inline-block;
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 2px 8px;
      border-radius: 999px;
      margin-right: 8px;
    }
    .badge.positive { background: rgba(16, 185, 129, 0.16); color: #34d399; }
    .badge.negative { background: rgba(244, 63, 94, 0.16); color: #fb7185; }
    .badge.edge { background: rgba(129, 140, 248, 0.16); color: #a5b4fc; }
    .case-title { font-weight: 600; font-size: 0.94rem; }
    .case-narration { color: var(--muted); font-size: 0.84rem; margin-top: 5px; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>SAAMS Accountings — Complete 26-Chapter E2E Video Suite</h1>
      <div class="sub">Headed Playwright verification with Indian-English voiceover, ambient audio, burned-in captions, and downloadable subtitles</div>
    </div>
    <div class="kpis" id="kpis"></div>
  </header>

  <div class="layout">
    <aside>
      <div class="filters">
        <input id="search" type="search" placeholder="Filter chapters, routes, or test cases..." />
        <div class="chips" id="categories"></div>
      </div>
      <div class="playlist" id="playlist"></div>
    </aside>
    <main id="stage"></main>
  </div>

  <script id="manifest-data" type="application/json">${safeJson}</script>
  <script>
    const manifest = JSON.parse(document.getElementById('manifest-data').textContent);
    let selectedId = manifest.chapters[0]?.id ?? null;
    let activeCategory = 'All';
    let query = '';
    let autoPlayNext = true;
    let playbackRate = 1;

    function fmtDuration(sec) {
      const s = Math.round(sec);
      const m = Math.floor(s / 60);
      const rem = s % 60;
      return m + 'm ' + String(rem).padStart(2, '0') + 's';
    }

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function renderKpis() {
      const k = manifest.counts;
      document.getElementById('kpis').innerHTML = [
        ['Chapters', manifest.totalChapters],
        ['Runtime', fmtDuration(manifest.totalDurationSec)],
        ['Total Cases', k.totalCases],
        ['Positive / Negative / Edge', k.positive + ' / ' + k.negative + ' / ' + k.edge],
      ].map(([label, val]) => '<div class="kpi"><strong>' + escapeHtml(val) + '</strong><span>' + escapeHtml(label) + '</span></div>').join('');
    }

    function filteredChapters() {
      return manifest.chapters.filter((ch) => {
        if (activeCategory !== 'All' && ch.category !== activeCategory) return false;
        if (!query) return true;
        const hay = [
          'ch ' + String(ch.number).padStart(2, '0'),
          ch.title,
          ch.category,
          ...(ch.routes || []),
          ...(ch.steps || []).map((s) => s.title + ' ' + s.narration + ' ' + s.kind),
        ].join(' ').toLowerCase();
        return hay.includes(query);
      });
    }

    function renderCategories() {
      const cats = ['All', ...new Set(manifest.chapters.map((c) => c.category))];
      document.getElementById('categories').innerHTML = cats
        .map((c) => '<button class="chip ' + (c === activeCategory ? 'active' : '') + '" data-cat="' + escapeHtml(c) + '">' + escapeHtml(c) + '</button>')
        .join('');
      document.querySelectorAll('.chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCategory = btn.getAttribute('data-cat');
          renderCategories();
          renderPlaylist();
        });
      });
    }

    function renderPlaylist() {
      const list = filteredChapters();
      document.getElementById('playlist').innerHTML = list.map((ch) => {
        const counts = ch.steps.reduce((acc, s) => { acc[s.kind] = (acc[s.kind] || 0) + 1; return acc; }, {});
        return '<button class="item ' + (ch.id === selectedId ? 'active' : '') + '" data-id="' + escapeHtml(ch.id) + '">' +
          '<div class="item-top"><span>Chapter ' + String(ch.number).padStart(2, '0') + ' · ' + escapeHtml(ch.category) + '</span><span>' + fmtDuration(ch.durationSec) + '</span></div>' +
          '<div class="item-title">' + escapeHtml(ch.title) + '</div>' +
          '<div class="item-meta">+' + (counts.positive || 0) + ' Pos · ' + (counts.negative || 0) + ' Neg · ' + (counts.edge || 0) + ' Edge</div>' +
        '</button>';
      }).join('') || '<div style="padding:16px;color:#94a3b8;">No matching chapters.</div>';

      document.querySelectorAll('.item').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedId = btn.getAttribute('data-id');
          renderPlaylist();
          renderStage(true);
        });
      });
    }

    function selectAdjacent(delta) {
      const list = filteredChapters();
      const idx = list.findIndex((c) => c.id === selectedId);
      const next = list[idx + delta];
      if (next) {
        selectedId = next.id;
        renderPlaylist();
        renderStage(true);
      }
    }

    function renderStage(autoPlay = false) {
      const ch = manifest.chapters.find((c) => c.id === selectedId);
      const stage = document.getElementById('stage');
      if (!ch) {
        stage.innerHTML = '<p style="color:#94a3b8;">Select a chapter to begin.</p>';
        return;
      }
      stage.innerHTML =
        '<div class="player-wrap">' +
          '<video id="vid" controls playsinline preload="metadata">' +
            '<source src="' + escapeHtml(ch.videoFile) + '" type="video/mp4" />' +
            '<track kind="subtitles" srclang="en" label="English" src="' + escapeHtml(ch.vttFile) + '" default />' +
          '</video>' +
        '</div>' +
        '<div class="controls-bar">' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button class="btn" id="prevBtn">Previous Chapter</button>' +
            '<button class="btn" id="nextBtn">Next Chapter</button>' +
            '<button class="btn" id="speedBtn">Speed: ' + playbackRate + 'x</button>' +
            '<button class="btn ' + (autoPlayNext ? 'primary' : '') + '" id="autoBtn">Auto-Play Next: ' + (autoPlayNext ? 'ON' : 'OFF') + '</button>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<a class="btn" href="' + escapeHtml(ch.videoFile) + '" download>Download MP4</a>' +
            '<a class="btn" href="' + escapeHtml(ch.srtFile) + '" download>Download SRT</a>' +
            '<a class="btn" href="' + escapeHtml(ch.vttFile) + '" download>Download VTT</a>' +
          '</div>' +
        '</div>' +
        '<div class="details">' +
          '<h2 style="margin:0 0 6px;">Chapter ' + String(ch.number).padStart(2, '0') + ': ' + escapeHtml(ch.title) + '</h2>' +
          '<div style="color:#94a3b8;font-size:0.86rem;">Category: ' + escapeHtml(ch.category) + ' · Duration: ' + fmtDuration(ch.durationSec) + ' · Recorded: ' + new Date(ch.recordedAt).toLocaleString() + '</div>' +
          '<div class="routes">' + (ch.routes || []).map((r) => '<span class="route-pill">' + escapeHtml(r) + '</span>').join('') + '</div>' +
          '<div class="cases">' +
            (ch.steps || []).map((s) =>
              '<div class="case-card ' + escapeHtml(s.kind) + '">' +
                '<div><span class="badge ' + escapeHtml(s.kind) + '">' + escapeHtml(s.kind) + '</span><span class="case-title">' + escapeHtml(s.title) + '</span></div>' +
                '<div class="case-narration">' + escapeHtml(s.narration) + '</div>' +
              '</div>'
            ).join('') +
          '</div>' +
        '</div>';

      const vid = document.getElementById('vid');
      vid.playbackRate = playbackRate;
      if (autoPlay) vid.play().catch(() => {});
      vid.addEventListener('ended', () => { if (autoPlayNext) selectAdjacent(1); });

      document.getElementById('prevBtn').onclick = () => selectAdjacent(-1);
      document.getElementById('nextBtn').onclick = () => selectAdjacent(1);
      document.getElementById('speedBtn').onclick = () => {
        const speeds = [1, 1.25, 1.5, 2];
        playbackRate = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
        vid.playbackRate = playbackRate;
        document.getElementById('speedBtn').textContent = 'Speed: ' + playbackRate + 'x';
      };
      document.getElementById('autoBtn').onclick = () => {
        autoPlayNext = !autoPlayNext;
        renderStage(false);
      };
    }

    document.getElementById('search').addEventListener('input', (e) => {
      query = e.target.value.trim().toLowerCase();
      renderPlaylist();
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') selectAdjacent(1);
      if (e.key === 'ArrowLeft') selectAdjacent(-1);
    });

    renderKpis();
    renderCategories();
    renderPlaylist();
    renderStage(false);
  </script>
</body>
</html>
`;

writeFileSync(HTML_PATH, html, 'utf8');
console.log(
  `Built recordings portal: ${chapters.length} chapters, ${manifest.counts.totalCases} cases, ${manifest.totalDurationSec}s total -> ${HTML_PATH}`,
);
