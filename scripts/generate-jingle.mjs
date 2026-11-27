// D.R. © 2026 Bernardo Escalona Espinosa.
// Genera audio/jingle-ajolote-azul.wav: jingle de apertura (~12 s) sintetizado 100 % con código
// (sin muestras ni servicios externos). Mariachi en 6/8 (trompetas, violín, vihuela, guitarrón, maraca),
// coro infantil sintetizado ("¡A-jo-lo-te A-zul!") y ladridos de Xolo.
// Uso: node scripts/generate-jingle.mjs [--stems=<carpeta>]
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SR = 44100;
const TAU = Math.PI * 2;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outFile = join(root, "audio", "jingle-ajolote-azul.wav");
const stemsArg = process.argv.find((a) => a.startsWith("--stems="));

const EIGHTH = 0.16; // 6/8: negra con puntillo = 0.48 s (125 bpm)
const TOTAL = 12.4;
const N = Math.ceil(TOTAL * SR);
const at = (bar, slot = 0) => (bar * 6 + slot) * EIGHTH;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

let seed = 20261127;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const noise = () => rand() * 2 - 1;

const makeBus = () => ({ l: new Float32Array(N), r: new Float32Array(N) });
function put(bus, start, sig, gain = 1, pan = 0) {
  const a = ((pan + 1) * Math.PI) / 4;
  const gl = Math.cos(a) * gain;
  const gr = Math.sin(a) * gain;
  const s0 = Math.round(start * SR);
  for (let i = 0; i < sig.length; i++) {
    const j = s0 + i;
    if (j < 0 || j >= N) continue;
    bus.l[j] += sig[i] * gl;
    bus.r[j] += sig[i] * gr;
  }
}

function normRms(sig, target) {
  let s = 0;
  let c = 0;
  for (const x of sig) if (Math.abs(x) > 1e-4) { s += x * x; c++; }
  const g = c ? target / Math.sqrt(s / c) : 1;
  for (let i = 0; i < sig.length; i++) sig[i] *= g;
  return sig;
}

class Bandpass {
  constructor(f, q) {
    const w = (TAU * f) / SR;
    const al = Math.sin(w) / (2 * q);
    const a0 = 1 + al;
    this.b0 = al / a0;
    this.b2 = -al / a0;
    this.a1 = (-2 * Math.cos(w)) / a0;
    this.a2 = (1 - al) / a0;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  p(x) {
    const y = this.b0 * x + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

// ---------- Instrumentos ----------

function trumpet(midi, dur, vel = 1) {
  const f0 = hz(midi);
  const len = Math.floor((dur + 0.1) * SR);
  const out = new Float32Array(len);
  const H = Math.min(11, Math.floor(9000 / f0));
  const vib = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    vib[i] = 1 + 0.0045 * clamp((t - 0.1) / 0.2, 0, 1) * Math.sin(TAU * 5.5 * t);
  }
  for (let k = 1; k <= H; k++) {
    const amp = 1 / k ** 0.95;
    const rise = 0.01 + 0.009 * k; // los armónicos agudos entran después: timbre metálico
    let ph = rand() * TAU;
    for (let i = 0; i < len; i++) {
      ph += (TAU * f0 * k * vib[i]) / SR;
      out[i] += amp * Math.min(1, i / SR / rise) * Math.sin(ph);
    }
  }
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const g = Math.min(1, t / 0.02) * (t < dur ? 1 : Math.max(0, 1 - (t - dur) / 0.1));
    out[i] = (out[i] * g * vel * 0.16) + noise() * 0.0012 * g;
  }
  return out;
}

function violin(midi, dur, vel = 1) {
  const f0 = hz(midi);
  const len = Math.floor((dur + 0.2) * SR);
  const out = new Float32Array(len);
  const H = Math.min(16, Math.floor(8000 / f0));
  const vib = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    vib[i] = 1 + 0.007 * clamp((t - 0.15) / 0.3, 0, 1) * Math.sin(TAU * 5.8 * t);
  }
  for (let k = 1; k <= H; k++) {
    let ph = rand() * TAU;
    for (let i = 0; i < len; i++) {
      ph += (TAU * f0 * k * vib[i]) / SR;
      out[i] += (1 / k) * Math.sin(ph);
    }
  }
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const g = Math.min(1, t / 0.09) * (t < dur ? 1 : Math.max(0, 1 - (t - dur) / 0.2));
    lp += 0.28 * (out[i] - lp);
    out[i] = lp * g * vel * 0.2;
  }
  return out;
}

