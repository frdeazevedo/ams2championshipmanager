'use strict';
// Scoring presets offered by the Championship Manager. The dedicated server does not expose the game's own
// championship scoring list, so these reproduce the real-world series rules that AMS2's championships are
// modelled on. Positions beyond the points list score nothing. Bonus fields are explained in the addon config.

const range = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => from - i);

const SCORING_SYSTEMS = [
  { id: 'F1_2010', name: 'Formula 1 (2010-2018, 2025+)', points: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] },
  { id: 'F1_2019', name: 'Formula 1 (2019-2024, fastest lap bonus)', points: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1], fastest_lap: 1, fastest_lap_top_n: 10 },
  { id: 'F1_2003', name: 'Formula 1 (2003-2009)', points: [10, 8, 6, 5, 4, 3, 2, 1] },
  { id: 'F1_1991', name: 'Formula 1 (1991-2002)', points: [10, 6, 4, 3, 2, 1] },
  { id: 'F1_1961', name: 'Formula 1 (1961-1990)', points: [9, 6, 4, 3, 2, 1] },
  { id: 'F1_1950', name: 'Formula 1 (1950-1959, fastest lap bonus)', points: [8, 6, 4, 3, 2], fastest_lap: 1 },
  { id: 'INDYCAR', name: 'IndyCar (pole, lap led and most laps led bonuses)', points: [50, 40, 35, 32, 30, 28, 26, 24, 22, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 5, 5, 5, 5, 5, 5, 5, 5], pole: 1, lap_led: 1, most_laps_led: 2 },
  { id: 'NASCAR', name: 'NASCAR Cup (2017+, no stage points)', points: [40, ...range(35, 2), 1, 1, 1, 1, 1] },
  { id: 'MOTOGP', name: 'MotoGP', points: [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1] },
  { id: 'BTCC', name: 'BTCC (pole, fastest lap and lap led bonuses)', points: [20, 17, 15, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], pole: 1, fastest_lap: 1, lap_led: 1 },
  { id: 'WEC', name: 'WEC (pole bonus)', points: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1], pole: 1 },
  { id: 'SUPER_GT', name: 'Super GT', points: [20, 15, 11, 8, 6, 5, 4, 3, 2, 1] },
  { id: 'TOP20', name: 'Everyone scores (20 to 1)', points: range(20, 1) },
  { id: 'CUSTOM', name: 'Custom', points: [10, 8, 6, 5, 4, 3, 2, 1] },
];

function withDefaults(system) {
  return { pole: 0, fastest_lap: 0, fastest_lap_top_n: 0, lap_led: 0, most_laps_led: 0, ...system };
}

module.exports = { SCORING_SYSTEMS: SCORING_SYSTEMS.map(withDefaults) };
