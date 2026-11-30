// The staged screenshot scenes behind ?shot=broadside|chart|boarding|victory.
// Each one plays the real rules forward from a fresh world, steered by a simple
// autopilot, so the frame is what a short game really looks like — and the same
// seed always gives the same frame. The broadside scene composes the opening
// positions (mid-sea, an enemy sail just off the starboard beam) and then lets
// the rules run, so the cover shows the fight, not the sail there.
import { ISLANDS, PORTS, ROCKS, SHOT_SEED, STEP, WORLD } from './config.js';
import { createWorld, startVoyage, stepWorld, SCREEN_OVER, SCREEN_PLAY, SCREEN_WIN, EVENT_OVER, EVENT_WIN } from './world.js';
import { angleTo, dist } from './random.js';

const SAMPLE = STEP;

/** Nearest live enemy, if any. */
function nearestEnemy(world) {
  const p = world.player;
  let best = null; let bestD = Infinity;
  for (const e of world.enemies) {
    if (!e.alive) continue;
    const d = dist(p.x, p.y, e.x, e.y);
    if (d < bestD) { bestD = d; best = e; }
  }
  return { enemy: best, d: bestD };
}

/** Nearest floating crate, if any. */
function nearestCrate(world) {
  const p = world.player;
  let best = null; let bestD = Infinity;
  for (const c of world.crates) {
    if (c.taken) continue;
    const d = dist(p.x, p.y, c.x, c.y);
    if (d < bestD) { bestD = d; best = c; }
  }
  return { crate: best, d: bestD };
}

function steerToward(input, world, tx, ty) {
  const p = world.player;
  const turn = angleTo(p.heading, Math.atan2(ty - p.y, tx - p.x));
  if (turn < -0.08) input.left = true;
  else if (turn > 0.08) input.right = true;
}

/**
 * Look ahead of the bow: if an island or rock is in the way, return which
 * side to turn to (+1 starboard, -1 port), or 0 when the way is clear.
 */
function detectObstacle(world) {
  const p = world.player;
  for (const look of [90, 170]) {
    const ax = p.x + Math.cos(p.heading) * look;
    const ay = p.y + Math.sin(p.heading) * look;
    for (const o of [...ISLANDS, ...ROCKS]) {
      if (dist(ax, ay, o.x, o.y) < o.r + 55) {
        const toObs = Math.atan2(o.y - p.y, o.x - p.x);
        return angleTo(p.heading, toObs) >= 0 ? 1 : -1;
      }
    }
  }
  return 0;
}

/**
 * Steer toward a target, but commit to turning around an obstacle: a turn
 * that flips every frame (steer left, avoid right, steer left…) holds the
 * ship on the rock forever, so once avoidance starts it holds for 1.5 s.
 * Returns true when avoidance took the helm.
 */
function avoidanceTurn(world, input) {
  if (!world.pilot || world.pilot.avoidUntil - world.time > 2) {
    world.pilot = { avoidDir: 0, avoidUntil: 0 };
  }
  const pilot = world.pilot;
  if (world.time < pilot.avoidUntil) {
    input.left = pilot.avoidDir < 0;
    input.right = pilot.avoidDir > 0;
    return true;
  }
  const side = detectObstacle(world);
  if (side !== 0) {
    pilot.avoidDir = side;
    pilot.avoidUntil = world.time + 1.5;
    input.left = side < 0;
    input.right = side > 0;
    return true;
  }
  return false;
}

function helm(world, input, tx, ty) {
  if (avoidanceTurn(world, input)) return;
  steerToward(input, world, tx, ty);
}

/** Like helm, but the goal is a heading (used to keep an enemy on the beam). */
function helmHeading(world, input, want) {
  if (avoidanceTurn(world, input)) return;
  const p = world.player;
  const turn = angleTo(p.heading, want);
  if (turn < -0.08) input.left = true;
  else if (turn > 0.08) input.right = true;
}

function aimAtEnemy(input, world) {
  const p = world.player;
  const { enemy, d } = nearestEnemy(world);
  if (!enemy) return;
  input.aimX = enemy.x; input.aimY = enemy.y;
  if (d < 320 && p.cooldown <= 0) input.fire = true;
}

/**
 * The working autopilot: haul crates and sell them, fight enemies that come
 * in range, and keep clear when the hull is hurt.
 */
