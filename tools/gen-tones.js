// Composes the musical alarm tones and the hour's soft chimes, then encodes them with ffmpeg.
// Run: node tools/gen-tones.js   (needs ffmpeg). Everything is synthesised here, so nothing is licensed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SR = 44100;
const OUT = path.join(__dirname, '..', 'assets', 'sounds');
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const track = (seconds) => ({ n: Math.ceil(seconds * SR), l: new Float32Array(Math.ceil(seconds * SR)), r: new Float32Array(Math.ceil(seconds * SR)) });

// adds one voice: `f(t)` in seconds gives the sample, `pan` runs from -1 to 1
function add(tr, at, dur, gain, pan, f) {
  const a = Math.floor(at * SR);
  const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0, end = Math.min(Math.floor(dur * SR), tr.n - a); i < end; i++) {
    const v = f(i / SR, i);
    tr.l[a + i] += v * gl;
    tr.r[a + i] += v * gr;
  }
}
const W = 2 * Math.PI;

/* instruments */
const partials = (list) => (tr, at, midi, vel = 1, pan = 0, len = 1) => {
  const f0 = hz(midi);
  const ps = list.filter(([r]) => f0 * r < 15000).map(([r, a, d]) => [W * f0 * r, a * vel, d * len * (440 / f0) ** 0.35, rnd() * W]);
  const dur = Math.max(...ps.map((p) => p[2])) * 5;
  add(tr, at, dur, 1, pan, (t) => {
    let v = 0;
    for (const [w, a, d, ph] of ps) v += a * Math.exp(-t / d) * Math.sin(w * t + ph * 0.02);
    return v * Math.min(1, t / 0.002);
  });
};
const marimba = partials([[1, 0.5, 0.42], [3.93, 0.16, 0.11], [9.6, 0.05, 0.04]]);
const celesta = partials([[1, 0.34, 0.9], [2, 0.1, 0.5], [3.01, 0.1, 0.34], [5.43, 0.05, 0.16]]);
const kalimba = partials([[1, 0.46, 0.62], [2.02, 0.06, 0.3], [5.9, 0.1, 0.07], [9.1, 0.03, 0.03]]);
const glass = partials([[1, 0.3, 1.1], [2.76, 0.16, 0.7], [5.4, 0.08, 0.36], [8.9, 0.04, 0.2]]);
const bowl = partials([[1, 0.3, 2.6], [1.004, 0.22, 2.6], [2.71, 0.15, 1.7], [5.2, 0.06, 0.9]]);

function piano(tr, at, midi, vel = 1, pan = 0, hold = 1.6) {
  const f0 = hz(midi);
  const ps = [];
  for (let k = 1; k <= 14; k++) {
    const f = f0 * k * Math.sqrt(1 + 0.0004 * k * k);
    if (f > 12000) break;
    // struck at an eighth of the string, so every eighth partial is missing
    ps.push([W * f, (Math.abs(Math.sin((k * Math.PI) / 8)) / k ** 1.25) * 0.62 * vel ** (1 + k * 0.06), (2.6 / (1 + k * 0.42)) * (220 / f0) ** 0.4]);
  }
  add(tr, at, hold + 1.2, 1, pan, (t) => {
    let v = 0;
    for (const [w, a, d] of ps) v += a * (0.7 * Math.exp(-t / d) + 0.3 * Math.exp(-t / (d * 0.2))) * (Math.sin(w * t) + 0.5 * Math.sin(w * 1.0007 * t));
    const damp = t > hold ? Math.exp(-(t - hold) / 0.18) : 1;
    return v * damp * Math.min(1, t / 0.0025) * 0.7 + (t < 0.02 ? (rnd() - 0.5) * 0.05 * vel * (1 - t / 0.02) : 0);
  });
}

