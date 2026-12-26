'use strict';
// Builds the championship report: one self-contained HTML file (no external fonts, scripts or images) with the
// standings, a podium, the season results grid, every race result, and the format, rules and scoring used.

const DAMAGE = { OFF: 'Off', VISUAL_ONLY: 'Visual only', PERFORMANCEIMPACTING: 'Performance impacting', FULL: 'Full' };
const MULTIPLIER = { OFF: 'Off', STANDARD: 'Standard', X2: '2x', X3: '3x', X4: '4x', X5: '5x' };
const PENALTIES = { NONE: 'None', FULL: 'Full' };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pts = (p) => (typeof p !== 'number' ? '0' : Number.isInteger(p) ? String(p) : p.toFixed(1));
const pretty = (name) => String(name || '').replace(/_/g, ' ');
// FogWithRain -> Fog with rain
const weatherName = (name) => { const s = String(name || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function fmtDate(unix) {
  if (!unix) return '';
  return new Date(unix * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function fmtLap(ms) {
  if (!ms || ms <= 0) return '';
  const minutes = Math.floor(ms / 60000);
  const seconds = ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
  return `${minutes}:${seconds}`;
}

// Finishing state as a timing-screen label
function stateLabel(state) {
  if (!state || state === 'Finished') return '';
  if (state === 'Disqualified') return 'DSQ';
  if (state === 'Retired' || state === 'DNF') return 'DNF';
  return String(state).toUpperCase();
}

function fileNameFor(name, finished) {
  const slug = String(name || 'championship').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'championship';
  const day = new Date().toISOString().slice(0, 10);
  return `${slug}-${finished ? 'final' : 'standings'}-${day}.html`;
}

// --- Classes ------------------------------------------------------------------------------------

function classLabelFn(catalog) {
  const names = Object.fromEntries((catalog.vehicle_classes || []).map((c) => [c.name, c.translated_name]));
  return (name) => names[name] || pretty(name);
}

// Classes to show, in the championship's order, then any other class found in the data. Empty: single class.
function classOrder(settings, found) {
  const present = [...new Set(found.filter(Boolean))];
  if (!present.length) return [];
  const car = settings && settings.championship && settings.championship.car;
  const list = car && car.mode === 'multiclass' ? (car.vehicleClasses || []).filter((n) => present.includes(n)) : [];
  for (const name of present.sort()) if (!list.includes(name)) list.push(name);
  return list;
}

// --- Sections -----------------------------------------------------------------------------------

function podium(list, label) {
  if (!list.length) return '';
  const steps = [list[1], list[0], list[2]];
  const places = [2, 1, 3];
  return `<div class="podium">${label ? `<div class="podium-class">${esc(label)}</div>` : ''}<div class="steps">` +
    steps.map((d, i) => d ? `
      <div class="step p${places[i]}">
        <div class="who"><div class="name">${esc(d.name)}</div><div class="pts">${pts(d.points)} <small>PTS</small></div>${d.ai ? '<span class="ai">AI</span>' : ''}</div>
        <div class="block"><span>${places[i]}</span></div>
      </div>` : `<div class="step p${places[i]} empty"><div class="who"></div><div class="block"><span>${places[i]}</span></div></div>`).join('') +
    '</div></div>';
}

function standingsTable(list) {
  if (!list.length) return '<p class="none">No points scored yet.</p>';
  const leader = list[0].points;
  return `<table class="standings"><thead><tr><th class="pos">Pos</th><th>Driver</th><th class="n">Wins</th><th class="n">Podiums</th><th class="n">Races</th><th class="n">Gap</th><th class="n pts">Points</th></tr></thead><tbody>` +
    list.map((d, i) => `<tr class="${i < 3 ? 'top p' + (i + 1) : ''}">
      <td class="pos"><span class="posbox">${i + 1}</span></td>
      <td class="driver">${esc(d.name)}${d.ai ? ' <span class="ai">AI</span>' : ''}${d.champion ? ' <span class="crown">Champion</span>' : ''}${d.rookie ? ' <span class="rookie">Rookie</span>' : ''}</td>
      <td class="n">${d.wins}</td><td class="n">${d.podiums}</td><td class="n">${d.races}</td>
      <td class="n gap">${i === 0 ? '—' : '-' + pts(leader - d.points)}</td>
      <td class="n pts"><strong>${pts(d.points)}</strong></td></tr>`).join('') + '</tbody></table>';
}

// Season grid: every driver's finishing position in every round, coloured like a classic results matrix
function seasonGrid(list, rounds, resultsFor, pointsPositions) {
  if (!list.length || !rounds.length) return '';
  const cell = (r) => {
    if (r === undefined) return '<td class="cell none"></td>';
    if (r === null) return '<td class="cell skip" title="Round skipped">—</td>';
    const label = stateLabel(r.state);
    const cls = r.state === 'Disqualified' ? 'dsq' : label ? 'dnf'
      : r.position === 1 ? 'gold' : r.position === 2 ? 'silver' : r.position === 3 ? 'bronze'
      : r.points > 0 || r.position <= pointsPositions ? 'pts' : 'nopts';
    return `<td class="cell ${cls}${r.fastest ? ' fl' : ''}" title="${esc(`${r.track}: ${label || 'P' + r.position}, ${pts(r.points)} pts${r.fastest ? ', fastest lap' : ''}`)}">${label || r.position}<small>${r.points ? pts(r.points) : ''}</small></td>`;
  };
  return `<div class="scroll"><table class="grid"><thead><tr><th class="pos">Pos</th><th>Driver</th>${rounds.map((r) => `<th class="rnd" title="${esc(r.track)}"><span>R${r.round}</span><em>${esc(r.short)}</em></th>`).join('')}<th class="n pts">Pts</th></tr></thead><tbody>` +
    list.map((d, i) => `<tr><td class="pos"><span class="posbox">${i + 1}</span></td><td class="driver">${esc(d.name)}</td>${rounds.map((r) => cell(resultsFor(d, r))).join('')}<td class="n pts"><strong>${pts(d.points)}</strong></td></tr>`).join('') +
    '</tbody></table></div>';
}

function raceResults(results, classes, classLabel) {
  const fastestOf = (list) => list.reduce((best, r) => (r.fastest_lap > 0 && (!best || r.fastest_lap < best.fastest_lap) ? r : best), null);
  const table = (list) => {
    const fastest = fastestOf(list);
    return `<table class="results"><thead><tr><th class="pos">Pos</th><th>Driver</th><th>Status</th><th class="n">Best lap</th><th class="n pts">Pts</th></tr></thead><tbody>` +
      [...list].sort((a, b) => a.position - b.position).map((r) => `<tr class="${r.position <= 3 && !stateLabel(r.state) ? 'top p' + r.position : ''}">
        <td class="pos"><span class="posbox">${r.position}</span></td>
        <td class="driver">${esc(r.name)}${String(r.key || '').startsWith('ai:') ? ' <span class="ai">AI</span>' : ''}</td>
        <td>${stateLabel(r.state) ? `<span class="status ${r.state === 'Disqualified' ? 'dsq' : 'dnf'}">${stateLabel(r.state)}</span>` : '<span class="status ok">Finished</span>'}</td>
        <td class="n lap${fastest === r ? ' fl' : ''}">${fmtLap(r.fastest_lap) || '—'}</td>
        <td class="n pts"><strong>${r.points ? '+' + pts(r.points) : '0'}</strong></td></tr>`).join('') + '</tbody></table>';
  };
  if (!classes.length) return table(results);
  return classes.map((cls) => {
    const list = results.filter((r) => r.class === cls);
    return list.length ? `<h4 class="class-head"><span>${esc(classLabel(cls))}</span></h4>${table(list)}` : '';
  }).join('');
}

function spec(label, value) {
  return `<div class="spec"><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
}

function weatherText({ mode, slots, progression }) {
  if (mode === 'Real') return 'Real weather';
  const speed = progression === 0 ? 'synced to race' : progression === 1 ? 'real time' : `${progression}x speed`;
  return slots.map(weatherName).join(' → ') + (slots.length > 1 ? ` · ${speed}` : '');
}

// One line when every session that is run has the same weather, else one line per session
function weatherSpecs(r, s) {
  // Championships finished in older versions have one weather for every session: a template name, Real, or Slots
  if (typeof r.weather !== 'object') {
    return spec('Weather', esc(weatherText({ mode: r.weather, slots: r.weather === 'Slots' ? r.weatherSlots || [] : [r.weather], progression: r.weatherProgression })));
  }
  const lines = [['Practice', r.weather.practice, s.practice > 0], ['Qualifying', r.weather.qualify, s.qualify > 0], ['Race', r.weather.race, true]]
    .filter(([, , run]) => run).map(([label, w]) => [label, weatherText(w)]);
  if (lines.every(([, text]) => text === lines[0][1])) return spec('Weather', esc(lines[0][1]));
  return lines.map(([label, text]) => spec(`${label} weather`, esc(text))).join('');
}

function formatSection(settings, catalog, classLabel) {
  const c = settings.championship;
  const s = c.sessions, g = c.grid, r = c.rules;
  const car = c.car || {};
  const cars = car.mode === 'class' ? esc(classLabel(car.vehicleClass))
    : car.mode === 'multiclass' ? (car.vehicleClasses || []).map((n) => `<span class="tag">${esc(classLabel(n))}</span>`).join(' ')
    : car.mode === 'vehicle' ? esc(car.vehicle) : 'Any car (players choose)';
  const carsLabel = car.mode === 'multiclass' ? `Cars · multiclass (${(car.vehicleClasses || []).length} classes)` : car.mode === 'vehicle' ? 'Car' : car.mode === 'class' ? 'Vehicle class' : 'Cars';
  const yes = (b) => (b ? '<span class="yes">Allowed</span>' : '<span class="no">Not allowed</span>');
  const mins = (n) => (n > 0 ? `${n} min` : '<span class="no">None</span>');
  const tracks = c.trackMode === 'random' ? `Random draw, ${plural(c.random.count, 'round')}` : `Fixed list, ${plural((c.rounds || []).length, 'round')}`;
  const raceLength = s.raceType === 'time' ? `${s.raceLength} min${s.raceExtraLap ? ' + 1 lap' : ''}` : plural(s.raceLength, 'lap');
  const aiSlots = g.size - (settings.maxPlayers || 0);
  return `
    <div class="specs">
      <div class="spec-card wide"><h4>Cars &amp; tracks</h4><dl>
        ${spec(carsLabel, cars)}
        ${spec('Tracks', esc(tracks))}
      </dl></div>
      <div class="spec-card"><h4>Race weekend</h4><dl>
        ${spec('Practice', mins(s.practice))}
        ${spec('Qualifying', mins(s.qualify) + (s.qualify > 0 && s.qualifyLapLimit ? ` · ${s.qualifyLapLimit}-lap limit` : ''))}
        ${spec('Race', esc(raceLength))}
        ${spec('Race start', r.raceStart === 'Immediate' ? 'Straight after qualifying' : '2-minute wait after qualifying')}
        ${spec('Start time', `${String(r.hour).padStart(2, '0')}:00`)}
      </dl></div>
      <div class="spec-card"><h4>Grid</h4><dl>
        ${spec('Grid size', esc(g.fillWithAI || !settings.maxPlayers ? g.size : Math.min(settings.maxPlayers, g.size)))}
        ${spec('Human players', settings.maxPlayers ? `Up to ${esc(Math.min(settings.maxPlayers, g.size))}` : '—')}
        ${spec('AI drivers', g.fillWithAI ? `Fill the grid${aiSlots > 0 ? ` (at least ${aiSlots})` : ''}` : '<span class="no">No AI</span>')}
        ${spec('AI difficulty', g.fillWithAI ? esc(g.aiDifficulty) : '—')}
      </dl></div>
      <div class="spec-card"><h4>Rules &amp; conditions</h4><dl>
        ${spec('Damage', esc(DAMAGE[r.damage] || pretty(r.damage)))}
        ${spec('Tire wear', esc(MULTIPLIER[r.tireWear] || pretty(r.tireWear)))}
        ${spec('Fuel usage', esc(MULTIPLIER[r.fuelUsage] || pretty(r.fuelUsage)))}
        ${spec('Penalties', esc(PENALTIES[r.penalties] || pretty(r.penalties)) + (r.penalties === 'FULL' ? ` · ${plural(r.trackLimitWarnings, 'track limit warning')}` : ''))}
        ${spec('Pit speed limit', `${esc(r.pitSpeedLimit)} km/h`)}
        ${spec('Pit stops', r.pitControl === 'Manual' ? 'Manual' : 'Automatic')}
        ${weatherSpecs(r, s)}
      </dl></div>
      <div class="spec-card"><h4>Driver aids &amp; setups</h4><dl>
        ${spec('ABS', yes(r.abs))}
        ${spec('Traction control', yes(r.tcs))}
        ${spec('Stability control', yes(r.sc))}
        ${spec('Custom setups', yes(r.customSetups))}
      </dl></div>
    </div>`;
}

function scoringSection(settings) {
  const c = settings.championship;
  const sc = c.scoring, o = c.options || {};
  const multi = c.car && c.car.mode === 'multiclass';
  const bonus = (label, value, extra = '') => `<div class="bonus${value > 0 ? '' : ' off'}"><span class="b-val">${value > 0 ? '+' + pts(value) : '—'}</span><span class="b-label">${esc(label)}${extra}</span></div>`;
  return `
    <div class="scoring-head"><span class="tag big">${esc(sc.name)}</span>${multi ? '<span class="note">Multiclass: every class is scored on its own. Positions, points and bonuses count within the class.</span>' : ''}</div>
    <h4 class="sub">Points by finishing position</h4>
    <div class="points">${(sc.points || []).map((p, i) => `<div class="pp${i < 3 ? ' p' + (i + 1) : ''}"><span>P${i + 1}</span><strong>${pts(p)}</strong></div>`).join('')}</div>
    <h4 class="sub">Bonus points</h4>
    <div class="bonuses">
      ${bonus('Pole position', sc.pole)}
      ${bonus('Fastest race lap', sc.fastest_lap, sc.fastest_lap > 0 && sc.fastest_lap_top_n > 0 ? ` <small>(finishing in the top ${sc.fastest_lap_top_n})</small>` : '')}
      ${bonus('Leading a lap', sc.lap_led)}
      ${bonus('Leading the most laps', sc.most_laps_led)}
    </div>
    <h4 class="sub">Classification</h4>
    <ul class="rules">
      <li>${o.include_ai ? 'AI drivers are scored and appear in the standings.' : 'AI drivers are not scored: human drivers are ranked among themselves.'}</li>
      <li>${o.points_for_non_finishers ? 'Drivers who did not finish still receive position points.' : 'Position points go only to drivers who finish the race.'} Disqualified drivers never score.</li>
      <li>Ties are broken by countback: most wins, then most second places, and so on.</li>
      ${o.rookie_award ? '<li>The best-placed player in their first championship is named rookie of the championship.</li>' : ''}
    </ul>`;
}

// --- Report -------------------------------------------------------------------------------------

// opts: { catalog, finished, name, startedAt, finishedAt, rounds (track display names, in order), round (next round,
// current championship only), standings (sorted, with key/driver/class), history, champions (of this championship),
// settings ({ championship, serverName, maxPlayers } or null), settingsNote }
function buildReport(opts) {
  const { catalog, finished, settings } = opts;
  const classLabel = classLabelFn(catalog);
  const history = (opts.history || []).filter((h) => h && typeof h === 'object');
  const results = (h) => (Array.isArray(h.results) ? h.results : []);
  const pointsPositions = settings ? (settings.championship.scoring.points || []).length : 0;

  // Per-driver statistics from the race history
  const championKeys = new Set((opts.champions || []).map((c) => `${c.class || ''}|${c.key || c.name}`));
  const rookieKeys = new Set((opts.champions || []).filter((c) => c.rookie).map((c) => `${c.class || ''}|${c.rookie.key || c.rookie.name}`));
  const drivers = (opts.standings || []).map((d) => {
    const driver = d.driver || d.key;
    const mine = history.flatMap((h) => results(h)).filter((r) => r.key === driver && (r.class || null) === (d.class || null));
    const finishes = Array.isArray(d.finishes) ? d.finishes : [];
    return {
      ...d, driver, ai: String(driver).startsWith('ai:'),
      wins: finishes.filter((p) => p === 1).length, podiums: finishes.filter((p) => p <= 3).length, races: mine.length,
      champion: finished && championKeys.has(`${d.class || ''}|${driver}`), rookie: finished && rookieKeys.has(`${d.class || ''}|${driver}`),
    };
  });
  const classes = classOrder(settings, drivers.map((d) => d.class));
  const groups = classes.length ? classes.map((cls) => ({ cls, label: classLabel(cls), list: drivers.filter((d) => d.class === cls) })) : [{ cls: null, label: null, list: drivers }];

  // Rounds raced (or skipped), for the grid: the last entry per round number
  const raced = new Map();
  for (const h of history) raced.set(h.round, h);
  const gridRounds = [...raced.values()].sort((a, b) => a.round - b.round).map((h) => ({
    round: h.round, track: h.track || opts.rounds[h.round - 1] || `Round ${h.round}`, skipped: !!h.skipped, h,
    short: String(h.track || opts.rounds[h.round - 1] || '').split(' ').slice(0, 2).join(' '),
  }));
  // Fastest lap of each round and class, to mark it in the grid
  const fastestKey = new Map();
  for (const r of gridRounds) {
    for (const res of results(r.h)) {
      const k = `${r.round}|${res.class || ''}`;
      const best = fastestKey.get(k);
      if (res.fastest_lap > 0 && (!best || res.fastest_lap < best.fastest_lap)) fastestKey.set(k, res);
    }
  }
  const resultsFor = (d, r) => {
    if (r.skipped) return null;
    const res = results(r.h).find((x) => x.key === d.driver && (x.class || null) === (d.class || null));
    if (!res) return undefined;
    return { ...res, track: r.track, fastest: fastestKey.get(`${r.round}|${res.class || ''}`) === res };
  };

  // Headline numbers
  const totalRounds = opts.rounds.length || gridRounds.length;
  const done = gridRounds.length;
  const status = finished ? 'Final classification'
    : done === 0 ? 'Season preview' : `Standings after round ${done} of ${totalRounds}`;
  const dates = finished ? [fmtDate(opts.startedAt), fmtDate(opts.finishedAt)].filter(Boolean).join(' – ') : opts.startedAt ? `Started ${fmtDate(opts.startedAt)}` : '';
  const raceWinners = new Set(history.flatMap((h) => results(h)).filter((r) => r.position === 1 && r.state === 'Finished').map((r) => `${r.class || ''}|${r.key}`)).size;
  const carsText = (() => {
    if (!settings) return '';
    const car = settings.championship.car || {};
    if (car.mode === 'class') return classLabel(car.vehicleClass);
    if (car.mode === 'multiclass') return `${(car.vehicleClasses || []).length} classes`;
    if (car.mode === 'vehicle') return car.vehicle;
    return 'Open';
  })();

  // Champion banner (finished) or leader banner (running)
  const banner = groups.filter((g) => g.list.length).map((g) => {
    const top = g.list[0];
    const champ = finished ? (opts.champions || []).find((c) => (c.class || null) === (g.cls || null)) : null;
    const rookie = champ && champ.rookie;
    return `<div class="banner-item"><div class="banner-kicker">${finished ? 'Champion' : 'Championship leader'}${g.label ? ` · ${esc(g.label)}` : ''}</div>
      <div class="banner-name">${esc(champ ? champ.name : top.name)}</div>
      <div class="banner-meta">${pts(champ ? champ.points : top.points)} points · ${plural(top.wins, 'win')}${g.list[1] ? ` · ${pts(top.points - g.list[1].points)} clear of ${esc(g.list[1].name)}` : ''}</div>
      ${rookie ? `<div class="banner-rookie">Rookie of the championship: <strong>${esc(rookie.name)}</strong> (P${rookie.position}, ${pts(rookie.points)} pts)</div>` : ''}</div>`;
  }).join('');

  // Race-by-race results, newest last as in a season review
  const raceCards = gridRounds.map((r) => `
    <article class="race">
      <header><div class="rnd-no">R${r.round}</div><div><h3>${esc(r.track)}</h3><div class="race-meta">${r.h.finished_at ? fmtDate(r.h.finished_at) : ''}${r.skipped ? ' · Skipped by the host, no points awarded' : ` · ${plural(results(r.h).length, 'classified driver')}`}</div></div></header>
      ${r.skipped ? '<p class="none">Round skipped.</p>' : raceResults(results(r.h), classOrder(settings, results(r.h).map((x) => x.class)), classLabel)}
    </article>`).join('');
  const upcoming = finished ? [] : opts.rounds.map((t, i) => ({ round: i + 1, track: t })).filter((r) => !raced.has(r.round) && r.round >= (opts.round || 1));

  const fileName = fileNameFor(opts.name, finished);
  const generated = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.name)} — ${esc(status)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="flagstrip" aria-hidden="true"></div>
<header class="hero">
  <div class="wrap">
    <div class="kicker"><span class="slash"></span>${esc(status)}</div>
    <h1>${esc(opts.name)}</h1>
    <div class="hero-meta">
      ${dates ? `<span>${esc(dates)}</span>` : ''}
      ${settings && settings.serverName && settings.serverName !== opts.name ? `<span>${esc(settings.serverName)}</span>` : ''}
    </div>
    <div class="stats">
      <div class="stat"><strong>${done}${totalRounds ? `<small>/${totalRounds}</small>` : ''}</strong><span>Rounds</span></div>
      <div class="stat"><strong>${drivers.length}</strong><span>Drivers</span></div>
      <div class="stat"><strong>${raceWinners}</strong><span>Race winners</span></div>
      ${carsText ? `<div class="stat"><strong class="txt">${esc(carsText)}</strong><span>Cars</span></div>` : ''}
      ${settings ? `<div class="stat"><strong class="txt wrap">${esc(settings.championship.scoring.name)}</strong><span>Scoring</span></div>` : ''}
    </div>
  </div>
</header>

<main class="wrap">
  ${banner ? `<section class="banner${finished ? ' final' : ''}">${banner}</section>` : ''}

  <section>
    <h2><span>01</span>${finished ? 'Final standings' : 'Championship standings'}</h2>
    ${!drivers.length ? '<p class="none">No races scored yet in this championship.</p>' : groups.filter((g) => g.list.length).map((g) => `
      <div class="class-block">
        ${g.label ? `<h3 class="class-title"><span>${esc(g.label)}</span></h3>` : ''}
        ${podium(g.list.slice(0, 3))}
        ${standingsTable(g.list)}
      </div>`).join('')}
  </section>

  ${gridRounds.length && drivers.length ? `<section>
    <h2><span>02</span>Season results grid</h2>
    <p class="lead">Finishing position in every round, with the points scored. <span class="key gold">1st</span><span class="key silver">2nd</span><span class="key bronze">3rd</span><span class="key pts">Points</span><span class="key nopts">No points</span><span class="key dnf">DNF</span><span class="key fl">Fastest lap</span></p>
    ${groups.filter((g) => g.list.length).map((g) => `${g.label ? `<h3 class="class-title"><span>${esc(g.label)}</span></h3>` : ''}${seasonGrid(g.list, gridRounds, resultsFor, pointsPositions)}`).join('')}
  </section>` : ''}

  <section>
    <h2><span>03</span>Race results</h2>
    ${raceCards || '<p class="none">No races completed yet.</p>'}
    ${upcoming.length ? `<div class="upcoming"><h3>Still to race</h3><ol>${upcoming.map((r) => `<li><span>R${r.round}</span>${esc(r.track)}</li>`).join('')}</ol></div>` : ''}
  </section>

  <section>
    <h2><span>04</span>Format &amp; rules</h2>
    ${settings ? formatSection(settings, catalog, classLabel) : `<p class="none">${esc(opts.settingsNote || 'Settings not available.')}</p>`}
  </section>

  <section>
    <h2><span>05</span>Scoring</h2>
    ${settings ? scoringSection(settings) : `<p class="none">${esc(opts.settingsNote || 'Settings not available.')}</p>`}
  </section>
</main>

<footer>
  <div class="flagstrip small" aria-hidden="true"></div>
  <div class="wrap">Generated by the AMS2 Championship Manager on ${esc(generated)} · Automobilista 2 dedicated server</div>
</footer>
</body>
</html>
`;
  return { html, fileName };
}

const CSS = `
:root {
  --bg: #0b0d10; --panel: #14181d; --panel2: #1a1f26; --line: #262d36; --text: #eef1f4; --muted: #8b95a1;
  --red: #e10600; --red2: #ff2d20; --gold: #f5c518; --silver: #c9d1d9; --bronze: #d08b4f;
  --green: #2fbf71; --purple: #a855f7; --cond: "Bahnschrift", "DIN Alternate", "Barlow Condensed", "Roboto Condensed", "Arial Narrow", sans-serif;
}
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: var(--text); font: 15px/1.5 "Segoe UI", system-ui, -apple-system, Roboto, sans-serif;
  background: var(--bg) repeating-linear-gradient(45deg, rgba(255,255,255,.018) 0 2px, transparent 2px 6px); }
.wrap { max-width: 1180px; margin: 0 auto; padding: 0 24px; }
.flagstrip { height: 18px; background: conic-gradient(#fff 25%, #111 0 50%, #fff 0 75%, #111 0) 0 0 / 18px 18px; }
.flagstrip.small { height: 10px; background-size: 10px 10px; opacity: .8; }
h1, h2, h3, h4, .kicker, .stat, th, .posbox, .tag, .banner-name, .rnd-no, .pp, .b-val { font-family: var(--cond); }

/* Hero */
.hero { position: relative; overflow: hidden; padding: 44px 0 34px; border-bottom: 4px solid var(--red);
  background: linear-gradient(115deg, #1b0303 0%, #0b0d10 46%), var(--bg); }
.hero::after { content: ""; position: absolute; right: -80px; top: 0; bottom: 0; width: 520px; transform: skewX(-18deg);
  background: linear-gradient(90deg, transparent, rgba(225,6,0,.16)), repeating-linear-gradient(90deg, rgba(255,255,255,.05) 0 3px, transparent 3px 28px); }
.hero .wrap { position: relative; z-index: 1; }
.kicker { display: inline-flex; align-items: center; gap: 10px; color: var(--red2); text-transform: uppercase; letter-spacing: .18em; font-size: 14px; font-weight: 700; }
.slash { width: 34px; height: 6px; background: var(--red); transform: skewX(-30deg); display: inline-block; }
h1 { margin: 8px 0 6px; font-size: clamp(36px, 6vw, 68px); line-height: 1; text-transform: uppercase; font-style: italic; font-weight: 800; letter-spacing: -.01em; }
.hero-meta { display: flex; flex-wrap: wrap; gap: 8px 22px; color: var(--muted); font-size: 14px; }
.hero-meta span + span::before { content: "/"; margin-right: 22px; color: var(--red); }
.stats { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 26px; }
.stat { min-width: 120px; padding: 10px 18px 10px 16px; background: rgba(255,255,255,.04); border-left: 4px solid var(--red); transform: skewX(-10deg); }
.stat > * { display: block; transform: skewX(10deg); }
.stat strong { font-size: 30px; line-height: 1.05; font-weight: 700; }
.stat strong.txt { font-size: 20px; line-height: 1.5; white-space: nowrap; }
.stat strong.txt.wrap { white-space: normal; max-width: 300px; line-height: 1.2; padding: 4px 0; }
.stat strong small { font-size: 16px; color: var(--muted); font-weight: 400; }
.stat span { color: var(--muted); text-transform: uppercase; letter-spacing: .12em; font-size: 11px; }

/* Sections */
section { margin: 42px 0; }
h2 { display: flex; align-items: center; gap: 14px; margin: 0 0 18px; font-size: 28px; text-transform: uppercase; font-style: italic; font-weight: 800; letter-spacing: .01em; }
h2 span { color: var(--bg); background: var(--red); font-size: 16px; padding: 2px 12px; transform: skewX(-15deg); font-style: normal; }
h2::after { content: ""; flex: 1; height: 2px; background: linear-gradient(90deg, var(--line), transparent); }
.lead { color: var(--muted); font-size: 13px; margin: -6px 0 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.none { color: var(--muted); font-style: italic; padding: 18px; background: var(--panel); border: 1px dashed var(--line); }

/* Champion / leader banner */
.banner { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
.banner-item { position: relative; padding: 22px 26px; background: linear-gradient(120deg, var(--panel2), var(--panel)); border: 1px solid var(--line); border-left: 6px solid var(--red); overflow: hidden; }
.banner.final .banner-item { border-left-color: var(--gold); background: linear-gradient(120deg, #2a2208, var(--panel) 70%); }
.banner-item::after { content: ""; position: absolute; right: 0; top: 0; bottom: 0; width: 90px; opacity: .14;
  background: conic-gradient(#fff 25%, transparent 0 50%, #fff 0 75%, transparent 0) 0 0 / 22px 22px; }
.banner-kicker { color: var(--muted); text-transform: uppercase; letter-spacing: .16em; font-size: 12px; font-weight: 700; }
.banner.final .banner-kicker { color: var(--gold); }
.banner-name { font-size: 40px; line-height: 1.1; font-weight: 800; font-style: italic; text-transform: uppercase; margin: 4px 0; }
.banner-meta { color: var(--muted); }
.banner-rookie { margin-top: 10px; font-size: 14px; color: var(--text); }

/* Podium */
.class-block { margin-bottom: 30px; }
.class-title { margin: 26px 0 12px; font-size: 20px; text-transform: uppercase; font-style: italic; }
.class-title span { display: inline-block; padding: 3px 16px; border-left: 5px solid var(--red); background: var(--panel2); }
.podium { margin: 6px 0 18px; }
.steps { display: grid; grid-template-columns: repeat(3, 1fr); align-items: end; gap: 10px; max-width: 720px; margin: 0 auto; }
.step .who { text-align: center; padding: 0 6px 10px; }
.step .name { font-family: var(--cond); font-size: 20px; font-weight: 700; text-transform: uppercase; line-height: 1.15; overflow-wrap: anywhere; }
.step .pts { color: var(--muted); font-family: var(--cond); font-size: 17px; }
.step .pts small { font-size: 11px; letter-spacing: .1em; }
.step .block { display: flex; align-items: flex-start; justify-content: center; padding-top: 8px; clip-path: polygon(8% 0, 100% 0, 92% 100%, 0 100%); }
.step .block span { font-family: var(--cond); font-weight: 800; font-style: italic; font-size: 44px; color: rgba(0,0,0,.55); }
.step.p1 .block { height: 130px; background: linear-gradient(180deg, #ffe066, var(--gold) 40%, #b8860b); }
.step.p2 .block { height: 96px; background: linear-gradient(180deg, #f1f4f7, var(--silver) 40%, #8b949e); }
.step.p3 .block { height: 74px; background: linear-gradient(180deg, #f0b27a, var(--bronze) 40%, #8a5226); }
.step.empty .block { opacity: .25; }
.step.p1 .name { font-size: 24px; color: var(--gold); }

/* Tables */
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th { text-align: left; color: var(--muted); font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .12em; padding: 8px 10px; border-bottom: 2px solid var(--red); }
td { padding: 8px 10px; border-bottom: 1px solid var(--line); }
td.n, th.n { text-align: right; }
th.pos, td.pos { width: 58px; }
.standings, .results { background: var(--panel); }
.standings tbody tr:hover, .results tbody tr:hover { background: var(--panel2); }
.posbox { display: inline-flex; align-items: center; justify-content: center; min-width: 34px; height: 26px; font-weight: 700; font-size: 16px; background: #2a313a; transform: skewX(-12deg); }
tr.p1 .posbox { background: var(--gold); color: #111; }
tr.p2 .posbox { background: var(--silver); color: #111; }
tr.p3 .posbox { background: var(--bronze); color: #111; }
td.driver { font-weight: 600; text-transform: uppercase; letter-spacing: .02em; }
td.pts strong { font-family: var(--cond); font-size: 19px; }
td.gap { color: var(--muted); }
.ai, .crown, .rookie, .tag { display: inline-block; font-size: 10px; font-weight: 700; letter-spacing: .1em; padding: 1px 7px; text-transform: uppercase; vertical-align: 2px; transform: skewX(-10deg); }
.ai { background: #2a313a; color: var(--muted); }
.crown { background: var(--gold); color: #111; }
.rookie { background: #1e3a5f; color: #8cc4ff; }
.tag { background: var(--panel2); border: 1px solid var(--line); color: var(--text); font-size: 12px; padding: 2px 9px; margin: 2px 0; }
.tag.big { font-size: 16px; padding: 4px 14px; border-left: 4px solid var(--red); }

/* Season grid */
.scroll { overflow-x: auto; border: 1px solid var(--line); background: var(--panel); margin-bottom: 18px; }
.grid th.rnd { text-align: center; min-width: 52px; padding: 6px 4px; }
.grid th.rnd span { display: block; color: var(--text); font-size: 14px; }
.grid th.rnd em { display: block; font-style: normal; font-size: 9px; letter-spacing: .04em; max-width: 70px; margin: 0 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.grid td.cell { text-align: center; font-family: var(--cond); font-weight: 700; font-size: 16px; padding: 5px 3px; border-left: 1px solid var(--bg); line-height: 1.1; }
.grid td.cell small { display: block; font-size: 10px; font-weight: 400; opacity: .75; }
.cell.gold, .key.gold { background: var(--gold); color: #111; }
.cell.silver, .key.silver { background: var(--silver); color: #111; }
.cell.bronze, .key.bronze { background: var(--bronze); color: #111; }
.cell.pts, .key.pts { background: #17432c; color: #b9f3d0; }
.cell.nopts, .key.nopts { background: #22282f; color: var(--muted); }
.cell.dnf, .key.dnf { background: #3d1518; color: #ff9b94; }
.cell.dsq { background: #000; color: #fff; }
.cell.skip { color: var(--muted); }
.cell.none { background: transparent; }
.cell.fl, .key.fl { box-shadow: inset 0 -4px 0 var(--purple); }
.key { display: inline-block; padding: 1px 8px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; }
.key.fl { background: var(--panel2); color: var(--text); }

/* Race cards */
.race { background: var(--panel); border: 1px solid var(--line); margin-bottom: 18px; break-inside: avoid; }
.race > header { display: flex; align-items: center; gap: 16px; padding: 14px 18px; background: linear-gradient(90deg, var(--panel2), var(--panel)); border-bottom: 1px solid var(--line); position: relative; }
.race > header::after { content: ""; position: absolute; right: 0; top: 0; bottom: 0; width: 120px; opacity: .1;
  background: conic-gradient(#fff 25%, transparent 0 50%, #fff 0 75%, transparent 0) 0 0 / 16px 16px; }
.rnd-no { font-size: 30px; font-weight: 800; font-style: italic; color: var(--red2); min-width: 64px; }
.race h3 { margin: 0; font-size: 22px; text-transform: uppercase; font-style: italic; }
.race-meta { color: var(--muted); font-size: 13px; }
.race .results { background: transparent; }
.race .class-head { margin: 14px 18px 4px; font-size: 14px; text-transform: uppercase; letter-spacing: .12em; color: var(--muted); }
.race .class-head span { border-left: 4px solid var(--red); padding-left: 10px; }
.race .none { margin: 14px 18px; }
td.lap { font-family: var(--cond); font-size: 16px; color: var(--muted); }
td.lap.fl { color: var(--purple); font-weight: 700; }
td.lap.fl::after { content: " FL"; font-size: 10px; letter-spacing: .1em; }
.status { font-size: 11px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }
.status.ok { color: var(--green); }
.status.dnf { color: #ff8a80; }
.status.dsq { background: #000; color: #fff; padding: 1px 6px; }
.upcoming { margin-top: 18px; padding: 16px 20px; border: 1px dashed var(--line); }
.upcoming h3 { margin: 0 0 10px; text-transform: uppercase; font-style: italic; color: var(--muted); }
.upcoming ol { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.upcoming li { background: var(--panel); padding: 5px 12px; border-left: 3px solid var(--line); }
.upcoming li span { font-family: var(--cond); color: var(--red2); font-weight: 700; margin-right: 8px; }

/* Format & rules */
.specs { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
.spec-card { background: var(--panel); border: 1px solid var(--line); border-top: 3px solid var(--red); padding: 14px 18px; }
.spec-card.wide { grid-column: 1 / -1; }
.spec-card h4 { margin: 0 0 8px; font-size: 16px; text-transform: uppercase; letter-spacing: .08em; font-style: italic; }
.spec-card dl { margin: 0; }
.spec { display: flex; justify-content: space-between; gap: 14px; padding: 6px 0; border-bottom: 1px solid var(--line); }
.spec:last-child { border-bottom: 0; }
.spec dt { color: var(--muted); font-size: 13px; }
.spec dd { margin: 0; text-align: right; font-weight: 600; }
.yes { color: var(--green); }
.no { color: var(--muted); }

/* Scoring */
.scoring-head { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
.scoring-head .note { color: var(--muted); font-size: 14px; }
h4.sub { margin: 22px 0 10px; color: var(--muted); font-size: 13px; text-transform: uppercase; letter-spacing: .16em; }
.points { display: flex; flex-wrap: wrap; gap: 6px; }
.pp { display: flex; flex-direction: column; align-items: center; min-width: 54px; padding: 6px 8px; background: var(--panel); border: 1px solid var(--line); }
.pp span { color: var(--muted); font-size: 12px; }
.pp strong { font-size: 22px; line-height: 1.1; }
.pp.p1 { border-color: var(--gold); } .pp.p1 strong { color: var(--gold); }
.pp.p2 { border-color: var(--silver); } .pp.p3 { border-color: var(--bronze); }
.bonuses { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.bonus { display: flex; align-items: center; gap: 14px; padding: 10px 14px; background: var(--panel); border: 1px solid var(--line); }
.bonus .b-val { font-size: 26px; font-weight: 800; color: var(--red2); min-width: 46px; }
.bonus.off { opacity: .5; } .bonus.off .b-val { color: var(--muted); }
.rules { margin: 0; padding-left: 20px; color: var(--text); }
.rules li { margin: 4px 0; }
.rules li::marker { color: var(--red); }

footer { margin-top: 60px; color: var(--muted); font-size: 12px; }
footer .wrap { padding-top: 14px; padding-bottom: 28px; }

@media (max-width: 640px) {
  .wrap { padding: 0 14px; }
  .stat { min-width: 0; flex: 1 1 40%; }
  .banner-name { font-size: 30px; }
  .step .name { font-size: 15px; } .step.p1 .name { font-size: 17px; }
  td, th { padding: 6px; }
  .standings th:nth-child(5), .standings td:nth-child(5), .standings th:nth-child(4), .standings td:nth-child(4) { display: none; }
}
@media print {
  body { background: var(--bg); }
  section { break-inside: auto; }
  .scroll { overflow: visible; }
}
`;

module.exports = { buildReport, fileNameFor };