function pluck(midi, dur, { decay = 0.995, tone = 0.5, vel = 1, thump = 0 } = {}) {
  const f = hz(midi);
  const L = Math.max(2, Math.round(SR / f - 0.5));
  const len = Math.floor(dur * SR);
  const out = new Float32Array(len);
  const buf = new Float32Array(L);
  let lp = 0;
  let pk = 1e-6;
  for (let i = 0; i < L; i++) { lp += tone * (noise() - lp); buf[i] = lp; pk = Math.max(pk, Math.abs(lp)); }
  for (let i = 0; i < L; i++) buf[i] /= pk;
  let idx = 0;
  for (let i = 0; i < len; i++) {
    const nxt = (idx + 1) % L;
    out[i] = buf[idx];
    buf[idx] = decay * 0.5 * (buf[idx] + buf[nxt]);
    idx = nxt;
  }
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const tail = clamp((dur - t) / 0.02, 0, 1);
    out[i] = (out[i] + thump * Math.sin(TAU * f * t) * Math.exp(-t / 0.14)) * vel * tail * 0.5;
  }
  return out;
}

function shaker(vel = 1) {
  const len = Math.floor(0.09 * SR);
  const out = new Float32Array(len);
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const n = noise();
    out[i] = (n - prev * 0.95) * Math.exp(-t / 0.022) * Math.min(1, t / 0.004) * vel * 0.2;
    prev = n;
  }
  return out;
}

// ---------- Voz: síntesis aditiva con formantes ----------

function synthVoiced({ dur, f0, formants, amp, tilt = 1, bw = [90, 110, 170], gains = [1, 0.6, 0.3] }) {
  const n = Math.max(1, Math.floor(dur * SR));
  const out = new Float32Array(n);
  const w = new Float32Array(64);
  let nh = 1;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = f0(t);
    if (i % 32 === 0) {
      const F = formants(t);
      nh = Math.max(1, Math.min(48, Math.floor(8000 / f)));
      for (let k = 1; k <= nh; k++) {
        const fk = k * f;
        let h = 0.003;
        for (let j = 0; j < 3; j++) {
          const d = (fk - F[j]) / (bw[j] / 2);
          h += gains[j] / (1 + d * d);
        }
        w[k] = h / k ** tilt;
      }
    }
    phase += (TAU * f) / SR;
    if (phase > TAU) phase -= TAU;
    let s = 0;
    for (let k = 1; k <= nh; k++) s += w[k] * Math.sin(k * phase);
    out[i] = s * amp(t);
  }
  return out;
}

const VOWELS = { a: [730, 1090, 2440], e: [530, 1840, 2480], i: [270, 2290, 3010], o: [570, 840, 2410], u: [300, 870, 2240] };
const L_TARGET = [380, 1250, 2700];
const ONSET = { "": 0, j: 0.055, l: 0.05, t: 0.04, s: 0.085 };
const SYL = {
  A: { on: "", v: "a" },
  jo: { on: "j", v: "o" },
  LO: { on: "l", v: "o" },
  te: { on: "t", v: "e" },
  ZUL: { on: "s", v: "u", coda: "l" },
};
const lerp3 = (A, B, u) => [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u];