// a plucked string (Karplus-Strong) with exact tuning; `bright` 0–1, `ring` how slowly it dies
function string(tr, at, midi, vel = 1, pan = 0, { bright = 0.5, ring = 0.996, dur = 2.4, pos = 0.18 } = {}) {
  // the loop's own filter delays the string a little; the rest of the period is the buffer
  const period = SR / hz(midi) - (0.5 - bright * 0.22);
  const n = Math.floor(period);
  const frac = period - n;
  const buf = new Float32Array(n + 1);
  let lp = 0;
  for (let i = 0; i <= n; i++) {
    lp += (rnd() * 2 - 1 - lp) * (0.25 + bright * 0.7);
    buf[i] = lp;
  }
  // plucking point: a comb that hollows the tone the way a risha or a nail does
  const d = Math.max(1, Math.floor(n * pos));
  const src = Float32Array.from(buf, (v, i) => v - 0.9 * buf[(i - d + n + 1) % (n + 1)]);
  let i = 0;
  let prev = 0;
  add(tr, at, dur, 0.6 * vel, pan, (t) => {
    const a = src[i];
    const b = src[(i + 1) % (n + 1)];
    const cur = a * frac + b * (1 - frac);
    src[i] = ring * (cur * (0.5 + bright * 0.22) + prev * (0.5 - bright * 0.22));
    prev = cur;
    i = (i + 1) % (n + 1);
    return cur * Math.min(1, (dur - t) / 0.08);
  });
}
// the qanun's courses are three strings a hair apart; `trem` repeats the stroke like its fast picking
function qanun(tr, at, midi, vel = 1, pan = 0, trem = 0) {
  const strokes = trem ? Math.max(1, Math.round(trem / 0.085)) : 1;
  for (let k = 0; k < strokes; k++)
    for (const c of [-0.045, 0, 0.05]) string(tr, at + k * 0.085 + rnd() * 0.004, midi + c, vel * 0.42 * (k ? 0.75 + 0.25 * (k % 2) : 1), pan + c * 4, { bright: 0.85, ring: 0.997, dur: 1.9, pos: 0.1 });
}
const oud = (tr, at, midi, vel = 1, pan = 0) => {
  for (const c of [-0.03, 0.03]) string(tr, at, midi + c, vel * 0.75, pan, { bright: 0.28, ring: 0.9945, dur: 2.2, pos: 0.22 });
};
const harp = (tr, at, midi, vel = 1, pan = 0) => string(tr, at, midi, vel * 0.8, pan, { bright: 0.34, ring: 0.998, dur: 3, pos: 0.42 });

function pad(tr, at, dur, midis, gain = 0.05) {
  midis.forEach((m, k) => {
    const f = hz(m);
    for (const det of [-0.06, 0.05]) {
      const w = W * f * 2 ** (det / 12);
      add(tr, at, dur, gain, (k / Math.max(1, midis.length - 1)) * 1.2 - 0.6 + det * 3, (t) => {
        const env = Math.min(1, t / 1.1) * Math.min(1, (dur - t) / 1.2);
        return env * (Math.sin(w * t) + 0.42 * Math.sin(2 * w * t + 1) + 0.2 * Math.sin(3 * w * t + 2) + 0.08 * Math.sin(5 * w * t)) * (0.85 + 0.15 * Math.sin(W * 0.23 * t + k));
      });
    }
  });
}
const bass = (tr, at, midi, dur, vel = 1) => add(tr, at, dur, 0.3 * vel, 0, (t) => {
  const w = W * hz(midi);
  return Math.min(1, t / 0.008) * Math.min(1, (dur - t) / 0.05) * Math.exp(-t * 1.6) * (Math.sin(w * t) + 0.35 * Math.sin(2 * w * t) + 0.12 * Math.sin(3 * w * t));
});
const kick = (tr, at, vel = 1) => add(tr, at, 0.32, 0.7 * vel, 0, (t) => Math.sin(W * (48 * t + 5.5 * (1 - Math.exp(-t * 34)))) * Math.exp(-t * 11));
function noiseHit(tr, at, dur, gain, pan, decay, tone) {
  let lp = 0;
  add(tr, at, dur, gain, pan, (t) => {
    const x = rnd() * 2 - 1;
    lp += (x - lp) * tone;
    return (x - lp) * Math.exp(-t * decay);
  });
}
const dum = (tr, at, vel = 1) => { add(tr, at, 0.4, 0.5 * vel, -0.1, (t) => Math.sin(W * (82 * t + 1.1 * (1 - Math.exp(-t * 40)))) * Math.exp(-t * 12)); noiseHit(tr, at, 0.03, 0.12 * vel, -0.1, 120, 0.3); };
const tak = (tr, at, vel = 1) => { add(tr, at, 0.12, 0.16 * vel, 0.2, (t) => Math.sin(W * 430 * t) * Math.exp(-t * 50)); noiseHit(tr, at, 0.09, 0.22 * vel, 0.2, 55, 0.45); };
const jingle = (tr, at, vel = 1) => noiseHit(tr, at, 0.09, 0.09 * vel, 0.35, 42, 0.85);

