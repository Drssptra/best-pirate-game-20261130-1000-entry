// Blacktide input: keyboard + mouse, read fresh each frame by main.js.
// The game never reads `event` outside these handlers.
export function createInput(canvas) {
  const keys = new Set();
  const input = {
    left: false, right: false, up: false, down: false,
    fire: false, aim: false, aimX: 0, aimY: 0,
    restart: false, start: false, anyKey: false,
    // A press is shorter than a frame: latch it so the loop never misses it.
    fireQueued: false,
  };
  const KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    Space: 'fire',
    KeyR: 'restart',
  };
  function sync() {
    input.left = keys.has('left'); input.right = keys.has('right');
    input.up = keys.has('up'); input.down = keys.has('down');
    input.fire = keys.has('fire');
    // restart is NOT synced from the held keys: a quick R tap can be down
    // and up again between two frames, so the keydown latches it instead.
  }
  window.addEventListener('keydown', (e) => {
    if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    const action = KEYMAP[e.code];
    if (action) keys.add(action);
    if (e.code === 'Space' || e.code === 'Enter') input.start = true;
    if (e.code === 'Space') input.fireQueued = true;
    if (e.code === 'KeyR') input.restart = true;
    input.anyKey = true;
    sync();
  });
  window.addEventListener('keyup', (e) => {
    const action = KEYMAP[e.code];
    if (action) keys.delete(action);
    sync();
  });
  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    input.aim = true;
    input.aimX = (e.clientX - rect.left) * (canvas.width / rect.width);
    input.aimY = (e.clientY - rect.top) * (canvas.height / rect.height);
  });
  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    input.aim = true;
    input.aimX = (e.clientX - rect.left) * (canvas.width / rect.width);
    input.aimY = (e.clientY - rect.top) * (canvas.height / rect.height);
    input.start = true;
    input.fire = true;
    input.fireQueued = true;
    keys.add('fire');
  });
  window.addEventListener('mouseup', () => {
    input.fire = false;
    keys.delete('fire');
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  return input;
}

/** Convert a screen-space aim point to world coordinates for the cannon arc. */
export function aimToWorld(input, camera) {
  return { x: input.aimX + camera.x, y: input.aimY + camera.y };
}
