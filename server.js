'use strict';
// AMS2 Championship Manager: local web app to configure the championship, run the dedicated server and view standings.
// Usage: node server.js [--port 8090]   then open http://127.0.0.1:8090

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const smsConfig = require('./lib/sms_config');
const { SCORING_SYSTEMS } = require('./lib/scoring_systems');
const gen = require('./lib/generate');
const tags = require('./lib/track_tags');
const report = require('./lib/report');

const APP_DIR = __dirname;
const SERVER_DIR = path.resolve(APP_DIR, '..');
const SERVER_EXE = path.join(SERVER_DIR, 'DedicatedServerCmd.exe');
const SERVER_CFG = path.join(SERVER_DIR, 'server.cfg');
const LUA_CONFIG_DIR = path.join(SERVER_DIR, 'lua_config');
const ADDON_CONFIG = path.join(LUA_CONFIG_DIR, 'ams2_championship_config.json');
const ADDON_DATA = path.join(LUA_CONFIG_DIR, 'ams2_championship_data.json');
const SETTINGS_FILE = path.join(APP_DIR, 'manager_settings.json');
// The Lua addon ships with the manager and is installed into the server's lua folder
const ADDON_NAME = 'ams2_championship';
const ADDON_SOURCE_DIR = path.join(APP_DIR, 'addon', ADDON_NAME);
const ADDON_INSTALL_DIR = path.join(SERVER_DIR, 'lua', ADDON_NAME);
const ADDON_BACKUP_DIR = path.join(APP_DIR, 'addon_backups');
// Default settings kept in the repository; used when manager_settings.json does not exist yet
const SETTINGS_EXAMPLE_FILE = path.join(APP_DIR, 'manager_settings-example.json');
const LOG_DIR = path.join(APP_DIR, 'logs');
const PORT = Number(process.argv[process.argv.indexOf('--port') + 1]) || 8090;

const catalog = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'catalog.json'), 'utf8'));

// --- Settings ---------------------------------------------------------------------------------

function loadSettings() {
  const source = fs.existsSync(SETTINGS_FILE) ? SETTINGS_FILE : fs.existsSync(SETTINGS_EXAMPLE_FILE) ? SETTINGS_EXAMPLE_FILE : null;
  if (!source) return { settings: gen.defaultSettings(), pendingReset: false, appliedIdentity: null };
  const stored = JSON.parse(fs.readFileSync(source, 'utf8'));
  stored.settings = stored.settings || {};
  const defaults = gen.defaultSettings();
  // Merge so settings saved by an older version pick up new fields
  const settings = {
    server: { ...defaults.server, ...stored.settings.server },
    championship: { ...defaults.championship, ...stored.settings.championship },
    trackTags: { ...(stored.settings.trackTags || {}) },
  };
  for (const k of ['car', 'sessions', 'grid', 'rules', 'scoring', 'options', 'random']) {
    settings.championship[k] = { ...defaults.championship[k], ...stored.settings.championship[k] };
  }
  // Older versions offered every weather template; only Clear, Random and Real remain
  if (!gen.WEATHER_MODES.includes(settings.championship.rules.weather)) settings.championship.rules.weather = 'Clear';
  // Older versions used 0-100 for AI difficulty; the game's range is 80-120
  const ai = Number(settings.championship.grid.aiDifficulty);
  settings.championship.grid.aiDifficulty = Math.min(gen.AI_DIFFICULTY_MAX, Math.max(gen.AI_DIFFICULTY_MIN, Number.isFinite(ai) ? Math.round(ai) : 100));
  return { settings, pendingReset: !!stored.pendingReset, appliedIdentity: stored.appliedIdentity || null };
}

let state = loadSettings();

function saveState() {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(state, null, 2));
}

// --- Addon data (standings) ---------------------------------------------------------------------

function readData() {
  if (!fs.existsSync(ADDON_DATA)) return null;
  try {
    return smsConfig.parse(fs.readFileSync(ADDON_DATA, 'utf8'));
  } catch (e) {
    return { error: 'Could not read ' + ADDON_DATA + ': ' + e.message };
  }
}

