// Blacktide — Cannon & Crown: every tunable number lives here so the other
// modules stay about rules and drawing, never about magic constants.
export const VIEW = { width: 1280, height: 480 };
export const WORLD = { width: 2600, height: 1500 };
export const STEP = 1 / 60;
export const VOYAGE_SECONDS = 300; // 5:00 on the clock
export const WIN_GOLD = 500;
export const SHIP = {
  turnRate: 2.2, // radians per second at full helm
  accel: 46, // sail power, px/s^2
  maxSpeed: 165, // px/s with a fair wind behind
  drag: 0.55, // 1/s
  hull: 100,
  broadsideRange: 330,
  broadsideCooldown: 1.1, // seconds between volleys
  ballSpeed: 420,
  ballDamage: 14,
};
export const ENEMY = {
  count: 3,
  hull: 34,
  speed: 68,
  chaseRange: 650,
  fireRange: 240,
  fireCooldown: 3.6,
  ballDamage: 3,
  bounty: 60, // gold for sinking one
};
export const CARGO = {
  rumPrice: 14,
  spicePrice: 26,
  silkPrice: 38,
  crateGold: 35,
};
export const WIND = {
  // The wind veers slowly; sailing with it is fast, beating into it is slow.
  baseSpeed: 1.0,
  veerRate: 0.05, // radians per second of drift
  gustPeriod: 23, // seconds between gusts
  gustStrength: 0.45,
};
export const PORTS = [
  { name: 'Port Royal', x: 260, y: 300, buys: 'rum', price: 16 },
  { name: 'Tortuga', x: 2280, y: 1180, buys: 'spice', price: 30 },
  { name: 'Isla Verde', x: 1300, y: 220, buys: 'silk', price: 44 },
];
export const ISLANDS = [
  { name: 'Skull Rock', x: 640, y: 1080, r: 90 },
  { name: 'Dead Man Cay', x: 1750, y: 620, r: 70 },
  { name: 'Gull Reef', x: 2050, y: 380, r: 54 },
  { name: 'Widow Shoal', x: 980, y: 760, r: 46 },
];
export const ROCKS = [
  { x: 520, y: 520, r: 26 }, { x: 900, y: 1240, r: 30 }, { x: 1500, y: 980, r: 24 },
  { x: 1980, y: 900, r: 28 }, { x: 1120, y: 420, r: 22 }, { x: 2350, y: 700, r: 26 },
  { x: 760, y: 180, r: 20 }, { x: 1680, y: 1330, r: 24 },
];
export const CREW_NAMES = [
  'Capt. Mara', 'Bosun Kett', 'Gunner Odo', 'Cook Sable',
  'Lookout Finn', 'Carp. Wren', 'Quarterm. Ivo', 'Sailmaker Tess',
];
export const SHOT_SEED = 7;
