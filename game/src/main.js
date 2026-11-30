// Blacktide entry point: the loop, the screens, and the ?shot= scenes.
// A plain rAF loop with a fixed-step accumulator; the world advances in
// STEP slices so play is identical at any frame rate.
import { STEP, VIEW } from './config.js';
import { createWorld, resetWorld, startVoyage, stepWorld, SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN, EVENT_OVER, EVENT_WIN } from './world.js';
import { renderWorld } from './render.js';
import { createInput, aimToWorld } from './input.js';
import { sfx } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
canvas.width = VIEW.width;
canvas.height = VIEW.height;

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number(params.get('seed'));
const seed = Number.isFinite(seedParam) ? seedParam : 7;

const world = createWorld(seed);
const input = createInput(canvas);
// Play-test handle: the harness and the screenshot script read state here.
window.blacktide = { world, input, version: 'blacktide-1.0.0' };

function describeStatus() {
  const p = world.player;
  statusEl.textContent = `Blacktide, voyage 1: ${p.gold} of 500 gold, hull ${Math.round(p.hull)}, ${p.sunk} of 3 enemy ships sunk, ${p.crates} crates hauled.`;
}

if (shotName) {
  // Staged screenshot: play the real rules forward, render one frame, stop.
  const staged = stageShot(shotName, world);
  world.screen = staged.screen;
  renderWorld(ctx, world);
  describeStatus();
  document.title = `Blacktide — ${shotName}`;
  window.__shotReady = true;
} else {
  let last = performance.now();
  let acc = 0;
  let prevBalls = 0;
  let prevGold = world.player.gold;
  let prevHull = world.player.hull;
  let prevScreen = world.screen;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    // Title / end screens: wait for the player to start or restart.
    if (world.screen === SCREEN_TITLE && input.start) {
      sfx.unlock();
      startVoyage(world);
      input.start = false;
    } else if ((world.screen === SCREEN_OVER || world.screen === SCREEN_WIN) && (input.restart || input.start)) {
      sfx.unlock();
      startVoyage(world);
      input.restart = false; input.start = false;
    }
    if (input.restart && world.screen === SCREEN_PLAY) {
      startVoyage(world);
      input.restart = false;
    }
    // A click's start is only for the title / end screens: clear it while
    // playing, or the game would restart itself the moment it ends.
    if (world.screen === SCREEN_PLAY) input.start = false;
    if (world.screen === SCREEN_PLAY) {
      const aim = aimToWorld(input, world.camera);
      // A queued press fires once, even if the key/mouse was released
      // before this frame ran; holding Space keeps firing through input.fire.
      const fire = input.fire || input.fireQueued;
      input.fireQueued = false;
      const stepInput = {
        left: input.left, right: input.right, up: input.up, down: input.down,
        fire, aim: input.aim, aimX: aim.x, aimY: aim.y,
      };
      acc += dt;
      while (acc >= STEP) {
        const ev = stepWorld(world, STEP, stepInput);
        acc -= STEP;
        if (ev & EVENT_WIN) sfx.win();
        if (ev & EVENT_OVER) sfx.lose();
      }
      // Sounds from what changed this frame.
      if (world.balls.length > prevBalls) sfx.cannon();
      if (world.player.gold > prevGold) sfx.coin();
      if (world.player.hull < prevHull) sfx.hit();
      prevBalls = world.balls.length;
      prevGold = world.player.gold;
      prevHull = world.player.hull;
    }
    if (world.screen !== prevScreen) { describeStatus(); prevScreen = world.screen; }
    renderWorld(ctx, world);
  }
  renderWorld(ctx, world);
  describeStatus();
  requestAnimationFrame(frame);
}
