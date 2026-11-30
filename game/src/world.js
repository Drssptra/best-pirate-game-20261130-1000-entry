// Blacktide world: one mutable state object, advanced in fixed steps. No
// drawing here, no input here — just the rules of the sea.
import { CARGO, CREW_NAMES, ENEMY, ISLANDS, PORTS, ROCKS, SHIP, VIEW, VOYAGE_SECONDS, WIND, WORLD, SHOT_SEED } from './config.js';
import { angleTo, clamp, dist, makeRng, pick, rangeInt, wrapAngle } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';
export const EVENT_OVER = 1;
export const EVENT_WIN = 2;

const BALL_LIFE = 1.6; // seconds before a cannonball splashes out
const CRATE_COUNT = 12;

function makeCrew(rng) {
  return CREW_NAMES.map((name, i) => ({
    name,
    role: i === 0 ? 'Captain' : i === 1 ? 'Bosun' : i === 2 ? 'Gunner' : i === 3 ? 'Cook' : i === 4 ? 'Lookout' : i === 5 ? 'Carpenter' : i === 6 ? 'Quartermaster' : 'Sailmaker',
    morale: 72 + rangeInt(rng, 0, 24),
    task: i === 2 ? 'Guns' : i === 4 ? 'Crow’s nest' : i === 1 ? 'Rigging' : 'Deck',
  }));
}

function makeCrates(rng) {
  const kinds = ['rum', 'spice', 'silk'];
  const crates = [];
  for (let i = 0; i < CRATE_COUNT; i += 1) {
    crates.push({
      x: 300 + rng() * (WORLD.width - 600),
      y: 220 + rng() * (WORLD.height - 440),
      kind: pick(rng, kinds),
      taken: false,
      bob: rng() * Math.PI * 2,
    });
  }
  return crates;
}

function makeEnemies(rng) {
  const names = ['HMS Gull', 'The Widow', 'Cutlass Kate'];
  const spots = [
    { x: 1950, y: 420 }, { x: 700, y: 1150 }, { x: 2150, y: 950 },
  ];
  return names.map((name, i) => ({
    name,
    x: spots[i].x + rangeInt(rng, -60, 60),
    y: spots[i].y + rangeInt(rng, -60, 60),
    heading: rng() * Math.PI * 2,
    speed: 0,
    hull: ENEMY.hull,
    maxHull: ENEMY.hull,
    cooldown: 1 + rng(),
    alive: true,
    sunkAt: 0,
  }));
}

export function createWorld(seed = SHOT_SEED) {
  const rng = makeRng(seed);
  const world = {
    seed,
    rng,
    time: 0,
    screen: SCREEN_TITLE,
    player: {
      x: 420, y: 620, heading: -0.4, speed: 0,
      hull: SHIP.hull, maxHull: SHIP.hull,
      gold: 40, rum: 2, spice: 1, silk: 0,
      cooldown: 0, sail: 1, // sail 0 furled .. 1 full
      aimX: 0, aimY: 0, aiming: false,
      hits: 0, sunk: 0, crates: 0, sold: 0,
    },
    wind: { angle: 0.7, strength: WIND.baseSpeed },
    crew: makeCrew(rng),
    crates: makeCrates(rng),
    enemies: makeEnemies(rng),
    balls: [], // {x,y,vx,vy,life,from,friendly}
    splashes: [], // {x,y,age}
    messages: [], // {text, age}
    camera: { x: 420, y: 620 },
    over: false, won: false, reason: '',
    best: 0,
  };
  world.player.aimX = world.player.x + 260;
  world.player.aimY = world.player.y - 60;
  return world;
}

export function resetWorld(world) {
  const fresh = createWorld(world.seed);
  for (const key of Object.keys(fresh)) world[key] = fresh[key];
}

function pushMessage(world, text) {
  world.messages.push({ text, age: 0 });
  if (world.messages.length > 4) world.messages.shift();
}

function windAt(world) {
  const gust = 1 + WIND.gustStrength * Math.sin((world.time / WIND.gustPeriod) * Math.PI * 2);
  return { angle: world.wind.angle, strength: world.wind.strength * gust };
}

function sailFactor(world, heading) {
  // Sailing with the wind is fast; beating straight into it is slow.
  const w = windAt(world);
  const off = Math.abs(wrapAngle(heading - w.angle));
  const withWind = Math.cos(off); // 1 downwind, -1 upwind
  // A fair wind is fast; beating into it is slow — but never a crawl, or the
  // chart is too big to cross inside one voyage.
  return clamp(0.55 + 0.65 * withWind, 0.45, 1.2) * w.strength;
}

function fireBroadside(world, from, friendly) {
  const p = from;
  const side = friendly ? 1 : -1;
  // A broadside is three balls fanning out across the beam, on the aimed side.
  const base = p.heading + side * Math.PI / 2;
  for (let i = -1; i <= 1; i += 1) {
    const a = base + i * 0.09;
    world.balls.push({
      x: p.x + Math.cos(a) * 26, y: p.y + Math.sin(a) * 26,
      vx: Math.cos(a) * SHIP.ballSpeed + Math.cos(p.heading) * p.speed * 0.4,
      vy: Math.sin(a) * SHIP.ballSpeed + Math.sin(p.heading) * p.speed * 0.4,
      life: BALL_LIFE, from: friendly ? 'player' : 'enemy', friendly,
    });
  }
  world.splashes.push({ x: p.x, y: p.y, age: 0, muzzle: true });
}

