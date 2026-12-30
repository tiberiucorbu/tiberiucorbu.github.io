// Guitar chord shapes (open + movable CAGED barre) & Web Audio strum synthesizer
// for tc-chord-viewer.

export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// Standard guitar open-string MIDI notes: E2 A2 D3 G3 B3 E4
const STD_STRINGS_MIDI = [40, 45, 50, 55, 59, 64];

export const QUALITY_INTERVALS = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '5': [0, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  dim7: [0, 3, 6, 9],
  note: [0],
};

// Preferred open guitar chord voicings: frets for strings [6(E2), 5(A2), 4(D3), 3(G3), 2(B3), 1(E4)]
// -1 = muted (X), 0 = open string (O)
const OPEN_SHAPES = {
  'C':     [-1, 3, 2, 0, 1, 0],
  'Cmaj7': [-1, 3, 2, 0, 0, 0],
  'C7':    [-1, 3, 2, 3, 1, 0],
  'D':     [-1, -1, 0, 2, 3, 2],
  'Dm':    [-1, -1, 0, 2, 3, 1],
  'D7':    [-1, -1, 0, 2, 1, 2],
  'Dmaj7': [-1, -1, 0, 2, 2, 2],
  'Dm7':   [-1, -1, 0, 2, 1, 1],
  'Dsus4': [-1, -1, 0, 2, 3, 3],
  'Dsus2': [-1, -1, 0, 2, 3, 0],
  'E':     [0, 2, 2, 1, 0, 0],
  'Em':    [0, 2, 2, 0, 0, 0],
  'E7':    [0, 2, 0, 1, 0, 0],
  'Em7':   [0, 2, 2, 0, 3, 0],
  'Emaj7': [0, 2, 1, 1, 0, 0],
  'Esus4': [0, 2, 2, 2, 0, 0],
  'E5':    [0, 2, 2, -1, -1, -1],
  'G':     [3, 2, 0, 0, 0, 3],
  'G7':    [3, 2, 0, 0, 0, 1],
  'Gmaj7': [3, 2, 0, 0, 0, 2],
  'A':     [-1, 0, 2, 2, 2, 0],
  'Am':    [-1, 0, 2, 2, 1, 0],
  'A7':    [-1, 0, 2, 0, 2, 0],
  'Amaj7': [-1, 0, 2, 1, 2, 0],
  'Am7':   [-1, 0, 2, 0, 1, 0],
  'Asus4': [-1, 0, 2, 2, 3, 0],
  'Asus2': [-1, 0, 2, 2, 0, 0],
  'A5':    [-1, 0, 2, 2, -1, -1],
  'B7':    [-1, 2, 1, 2, 0, 2],
  'F':     [1, 3, 3, 2, 1, 1],
  'Fmaj7': [-1, -1, 3, 2, 1, 0],
};

// Movable E-shape (root on 6th string, E=4) & A-shape (root on 5th string, A=9) relative offsets
const E_SHAPE_REL = {
  '':     [0, 2, 2, 1, 0, 0],
  m:      [0, 2, 2, 0, 0, 0],
  '7':    [0, 2, 0, 1, 0, 0],
  maj7:   [0, -1, 1, 1, 0, -1],
  m7:     [0, 2, 0, 0, 0, 0],
  sus4:   [0, 2, 2, 2, 0, 0],
  sus2:   [0, 2, 4, 4, 0, -1],
  '5':    [0, 2, 2, -1, -1, -1],
  dim:    [0, 1, 2, 0, -1, -1],
  aug:    [0, 3, 2, 1, 1, -1],
  dim7:   [0, -1, -1, 0, -1, -1],
};

const A_SHAPE_REL = {
  '':     [-1, 0, 2, 2, 2, 0],
  m:      [-1, 0, 2, 2, 1, 0],
  '7':    [-1, 0, 2, 0, 2, 0],
  maj7:   [-1, 0, 2, 1, 2, 0],
  m7:     [-1, 0, 2, 0, 1, 0],
  sus4:   [-1, 0, 2, 2, 3, 0],
  sus2:   [-1, 0, 2, 2, 0, 0],
  '5':    [-1, 0, 2, 2, -1, -1],
  dim:    [-1, 0, 1, 2, 1, -1],
  aug:    [-1, 0, 3, 2, 2, -1],
  dim7:   [-1, 0, 1, 2, 1, 2],
};