function consonant(kind, lead) {
  const n = Math.floor(lead * SR);
  const out = new Float32Array(n);
  if (kind === "s") {
    const b1 = new Bandpass(6200, 1.6);
    const b2 = new Bandpass(8200, 2);
    for (let i = 0; i < n; i++) {
      const u = i / n;
      out[i] = (b1.p(noise()) + b2.p(noise())) * Math.min(u * 3, 1) * (1 - 0.6 * u);
    }
    normRms(out, 0.07);
  } else if (kind === "j") {
    const b1 = new Bandpass(1900, 0.9);
    const b2 = new Bandpass(3300, 1.1);
    for (let i = 0; i < n; i++) {
      const u = i / n;
      out[i] = (b1.p(noise()) + b2.p(noise())) * Math.sin(Math.PI * u);
    }
    normRms(out, 0.06);
  } else if (kind === "t") {
    const b = new Bandpass(4300, 1.2);
    const closure = Math.floor(0.026 * SR);
    for (let i = closure; i < n; i++) out[i] = b.p(noise()) * Math.exp(-(i - closure) / SR / 0.006);
    normRms(out, 0.1);
  }
  return out;
}

function syllable(name, midi, dur, o = {}) {
  const { next = 0, cents = 0, scale = 1.3, vibPh = 0, vibDepth = 0.011 } = o;
  const { on, v, coda } = SYL[name];
  const lead = ONSET[on];
  const base = hz(midi) * 2 ** (cents / 1200);
  const vEnd = Math.max(0.07, dur - next);
  const t0 = on === "l" ? -lead : -0.006;
  const codaDur = coda ? Math.min(0.1, vEnd * 0.35) : 0;
  const Dv = vEnd - t0 + 0.03;
  const V = VOWELS[v];
  const tgt = [Math.max(V[0] * scale, base * 0.95), V[1] * scale, V[2] * scale];
  const codaStart = vEnd - t0 - codaDur;

  const voiced = synthVoiced({
    dur: Dv,
    f0: (t) => base * (1 + vibDepth * clamp((t + t0 - 0.14) / 0.2, 0, 1) * Math.sin(TAU * 5.8 * (t + t0) + vibPh)),
    formants: (t) => {
      let F = tgt;
      if (on === "l") F = lerp3(L_TARGET, tgt, clamp((t - lead * 0.8) / 0.05, 0, 1));
      if (coda) F = lerp3(F, L_TARGET, clamp((t - codaStart) / codaDur, 0, 1));
      return F;
    },
    amp: (t) => {
      const a = on === "l" ? 0.55 + 0.45 * clamp(t / lead, 0, 1) : clamp(t / 0.012, 0, 1);
      const rel = clamp((Dv - t) / 0.03, 0, 1);
      const cd = coda ? 1 - 0.45 * clamp((t - codaStart) / codaDur, 0, 1) : 1;
      return a * rel * cd;
    },
  });
  normRms(voiced, 0.12);

  const sig = new Float32Array(Math.ceil((lead + vEnd + 0.04) * SR));
  const off = Math.round((t0 + lead) * SR);
  for (let i = 0; i < voiced.length && off + i < sig.length; i++) sig[off + i] += voiced[i];
  if (on === "s" || on === "j" || on === "t") {
    const c = consonant(on, lead);
    for (let i = 0; i < c.length; i++) sig[i] += c[i];
  }
  return { sig, lead };
}

const CHOIR = [
  { cents: -9, dt: -0.006, scale: 1.28, pan: -0.55, vibPh: 0.0 },
  { cents: 6, dt: 0.004, scale: 1.36, pan: 0.4, vibPh: 1.7 },
  { cents: 0, dt: 0.0, scale: 1.32, pan: -0.15, vibPh: 3.1 },
  { cents: 11, dt: 0.007, scale: 1.4, pan: 0.6, vibPh: 4.6 },
];

// "¡A-jo-LO-te a-ZUL!" con anacrusa en las dos corcheas anteriores al compás `bar`.
function chantEvents(bar, zulSlots, harmony) {
  const mel = [["A", -2, 1, 67], ["jo", -1, 1, 71], ["LO", 0, 1, 74], ["te", 1, 1, 71], ["A", 2, 1, 74], ["ZUL", 3, zulSlots, 79]];
  const har = [64, 67, 71, 67, 71, 76];
  return mel.map(([syl, slot, d, m], i) => ({
    syl,
    t: at(bar, slot),
    dur: d * EIGHTH,
    midi: harmony ? har[i] : m,
    next: i < mel.length - 1 ? ONSET[SYL[mel[i + 1][0]].on] : 0,
  }));
}