function hitShip(world, ball) {
  const p = world.player;
  if (ball.friendly) {
    for (const e of world.enemies) {
      if (!e.alive) continue;
      if (dist(ball.x, ball.y, e.x, e.y) < 34) {
        e.hull -= SHIP.ballDamage;
        p.hits += 1;
        world.splashes.push({ x: ball.x, y: ball.y, age: 0 });
        if (e.hull <= 0) {
          e.alive = false; e.sunkAt = world.time;
          p.sunk += 1; p.gold += ENEMY.bounty;
          pushMessage(world, `${e.name} sunk! +${ENEMY.bounty} gold bounty`);
        }
        return true;
      }
    }
    return false;
  }
  if (dist(ball.x, ball.y, p.x, p.y) < 34) {
    p.hull -= ENEMY.ballDamage;
    world.splashes.push({ x: ball.x, y: ball.y, age: 0 });
    if (p.hull <= 0) {
      p.hull = 0;
      world.over = true; world.screen = SCREEN_OVER;
      world.reason = 'The Blacktide went down with all hands.';
    }
    return true;
  }
  return false;
}

function collideIslands(world, ship, radius) {
  // A graze costs speed once, when contact starts; pressing on just slides
  // the ship around the shore instead of beaching it at zero speed.
  let touching = false;
  for (const isl of ISLANDS) {
    const d = dist(ship.x, ship.y, isl.x, isl.y);
    if (d < isl.r + radius) {
      touching = true;
      const push = (isl.r + radius - d);
      const a = Math.atan2(ship.y - isl.y, ship.x - isl.x);
      ship.x += Math.cos(a) * push; ship.y += Math.sin(a) * push;
    }
  }
  for (const rock of ROCKS) {
    const d = dist(ship.x, ship.y, rock.x, rock.y);
    if (d < rock.r + radius) {
      touching = true;
      const push = (rock.r + radius - d);
      const a = Math.atan2(ship.y - rock.y, ship.x - rock.x);
      ship.x += Math.cos(a) * push; ship.y += Math.sin(a) * push;
    }
  }
  if (touching && !ship.touching) ship.speed *= 0.6;
  ship.touching = touching;
  ship.x = clamp(ship.x, 60, WORLD.width - 60);
  ship.y = clamp(ship.y, 60, WORLD.height - 60);
}

function stepPlayer(world, dt, input) {
  const p = world.player;
  if (world.over || world.won) return;
  p.cooldown = Math.max(0, p.cooldown - dt);
  // Helm: left/right turns the ship; up/down trims the sails.
  if (input.left) p.heading -= SHIP.turnRate * dt;
  if (input.right) p.heading += SHIP.turnRate * dt;
  p.heading = wrapAngle(p.heading);
  if (input.up) p.sail = clamp(p.sail + dt * 0.8, 0, 1);
  if (input.down) p.sail = clamp(p.sail - dt * 0.8, 0, 1);
  const target = SHIP.maxSpeed * p.sail * sailFactor(world, p.heading);
  p.speed += clamp(target - p.speed, -SHIP.accel * dt, SHIP.accel * dt);
  p.speed *= 1 - SHIP.drag * dt * 0.2;
  p.x += Math.cos(p.heading) * p.speed * dt;
  p.y += Math.sin(p.heading) * p.speed * dt;
  collideIslands(world, p, 26);
  if (input.aim) { p.aiming = true; p.aimX = input.aimX; p.aimY = input.aimY; }
  if (input.fire && p.cooldown <= 0) {
    fireBroadside(world, p, true);
    p.cooldown = SHIP.broadsideCooldown;
  }
  // Floating crates: sail over one to haul it aboard.
  for (const c of world.crates) {
    if (c.taken) continue;
    if (dist(p.x, p.y, c.x, c.y) < 40) {
      c.taken = true; p.crates += 1;
      if (c.kind === 'rum') p.rum += 1;
      if (c.kind === 'spice') p.spice += 1;
      if (c.kind === 'silk') p.silk += 1;
      p.gold += CARGO.crateGold;
      pushMessage(world, `Hauled aboard a crate of ${c.kind} (+${CARGO.crateGold} gold)`);
    }
  }
  // Ports: dock to sell the cargo they buy, and the carpenters patch the hull.
  for (const port of PORTS) {
    if (dist(p.x, p.y, port.x, port.y) < 95) {
      if (p.hull < p.maxHull) p.hull = Math.min(p.maxHull, p.hull + 8 * dt);
      const held = p[port.buys];
      if (held > 0) {
        const gain = held * port.price;
        p.gold += gain; p.sold += held; p[port.buys] = 0;
        pushMessage(world, `Sold ${held} ${port.buys} at ${port.name} for ${gain} gold`);
      }
    }
  }
  if (p.gold >= 500) {
    world.won = true; world.screen = SCREEN_WIN;
    world.reason = '500 gold in the chest — the Blacktide is the richest ship on the chart.';
  }
}

