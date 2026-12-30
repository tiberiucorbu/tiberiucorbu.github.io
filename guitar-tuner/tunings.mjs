// Tuning presets and musical note math for tc-guitar-tuner.

export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const NOTE_INDEX = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4,
  F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9,
  'A#': 10, Bb: 10, B: 11,
};

export function noteToMidi(noteName) {
  const m = String(noteName).trim().match(/^([A-G][#b]?)(-?\d)$/);
  if (!m) return 69;
  const semi = NOTE_INDEX[m[1]] ?? 9;
  const oct = parseInt(m[2], 10);
  return (oct + 1) * 12 + semi;
}

export function midiToFreq(midi, a4 = 440) {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq, a4 = 440) {
  return 69 + 12 * Math.log2(freq / a4);
}

export function midiToNoteLabel(midi) {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return { name, octave, full: `${name}${octave}`, midi: rounded };
}

export function centsBetween(freq, targetFreq) {
  return 1200 * Math.log2(freq / targetFreq);
}

/**
 * Each tuning lists strings from lowest physical string (left/top) to highest.
 * `layout`: '3x3' | '4x3' | '2x2' | '3x2' | 'inline' | 'chromatic'
 */
export const TUNINGS = [
  {
    id: 'guitar-standard',
    instrument: 'Guitar (6-String)',
    name: 'Standard',
    layout: '3x3',
    strings: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
  },
  {
    id: 'guitar-drop-d',
    instrument: 'Guitar (6-String)',
    name: 'Drop D',
    layout: '3x3',
    strings: ['D2', 'A2', 'D3', 'G3', 'B3', 'E4'],
  },
  {
    id: 'guitar-half-down',
    instrument: 'Guitar (6-String)',
    name: 'Half-Step Down (Eb)',
    layout: '3x3',
    strings: ['Eb2', 'Ab2', 'Db3', 'Gb3', 'Bb3', 'Eb4'],
  },
  {
    id: 'guitar-d-standard',
    instrument: 'Guitar (6-String)',
    name: 'D Standard (Full Step Down)',
    layout: '3x3',
    strings: ['D2', 'G2', 'C3', 'F3', 'A3', 'D4'],
  },
  {
    id: 'guitar-drop-c',
    instrument: 'Guitar (6-String)',
    name: 'Drop C',
    layout: '3x3',
    strings: ['C2', 'G2', 'C3', 'F3', 'A3', 'D4'],
  },
  {
    id: 'guitar-dadgad',
    instrument: 'Guitar (6-String)',
    name: 'DADGAD',
    layout: '3x3',
    strings: ['D2', 'A2', 'D3', 'G3', 'A3', 'D4'],
  },
  {
    id: 'guitar-open-g',
    instrument: 'Guitar (6-String)',
    name: 'Open G',
    layout: '3x3',
    strings: ['D2', 'G2', 'D3', 'G3', 'B3', 'D4'],
  },
  {
    id: 'guitar-open-d',
    instrument: 'Guitar (6-String)',
    name: 'Open D',
    layout: '3x3',
    strings: ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4'],
  },
  {
    id: 'guitar-open-e',
    instrument: 'Guitar (6-String)',
    name: 'Open E',
    layout: '3x3',
    strings: ['E2', 'B2', 'E3', 'G#3', 'B3', 'E4'],
  },
  {
    id: 'guitar-7-standard',
    instrument: 'Guitar (7-String)',
    name: '7-String Standard',
    layout: '4x3',
    strings: ['B1', 'E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
  },
  {
    id: 'bass-4-standard',
    instrument: 'Bass (4-String)',
    name: 'Standard',
    layout: 'inline',
    strings: ['E1', 'A1', 'D2', 'G2'],
  },
  {
    id: 'bass-4-drop-d',
    instrument: 'Bass (4-String)',
    name: 'Drop D',
    layout: 'inline',
    strings: ['D1', 'A1', 'D2', 'G2'],
  },
  {
    id: 'bass-5-standard',
    instrument: 'Bass (5-String)',
    name: '5-String Standard',
    layout: '3x2',
    strings: ['B0', 'E1', 'A1', 'D2', 'G2'],
  },
  {
    id: 'ukulele-standard',
    instrument: 'Ukulele',
    name: 'Standard (GCEA)',
    layout: '2x2',
    strings: ['G4', 'C4', 'E4', 'A4'],
  },
  {
    id: 'ukulele-low-g',
    instrument: 'Ukulele',
    name: 'Low G',
    layout: '2x2',
    strings: ['G3', 'C4', 'E4', 'A4'],
  },
  {
    id: 'ukulele-baritone',
    instrument: 'Ukulele',
    name: 'Baritone (DGBE)',
    layout: '2x2',
    strings: ['D3', 'G3', 'B3', 'E4'],
  },
  {
    id: 'violin-standard',
    instrument: 'Violin / Mandolin',
    name: 'Standard (GDAE)',
    layout: '2x2',
    strings: ['G3', 'D4', 'A4', 'E5'],
  },
  {
    id: 'banjo-open-g',
    instrument: 'Banjo (5-String)',
    name: 'Open G',
    layout: '3x2',
    strings: ['G4', 'D3', 'G3', 'B3', 'D4'],
  },
  {
    id: 'chromatic',
    instrument: 'Chromatic',
    name: 'Any Note (C1–C7)',
    layout: 'chromatic',
    strings: [],
  },
];

export function resolveTuningStrings(tuning, a4 = 440) {
  return (tuning.strings || []).map((note, idx) => {
    const midi = noteToMidi(note);
    const freq = midiToFreq(midi, a4);
    const label = note.replace(/-?\d$/, '');
    const octave = note.match(/-?\d$/)?.[0] || '';
    return {
      index: idx,
      stringNumber: tuning.strings.length - idx, // 6..1 for standard guitar
      note,
      label,
      octave,
      midi,
      freq,
    };
  });
}

/** Find the closest string in the current tuning (by semitone distance) for Auto mode. */
export function findNearestString(freq, strings) {
  if (!strings.length || !freq || freq <= 0) return null;
  let best = null;
  let bestAbsCents = Infinity;
  for (const s of strings) {
    const cents = centsBetween(freq, s.freq);
    const absC = Math.abs(cents);
    if (absC < bestAbsCents) {
      bestAbsCents = absC;
      best = { string: s, cents };
    }
  }
  return best;
}
