// Musical key estimator, Roman/Nashville numeral tagger, and classic chord progression
// recognizer for tc-chord-viewer. Pure ES module (browser & Node testable).

import { NOTE_NAMES } from './chord-diagrams.mjs';

const MAJOR_DEGREES = [
  { semi: 0,  roman: 'I',    num: '1',  expected: ['maj', '5', 'sus', 'dom7'] },
  { semi: 2,  roman: 'ii',   num: '2m', expected: ['min'] },
  { semi: 4,  roman: 'iii',  num: '3m', expected: ['min'] },
  { semi: 5,  roman: 'IV',   num: '4',  expected: ['maj', '5', 'sus', 'dom7'] },
  { semi: 7,  roman: 'V',    num: '5',  expected: ['maj', 'dom7', '5', 'sus'] },
  { semi: 9,  roman: 'vi',   num: '6m', expected: ['min'] },
  { semi: 11, roman: 'vii°', num: '7°', expected: ['dim'] },
];

const MINOR_DEGREES = [
  { semi: 0,  roman: 'i',   num: '1m', expected: ['min', '5'] },
  { semi: 2,  roman: 'ii°', num: '2°', expected: ['dim', 'min'] },
  { semi: 3,  roman: 'III', num: 'b3', expected: ['maj', '5'] },
  { semi: 5,  roman: 'iv',  num: '4m', expected: ['min', '5'] },
  { semi: 7,  roman: 'v',   num: '5m', expected: ['min', 'maj', 'dom7', '5'] }, // harmonic minor V / V7 very common!
  { semi: 8,  roman: 'VI',  num: 'b6', expected: ['maj', '5'] },
  { semi: 10, roman: 'VII', num: 'b7', expected: ['maj', '5'] },
];

// Chromatic Roman fallback for borrowed / blues / secondary chords
const CHROMATIC_MAJOR = ['I', 'bII', 'II', 'bIII', 'III', 'IV', 'bV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
const CHROMATIC_MINOR = ['i', 'bii', 'ii', 'biii', 'iii', 'iv', 'bv', 'v', 'bvi', 'vi', 'bvii', 'vii'];
const CHROMATIC_NUM = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];

function qualityCategory(q) {
  if (q === '' || q === 'maj7' || q === 'aug') return 'maj';
  if (q === 'm' || q === 'm7') return 'min';
  if (q === '7') return 'dom7';
  if (q === '5') return '5';
  if (q === 'sus4' || q === 'sus2') return 'sus';
  if (q === 'dim' || q === 'dim7') return 'dim';
  return 'other';
}

function qualitySuffixDisplay(q) {
  if (q === '7' || q === 'maj7' || q === 'sus4' || q === 'sus2' || q === '5' || q === 'aug') return q;
  if (q === 'm7') return '7';
  if (q === 'dim7') return '°7';
  if (q === 'dim') return '°';
  return '';
}

/**
 * Convert a chord (root 0..11, quality) into its Roman numeral & Nashville number relative to a key.
 */
export function chordToNumeral(root, quality, keyRoot, mode) {
  const semi = ((root - keyRoot) % 12 + 12) % 12;
  const cat = qualityCategory(quality);
  const isMinorChord = cat === 'min' || cat === 'dim';
  const baseRoman = isMinorChord ? CHROMATIC_MINOR[semi] : CHROMATIC_MAJOR[semi];
  const suf = qualitySuffixDisplay(quality);
  // Avoid double ° on dim
  const roman = (cat === 'dim' && suf === '°') ? `${baseRoman}°` : `${baseRoman}${suf}`;
  const num = `${CHROMATIC_NUM[semi]}${isMinorChord && cat !== 'dim' ? 'm' : cat === 'dim' ? '°' : ''}`;
  // Simplified degree token for pattern matching (strips 7/sus/etc., preserves case)
  const degreeToken = isMinorChord ? CHROMATIC_MINOR[semi] : CHROMATIC_MAJOR[semi];
  return { roman, num, degreeToken, semi, mode };
}