function stepEnemies(world, dt) {
  const p = world.player;
  for (const e of world.enemies) {
    if (!e.alive) continue;
    e.cooldown = Math.max(0, e.cooldown - dt);
    const d = dist(e.x, e.y, p.x, p.y);
    const want = Math.atan2(p.y - e.y, p.x - e.x);
    if (d > ENEMY.chaseRange) {
      // Too far to care: patrol slowly, holding course.
      e.heading += Math.sin(world.time * 0.3 + e.x) * 0.25 * dt;
      e.speed = Math.max(24, e.speed - 20 * dt);
    } else if (d > ENEMY.fireRange * 0.8) {
      // Chase when far, circle and fire when close enough to hit.
      e.heading += clamp(angleTo(e.heading, want), -1.4 * dt, 1.4 * dt);
      e.speed = Math.min(ENEMY.speed, e.speed + 40 * dt);
    } else {
      e.heading += clamp(angleTo(e.heading, want + Math.PI / 2), -1.2 * dt, 1.2 * dt);
      e.speed = Math.max(40, e.speed - 20 * dt);
      if (d < ENEMY.fireRange && e.cooldown <= 0 && !world.over && !world.won) {
        // Fire a two-ball broadside at where the player will be, with a
        // gunner's error — a perfect shot every time would sink anyone.
        const lead = 0.45;
        const px = p.x + Math.cos(p.heading) * p.speed * lead;
        const py = p.y + Math.sin(p.heading) * p.speed * lead;
        const aim = Math.atan2(py - e.y, px - e.x) + (world.rng() - 0.5) * 0.35;
        const side = Math.sin(wrapAngle(aim - e.heading)) >= 0 ? 1 : -1;
        const base = e.heading + side * Math.PI / 2;
        for (let i = -1; i <= 1; i += 2) {
          const a = base + i * 0.08 + (aim - base) * 0.12;
          world.balls.push({
            x: e.x + Math.cos(a) * 26, y: e.y + Math.sin(a) * 26,
            vx: Math.cos(a) * SHIP.ballSpeed, vy: Math.sin(a) * SHIP.ballSpeed,
            life: BALL_LIFE, from: 'enemy', friendly: false,
          });
        }
        e.cooldown = ENEMY.fireCooldown;
      }
    }
    e.x += Math.cos(e.heading) * e.speed * dt;
    e.y += Math.sin(e.heading) * e.speed * dt;
    collideIslands(world, e, 26);
  }
}

function stepBalls(world, dt) {
  const keep = [];
  for (const b of world.balls) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.life <= 0) { world.splashes.push({ x: b.x, y: b.y, age: 0 }); continue; }
    if (hitShip(world, b)) continue;
    keep.push(b);
  }
  world.balls = keep;
  world.splashes = world.splashes.filter((s) => (s.age += dt) < 0.9);
  world.messages.forEach((m) => { m.age += dt; });
  world.messages = world.messages.filter((m) => m.age < 5);
}

/**
 * Advance the world one fixed step. `input` is {left,right,up,down,fire,aim,aimX,aimY}.
 * Returns a bitmask of EVENT_OVER / EVENT_WIN for the frame it happens in.
 */
export function stepWorld(world, dt, input) {
  if (world.screen === SCREEN_TITLE) return 0;
  world.time += dt;
  // The wind veers slowly through the voyage.
  world.wind.angle += Math.sin(world.time * 0.05) * WIND.veerRate * dt;
  stepPlayer(world, dt, input);
  stepEnemies(world, dt);
  stepBalls(world, dt);
  // Camera follows the player, clamped to the chart.
  const p = world.player;
  world.camera.x = clamp(p.x - VIEW.width / 2, 0, WORLD.width - VIEW.width);
  world.camera.y = clamp(p.y - VIEW.height / 2, 0, WORLD.height - VIEW.height);
  const left = VOYAGE_SECONDS - world.time;
  if (left <= 0 && !world.won && !world.over) {
    world.over = true; world.screen = SCREEN_OVER;
    world.reason = `The tide turned at ${p.gold} gold — short of the 500-gold prize.`;
  }
  if (world.won) return EVENT_WIN;
  if (world.over) return EVENT_OVER;
  return 0;
}

export function startVoyage(world) {
  resetWorld(world);
  world.screen = SCREEN_PLAY;
  pushMessage(world, 'Set sail! Fill the chest with 500 gold before the tide turns.');
}

export function timeLeft(world) {
  return Math.max(0, VOYAGE_SECONDS - world.time);
}

export function cargoTotal(world) {
  const p = world.player;
  return p.rum + p.spice + p.silk;
}

export function windLabel(world) {
  const w = windAt(world);
  const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  const idx = Math.round(((w.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI / 4)) % 8;
  return { dir: dirs[idx], knots: Math.round(6 + w.strength * 9) };
}