// Same ordering as the addon: points, then countback of finishing positions, then name
function sortStandings(standings) {
  const list = Object.entries(standings || {}).map(([key, s]) => ({ key, ...s, finishes: Array.isArray(s.finishes) ? s.finishes : [] }));
  const counts = (f) => f.reduce((m, p) => ((m[p] = (m[p] || 0) + 1), m), {});
  list.sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points;
    const ca = counts(a.finishes), cb = counts(b.finishes);
    for (let p = 1; p <= 64; p++) if ((ca[p] || 0) !== (cb[p] || 0)) return (cb[p] || 0) - (ca[p] || 0);
    return a.name.localeCompare(b.name);
  });
  return list;
}

// The current random draw, if it still fits the saved random settings
function currentDraw(data) {
  const c = state.settings.championship;
  if (!gen.isRandom(c) || !data || data.error) return null;
  const { count, pool } = gen.randomRounds(state.settings, catalog);
  return tags.isValidDraw(data.drawn_rounds, pool, count) ? data.drawn_rounds : null;
}

// Tracks of the championship, in order: the rounds list, or the random draw (null when nothing is drawn yet)
function championshipTracks(data) {
  return gen.isRandom(state.settings.championship) ? currentDraw(data) : state.settings.championship.rounds;
}

function writeResetData() {
  const data = readData();
  // The hall of fame and the player careers outlive every championship
  const kept = {};
  if (data && !data.error) for (const k of ['last_champion', 'champions', 'career', 'career_since', 'last_championship']) if (data[k] !== undefined) kept[k] = data[k];
  // Random mode: draw the new championship's tracks here, so server.cfg can start on round 1's track.
  // The addon keeps a draw that fits its pool and only draws itself when there is none.
  const draw = {};
  if (gen.isRandom(state.settings.championship)) {
    const { count, pool } = gen.randomRounds(state.settings, catalog);
    draw.drawn_rounds = tags.drawTracks(pool, count);
    log(`Drew ${draw.drawn_rounds.length} tracks: ${draw.drawn_rounds.join(', ')}`);
  }
  // No fingerprint: the addon treats the file as a fresh championship on its next start
  writeData({ ...kept, round: 1, standings: {}, history: [], ...draw }, 'reset');
}

// --- Report export ---------------------------------------------------------------------------

// Settings the running championship uses: the addon config the server reads (saved changes only apply after a
// restart), or the saved settings when there is none yet
function appliedReportSettings() {
  try {
    const cfg = smsConfig.parse(fs.readFileSync(ADDON_CONFIG, 'utf8')).config;
    if (cfg && cfg.report && cfg.report.championship) return cfg.report;
  } catch (e) { /* no addon config yet */ }
  return { championship: state.settings.championship, serverName: state.settings.server.name, maxPlayers: state.settings.server.maxPlayers };
}

// which: 'current' (the running championship) or 'last' (the last finished one, kept by the addon)
function buildExport(which) {
  const data = readData();
  if (!data || data.error) throw new Error((data && data.error) || 'No championship data yet: start the server and race first.');
  const champions = Array.isArray(data.champions) ? data.champions : [];
  if (which === 'last') {
    const last = data.last_championship;
    if (!last || typeof last !== 'object') throw new Error('No finished championship saved yet. The addon keeps it from the next championship that ends.');
    const reportSettings = last.settings && last.settings.championship ? last.settings : null;
    return report.buildReport({
      catalog, finished: true, name: last.name, startedAt: last.started_at, finishedAt: last.finished_at,
      rounds: Array.isArray(last.rounds) ? last.rounds : [], round: null,
      standings: sortStandings(last.standings), history: Array.isArray(last.history) ? last.history : [],
      champions: champions.filter((c) => c.finished_at === last.finished_at),
      settings: reportSettings, settingsNote: reportSettings ? null : 'This championship finished before settings were stored with it, so format, rules and scoring are not available.',
    });
  }
  const reportSettings = appliedReportSettings();
  const rounds = (championshipTracks(data) || []).map((t) => t.replace(/_/g, ' '));
  return report.buildReport({
    catalog, finished: false, name: reportSettings.championship.name, startedAt: data.started_at, finishedAt: null,
    rounds, round: Number.isInteger(data.round) ? data.round : 1,
    standings: sortStandings(data.standings), history: Array.isArray(data.history) ? data.history : [],
    champions: [], settings: reportSettings, settingsNote: null,
  });
}