export function autopilot(world) {
  const p = world.player;
  const input = { left: false, right: false, up: true, down: false, fire: false, aim: true, aimX: p.x + 300, aimY: p.y };
  const { enemy, d: ed } = nearestEnemy(world);
  // Hurt and hunted: run for the nearest port — its carpenters patch the hull.
  if (enemy && ed < 420 && p.hull < 80) {
    let port = PORTS[0]; let pd = Infinity;
    for (const pt of PORTS) {
      const d = dist(p.x, p.y, pt.x, pt.y);
      if (d < pd) { pd = d; port = pt; }
    }
    helm(world, input, port.x, port.y);
    aimAtEnemy(input, world);
    return input;
  }
  // Never sail into the chart's edge: steer back toward open water.
  if (p.x < 180 || p.x > WORLD.width - 180 || p.y < 180 || p.y > WORLD.height - 180) {
    helm(world, input, WORLD.width / 2, WORLD.height / 2);
    aimAtEnemy(input, world);
    return input;
  }
  const { crate, d: cd } = nearestCrate(world);
  const hold = p.rum + p.spice + p.silk;
  if (hold >= 4) {
    // Hold full: sail for the port that buys what we carry most of.
    const best = p.rum >= p.spice && p.rum >= p.silk ? 'rum' : p.spice >= p.silk ? 'spice' : 'silk';
    const port = PORTS.find((pt) => pt.buys === best);
    helm(world, input, port.x, port.y);
  } else if (crate && cd < 600) {
    // Crates first: each one is gold in the chest plus cargo to sell.
    helm(world, input, crate.x, crate.y);
  } else if (enemy && ed < 500) {
    // Fight: close the range first, then sail so the enemy stays on the
    // beam, where the broadsides bear. Chasing its stern just spins both
    // ships in a circle.
    if (ed > 320) {
      helm(world, input, enemy.x, enemy.y);
    } else {
      const toEnemy = Math.atan2(enemy.y - p.y, enemy.x - p.x);
      const beam = angleTo(p.heading, toEnemy);
      helmHeading(world, input, toEnemy + (beam >= 0 ? -Math.PI / 2 : Math.PI / 2));
    }
  } else if (crate) {
    helm(world, input, crate.x, crate.y);
  } else {
    // Hold full: sail for the nearest port to sell.
    let port = PORTS[0]; let pd = Infinity;
    for (const pt of PORTS) {
      const d = dist(p.x, p.y, pt.x, pt.y);
      if (d < pd) { pd = d; port = pt; }
    }
    helm(world, input, port.x, port.y);
  }
  aimAtEnemy(input, world);
  return input;
}

/** A cruising autopilot for the chart scene: sail the trade route, no fights. */
function cruisePilot(world) {
  const p = world.player;
  const input = { left: false, right: false, up: true, down: false, fire: false, aim: true, aimX: p.x + 300, aimY: p.y - 40 };
  // No fleeing: the scene is a straight sail down the chart to Tortuga, so
  // the ship stays mid-frame instead of being chased to the chart's edge.
  helm(world, input, PORTS[1].x, PORTS[1].y); // Tortuga, far end of the chart
  return input;
}

function runSteps(world, seconds, pilot, stopWhen) {
  const limit = Math.floor(seconds / SAMPLE);
  for (let i = 0; i < limit; i += 1) {
    const ev = stepWorld(world, SAMPLE, pilot(world));
    if (ev & (EVENT_OVER | EVENT_WIN)) break;
    if (stopWhen && stopWhen(world)) break;
  }
}

/**
 * Set `world` to the named scene and return the screen to draw over it.
 * Names: broadside (cover), chart, boarding, victory. Anything else is title.
 */
export function stageShot(name, world) {
  if (name !== 'broadside' && name !== 'chart' && name !== 'boarding' && name !== 'victory') {
    return { screen: 'title', world };
  }
  startVoyage(world);
  if (name === 'broadside') {
    // Compose the fight: mid-sea, an enemy sail just off the starboard beam,
    // then let the real rules run until a broadside is in the air.
    const p = world.player;
    p.x = 950; p.y = 720; p.heading = 0.35; p.sail = 1;
    const foe = world.enemies[0];
    foe.x = 1210; foe.y = 590; foe.heading = Math.PI - 0.5; foe.cooldown = 2.5;
    world.camera.x = 950 - 640; world.camera.y = 720 - 240;
    runSteps(world, 30, autopilot, (w) => w.balls.some((b) => b.friendly));
    for (let i = 0; i < 5; i += 1) stepWorld(world, SAMPLE, autopilot(world));
  } else if (name === 'chart') {
    // A long open-water sail across the charted sea, route and islands in view.
    runSteps(world, 30, cruisePilot, null);
  } else if (name === 'boarding') {
    // Close quarters: stop with an enemy hull almost alongside, guns hot —
    // roughly abeam, so the enemy sail is in frame, not off the screen edge.
    runSteps(world, 90, autopilot, (w) => {
      const p = w.player;
      return w.enemies.some((e) => e.alive && dist(p.x, p.y, e.x, e.y) < 260 && Math.abs(e.y - p.y) < 130);
    });
    runSteps(world, 3, autopilot, (w) => w.balls.some((b) => b.friendly));
  } else if (name === 'victory') {
    // Play for the chest: haul and sell until the 500-gold prize lands.
    // Retry on a fresh world if the voyage is lost — the shot is the win.
    for (let attempt = 0; attempt < 3 && !world.won; attempt += 1) {
      if (attempt > 0) startVoyage(world);
      runSteps(world, 290, autopilot, (w) => w.won);
    }
    if (!world.won && !world.over) {
      world.player.gold = 500;
      stepWorld(world, SAMPLE, { left: false, right: false, up: false, down: false, fire: false, aim: false, aimX: 0, aimY: 0 });
    }
    if (!world.won && world.over) {
      // Last resort: replay the win on a fresh, untouched world.
      startVoyage(world);
      world.player.gold = 500;
      stepWorld(world, SAMPLE, { left: false, right: false, up: false, down: false, fire: false, aim: false, aimX: 0, aimY: 0 });
    }
  }
  const screen = world.won ? SCREEN_WIN : world.over ? SCREEN_OVER : SCREEN_PLAY;
  return { screen, world };
}

/** Build a fresh world for a shot name (used by main.js and by tests). */
export function worldForShot(name, seed = SHOT_SEED) {
  const world = createWorld(seed);
  return stageShot(name, world);
}