function sing(bus, events, voices, gain) {
  for (const vc of voices) {
    for (const e of events) {
      const { sig, lead } = syllable(e.syl, e.midi, e.dur, { next: e.next, cents: vc.cents, scale: vc.scale, vibPh: vc.vibPh });
      put(bus, e.t - lead + vc.dt, sig, gain / Math.sqrt(voices.length), vc.pan);
    }
  }
}

function bark(pitch = 1) {
  const dur = 0.24;
  const y = synthVoiced({
    dur,
    tilt: 0.8,
    bw: [160, 220, 320],
    gains: [1, 0.9, 0.45],
    f0: (t) => pitch * (255 + 190 * Math.exp(-t / 0.06)) * (1 + 0.012 * (rand() - 0.5)),
    formants: (t) => {
      const u = Math.min(1, t / 0.14);
      return [820 - 380 * u, 1350 - 470 * u, 2600];
    },
    amp: (t) => Math.min(1, t / 0.004) * Math.exp(-t / 0.085) * clamp((dur - t) / 0.02, 0, 1),
  });
  normRms(y, 0.2);
  const b = new Bandpass(1800, 1.2);
  for (let i = 0; i < Math.floor(0.018 * SR); i++) y[i] += b.p(noise()) * 0.35 * (1 - (i / SR) / 0.018);
  for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * 2.2) * 0.45;
  return y;
}

// ---------- Reverb (Freeverb simplificado) ----------

function reverb(inL, inR) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const aps = [556, 441, 341, 225];
  const fb = 0.86;
  const damp = 0.25;
  const run = (src, spread) => {
    const out = new Float32Array(src.length);
    for (const d of combs) {
      const len = d + spread;
      const buf = new Float32Array(len);
      let idx = 0;
      let filt = 0;
      for (let i = 0; i < src.length; i++) {
        const y = buf[idx];
        filt = y * (1 - damp) + filt * damp;
        buf[idx] = src[i] * 0.015 + filt * fb;
        out[i] += y;
        idx = (idx + 1) % len;
      }
    }
    for (const d of aps) {
      const len = d + spread;
      const buf = new Float32Array(len);
      let idx = 0;
      for (let i = 0; i < out.length; i++) {
        const b = buf[idx];
        const x = out[i];
        out[i] = -x + b;
        buf[idx] = x + b * 0.5;
        idx = (idx + 1) % len;
      }
    }
    return out;
  };
  return { l: run(inL, 0), r: run(inR, 23) };
}

// ---------- Arreglo ----------

const CH = {
  G: { root: 43, fifth: 50, vih: [59, 62, 67, 71] },
  D: { root: 50, fifth: 45, vih: [57, 62, 66, 69] },
  C: { root: 48, fifth: 43, vih: [60, 64, 67, 72] },
};
// Acorde por mitad de compás, compases 0..8
const PROG = [["G", "G"], ["D", "D"], ["G", "G"], ["C", "D"], ["G", "G"], ["G", "G"], ["C", "D"], ["G", "G"], ["G", "G"]];

const bus = {
  choir: makeBus(), trumpet: makeBus(), violin: makeBus(), vihuela: makeBus(),
  guitarron: makeBus(), shaker: makeBus(), barks: makeBus(),
};