/**
 * Returns { frets: number[6], baseFret: number, barreFret: number | null, rootPC: number }
 * for any detected chord (root 0..11, quality string).
 */
export function getGuitarChordShape(root, quality) {
  if (root < 0 || root > 11 || quality === 'note') return null;
  const key = `${NOTE_NAMES[root]}${quality}`;
  let frets = OPEN_SHAPES[key];

  if (!frets) {
    // Pick the lowest comfortable barre fret between E-shape (6th string) and A-shape (5th string)
    const eFret = (root - 4 + 12) % 12 || 12;
    const aFret = (root - 9 + 12) % 12 || 12;
    const useA = quality === 'dim7' || quality === 'sus2' || (aFret <= 7 && aFret < eFret);
    const base = useA ? aFret : eFret;
    const rel = (useA ? A_SHAPE_REL[quality] : E_SHAPE_REL[quality]) || E_SHAPE_REL[''];
    frets = rel.map((r) => (r < 0 ? -1 : r + base));
  }

  const played = frets.filter((f) => f > 0);
  const minFret = played.length ? Math.min(...played) : 1;
  const maxFret = played.length ? Math.max(...played) : 4;
  const baseFret = maxFret <= 4 ? 1 : minFret;

  // Detect barre (2+ strings held at minFret > 0 with no open strings)
  let barreFret = null;
  const hasOpen = frets.some((f) => f === 0);
  if (!hasOpen && minFret > 0) {
    const countAtMin = frets.filter((f) => f === minFret).length;
    if (countAtMin >= 2) barreFret = minFret;
  }

  // Determine which strings sound the root pitch class
  const isRootString = frets.map((f, sIdx) => {
    if (f < 0) return false;
    return ((STD_STRINGS_MIDI[sIdx] + f) % 12) === root;
  });

  return { frets, baseFret, barreFret, isRootString, rootPC: root };
}

export function getChordPitchClasses(root, quality) {
  if (root < 0 || root > 11) return new Set();
  const ivs = QUALITY_INTERVALS[quality] || QUALITY_INTERVALS[''];
  return new Set(ivs.map((iv) => (root + iv) % 12));
}

export function midiToName(midi) {
  const name = NOTE_NAMES[((midi % 12) + 12) % 12];
  const oct = Math.floor(midi / 12) - 1;
  return `${name}${oct}`;
}

export function midiToFreq(midi, a4 = 440) {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

/** Play a single warm plucked note via Web Audio API. */
export function playNote(audioCtx, midi, a4 = 440, delaySec = 0, gainLevel = 0.16) {
  if (!audioCtx) return;
  const freq = midiToFreq(midi, a4);
  const now = audioCtx.currentTime + delaySec;
  const dur = 1.45;

  const master = audioCtx.createGain();
  master.gain.setValueAtTime(0.0001, now);
  master.gain.exponentialRampToValueAtTime(gainLevel, now + 0.012);
  master.gain.exponentialRampToValueAtTime(0.0006, now + dur);

  const lpf = audioCtx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(Math.min(4800, freq * 7), now);
  lpf.frequency.exponentialRampToValueAtTime(Math.max(280, freq * 2), now + dur);

  master.connect(lpf);
  lpf.connect(audioCtx.destination);

  for (const [mult, gVal, type] of [[1, 0.72, 'triangle'], [2, 0.22, 'sine'], [3, 0.07, 'sine']]) {
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq * mult, now);
    g.gain.setValueAtTime(gVal, now);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }
}

/** Play an arpeggiated guitar chord strum for a detected chord. */
export function playChordStrum(audioCtx, root, quality, a4 = 440) {
  if (!audioCtx || root < 0) return;
  const shape = getGuitarChordShape(root, quality);
  let midis = [];
  if (shape) {
    shape.frets.forEach((f, idx) => {
      if (f >= 0) midis.push(STD_STRINGS_MIDI[idx] + f);
    });
  } else {
    const ivs = QUALITY_INTERVALS[quality] || [0];
    const baseMidi = 48 + root; // C3..B3
    midis = ivs.map((iv) => baseMidi + iv);
  }
  const perStringGain = Math.min(0.18, 0.42 / Math.max(1, midis.length));
  midis.forEach((m, idx) => {
    playNote(audioCtx, m, a4, idx * 0.032, perStringGain);
  });
}
