// Blacktide sounds: small WebAudio blips, synthesized at run time — no audio
// files, no network. Muted until the player first interacts (browser policy).
let ctx = null;
let muted = false;

function audioCtx() {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
  } catch { ctx = null; }
  return ctx;
}

function tone(freq, dur, type, gain, slideTo) {
  const ac = audioCtx();
  if (!ac || muted) return;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ac.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
  g.gain.setValueAtTime(gain, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  osc.connect(g); g.connect(ac.destination);
  osc.start(); osc.stop(ac.currentTime + dur);
}

function noise(dur, gain, lowpass) {
  const ac = audioCtx();
  if (!ac || muted) return;
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = lowpass;
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  src.connect(filter); filter.connect(g); g.connect(ac.destination);
  src.start();
}

export const sfx = {
  unlock() { const ac = audioCtx(); if (ac && ac.state === 'suspended') ac.resume(); },
  cannon() { noise(0.5, 0.5, 900); tone(90, 0.35, 'sine', 0.4, 40); },
  splash() { noise(0.25, 0.25, 1400); },
  coin() { tone(880, 0.12, 'triangle', 0.25); tone(1320, 0.18, 'triangle', 0.2); },
  hit() { noise(0.2, 0.35, 600); tone(160, 0.15, 'square', 0.15, 70); },
  win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.25), i * 140)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'sawtooth', 0.12), i * 160)); },
};

export function setMuted(m) { muted = m; }