// Guitarrón, vihuela y maraca
for (let b = 0; b <= 7; b++) {
  const firstChord = PROG[b][0];
  const change = PROG[b][1] !== firstChord;
  for (let h = 0; h < 2; h++) {
    const c = CH[PROG[b][h]];
    const note = h === 0 ? c.root : change ? c.root : c.fifth;
    put(bus.guitarron, at(b, 3 * h), pluck(note, 0.42, { decay: 0.997, tone: 0.18, thump: 0.9, vel: h === 0 ? 1 : 0.85 }), 1, -0.25);
    const strum = (slot, vel, down) => {
      const order = down ? c.vih : [...c.vih].reverse();
      order.forEach((m, i) => put(bus.vihuela, at(b, slot) + i * 0.011, pluck(m, 0.3, { decay: 0.991, tone: 0.9, vel: vel / 2 }), 1, 0.35));
    };
    strum(3 * h + 1, 0.55, true);
    strum(3 * h + 2, 1, true);
  }
  for (let s = 0; s < 6; s++) put(bus.shaker, at(b, s), shaker(s % 3 === 0 ? 1 : 0.55), 1, -0.5);
}
// Final: golpe del acorde con resonancia larga
{
  const c = CH.G;
  put(bus.guitarron, at(8, 0), pluck(c.root, 0.9, { decay: 0.998, tone: 0.18, thump: 0.6 }), 1, -0.25);
  c.vih.forEach((m, i) => put(bus.vihuela, at(8, 0) + i * 0.011, pluck(m, 1.2, { decay: 0.995, tone: 0.9, vel: 0.5 }), 1, 0.35));
  put(bus.guitarron, at(8, 3), pluck(c.root, 3.2, { decay: 0.9985, tone: 0.18, thump: 0.8 }), 1.1, -0.25);
  [...c.vih, 79].forEach((m, i) => put(bus.vihuela, at(8, 3) + i * 0.009, pluck(m, 3.6, { decay: 0.9975, tone: 0.9, vel: 0.55 }), 1, 0.35));
}

// Trompetas en terceras: [compás, corchea, duración (corcheas), nota 1, nota 2]
const TRUMPETS = [
  [0, 0, 1, 67, 64], [0, 1, 1, 71, 67], [0, 2, 1, 74, 71], [0, 3, 3, 79, 76],
  [1, 0, 1, 79, 76], [1, 1, 1, 78, 74], [1, 2, 1, 76, 72], [1, 3, 1, 74, 71],
  [3, 0, 1, 76, 72], [3, 1, 1, 74, 71], [3, 2, 1, 72, 69], [3, 3, 1, 71, 67], [3, 4, 1, 74, 71], [3, 5, 1, 78, 74],
  [4, 0, 0.6, 79, 76], [4, 2, 0.6, 74, 71],
  [6, 0, 1, 76, 72], [6, 1, 1, 74, 71], [6, 2, 1, 72, 69], [6, 3, 1, 71, 67],
  [7, 3, 6, 79, 76],
];
for (const [b, s, d, m1, m2] of TRUMPETS) {
  put(bus.trumpet, at(b, s), trumpet(m1, d * EIGHTH * 0.95, 1), 1, -0.2);
  put(bus.trumpet, at(b, s), trumpet(m2, d * EIGHTH * 0.95, 0.85), 1, 0.2);
}
// Acorde final sostenido de las trompetas y el violín
[79, 74, 71].forEach((m, i) => put(bus.trumpet, at(8, 3), trumpet(m, 1.9, 0.8), 1, [-0.2, 0.2, 0][i]));
put(bus.violin, at(8, 3), violin(74, 2.4, 1), 1, 0.1);
put(bus.violin, at(8, 3), violin(79, 2.4, 0.8), 1, -0.1);

// Violín: notas largas de relleno
const VIOLIN = [[2, 0, 6, 71], [3, 0, 3, 76], [3, 3, 3, 78], [5, 0, 6, 71], [6, 0, 3, 76], [6, 3, 3, 78], [7, 0, 9, 74]];
for (const [b, s, d, m] of VIOLIN) put(bus.violin, at(b, s), violin(m, d * EIGHTH, 1), 1, 0.1);