/* the room: eight combs and four all-passes a side (Schroeder–Moorer) */
function reverb(tr, wet = 0.25, size = 0.84, damp = 0.3) {
  for (const [ch, off] of [[tr.l, 0], [tr.r, 23]]) {
    const dry = Float32Array.from(ch);
    const acc = new Float32Array(ch.length);
    for (const len of [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]) {
      const b = new Float32Array(len + off);
      let i = 0, s = 0;
      for (let k = 0; k < ch.length; k++) {
        const y = b[i];
        s = y * (1 - damp) + s * damp;
        b[i] = dry[k] * 0.06 + s * size;
        acc[k] += y;
        i = (i + 1) % b.length;
      }
    }
    for (const len of [556, 441, 341, 225]) {
      const b = new Float32Array(len + off);
      let i = 0;
      for (let k = 0; k < ch.length; k++) {
        const y = b[i] - acc[k];
        b[i] = acc[k] + b[i] * 0.5;
        acc[k] = y;
        i = (i + 1) % b.length;
      }
    }
    for (let k = 0; k < ch.length; k++) ch[k] = dry[k] * (1 - wet * 0.4) + acc[k] * wet * 3;
  }
  return tr;
}

function save(name, tr, loud) {
  // even out the peaks first, so a small phone speaker gets body and not just clicks
  let peak = 0;
  for (const ch of [tr.l, tr.r]) for (const v of ch) peak = Math.max(peak, Math.abs(v));
  const g = loud / peak;
  const fade = Math.floor(SR * 0.4);
  const pcm = Buffer.alloc(44 + tr.n * 4);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + tr.n * 4, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22);
  pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 4, 28); pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(tr.n * 4, 40);
  for (let i = 0; i < tr.n; i++) {
    const f = Math.min(1, (tr.n - i) / fade);
    pcm.writeInt16LE(Math.round(Math.tanh(tr.l[i] * g) * f * 31000), 44 + i * 4);
    pcm.writeInt16LE(Math.round(Math.tanh(tr.r[i] * g) * f * 31000), 46 + i * 4);
  }
  const tmp = path.join(os.tmpdir(), `${name}.wav`);
  fs.writeFileSync(tmp, pcm);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-c:a', 'libmp3lame', '-b:a', '160k', path.join(OUT, `${name}.mp3`)]);
  fs.unlinkSync(tmp);
  console.log(name, (tr.n / SR).toFixed(1) + 's', (fs.statSync(path.join(OUT, `${name}.mp3`)).size / 1024).toFixed(0) + 'KB');
}

