// Blacktide renderer: everything the player sees, drawn on one canvas.
// Screen space: HUD top bar, crew & cargo panel, messages. World space:
// the charted sea, islands, ports, ships, cannon arcs and splashes.
import { CARGO, ENEMY, ISLANDS, PORTS, ROCKS, SHIP, VIEW, WORLD } from './config.js';
import { cargoTotal, timeLeft, windLabel, SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './world.js';
import { clamp, dist } from './random.js';

const HUD_H = 46;
const PANEL_X = 1032;
const SEA_TOP = '#0e4d6b';
const SEA_DEEP = '#083049';
const PANEL_BG = 'rgba(12, 26, 38, 0.88)';
const PARCHMENT = '#f2e3b6';
const INK = '#1d2b33';

function fmtTime(seconds) {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawSea(ctx, world) {
  const g = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  g.addColorStop(0, SEA_TOP);
  g.addColorStop(1, SEA_DEEP);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  // Chart grid, faint, like latitude lines on a sea chart.
  ctx.strokeStyle = 'rgba(190, 230, 255, 0.07)';
  ctx.lineWidth = 1;
  const cam = world.camera;
  for (let gx = Math.floor(cam.x / 130) * 130; gx < cam.x + VIEW.width; gx += 130) {
    ctx.beginPath(); ctx.moveTo(gx - cam.x, 0); ctx.lineTo(gx - cam.x, VIEW.height); ctx.stroke();
  }
  for (let gy = Math.floor(cam.y / 130) * 130; gy < cam.y + VIEW.height; gy += 130) {
    ctx.beginPath(); ctx.moveTo(0, gy - cam.y); ctx.lineTo(VIEW.width, gy - cam.y); ctx.stroke();
  }
  // Swell: slow-moving wave strokes, deterministic from world time.
  ctx.strokeStyle = 'rgba(200, 235, 255, 0.10)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 72; i += 1) {
    const wx = ((i * 173 + world.time * 9) % (WORLD.width + 200)) - 100;
    const wy = (i * 97) % WORLD.height;
    const sx = wx - cam.x, sy = wy - cam.y;
    if (sx < -40 || sx > VIEW.width + 40 || sy < -10 || sy > VIEW.height + 10) continue;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + 14, sy - 4, sx + 30, sy);
    ctx.stroke();
  }
  // Dotted trade route between the three ports, charted on the sea.
  ctx.strokeStyle = 'rgba(242, 227, 182, 0.55)';
  ctx.setLineDash([2, 10]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < PORTS.length; i += 1) {
    const a = PORTS[i], b = PORTS[(i + 1) % PORTS.length];
    ctx.moveTo(a.x - cam.x, a.y - cam.y);
    ctx.lineTo(b.x - cam.x, b.y - cam.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // Buoys and drifting wreckage mark the shipping lanes.
  const buoys = [[560, 860], [1450, 540], [1900, 1150], [1050, 1350], [2200, 480], [820, 300]];
  for (const [bx, by] of buoys) {
    const sx = bx - cam.x, sy = by - cam.y + Math.sin(world.time * 1.5 + bx) * 2;
    if (sx < -20 || sx > VIEW.width + 20 || sy < -20 || sy > VIEW.height + 20) continue;
    ctx.fillStyle = '#c0392b';
    ctx.beginPath(); ctx.arc(sx, sy, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(sx, sy, 8, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawCompass(ctx, world) {
  const cx = 66, cy = HUD_H + 66;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(242, 227, 182, 0.14)';
  ctx.beginPath(); ctx.arc(0, 0, 42, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(242, 227, 182, 0.7)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, 0, 42, 0, Math.PI * 2); ctx.stroke();
  // Rose points N/E/S/W, rotated by the wind so the chart feels alive.
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    const len = i % 2 === 0 ? 38 : 22;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(a) * len, -Math.cos(a) * len);
    ctx.strokeStyle = i === 0 ? '#e4572e' : 'rgba(242, 227, 182, 0.8)';
    ctx.lineWidth = i % 2 === 0 ? 2.5 : 1.5;
    ctx.stroke();
  }
  ctx.fillStyle = PARCHMENT;
  ctx.font = 'bold 13px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', 0, -48);
  ctx.restore();
  // Wind arrow + label under the rose.
  const w = windLabel(world);
  ctx.fillStyle = PARCHMENT;
  ctx.font = 'bold 12px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`WIND ${w.dir} ${w.knots}kt`, cx, cy + 62);
}

function drawIsland(ctx, isl, cam) {
  const x = isl.x - cam.x, y = isl.y - cam.y;
  ctx.fillStyle = '#3d6b35';
  ctx.beginPath(); ctx.arc(x, y, isl.r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c9a86a';
  ctx.beginPath(); ctx.arc(x, y, isl.r * 0.72, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2f5230';
  ctx.beginPath(); ctx.arc(x - isl.r * 0.2, y - isl.r * 0.15, isl.r * 0.3, 0, Math.PI * 2); ctx.fill();
  // Palm trees.
  ctx.strokeStyle = '#2f5230'; ctx.lineWidth = 3;
  for (const [px, py] of [[-0.3, 0.2], [0.25, -0.3], [0.05, 0.35]]) {
    ctx.beginPath(); ctx.moveTo(x + px * isl.r, y + py * isl.r); ctx.lineTo(x + px * isl.r, y + py * isl.r - 16); ctx.stroke();
    ctx.fillStyle = '#2f5230';
    ctx.beginPath(); ctx.arc(x + px * isl.r, y + py * isl.r - 18, 7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#1d2b33';
  ctx.font = 'bold 12px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(isl.name, x, y + isl.r + 16);
}

function drawPort(ctx, port, cam, world) {
  const x = port.x - cam.x, y = port.y - cam.y;
  const near = dist(world.player.x, world.player.y, port.x, port.y) < 95;
  ctx.fillStyle = near ? '#e8b64c' : '#8a6d3b';
  ctx.beginPath(); ctx.arc(x, y, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f2e3b6';
  ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fill();
  // Dock + little houses.
  ctx.fillStyle = '#6b4a2f';
  ctx.fillRect(x - 30, y + 8, 60, 10);
  ctx.fillStyle = '#a34d2d';
  ctx.fillRect(x - 16, y - 18, 14, 14);
  ctx.fillRect(x + 2, y - 14, 12, 12);
  ctx.fillStyle = '#2f5230';
  ctx.fillRect(x - 8, y - 26, 16, 8);
  ctx.fillStyle = '#1d2b33';
  ctx.font = 'bold 13px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(port.name, x, y - 42);
  ctx.font = '11px Georgia, serif';
  ctx.fillStyle = near ? '#e8b64c' : 'rgba(242,227,182,0.85)';
  ctx.fillText(`buys ${port.buys} · ${port.price}g`, x, y + 48);
}

function drawCrate(ctx, crate, cam, world) {
  if (crate.taken) return;
  const bob = Math.sin(world.time * 2 + crate.bob) * 3;
  const x = crate.x - cam.x, y = crate.y - cam.y + bob;
  ctx.fillStyle = '#7a5230';
  ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#3d2c17'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x + 11, y); ctx.stroke();
  ctx.fillStyle = '#e8b64c';
  ctx.font = 'bold 10px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(crate.kind.toUpperCase(), x, y - 16);
}

function drawShip(ctx, x, y, heading, opts) {
  // opts: {hull, sail, flag, scale, name, nameColor, wake}
  const s = opts.scale || 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(s, s);
  if (opts.wake) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-34, -8); ctx.lineTo(-52, -14);
    ctx.moveTo(-34, 8); ctx.lineTo(-52, 14);
    ctx.stroke();
  }
  // Hull: a long galleon silhouette, bow to the right.
  ctx.fillStyle = opts.hull;
  ctx.beginPath();
  ctx.moveTo(34, 0);
  ctx.quadraticCurveTo(18, -13, -12, -11);
  ctx.quadraticCurveTo(-30, -9, -32, 0);
  ctx.quadraticCurveTo(-30, 9, -12, 11);
  ctx.quadraticCurveTo(18, 13, 34, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Deck planks + rail.
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 1;
  for (const dx of [-20, -8, 4, 16]) {
    ctx.beginPath(); ctx.moveTo(dx, -8); ctx.lineTo(dx, 8); ctx.stroke();
  }
  // Masts and sails: white canvas, full when the wind is fair.
  const sailFill = opts.sail;
  for (const [mx, sw] of [[-14, 15], [6, 18], [22, 11]]) {
    ctx.strokeStyle = '#3d2c17'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(mx, -16); ctx.lineTo(mx, 16); ctx.stroke();
    ctx.fillStyle = sailFill;
    ctx.beginPath();
    ctx.moveTo(mx, -15);
    ctx.quadraticCurveTo(mx + sw * 0.9, 0, mx, 15);
    ctx.quadraticCurveTo(mx - sw * 0.5, 0, mx, -15);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.stroke();
  }
  // Stern flag.
  ctx.strokeStyle = '#3d2c17'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-30, -10); ctx.lineTo(-30, -26); ctx.stroke();
  ctx.fillStyle = opts.flag;
  ctx.beginPath(); ctx.moveTo(-30, -26); ctx.lineTo(-14, -22); ctx.lineTo(-30, -18); ctx.closePath(); ctx.fill();
  ctx.restore();
  if (opts.name) {
    ctx.fillStyle = opts.nameColor || PARCHMENT;
    ctx.font = 'bold 12px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(opts.name, x, y - 34);
  }
}

function drawCannonArc(ctx, world) {
  const p = world.player;
  const cam = world.camera;
  const sx = p.x - cam.x, sy = p.y - cam.y;
  // Broadside range arcs, port and starboard, drawn on the water.
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 205, 90, 0.9)';
  ctx.setLineDash([8, 7]);
  ctx.lineWidth = 2.5;
  for (const side of [1, -1]) {
    ctx.beginPath();
    ctx.arc(sx, sy, SHIP.broadsideRange, p.heading + (side * Math.PI) / 2 - 0.55, p.heading + (side * Math.PI) / 2 + 0.55);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // Aimed fire line: dotted trajectory from the bow-side guns to the aim point.
  if (p.aiming || world.balls.some((b) => b.friendly)) {
    const ax = p.aimX - cam.x, ay = p.aimY - cam.y;
    const d = dist(sx, sy, ax, ay);
    const shown = Math.min(d, SHIP.broadsideRange);
    const a = Math.atan2(ay - sy, ax - sx);
    ctx.strokeStyle = 'rgba(255, 220, 130, 0.95)';
    ctx.setLineDash([4, 7]);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(sx + Math.cos(a) * 30, sy + Math.sin(a) * 30);
    ctx.lineTo(sx + Math.cos(a) * shown, sy + Math.sin(a) * shown);
    ctx.stroke();
    ctx.setLineDash([]);
    // Crosshair at the aim point.
    ctx.strokeStyle = '#ffd882';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ax, ay, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ax - 14, ay); ctx.lineTo(ax - 6, ay);
    ctx.moveTo(ax + 6, ay); ctx.lineTo(ax + 14, ay);
    ctx.moveTo(ax, ay - 14); ctx.lineTo(ax, ay - 6);
    ctx.moveTo(ax, ay + 6); ctx.lineTo(ax, ay + 14);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHud(ctx, world) {
  const p = world.player;
  ctx.fillStyle = 'rgba(8, 22, 32, 0.92)';
  ctx.fillRect(0, 0, VIEW.width, HUD_H);
  ctx.fillStyle = '#e8b64c';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText('⚓ BLACKTIDE', 14, 30);
  ctx.font = '13px Georgia, serif';
  ctx.fillStyle = PARCHMENT;
  ctx.fillText('Cannon & Crown · Voyage 1', 168, 29);
  // Objective.
  ctx.fillStyle = '#9fd8ef';
  ctx.fillText(`OBJECTIVE  ${p.gold} / 500 gold`, 400, 29);
  // Timer.
  const left = timeLeft(world);
  ctx.fillStyle = left < 60 ? '#ff6b4a' : PARCHMENT;
  ctx.font = 'bold 16px Georgia, serif';
  ctx.fillText(`⏱ ${fmtTime(left)}`, 600, 30);
  // Gold.
  ctx.fillStyle = '#ffd882';
  ctx.fillText(`🪙 ${p.gold} gold`, 700, 30);
  // Hull bar.
  ctx.fillStyle = PARCHMENT;
  ctx.font = '13px Georgia, serif';
  ctx.fillText('HULL', 800, 29);
  ctx.fillStyle = '#12303f';
  roundRect(ctx, 848, 16, 130, 16, 4); ctx.fill();
  const hullW = 130 * clamp(p.hull / p.maxHull, 0, 1);
  ctx.fillStyle = p.hull > 50 ? '#57b25e' : p.hull > 25 ? '#e8b64c' : '#e4572e';
  if (hullW > 0) { roundRect(ctx, 848, 16, hullW, 16, 4); ctx.fill(); }
  ctx.fillStyle = PARCHMENT;
  ctx.fillText(`${Math.round(p.hull)}`, 984, 29);
  // Sunk count.
  ctx.fillText(`☠ sunk ${p.sunk}/3`, 1030, 29);
  ctx.fillText(`⚓ sail ${Math.round(p.sail * 100)}%`, 1120, 29);
}

function drawCrewPanel(ctx, world) {
  const p = world.player;
  const x = PANEL_X, y = HUD_H + 8, w = VIEW.width - x - 10, h = VIEW.height - HUD_H - 18;
  ctx.fillStyle = PANEL_BG;
  roundRect(ctx, x, y, w, h, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(242, 227, 182, 0.4)';
  ctx.lineWidth = 1;
  roundRect(ctx, x, y, w, h, 8); ctx.stroke();
  let cy = y + 20;
  ctx.fillStyle = '#e8b64c';
  ctx.font = 'bold 13px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText('CREW · 8 HANDS', x + 12, cy);
  ctx.fillStyle = PARCHMENT;
  ctx.font = '11px Georgia, serif';
  for (const c of world.crew) {
    cy += 16;
    ctx.fillText(c.name, x + 12, cy);
    ctx.fillStyle = '#12303f';
    roundRect(ctx, x + 108, cy - 8, 64, 6, 3); ctx.fill();
    ctx.fillStyle = c.morale > 80 ? '#57b25e' : '#e8b64c';
    roundRect(ctx, x + 108, cy - 8, 64 * (c.morale / 100), 6, 3); ctx.fill();
    ctx.fillStyle = '#9fd8ef';
    ctx.textAlign = 'right';
    ctx.fillText(c.task, x + w - 12, cy);
    ctx.textAlign = 'left';
    ctx.fillStyle = PARCHMENT;
  }
  cy += 20;
  ctx.fillStyle = '#e8b64c';
  ctx.font = 'bold 13px Georgia, serif';
  ctx.fillText('CARGO HOLD', x + 12, cy);
  cy += 4;
  ctx.fillStyle = PARCHMENT;
  ctx.font = '12px Georgia, serif';
  for (const [label, count, price] of [
    ['Rum', p.rum, CARGO.rumPrice], ['Spice', p.spice, CARGO.spicePrice], ['Silk', p.silk, CARGO.silkPrice],
  ]) {
    cy += 17;
    ctx.fillText(label, x + 12, cy);
    ctx.fillStyle = '#ffd882';
    ctx.textAlign = 'right';
    ctx.fillText(`${count} × ${price}g`, x + w - 12, cy);
    ctx.textAlign = 'left';
    ctx.fillStyle = PARCHMENT;
  }
  cy += 17;
  ctx.fillText(`Crates hauled: ${p.crates}`, x + 12, cy);
  cy += 20;
  ctx.fillStyle = '#e8b64c';
  ctx.font = 'bold 13px Georgia, serif';
  ctx.fillText('GUNS · 12 CANNONS', x + 12, cy);
  cy += 17;
  ctx.fillStyle = PARCHMENT;
  ctx.font = '12px Georgia, serif';
  ctx.fillText(p.cooldown > 0 ? `Reloading… ${p.cooldown.toFixed(1)}s` : 'Ready — SPACE to fire', x + 12, cy);
  cy += 16;
  ctx.fillText(`Cannonballs hit: ${p.hits}  ·  Sold at port: ${p.sold}`, x + 12, cy);
  cy += 20;
  ctx.fillStyle = '#e8b64c';
  ctx.font = 'bold 12px Georgia, serif';
  ctx.fillText('CHART · PORTS', x + 12, cy);
  for (const port of PORTS) {
    cy += 15;
    ctx.fillStyle = '#e8b64c';
    ctx.beginPath(); ctx.arc(x + 18, cy - 4, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PARCHMENT;
    ctx.font = '11px Georgia, serif';
    ctx.fillText(`${port.name} — ${port.buys} ${port.price}g`, x + 30, cy);
  }
}

function drawMessages(ctx, world) {
  ctx.textAlign = 'left';
  let y = VIEW.height - 30; // above the controls hint on the bottom line
  for (let i = world.messages.length - 1; i >= 0; i -= 1) {
    const m = world.messages[i];
    ctx.globalAlpha = clamp(1 - m.age / 5, 0.15, 1);
    ctx.fillStyle = 'rgba(8, 22, 32, 0.8)';
    const w = ctx.measureText(m.text).width + 18;
    roundRect(ctx, 12, y - 16, w, 20, 5); ctx.fill();
    ctx.fillStyle = '#ffd882';
    ctx.font = '13px Georgia, serif';
    ctx.fillText(m.text, 21, y - 2);
    y -= 24;
  }
  ctx.globalAlpha = 1;
}

function drawOverlay(ctx, world) {
  const cx = VIEW.width / 2, cy = VIEW.height / 2;
  ctx.fillStyle = 'rgba(5, 16, 26, 0.72)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.fillStyle = PARCHMENT;
  roundRect(ctx, cx - 330, cy - 150, 660, 300, 10); ctx.fill();
  ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 3;
  roundRect(ctx, cx - 330, cy - 150, 660, 300, 10); ctx.stroke();
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  if (world.screen === SCREEN_TITLE) {
    ctx.font = 'bold 44px Georgia, serif';
    ctx.fillText('⚓ BLACKTIDE', cx, cy - 96);
    ctx.font = 'italic 18px Georgia, serif';
    ctx.fillText('Cannon & Crown — a pirate game of wind, gold and gunpowder', cx, cy - 64);
    ctx.font = '15px Georgia, serif';
    ctx.fillText('Sail the charted sea, haul cargo, sell it at port, and sink the three', cx, cy - 28);
    ctx.fillText('enemy sloops before the tide turns. Fill the chest with 500 gold.', cx, cy - 6);
    ctx.font = 'bold 14px Georgia, serif';
    ctx.fillText('A / D or ← / →  steer      W / S  trim sails      SPACE  fire broadside', cx, cy + 30);
    ctx.fillText('Mouse  aim the guns      E  dock & sell      R  restart', cx, cy + 54);
    ctx.font = 'bold 18px Georgia, serif';
    ctx.fillStyle = '#a34d2d';
    ctx.fillText('— Press SPACE or click to set sail —', cx, cy + 96);
  } else if (world.screen === SCREEN_WIN) {
    ctx.font = 'bold 40px Georgia, serif';
    ctx.fillText('🏴‍☠️ THE CHEST IS FULL!', cx, cy - 88);
    ctx.font = '18px Georgia, serif';
    ctx.fillText(world.reason, cx, cy - 48);
    ctx.fillText(`Gold ${world.player.gold} · Ships sunk ${world.player.sunk} · Crates ${world.player.crates} · Hits ${world.player.hits}`, cx, cy - 14);
    ctx.font = 'bold 16px Georgia, serif';
    ctx.fillText('Press R to sail again', cx, cy + 40);
  } else {
    ctx.font = 'bold 40px Georgia, serif';
    ctx.fillText('💀 THE BLACKTIDE IS LOST', cx, cy - 88);
    ctx.font = '18px Georgia, serif';
    ctx.fillText(world.reason, cx, cy - 48);
    ctx.fillText(`Gold ${world.player.gold} · Ships sunk ${world.player.sunk} · Crates ${world.player.crates} · Hits ${world.player.hits}`, cx, cy - 14);
    ctx.font = 'bold 16px Georgia, serif';
    ctx.fillText('Press R to sail again', cx, cy + 40);
  }
}

/** Draw one frame of `world` onto `ctx` (canvas is VIEW.width × VIEW.height). */
export function renderWorld(ctx, world) {
  const cam = world.camera;
  drawSea(ctx, world);
  for (const isl of ISLANDS) drawIsland(ctx, isl, cam);
  for (const rock of ROCKS) {
    const x = rock.x - cam.x, y = rock.y - cam.y;
    ctx.fillStyle = '#5a5a58';
    ctx.beginPath(); ctx.arc(x, y, rock.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7a7a76';
    ctx.beginPath(); ctx.arc(x - 6, y - 6, rock.r * 0.5, 0, Math.PI * 2); ctx.fill();
  }
  for (const port of PORTS) drawPort(ctx, port, cam, world);
  for (const crate of world.crates) drawCrate(ctx, crate, cam, world);
  // Enemy sails on the horizon: draw them before the player so the player leads.
  for (const e of world.enemies) {
    if (!e.alive) continue;
    drawShip(ctx, e.x - cam.x, e.y - cam.y, e.heading, {
      hull: '#4a2c2c', sail: '#c0392b', flag: '#1d2b33', name: e.name,
      nameColor: '#ff9a7a', scale: 0.92,
    });
    // Enemy hull bar.
    const bx = e.x - cam.x - 26, by = e.y - cam.y - 46;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(bx, by, 52, 6);
    ctx.fillStyle = '#e4572e';
    ctx.fillRect(bx, by, 52 * clamp(e.hull / e.maxHull, 0, 1), 6);
  }
  // Cannonballs + splashes.
  for (const b of world.balls) {
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(b.x - cam.x, b.y - cam.y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,130,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(b.x - cam.x - b.vx * 0.03, b.y - cam.y - b.vy * 0.03);
    ctx.lineTo(b.x - cam.x, b.y - cam.y);
    ctx.stroke();
  }
  for (const s of world.splashes) {
    ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - s.age / 0.9)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x - cam.x, s.y - cam.y, 6 + s.age * 34, 0, Math.PI * 2); ctx.stroke();
  }
  drawCannonArc(ctx, world);
  const p = world.player;
  drawShip(ctx, p.x - cam.x, p.y - cam.y, p.heading, {
    hull: '#5a3a1e', sail: '#f5efdc', flag: '#111', name: 'Blacktide', wake: true, scale: 1.15,
  });
  // Docking hint when a port is in reach.
  for (const port of PORTS) {
    if (dist(p.x, p.y, port.x, port.y) < 95 && p[port.buys] > 0) {
      ctx.fillStyle = '#ffd882';
      ctx.font = 'bold 13px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText(`DOCKED at ${port.name} — selling ${p[port.buys]} ${port.buys}!`, VIEW.width / 2, HUD_H + 24);
    }
  }
  drawCompass(ctx, world);
  drawHud(ctx, world);
  drawCrewPanel(ctx, world);
  drawMessages(ctx, world);
  // Controls hint, bottom left, clear of the panel.
  if (world.screen === SCREEN_PLAY) {
    ctx.fillStyle = 'rgba(242, 227, 182, 0.75)';
    ctx.font = '12px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('A/D steer · W/S sails · SPACE fire · mouse aims the guns · R restart', 14, VIEW.height - 8);
  }
  if (world.screen !== SCREEN_PLAY) drawOverlay(ctx, world);
}