// Coro infantil
sing(bus.choir, chantEvents(2, 3, false), CHOIR, 0.95);
sing(bus.choir, chantEvents(5, 3, false), CHOIR, 1.05);
sing(bus.choir, chantEvents(5, 3, true), [CHOIR[0], CHOIR[3]], 0.7);
sing(bus.choir, chantEvents(7, 6, false), CHOIR, 1.2);
sing(bus.choir, chantEvents(7, 6, true), [CHOIR[1], CHOIR[2]], 0.85);

// Xolo
put(bus.barks, at(4, 0), bark(1), 1, -0.1);
put(bus.barks, at(4, 2), bark(0.93), 1, 0.1);
put(bus.barks, at(8, 4) + 0.1, bark(0.88), 1, 0);

// ---------- Mezcla ----------

const GAINS = { choir: 1.3, trumpet: 0.5, violin: 0.5, vihuela: 1.4, guitarron: 0.55, shaker: 1.1, barks: 1.1 };
const SENDS = { choir: 0.9, trumpet: 0.5, violin: 0.5, vihuela: 0.3, guitarron: 0.1, shaker: 0.2, barks: 0.4 };
const dryL = new Float32Array(N);
const dryR = new Float32Array(N);
const sendL = new Float32Array(N);
const sendR = new Float32Array(N);
for (const [name, b] of Object.entries(bus)) {
  for (let i = 0; i < N; i++) {
    dryL[i] += b.l[i] * GAINS[name];
    dryR[i] += b.r[i] * GAINS[name];
    sendL[i] += b.l[i] * SENDS[name];
    sendR[i] += b.r[i] * SENDS[name];
  }
  const rms = Math.sqrt(b.l.reduce((s, x) => s + x * x, 0) / N);
  const win = (t0, t1) => {
    const a = Math.round(t0 * SR);
    const z = Math.round(t1 * SR);
    let s = 0;
    for (let i = a; i < z; i++) s += (b.l[i] * GAINS[name]) ** 2;
    return (10 * Math.log10(s / (z - a) + 1e-12)).toFixed(1);
  };
  console.log(`${name.padEnd(10)} total ${(20 * Math.log10(rms * GAINS[name] + 1e-9)).toFixed(1)} | 2.º coro ${win(at(4, 4), at(6, 0))} | final ${win(at(7, 3), at(8, 3))} dBFS`);
}
const wet = reverb(sendL, sendR);
const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
const wetGain = (0.2 * rms(dryL)) / (rms(wet.l) + 1e-9);
const outL = new Float32Array(N);
const outR = new Float32Array(N);
for (let i = 0; i < N; i++) {
  outL[i] = Math.tanh((dryL[i] + wet.l[i] * wetGain) * 1.1);
  outR[i] = Math.tanh((dryR[i] + wet.r[i] * wetGain) * 1.1);
}
let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(outL[i]), Math.abs(outR[i]));
const norm = 0.89 / peak;
const fadeOut = Math.floor(1.2 * SR);
for (let i = 0; i < N; i++) {
  const fi = Math.min(1, i / (0.002 * SR));
  const fo = i > N - fadeOut ? 0.5 * (1 + Math.cos((Math.PI * (i - (N - fadeOut))) / fadeOut)) : 1;
  outL[i] *= norm * fi * fo;
  outR[i] *= norm * fi * fo;
}

function wav(l, r) {
  const data = Buffer.alloc(l.length * 4);
  for (let i = 0; i < l.length; i++) {
    data.writeInt16LE(Math.round(clamp(l[i], -1, 1) * 32767), i * 4);
    data.writeInt16LE(Math.round(clamp(r[i], -1, 1) * 32767), i * 4 + 2);
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, wav(outL, outR));
console.log(`\n${outFile}\n${TOTAL.toFixed(1)} s, ${SR} Hz, estéreo 16 bits, pico ${(20 * Math.log10(0.89)).toFixed(1)} dBFS`);

if (stemsArg) {
  const dir = stemsArg.slice("--stems=".length);
  await mkdir(dir, { recursive: true });
  for (const [name, b] of Object.entries(bus)) await writeFile(join(dir, `${name}.wav`), wav(b.l, b.r));
}
