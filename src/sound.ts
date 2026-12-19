import { store } from "./store";

// Tiny synthesised sounds. Nothing plays until the player has tapped once.
let ac: AudioContext | null = null;
let muted = store.get("muted") === "1";

export function unlockAudio() {
  if (ac) { if (ac.state === "suspended") void ac.resume(); return; }
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ac = new Ctor();
  } catch { ac = null; }
}

export const isMuted = () => muted;
export function setMuted(m: boolean) { muted = m; store.set("muted", m ? "1" : "0"); }

function tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.15, delay = 0, slideTo?: number) {
  if (!ac || muted) return;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  eat(n: number) { tone(440 * Math.pow(2, (n % 12) / 12), 0.1, "square", 0.06); },
  bonus() { tone(880, 0.08, "square", 0.07); tone(1320, 0.16, "square", 0.07, 0.07); },
  turn() { tone(300, 0.03, "sine", 0.03); },
  crash() { tone(220, 0.45, "sawtooth", 0.12, 0, 50); },
  tick() { tone(660, 0.08, "square", 0.06); },
  go() { tone(990, 0.2, "square", 0.08); },
  over() { [523, 440, 349, 262].forEach((f, i) => tone(f, 0.22, "triangle", 0.12, i * 0.14)); },
  best() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, "triangle", 0.12, i * 0.09)); },
};