// Famous progression templates (matched against contiguous subsequences or cyclic rotations of degreeTokens)
const PROGRESSION_PATTERNS = [
  // 12-Bar Blues & Blues Turnarounds
  {
    name: '12-Bar Blues',
    short: '1–4–5 Blues',
    mode: 'major',
    seqs: [
      ['I', 'IV', 'I', 'V', 'IV', 'I'],
      ['I', 'IV', 'I', 'V', 'I'],
      ['I', 'I', 'IV', 'I', 'V', 'IV', 'I'],
    ],
  },
  // Classic 4+ chord progressions
  {
    name: 'Axis / Pop (1–5–6m–4)',
    short: 'I–V–vi–IV',
    mode: 'major',
    seqs: [['I', 'V', 'vi', 'IV']],
  },
  {
    name: 'Minor Pop (6m–4–1–5)',
    short: 'vi–IV–I–V',
    mode: 'major',
    seqs: [['vi', 'IV', 'I', 'V']],
  },
  {
    name: '50s Doo-Wop (1–6m–4–5)',
    short: 'I–vi–IV–V',
    mode: 'major',
    seqs: [['I', 'vi', 'IV', 'V']],
  },
  {
    name: 'Pachelbel Canon',
    short: 'I–V–vi–iii–IV',
    mode: 'major',
    seqs: [['I', 'V', 'vi', 'iii', 'IV']],
  },
  {
    name: 'Anthem Pop (1–4–6m–5)',
    short: 'I–IV–vi–V',
    mode: 'major',
    seqs: [['I', 'IV', 'vi', 'V']],
  },
  {
    name: 'Jazz Turnaround (2–5–1)',
    short: 'ii–V–I',
    mode: 'major',
    seqs: [['ii', 'V', 'I']],
  },
  {
    name: 'Classic Rock Mixolydian (1–b7–4)',
    short: 'I–bVII–IV',
    mode: 'major',
    seqs: [['I', 'bVII', 'IV']],
  },
  {
    name: 'Andalusian Cadence',
    short: 'i–bVII–bVI–V',
    mode: 'minor',
    seqs: [['i', 'bVII', 'bVI', 'V']],
  },
  {
    name: 'Minor Rock / Epic (1m–b7–b6–b7)',
    short: 'i–bVII–bVI–bVII',
    mode: 'minor',
    seqs: [['i', 'bVII', 'bVI', 'bVII'], ['i', 'bVII', 'bVI']],
  },
  {
    name: 'Minor Blues / 1m–4m–5',
    short: 'i–iv–V',
    mode: 'minor',
    seqs: [['i', 'iv', 'V'], ['i', 'iv', 'v'], ['i', 'iv', 'i', 'V']],
  },
  {
    name: 'Minor Pop (1m–b6–b3–b7)',
    short: 'i–bVI–bIII–bVII',
    mode: 'minor',
    seqs: [['i', 'bVI', 'bIII', 'bVII']],
  },
  // Classic 3-chord 1-4-5 (checked after longer specific patterns so 12-bar blues wins when present!)
  {
    name: 'Classic 1–4–5',
    short: 'I–IV–V',
    mode: 'major',
    seqs: [
      ['I', 'IV', 'V'],
      ['I', 'V', 'IV'],
      ['IV', 'V', 'I'],
    ],
  },
];