/* the alarms. `b` is a beat in seconds; each piece ends by dying away, so the repeat feels like a new verse */
const pieces = {
  alarm_dawn() {
    const b = 60 / 88, tr = track(b * 32 + 3);
    const chords = [[60, 64, 67, 71, 74], [57, 60, 64, 67, 71], [53, 57, 60, 64, 67], [55, 60, 62, 67, 69]];
    const tune = [[0, 79], [1.5, 76], [2, 74], [3, 76], [4, 72], [6, 74], [7, 76], [8, 77], [9.5, 76], [10, 72], [11, 69], [12, 74], [14, 71], [15, 74]];
    for (let r = 0; r < 2; r++) {
      chords.forEach((c, k) => {
        const t = (r * 16 + k * 4) * b;
        pad(tr, t, b * 4.6, c.slice(0, 4), 0.045);
        bass(tr, t, c[0] - 24, b * 3.6, 0.8);
        for (let s = 0; s < 8; s++) marimba(tr, t + s * b * 0.5, c[[0, 2, 1, 3, 4, 3, 1, 2][s]] + 12, 0.42 + 0.14 * (s % 4 === 0), s % 2 ? 0.45 : -0.45);
      });
      tune.forEach(([at, m]) => celesta(tr, (r * 16 + at) * b, m + (r && at > 7 ? 12 : 0), 0.85, 0.1, 1.2));
      if (r) for (let s = 0; s < 32; s++) jingle(tr, (16 + s * 0.5) * b, s % 2 ? 0.8 : 0.35);
    }
    return reverb(tr, 0.3);
  },
  alarm_piano() {
    const b = 60 / 80, tr = track(b * 32 + 3);
    const left = [[41, 48, 53, 57], [40, 48, 55, 60], [38, 45, 50, 53], [46, 53, 58, 62], [41, 48, 53, 57], [45, 52, 57, 60], [46, 53, 58, 62], [48, 55, 58, 64]];
    const right = [[0, 72], [1, 77], [1.5, 76], [2, 77], [3, 81], [4, 79], [5.5, 76], [6, 72], [8, 74], [9, 77], [9.5, 76], [10, 74], [11, 69], [12, 70], [13, 74], [14, 77], [15, 74], [16, 72], [17, 77], [17.5, 79], [18, 81], [19, 84], [20, 83], [21, 81], [22, 76], [24, 82], [25, 81], [25.5, 79], [26, 77], [27, 74], [28, 79], [29, 77], [30, 76], [31, 77]];
    left.forEach((c, k) => [0, 1, 2, 3, 2, 1, 2, 3].forEach((i, s) => piano(tr, (k * 4 + s * 0.5) * b, c[i], s ? 0.36 : 0.55, -0.35, b * 1.6)));
    right.forEach(([at, m], i) => piano(tr, at * b, m, at % 4 === 0 ? 0.95 : 0.76, 0.25, b * 1.8));
    right.filter(([at]) => at >= 16 && at % 2 === 0).forEach(([at, m]) => piano(tr, at * b, m - 12, 0.4, 0.15, b * 1.6));
    [[65, 69, 72, 77]].forEach((c) => c.forEach((m, i) => piano(tr, 32 * b + i * 0.05, m, 0.6, 0, 2)));
    return reverb(tr, 0.22, 0.82);
  },
  // Hijaz on D over a light maqsum
  alarm_qanun() {
    const b = 60 / 104, tr = track(b * 32 + 2.4);
    const tune = [[0, 74, 1.4], [1.5, 75], [2, 78], [2.5, 79], [3, 81, 0.9], [4, 82], [4.5, 81], [5, 79], [5.5, 78], [6, 79, 1.5], [8, 81], [8.5, 79], [9, 78], [9.5, 75], [10, 78], [10.5, 79], [11, 78], [11.5, 75], [12, 74, 2.4], [15, 69], [15.5, 72]];
    const answer = [[0, 86, 1.4], [1.5, 84], [2, 82], [2.5, 81], [3, 82, 0.9], [4, 81], [4.5, 79], [5, 81], [5.5, 82], [6, 81, 1.5], [8, 79], [8.5, 81], [9, 79], [9.5, 78], [10, 75], [10.5, 78], [11, 75], [11.5, 74], [12, 74, 2.8]];
    [tune, answer].forEach((line, r) => line.forEach(([at, m, hold]) => {
      qanun(tr, (r * 16 + at) * b, m, 1, 0.15, hold ? hold * b : 0);
      if (at % 2 === 0) qanun(tr, (r * 16 + at) * b, m - 12, 0.55, -0.35);
    }));
    for (let bar = 0; bar < 8; bar++) {
      const t = bar * 4 * b;
      oud(tr, t, 50, 0.7, -0.3); oud(tr, t + 2 * b, bar % 4 === 3 ? 48 : 57, 0.5, -0.3);
      [0, 2].forEach((x) => dum(tr, t + x * b, 0.9)); [0.5, 1.5, 3].forEach((x) => tak(tr, t + x * b, 0.8));
      for (let s = 0; s < 8; s++) jingle(tr, t + s * 0.5 * b, s % 2 ? 0.9 : 0.4);
    }
    return reverb(tr, 0.18, 0.78);
  },
  // Nahawand on C, unhurried
  alarm_oud() {
    const b = 60 / 84, tr = track(b * 28 + 2.8);
    const line = [[0, 55], [0.5, 60], [1, 62], [1.5, 63], [2, 67], [3, 65], [3.5, 63], [4, 62], [4.5, 63], [5, 65], [5.5, 63], [6, 62], [7, 60], [8, 67], [8.5, 68], [9, 67], [9.5, 65], [10, 63], [10.5, 65], [11, 67], [12, 72], [13, 71], [13.5, 72], [14, 68], [15, 67], [16, 65], [16.5, 67], [17, 68], [17.5, 67], [18, 65], [18.5, 63], [19, 62], [20, 63], [20.5, 65], [21, 63], [21.5, 62], [22, 60], [22.5, 59], [23, 62], [24, 60], [24.5, 63], [25, 67], [25.5, 72], [26, 72]];
    line.forEach(([at, m]) => { oud(tr, at * b, m, at % 2 === 0 ? 1 : 0.8, 0.1); if (at % 4 === 0) oud(tr, at * b + 0.02, m - 12, 0.7, -0.2); });
    for (let k = 0; k < 7; k++) { oud(tr, k * 4 * b, [36, 36, 44, 43, 41, 43, 36][k] + 12, 0.9, -0.3); dum(tr, k * 4 * b, 0.6); tak(tr, (k * 4 + 1.5) * b, 0.4); dum(tr, (k * 4 + 2) * b, 0.45); tak(tr, (k * 4 + 3) * b, 0.5); }
    pad(tr, 0, b * 14, [48, 55], 0.03); pad(tr, b * 13, b * 14, [48, 55, 63], 0.03);
    return reverb(tr, 0.2, 0.8);
  },
  alarm_kalimba() {
    const b = 60 / 100, tr = track(b * 32 + 2.6);
    const low = [55, 52, 48, 50];
    const up = [[67, 71, 74, 79], [64, 71, 74, 76], [64, 67, 72, 76], [66, 69, 74, 78]];
    for (let bar = 0; bar < 8; bar++) {
      const c = up[bar % 4], t = bar * 4 * b;
      kalimba(tr, t, low[bar % 4], 0.8, -0.2, 1.4); kalimba(tr, t + 2 * b, low[bar % 4] + 7, 0.55, -0.2);
      [0, 2, 1, 3, 2, 3, 1, 2].forEach((i, s) => kalimba(tr, t + (s + (s % 2 ? 0.08 : 0)) * 0.5 * b, c[i], s % 3 === 0 ? 0.8 : 0.5, (s % 4) * 0.25 - 0.35));
      if (bar > 3) [[0, 83], [1.5, 81], [2, 79], [3, bar % 2 ? 76 : 86]].forEach(([at, m]) => kalimba(tr, t + at * b, m, 0.7, 0.3));
      for (let s = 0; s < 8; s++) if (bar > 1) jingle(tr, t + s * 0.5 * b, s % 2 ? 0.6 : 0.2);
    }
    return reverb(tr, 0.24);
  },
  alarm_spring() {
    const tr = track(24);
    let lp = 0, lp2 = 0;
    // the brook: filtered noise that swells, with small bubbles in it
    add(tr, 0, 24, 0.5, 0, (t) => { lp += (rnd() * 2 - 1 - lp) * 0.09; lp2 += (lp - lp2) * 0.03; return (lp - lp2) * (0.5 + 0.2 * Math.sin(W * 0.21 * t) + 0.12 * Math.sin(W * 0.57 * t)) * Math.min(1, t / 1.5); });
    for (let k = 0; k < 90; k++) { const f = 500 + rnd() * 900; add(tr, 0.5 + rnd() * 22, 0.07, 0.05 + rnd() * 0.05, rnd() * 1.6 - 0.8, (t) => Math.sin(W * (f * t + f * 5 * t * t)) * Math.exp(-t * 45)); }
    const bird = (at, f, n, pan, g) => { for (let k = 0; k < n; k++) add(tr, at + k * 0.13, 0.11, g, pan, (t) => Math.sin(W * (f * t + 900 * Math.sin(Math.PI * t / 0.11) * t) + 2 * Math.sin(W * 38 * t)) * Math.sin(Math.PI * Math.min(1, t / 0.11)) ** 2); };
    for (let k = 0; k < 13; k++) bird(1 + k * 1.68 + rnd() * 0.5, 2500 + rnd() * 1500, 2 + Math.floor(rnd() * 5), rnd() * 1.6 - 0.8, 0.1 + rnd() * 0.08);
    const scale = [62, 66, 69, 73, 74, 78, 81, 85];
    for (let k = 0; k < 7; k++) { const t = 1 + k * 3; [0, 2, 4, 5, 7, 5, 4, 2].forEach((i, s) => harp(tr, t + s * 0.26, scale[(i + k * 2) % 8] + (k % 3 === 2 ? 12 : 0), 0.75 - s * 0.04, s * 0.15 - 0.5)); harp(tr, t, 50 - (k % 2) * 5, 0.8, -0.2); }
    return reverb(tr, 0.3);
  },
  // four on the floor, for those a lullaby will not move
  alarm_energy() {
    const b = 60 / 126, tr = track(b * 32 + 2);
    const chords = [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]];
    const hook = [[0, 76], [0.75, 76], [1.5, 79], [2, 81], [2.75, 79], [3.5, 76]];
    for (let bar = 0; bar < 8; bar++) {
      const t = bar * 4 * b, c = chords[bar % 4];
      for (let k = 0; k < 4; k++) { kick(tr, t + k * b, 1); if (bar > 1) noiseHit(tr, t + (k + 0.5) * b, 0.06, 0.12, 0.2, 70, 0.8); if (k % 2) { noiseHit(tr, t + k * b, 0.16, 0.2, 0, 26, 0.4); } }
      for (let s = 0; s < 8; s++) bass(tr, t + s * 0.5 * b, c[0] - 24 + (s % 4 === 3 ? 12 : 0), b * 0.42, 1);
      [0, 0.75, 1.5, 2.5, 3.25].forEach((at) => c.forEach((m, i) => string(tr, t + at * b, m + 12, 0.42, i * 0.5 - 0.5, { bright: 0.9, ring: 0.985, dur: 0.5 })));
      if (bar > 1) hook.forEach(([at, m]) => { const n = m + [0, 0, 3, 2][bar % 4] - (bar % 4 === 3 ? 4 : 0); marimba(tr, t + at * b, n, 0.8, 0.1, 1.2); celesta(tr, t + at * b, n + 12, 0.35, -0.1, 0.5); });
    }
    [57, 64, 69, 72, 76].forEach((m) => string(tr, 32 * b, m, 0.7, 0, { bright: 0.7, ring: 0.997, dur: 2 })); kick(tr, 32 * b, 1);
    return reverb(tr, 0.14, 0.74);
  },
  alarm_bells() {
    const b = 60 / 72, tr = track(b * 24 + 3.5);
    const notes = [[0, 72], [1, 79], [2, 76], [3, 83], [4, 74], [5, 81], [6, 78], [7, 86], [8, 76], [9, 83], [10, 79], [11, 88], [12, 74], [13, 78], [14, 81], [15, 86], [16, 72], [16.5, 76], [17, 79], [17.5, 83], [18, 88], [20, 74], [20.5, 78], [21, 81], [21.5, 86], [22, 90]];
    notes.forEach(([at, m], i) => glass(tr, at * b, m, 0.9, Math.sin(i * 1.7) * 0.6));
    [[0, 48], [4, 50], [8, 52], [12, 50], [16, 48], [20, 50]].forEach(([at, m]) => { bowl(tr, at * b, m, 1, 0); pad(tr, at * b, b * 4.8, [m, m + 7, m + 16], 0.04); });
    return reverb(tr, 0.4, 0.88);
  },

  /* the hour's chimes: short, soft, and gone */
  chime_drop() { const tr = track(1.8); [[0, 88], [0.16, 93], [0.34, 100]].forEach(([t, m]) => glass(tr, t, m, 0.8, 0, 0.5)); return reverb(tr, 0.4); },
  chime_kalimba() { const tr = track(2); [[0, 67], [0.14, 74], [0.28, 79], [0.5, 83]].forEach(([t, m]) => kalimba(tr, t, m, 0.9, 0)); return reverb(tr, 0.3); },
  chime_harp() { const tr = track(2.6); [62, 66, 69, 74, 78, 81].forEach((m, i) => harp(tr, i * 0.085, m, 0.8, i * 0.2 - 0.5)); return reverb(tr, 0.35); },
  chime_bowl() { const tr = track(3.4); bowl(tr, 0, 62, 1, 0); glass(tr, 0.04, 81, 0.25, 0.2); return reverb(tr, 0.35); },
  /* crisp, clean phone-style alerts: short glass and mallet figures, composed here */
  chime_glass() { const tr = track(1.6); [[0, 84], [0.11, 91], [0.22, 96]].forEach(([t, m]) => glass(tr, t, m, 0.9, 0, 0.45)); return reverb(tr, 0.22); },
  chime_pulse() { const tr = track(1.5); [[0, 88], [0.09, 88], [0.36, 88], [0.45, 88]].forEach(([t, m]) => marimba(tr, t, m, 0.95, 0, 0.6)); return reverb(tr, 0.15); },
  chime_ding() { const tr = track(2.2); celesta(tr, 0, 96, 0.9, 0, 0.9); glass(tr, 0, 84, 0.55, 0, 0.7); return reverb(tr, 0.3); },
  chime_breeze() { const tr = track(2); [79, 81, 84, 86, 91].forEach((m, i) => celesta(tr, i * 0.065, m, 0.75, i * 0.25 - 0.5, 0.6)); return reverb(tr, 0.3); },
  chime_signal() { const tr = track(1.4); [[0, 76], [0.07, 83], [0.14, 88]].forEach(([t, m]) => marimba(tr, t, m, 1, 0, 0.7)); return reverb(tr, 0.12); },
  chime_echo() { const tr = track(2); [[0, 1], [0.24, 0.5], [0.48, 0.25]].forEach(([t, v]) => glass(tr, t, 89, v, 0, 0.4)); return reverb(tr, 0.35); },
  chime_qanun() { const tr = track(2); [[0, 74], [0.13, 78], [0.26, 79], [0.4, 81]].forEach(([t, m]) => qanun(tr, t, m, 0.9, 0)); return reverb(tr, 0.25); },
};

module.exports = { track, string, piano, celesta, SR, hz };
if (require.main !== module) return;
const only = process.argv.slice(2);
for (const [name, make] of Object.entries(pieces)) if (!only.length || only.includes(name)) save(name, make(), name.startsWith('alarm') ? 0.95 : 0.6);