function writeData(data, action) {
  const body = JSON.stringify(data, null, 2);
  fs.mkdirSync(LUA_CONFIG_DIR, { recursive: true });
  fs.writeFileSync(ADDON_DATA, `// Persistent data for addon 'ams2_championship', ${action} by the Championship Manager\n\n${body}\n\n// EOF //\n`);
}

// Empties the hall of fame and keeps everything else: the running championship (fingerprint, round, standings,
// draw) and the player careers, so rookies are still counted. last_champion goes too, or the addon would seed
// the hall of fame from it again.
function clearHallOfFame() {
  const data = readData();
  if (!data || data.error) throw new Error((data && data.error) || 'No championship data to clear.');
  const backup = ADDON_DATA + '.backup-' + new Date().toISOString().replace(/[:.]/g, '-');
  fs.copyFileSync(ADDON_DATA, backup);
  log(`Backed up ${path.basename(ADDON_DATA)} to ${path.basename(backup)}`);
  const count = Array.isArray(data.champions) ? data.champions.length : (data.last_champion ? 1 : 0);
  delete data.last_champion;
  writeData({ ...data, champions: [] }, 'hall of fame cleared');
  return count;
}

// Round and track the server starts on
function startRound() {
  const data = readData();
  const list = championshipTracks(data) || [];
  let round = !state.pendingReset && data && !data.error && Number.isInteger(data.round) ? data.round : 1;
  if (round < 1 || round > list.length) round = 1;
  // Random mode before anything is drawn (only while saving with the server stopped): any pool track will do,
  // the draw happens when the server starts
  const track = list[round - 1] || gen.randomRounds(state.settings, catalog).pool[0] || 'Interlagos_GP';
  return { round, track };
}

// --- Config files ---------------------------------------------------------------------------------

function backupIfForeign(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  if (text.startsWith(gen.GENERATED_MARKER)) return;
  const backup = file + '.backup-' + new Date().toISOString().replace(/[:.]/g, '-');
  fs.copyFileSync(file, backup);
  log(`Backed up existing ${path.basename(file)} to ${path.basename(backup)}`);
}

// Copies the addon bundled with the manager into lua/ams2_championship/ when a file there is missing or different.
// A different file is backed up to addon_backups/<time>/ first. Returns the names of the files installed.
function installAddon() {
  if (!fs.existsSync(ADDON_SOURCE_DIR)) return [];
  const installed = [];
  let backupDir = null;
  fs.mkdirSync(ADDON_INSTALL_DIR, { recursive: true });
  for (const name of fs.readdirSync(ADDON_SOURCE_DIR)) {
    const src = path.join(ADDON_SOURCE_DIR, name);
    if (!fs.statSync(src).isFile()) continue;
    const dest = path.join(ADDON_INSTALL_DIR, name);
    const wanted = fs.readFileSync(src);
    if (fs.existsSync(dest)) {
      const current = fs.readFileSync(dest);
      if (current.equals(wanted)) continue;
      if (!backupDir) {
        backupDir = path.join(ADDON_BACKUP_DIR, new Date().toISOString().replace(/[:.]/g, '-'));
        fs.mkdirSync(backupDir, { recursive: true });
      }
      fs.writeFileSync(path.join(backupDir, name), current);
    }
    fs.writeFileSync(dest, wanted);
    installed.push(name);
  }
  if (installed.length) {
    log(`Installed the ${ADDON_NAME} addon into lua/${ADDON_NAME}/ (${installed.join(', ')})` +
      (backupDir ? `; previous files backed up to ${path.relative(APP_DIR, backupDir).replace(/\\/g, '/')}` : ''));
  }
  for (const dep of ['sms_base', 'lib_rotate']) {
    if (!fs.existsSync(path.join(SERVER_DIR, 'lua', dep))) log(`Warning: lua/${dep}/ is missing. It comes with the dedicated server and the addon needs it.`);
  }
  return installed;
}

function writeServerFiles() {
  installAddon();
  fs.mkdirSync(LUA_CONFIG_DIR, { recursive: true });
  backupIfForeign(ADDON_CONFIG);
  fs.writeFileSync(ADDON_CONFIG, gen.addonConfigText(state.settings, catalog));
  backupIfForeign(SERVER_CFG);
  const { round, track } = startRound();
  fs.writeFileSync(SERVER_CFG, gen.serverCfgText(state.settings, catalog, round, track));
}