function containsSubsequence(haystack, needle) {
  if (needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

/**
 * Analyze a chord progression tape (array of { name, root, quality }) to estimate:
 * - Musical Key (e.g. "Key of G", "Key of Am")
 * - Roman numeral & Nashville number for every chord on the tape
 * - Named progression pattern guess (e.g. "12-Bar Blues", "Classic 1–4–5", "Axis / Pop (1–5–6m–4)")
 *
 * @param {Array<{ name: string, root: number, quality: string }>} tape
 */
export function analyzeProgression(tape) {
  if (!tape || tape.length === 0) {
    return null;
  }
  // Filter valid chords (ignore single notes or unknowns)
  const chords = tape.filter((c) => c && c.root >= 0 && c.root < 12 && c.quality !== 'note');
  if (chords.length === 0) return null;

  // Need at least 2 chords to meaningfully guess a key (for 1 chord, tentatively treat it as tonic)
  if (chords.length === 1) {
    const c = chords[0];
    const isMin = qualityCategory(c.quality) === 'min';
    const mode = isMin ? 'minor' : 'major';
    const keyLabel = `Key of ${NOTE_NAMES[c.root]}${isMin ? 'm' : ''}`;
    const num = chordToNumeral(c.root, c.quality, c.root, mode);
    return {
      keyRoot: c.root,
      mode,
      keyLabel,
      patternName: '',
      formula: num.roman,
      confidence: 0.35,
      tagged: [num],
    };
  }

  // Score all 24 keys (12 major + 12 minor)
  let best = null;

  for (const mode of ['major', 'minor']) {
    const degs = mode === 'major' ? MAJOR_DEGREES : MINOR_DEGREES;
    for (let keyRoot = 0; keyRoot < 12; keyRoot++) {
      let score = 0;
      let diatonicHits = 0;
      let dominantCount = 0;
      let bluesScore = 0;

      for (let i = 0; i < chords.length; i++) {
        const c = chords[i];
        const semi = ((c.root - keyRoot) % 12 + 12) % 12;
        const cat = qualityCategory(c.quality);
        const deg = degs.find((d) => d.semi === semi);

        // Slight recency weight so current jam section dominates over old chords
        const w = 1.0 + (i / chords.length) * 0.25;

        if (deg) {
          if (deg.expected.includes(cat)) {
            score += 2.2 * w;
            diatonicHits++;
            // Extra weight for tonic, subdominant, dominant (I, IV, V)
            if (semi === 0) score += 0.65 * w;
            else if (semi === 5 || semi === 7) score += 0.30 * w;
          } else if (mode === 'minor' && semi === 7 && (cat === 'maj' || cat === 'dom7')) {
            // Harmonic minor V / V7 (e.g. E or E7 in Am) is super strong evidence for minor key!
            score += 2.5 * w;
            diatonicHits++;
          } else {
            // Diatonic root, borrowed quality (e.g. IVm or II7)
            score += 0.7 * w;
          }
        } else if (mode === 'major' && semi === 10 && (cat === 'maj' || cat === '5')) {
          // Classic rock bVII (e.g. F in Key of G, C in Key of D)
          score += 1.25 * w;
        } else {
          // Out-of-key penalty
          score -= 1.1 * w;
        }

        // Blues 1-4-5 dominant-7th signature (I7, IV7, V7)
        if (mode === 'major' && cat === 'dom7' && (semi === 0 || semi === 5 || semi === 7)) {
          dominantCount++;
          bluesScore += 0.45;
        }

        // Strong cadence bonus: V -> I or V7 -> I or IV -> I
        if (i > 0) {
          const prevSemi = ((chords[i - 1].root - keyRoot) % 12 + 12) % 12;
          if (semi === 0 && prevSemi === 7) score += 1.15;
          if (semi === 0 && prevSemi === 5) score += 0.55;
        }
      }

      // First chord & last chord tonic bias (songs very frequently start or resolve on I / i)
      const firstSemi = ((chords[0].root - keyRoot) % 12 + 12) % 12;
      const firstCat = qualityCategory(chords[0].quality);
      if (firstSemi === 0) {
        if ((mode === 'major' && (firstCat === 'maj' || firstCat === 'dom7' || firstCat === '5' || firstCat === 'sus')) ||
            (mode === 'minor' && (firstCat === 'min' || firstCat === '5'))) {
          score += 1.45;
        }
      }
      const lastSemi = ((chords[chords.length - 1].root - keyRoot) % 12 + 12) % 12;
      if (lastSemi === 0) score += 0.45;

      // Tiny preference for Major when tied with relative Minor (e.g. G–D–Em–C -> Key of G, not Em)
      if (mode === 'major') score += 0.15;
      score += bluesScore;

      if (!best || score > best.score) {
        best = {
          keyRoot,
          mode,
          score,
          diatonicHits,
          dominantCount,
        };
      }
    }
  }

  // Tag every chord on the tape relative to the winning key
  const tagged = chords.map((c) => chordToNumeral(c.root, c.quality, best.keyRoot, best.mode));
  const tokens = tagged.map((t) => t.degreeToken);

  // Match known progression patterns against the recent window (last 12 chords)
  const recentTokens = tokens.slice(-12);
  let patternName = '';

  // Special check: 12-Bar Blues detector (I7/IV7/V7 or repeated I-IV-V turnaround with >=4 chords)
  const uniqueDegrees = new Set(recentTokens);
  const isAll145 = recentTokens.length >= 3 && [...uniqueDegrees].every((d) => d === 'I' || d === 'IV' || d === 'V');
  if (best.mode === 'major' && isAll145 && uniqueDegrees.has('I') && uniqueDegrees.has('IV') && uniqueDegrees.has('V')) {
    if (best.dominantCount >= 2 && recentTokens.length >= 4) {
      patternName = '12-Bar Blues (1–4–5)';
    }
  }

  if (!patternName) {
    for (const pat of PROGRESSION_PATTERNS) {
      if (pat.mode !== best.mode) continue;
      for (const seq of pat.seqs) {
        if (containsSubsequence(recentTokens, seq)) {
          patternName = pat.name;
          break;
        }
      }
      if (patternName) break;
    }
  }

  // If still no contiguous match, check if the recent chords are a permutation of 1-4-5 or 1-5-6-4
  if (!patternName && best.mode === 'major') {
    if (uniqueDegrees.size === 3 && uniqueDegrees.has('I') && uniqueDegrees.has('IV') && uniqueDegrees.has('V')) {
      patternName = 'Classic 1–4–5';
    } else if (uniqueDegrees.size === 4 && uniqueDegrees.has('I') && uniqueDegrees.has('IV') && uniqueDegrees.has('V') && uniqueDegrees.has('vi')) {
      patternName = '4-Chord Pop (1–5–6m–4)';
    }
  }

  // Build concise formula of the recent unique/cycling progression (last up to 6 chords)
  const formula = tagged.slice(-6).map((t) => t.roman).join(' – ');
  const keyLabel = `Key of ${NOTE_NAMES[best.keyRoot]}${best.mode === 'minor' ? 'm' : ''}`;
  const fitRatio = best.diatonicHits / chords.length;
  const confidence = Math.max(0.2, Math.min(1, fitRatio));

  return {
    keyRoot: best.keyRoot,
    mode: best.mode,
    keyLabel,
    patternName,
    formula,
    confidence,
    tagged,
  };
}
