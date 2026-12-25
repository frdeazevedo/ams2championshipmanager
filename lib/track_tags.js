// Track types and the car classes that fit them. Used by the manager (Node) and the web page (served as
// /track_tags.js), so the eligible track pool is computed the same way in both.
//
// The dedicated server only reports a track's id, name, grid size and default date: nothing says whether it is
// a road circuit, an oval or a dirt track. The types below are therefore derived from the track names, and the
// server admin can override any track in the manager (settings.trackTags).
(function (root) {
  'use strict';

  const TRACK_TYPES = [
    { id: 'road', label: 'Road circuit' },
    { id: 'oval', label: 'Oval' },
    { id: 'kart', label: 'Kart track' },
    { id: 'rallycross', label: 'Rallycross' },
    { id: 'dirt', label: 'Dirt track' },
    { id: 'stadium', label: 'Stadium (STT)' },
  ];
  const TYPE_IDS = TRACK_TYPES.map((t) => t.id);

  // First match wins; anything else is a road circuit
  const TRACK_RULES = [
    [/_RX$/i, 'rallycross'],
    [/^Tykki_Tarmac$/i, 'rallycross'],
    [/_DIRT\d*$/i, 'dirt'],
    [/_STT$/i, 'stadium'],
    [/oval/i, 'oval'],
    [/kart/i, 'kart'],
    [/^Speedland\d+$/i, 'kart'],
    // Granja Viana kart circuit layout used by the Copa Sao Paulo de Kart
    [/^CopaSaoPauloStage\d+$/i, 'kart'],
  ];

  // Track types each car class is meant for. Classes not listed are road cars.
  const KART = ['kart'];
  const OFFROAD = ['rallycross', 'dirt'];
  const OVAL_AND_ROAD = ['road', 'oval'];
  const CLASS_TRACK_TYPES = {
    KartShifter: KART, Kart125cc: KART, KartRental: KART, KartGX390: KART,
    SuperKart: ['kart', 'road'],
    RX: OFFROAD, Kartcross: OFFROAD, 'F-Dirt': OFFROAD,
    STT: ['stadium'],
    Stock_USA_Gen1: OVAL_AND_ROAD, Stock_USA_Gen2: OVAL_AND_ROAD, Stock_USA_Gen3: OVAL_AND_ROAD,
    'F-USA_Gen1': OVAL_AND_ROAD, 'F-USA_Gen2': OVAL_AND_ROAD, 'F-USA_Gen3': OVAL_AND_ROAD, 'F-USA_2023': OVAL_AND_ROAD,
  };
  const DEFAULT_CLASS_TRACK_TYPES = ['road'];

  function defaultTrackType(name) {
    for (const [pattern, type] of TRACK_RULES) if (pattern.test(name)) return type;
    return 'road';
  }

  function trackType(name, overrides) {
    const o = overrides && overrides[name];
    return TYPE_IDS.includes(o) ? o : defaultTrackType(name);
  }

  // The classes the championship's cars belong to: one class, several (multiclass), or none when players may
  // pick any car
  function championshipClasses(championship, catalog) {
    const car = championship.car;
    if (car.mode === 'class') return [car.vehicleClass];
    if (car.mode === 'multiclass') return [...new Set(car.vehicleClasses || [])];
    if (car.mode === 'vehicle') {
      const v = catalog.vehicles.find((x) => x.name === car.vehicle);
      return v ? [v.class] : [];
    }
    return [];
  }

  // The single class of the championship's cars, or null for any car or several classes
  function championshipClass(championship, catalog) {
    const list = championshipClasses(championship, catalog);
    return list.length === 1 ? list[0] : null;
  }

  function classTrackTypes(className) {
    return [...(CLASS_TRACK_TYPES[className] || DEFAULT_CLASS_TRACK_TYPES)];
  }

  // Track types that suit every class of the championship (in TRACK_TYPES order). May be empty, for example
  // karts together with rallycross cars; the admin then picks the types.
  function classesTrackTypes(classNames) {
    if (!classNames.length) return classTrackTypes(null);
    const lists = classNames.map(classTrackTypes);
    return TYPE_IDS.filter((t) => lists.every((l) => l.includes(t)));
  }

  // Default track types of this championship's cars
  function defaultTrackTypes(championship, catalog) {
    return classesTrackTypes(championshipClasses(championship, catalog));
  }

  // Track types allowed in this championship: the admin's choice, or the default of the cars
  function allowedTrackTypes(championship, catalog) {
    const chosen = championship.random && championship.random.trackTypes;
    if (Array.isArray(chosen) && chosen.length) return chosen.filter((t) => TYPE_IDS.includes(t));
    return defaultTrackTypes(championship, catalog);
  }

  // Tracks a random championship can draw from, sorted by name
  function eligibleTracks(settings, catalog) {
    const c = settings.championship;
    const allowed = allowedTrackTypes(c, catalog);
    const excluded = new Set((c.random && c.random.excluded) || []);
    return catalog.tracks
      .filter((t) => allowed.includes(trackType(t.name, settings.trackTags)) && t.gridsize >= c.grid.size && !excluded.has(t.name))
      .map((t) => t.name)
      .sort();
  }

  // A drawn list fits the pool: right length, every track from the pool, no track twice
  function isValidDraw(draw, pool, count) {
    if (!Array.isArray(draw) || draw.length !== count) return false;
    const inPool = new Set(pool);
    return draw.every((name) => inPool.has(name)) && new Set(draw).size === draw.length;
  }

  // Pick count different tracks from the pool in random order
  function drawTracks(pool, count, random = Math.random) {
    const list = [...pool];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list.slice(0, Math.min(count, list.length));
  }

  const api = { TRACK_TYPES, TYPE_IDS, CLASS_TRACK_TYPES, defaultTrackType, trackType, championshipClass, championshipClasses, classTrackTypes, classesTrackTypes, defaultTrackTypes, allowedTrackTypes, eligibleTracks, isValidDraw, drawTracks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TrackTags = api;
})(this);