// --- Dedicated server process ------------------------------------------------------------------------

let child = null;
let childStartedAt = null;
let configAtStart = null;
const logLines = [];
let logStream = null;

function log(line, fromServer = false) {
  const stamped = fromServer ? line : `[manager] ${line}`;
  logLines.push(stamped);
  if (logLines.length > 500) logLines.shift();
  if (logStream) logStream.write(stamped + '\n');
}

function isServerRunning() {
  return new Promise((resolve) => {
    if (child) return resolve(true);
    execFile('tasklist', ['/FI', 'IMAGENAME eq DedicatedServerCmd.exe', '/NH'], (err, stdout) => {
      resolve(!err && /DedicatedServerCmd\.exe/i.test(stdout));
    });
  });
}

async function startServer() {
  if (await isServerRunning()) throw new Error('The dedicated server is already running.');
  const { errors } = gen.validate(state.settings, catalog);
  if (errors.length) throw new Error('Fix the settings first: ' + errors.join(' '));
  if (state.pendingReset) {
    writeResetData();
    log('Started a new championship (tracks or scoring changed)');
  } else if (gen.isRandom(state.settings.championship) && !currentDraw(readData())) {
    // Random mode without a draw that fits the pool (first start, or the pool changed): new championship
    writeResetData();
    log('Started a new championship with randomly drawn tracks');
  }
  writeServerFiles();
  state.pendingReset = false;
  state.appliedIdentity = gen.championshipIdentity(state.settings, catalog);
  saveState();

  fs.mkdirSync(LOG_DIR, { recursive: true });
  logStream = fs.createWriteStream(path.join(LOG_DIR, `server-${new Date().toISOString().replace(/[:.]/g, '-')}.log`));
  child = spawn(SERVER_EXE, ['-c', SERVER_CFG], { cwd: SERVER_DIR, windowsHide: true });
  childStartedAt = Date.now();
  configAtStart = JSON.stringify(state.settings);
  log(`Dedicated server started (pid ${child.pid})`);
  let partial = '';
  const onData = (buf) => {
    const lines = (partial + buf.toString()).split(/\r?\n/);
    partial = lines.pop();
    lines.filter(Boolean).forEach((line) => log(line, true));
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('exit', (code) => {
    log(`Dedicated server exited (code ${code})`);
    child = null;
    childStartedAt = null;
    if (logStream) { logStream.end(); logStream = null; }
  });
  child.on('error', (e) => log('Failed to start the dedicated server: ' + e.message));
}

function stopServer() {
  return new Promise((resolve) => {
    if (child) {
      const c = child;
      c.once('exit', () => resolve());
      c.kill();
      return;
    }
    execFile('taskkill', ['/F', '/IM', 'DedicatedServerCmd.exe'], () => resolve());
  });
}

// --- HTTP ----------------------------------------------------------------------------------------------

async function apiState() {
  const running = await isServerRunning();
  const data = readData();
  const { errors, warnings } = gen.validate(state.settings, catalog);
  return {
    settings: state.settings,
    pendingReset: state.pendingReset,
    validation: { errors, warnings },
    server: {
      running,
      managed: !!child,
      startedAt: childStartedAt,
      restartRequired: running && !!child && configAtStart !== JSON.stringify(state.settings),
    },
    championship: data && !data.error ? {
      round: data.round || 1,
      // The tracks of the running championship in order (random mode: the current draw, null if none yet)
      tracks: championshipTracks(data),
      standings: sortStandings(data.standings),
      history: Array.isArray(data.history) ? data.history : [],
      lastChampion: data.last_champion || null,
      // Hall of fame, oldest first (older data files only have last_champion)
      champions: Array.isArray(data.champions) ? data.champions : (data.last_champion ? [data.last_champion] : []),
      // The last finished championship, kept for the report export
      lastFinished: data.last_championship && typeof data.last_championship === 'object'
        ? { name: data.last_championship.name, finishedAt: data.last_championship.finished_at } : null,
    } : { error: data && data.error },
  };
}

async function handleApi(req, res, body) {
  const url = req.url.split('?')[0];
  if (req.method === 'GET' && url === '/api/catalog') return { catalog, scoringSystems: SCORING_SYSTEMS };
  if (req.method === 'GET' && url === '/api/state') return apiState();
  if (req.method === 'GET' && url === '/api/log') return { lines: logLines.slice(-200) };

  if (req.method === 'POST' && url === '/api/settings') {
    const incoming = body.settings;
    const { errors, warnings } = gen.validate(incoming, catalog);
    if (errors.length) return { ok: false, errors, warnings };
    const newIdentity = gen.championshipIdentity(incoming, catalog);
    const oldIdentity = state.appliedIdentity || gen.championshipIdentity(state.settings, catalog);
    if (newIdentity !== oldIdentity && fs.existsSync(ADDON_DATA)) state.pendingReset = true;
    if (newIdentity === oldIdentity) state.pendingReset = false;
    state.settings = incoming;
    saveState();
    if (!(await isServerRunning())) writeServerFiles();
    return { ok: true, warnings };
  }
  if (req.method === 'POST' && url === '/api/server/start') { await startServer(); return { ok: true }; }
  if (req.method === 'POST' && url === '/api/server/stop') { await stopServer(); return { ok: true }; }
  if (req.method === 'POST' && url === '/api/server/restart') { await stopServer(); await startServer(); return { ok: true }; }
  if (req.method === 'POST' && url === '/api/championship/reset') {
    if (await isServerRunning()) throw new Error('Stop the server before resetting the championship.');
    writeResetData();
    state.pendingReset = false;
    state.appliedIdentity = gen.championshipIdentity(state.settings, catalog);
    saveState();
    // Points the server.cfg first session at the new round 1 (a new draw in random mode)
    writeServerFiles();
    log('Championship reset by user');
    return { ok: true };
  }
  if (req.method === 'POST' && url === '/api/halloffame/clear') {
    if (await isServerRunning()) throw new Error('Stop the server before clearing the hall of fame.');
    const count = clearHallOfFame();
    log(`Hall of fame cleared by user (${count} champion${count === 1 ? '' : 's'} removed)`);
    return { ok: true, count };
  }
  res.statusCode = 404;
  return { error: 'Not found' };
}

const server = http.createServer((req, res) => {
  // Refuse requests from other sites (the app changes files and runs programs)
  const host = req.headers.host || '';
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || (req.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin))) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  // Report download: a standalone HTML file, not JSON
  if (req.method === 'GET' && req.url.split('?')[0] === '/api/export') {
    const which = new URL(req.url, 'http://localhost').searchParams.get('which') === 'last' ? 'last' : 'current';
    try {
      const { html, fileName } = buildExport(which);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': `attachment; filename="${fileName}"` });
      res.end(html);
      log(`Exported the ${which === 'last' ? 'last finished' : 'current'} championship report (${fileName})`);
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(e.message);
    }
    return;
  }
  if (req.url.startsWith('/api/')) {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on('end', async () => {
      res.setHeader('Content-Type', 'application/json');
      try {
        const result = await handleApi(req, res, raw ? JSON.parse(raw) : {});
        res.end(JSON.stringify(result));
      } catch (e) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, errors: [e.message] }));
      }
    });
    return;
  }
  if (req.url === '/track_tags.js') {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.end(fs.readFileSync(path.join(APP_DIR, 'lib', 'track_tags.js')));
    return;
  }
  if (req.url === '/' || req.url === '/index.html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync(path.join(APP_DIR, 'public', 'index.html')));
    return;
  }
  res.writeHead(404); res.end();
});

// Install or update the addon at startup; a running server keeps the version it loaded until its next start
try { installAddon(); } catch (e) { log('Could not install the addon: ' + e.message); }

server.listen(PORT, '127.0.0.1', () => {
  console.log(`AMS2 Championship Manager running at http://127.0.0.1:${PORT}`);
  console.log('Keep this window open while the championship runs. Ctrl+C quits and stops a server started from here.');
});

// The server's output is piped into this process, so take it down with us rather than leave it orphaned
process.on('SIGINT', async () => {
  if (child) {
    console.log('Stopping the dedicated server...');
    await stopServer();
  }
  process.exit(0);
});
