import {
  CHORD_TEMPLATES,
  KRUMHANSL_MAJOR,
  KRUMHANSL_MINOR,
  NOTE_ALIASES,
  NOTES,
} from '../constants/music.js';

/**
 * Computes Pearson correlation between two 12-element vectors.
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number}
 */
export function pearsonCorrelation(a, b) {
  const n = a.length;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 1e-12 ? num / den : 0;
}

/**
 * Detects musical key and scale (major/minor) from a 12-bin chromagram using Krumhansl-Schmuckler profiles.
 * @param {number[]} avgChroma 12-element pitch-class energy vector (C..B)
 * @returns {{ key: string, scale: 'major'|'minor', confidence: number }}
 */
export function detectKeyFromChromagram(avgChroma) {
  if (!Array.isArray(avgChroma) || avgChroma.length !== 12) {
    return { key: 'C', scale: 'major', confidence: 0 };
  }

  let best = { key: 'C', scale: 'major', score: -Infinity };
  let secondBest = -Infinity;

  for (let root = 0; root < 12; root++) {
    const rotated = Array.from({ length: 12 }, (_, i) => avgChroma[(root + i) % 12]);
    const majorScore = pearsonCorrelation(rotated, KRUMHANSL_MAJOR);
    const minorScore = pearsonCorrelation(rotated, KRUMHANSL_MINOR);

    for (const [scale, score] of [['major', majorScore], ['minor', minorScore]]) {
      if (score > best.score) {
        secondBest = best.score;
        best = { key: NOTES[root], scale, score };
      } else if (score > secondBest) {
        secondBest = score;
      }
    }
  }

  const margin = Math.max(0, best.score - (Number.isFinite(secondBest) ? secondBest : 0));
  const confidence = Math.max(0, Math.min(1, 0.5 + best.score * 0.35 + margin * 0.5));
  return { key: best.key, scale: best.scale, confidence: Number(confidence.toFixed(3)) };
}

function parseChordRootAndQuality(symbol) {
  if (typeof symbol !== 'string' || !symbol || symbol === 'N.C.') return null;
  const main = symbol.split('/')[0].trim();
  const match = main.match(/^([A-G][#b]?)(.*)$/);
  if (!match) return null;
  const canonical = NOTES.includes(match[1]) ? match[1] : NOTE_ALIASES[match[1]];
  if (!canonical) return null;
  const rootIdx = NOTES.indexOf(canonical);
  const rest = match[2] || '';
  const isDim = rest.startsWith('dim');
  const isMinor = !isDim && /^m(?!aj)/i.test(rest);
  const isSuspended = /^sus/i.test(rest) || rest === '5';
  return {
    rootIdx,
    quality: isDim ? 'dim' : isMinor ? 'minor' : isSuspended ? 'neutral' : 'major',
  };
}

function scoreChordInKey(parsed, keyIdx, scale) {
  const interval = ((parsed.rootIdx - keyIdx) % 12 + 12) % 12;
  const q = parsed.quality;

  if (scale === 'major') {
    if (interval === 0) return q === 'minor' ? -0.6 : 2.2; // I
    if (interval === 7) return q === 'minor' ? -0.3 : 1.7; // V
    if (interval === 5) return q === 'minor' ? 0.2 : 1.5;  // IV
    if (interval === 9) return q === 'minor' || q === 'neutral' ? 1.3 : -0.4; // vi
    if (interval === 2) return q === 'minor' || q === 'neutral' ? 1.0 : -0.5; // ii
    if (interval === 4) return q === 'minor' || q === 'neutral' ? 0.9 : -0.5; // iii
    if (interval === 11) return q === 'dim' ? 0.6 : -0.8; // vii°
    return -1.2;
  }

  // Minor harmonic/natural diatonic fit
  if (interval === 0) return q === 'major' ? -0.6 : 2.2; // i
  if (interval === 7) return q === 'dim' ? -0.4 : 1.6;   // v / V
  if (interval === 5) return q === 'major' ? 0.2 : 1.5;  // iv
  if (interval === 3) return q === 'minor' ? -0.4 : 1.4; // III
  if (interval === 8) return q === 'minor' ? -0.4 : 1.3; // VI
  if (interval === 10) return q === 'minor' ? -0.4 : 1.2; // VII
  if (interval === 2) return q === 'dim' || q === 'minor' ? 0.6 : -0.8; // ii°
  return -1.2;
}

/**
 * Combines chord-progression harmonic-field scoring (55%) with Krumhansl chromagram correlation (45%)
 * to avoid classic I vs IV confusions (e.g., G vs C in worship progressions).
 * @param {Array<{ time?: number, endTime?: number, chord: string }>} chords
 * @param {number[]|null} avgChroma
 * @returns {{ key: string, scale: 'major'|'minor', confidence: number }}
 */
export function detectKeyFromChordsAndChroma(chords, avgChroma = null) {
  const validChords = Array.isArray(chords)
    ? chords
        .map((c) => ({
          parsed: parseChordRootAndQuality(c?.chord),
          weight: Math.max(0.5, (Number(c?.endTime) || 0) - (Number(c?.time) || 0) || 1),
        }))
        .filter((x) => x.parsed !== null)
    : [];

  const hasChroma = Array.isArray(avgChroma) && avgChroma.length === 12 && avgChroma.some((v) => v > 0);
  if (validChords.length < 2) {
    return hasChroma ? detectKeyFromChromagram(avgChroma) : { key: 'C', scale: 'major', confidence: 0 };
  }

  const chromaScores = new Map();
  if (hasChroma) {
    for (let root = 0; root < 12; root++) {
      const rotated = Array.from({ length: 12 }, (_, i) => avgChroma[(root + i) % 12]);
      chromaScores.set(`${root}:major`, pearsonCorrelation(rotated, KRUMHANSL_MAJOR));
      chromaScores.set(`${root}:minor`, pearsonCorrelation(rotated, KRUMHANSL_MINOR));
    }
  }

  const totalWeight = validChords.reduce((acc, c) => acc + c.weight, 0) || 1;
  const rawChordScores = [];

  for (let root = 0; root < 12; root++) {
    for (const scale of ['major', 'minor']) {
      let fitSum = 0;
      for (const item of validChords) {
        fitSum += scoreChordInKey(item.parsed, root, scale) * item.weight;
      }
      let normalizedFit = fitSum / totalWeight;

      // Cadence bonuses on first and last chords (normalized softly)
      const firstMatch = validChords[0].parsed.rootIdx === root
        && ((scale === 'major' && validChords[0].parsed.quality !== 'minor')
          || (scale === 'minor' && validChords[0].parsed.quality !== 'major'));
      const last = validChords[validChords.length - 1].parsed;
      const lastMatch = last.rootIdx === root
        && ((scale === 'major' && last.quality !== 'minor')
          || (scale === 'minor' && last.quality !== 'major'));

      if (firstMatch) normalizedFit += 0.8 / Math.max(2, validChords.length * 0.5);
      if (lastMatch) normalizedFit += 1.2 / Math.max(2, validChords.length * 0.5);

      rawChordScores.push({ root, scale, chordScore: normalizedFit });
    }
  }

  const minC = Math.min(...rawChordScores.map((x) => x.chordScore));
  const maxC = Math.max(...rawChordScores.map((x) => x.chordScore));
  const rangeC = maxC - minC || 1;

  let minK = 0;
  let rangeK = 1;
  if (hasChroma) {
    const vals = [...chromaScores.values()];
    minK = Math.min(...vals);
    rangeK = (Math.max(...vals) - minK) || 1;
  }

  let best = { key: 'C', scale: 'major', score: -Infinity };
  let secondBest = -Infinity;

  for (const item of rawChordScores) {
    const normChord = (item.chordScore - minC) / rangeC;
    const combined = hasChroma
      ? 0.55 * normChord + 0.45 * (((chromaScores.get(`${item.root}:${item.scale}`) ?? 0) - minK) / rangeK)
      : normChord;

    if (combined > best.score) {
      secondBest = best.score;
      best = { key: NOTES[item.root], scale: item.scale, score: combined };
    } else if (combined > secondBest) {
      secondBest = combined;
    }
  }

  const margin = Math.max(0, best.score - (Number.isFinite(secondBest) ? secondBest : 0));
  const confidence = Math.max(0, Math.min(1, 0.55 + margin * 1.1));
  return { key: best.key, scale: best.scale, confidence: Number(confidence.toFixed(3)) };
}

/**
 * Detects the best matching chord and played note names from a 12-bin chroma frame.
 * Optionally uses bassChroma (low-frequency pitch classes) to identify slash chords (e.g., D/F#).
 * @param {number[]} chroma 12-element pitch-class energy vector
 * @param {number[]|null} bassChroma optional 12-element low-frequency chroma vector
 * @returns {{ chord: string, root: string, quality: string, bass: string|null, notes: string[], score: number }}
 */
export function detectChordFromChroma(chroma, bassChroma = null) {
  if (!Array.isArray(chroma) || chroma.length !== 12) {
    return { chord: 'N.C.', root: 'C', quality: '', bass: null, notes: [], score: 0 };
  }

  const totalEnergy = chroma.reduce((acc, v) => acc + Math.max(0, v), 0);
  if (totalEnergy <= 1e-8) {
    return { chord: 'N.C.', root: 'C', quality: '', bass: null, notes: [], score: 0 };
  }

  const normChroma = chroma.map((v) => Math.max(0, v) / totalEnergy);

  let best = { rootIdx: 0, quality: '', score: -Infinity, intervals: [0, 4, 7] };

  for (let root = 0; root < 12; root++) {
    for (const [quality, intervals] of Object.entries(CHORD_TEMPLATES)) {
      const pitchClasses = new Set(intervals.map((semi) => (root + semi) % 12));
      let inChordEnergy = 0;
      let outChordEnergy = 0;

      for (let pc = 0; pc < 12; pc++) {
        if (pitchClasses.has(pc)) {
          const weight = pc === root ? 1.25 : 1.0;
          inChordEnergy += normChroma[pc] * weight;
        } else {
          outChordEnergy += normChroma[pc];
        }
      }

      // Slight parsimony preference for triads over extensions unless 7th energy is clear
      const complexityPenalty = intervals.length > 3 ? 0.11 : quality === 'sus2' || quality === 'sus4' ? 0.03 : 0;
      const score = inChordEnergy - outChordEnergy * 0.75 - complexityPenalty;

      if (score > best.score) {
        best = { rootIdx: root, quality, score, intervals };
      }
    }
  }

  const rootName = NOTES[best.rootIdx];
  const chordNotes = best.intervals.map((semi) => NOTES[(best.rootIdx + semi) % 12]);
  let bassName = null;

  if (Array.isArray(bassChroma) && bassChroma.length === 12) {
    const bassSum = bassChroma.reduce((a, b) => a + Math.max(0, b), 0);
    if (bassSum > 1e-8) {
      let maxIdx = 0;
      for (let i = 1; i < 12; i++) {
        if (bassChroma[i] > bassChroma[maxIdx]) maxIdx = i;
      }
      const bassShare = bassChroma[maxIdx] / bassSum;
      const rootShare = bassChroma[best.rootIdx] / bassSum;
      const chordPcSet = new Set(best.intervals.map((s) => (best.rootIdx + s) % 12));
      if (maxIdx !== best.rootIdx && chordPcSet.has(maxIdx) && bassShare > 0.34 && bassShare > rootShare * 1.35) {
        bassName = NOTES[maxIdx];
      }
    }
  }

  const symbol = `${rootName}${best.quality}${bassName ? `/${bassName}` : ''}`;
  return {
    chord: symbol,
    root: rootName,
    quality: best.quality,
    bass: bassName,
    notes: chordNotes,
    score: Number(best.score.toFixed(3)),
  };
}

/**
 * Smooths noisy frame-level chord detections and merges adjacent identical chords.
 * @param {Array<{ time: number, endTime?: number, chord: string, notes?: string[] }>} frames
 * @param {number} minHoldCount minimum consecutive frames required to commit a chord change
 * @returns {Array<{ time: number, endTime: number, chord: string, notes: string[] }>}
 */
export function smoothChordSequence(frames, minHoldCount = 2) {
  if (!Array.isArray(frames) || !frames.length) return [];

  const filtered = [];
  let pendingChord = null;
  let pendingCount = 0;
  let currentChord = frames[0].chord;

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f.chord === 'N.C.') continue;

    if (f.chord === currentChord) {
      pendingChord = null;
      pendingCount = 0;
      filtered.push({ ...f });
    } else if (f.chord === pendingChord) {
      pendingCount += 1;
      if (pendingCount >= minHoldCount) {
        currentChord = f.chord;
        pendingChord = null;
        pendingCount = 0;
        filtered.push({ ...f });
      }
    } else {
      pendingChord = f.chord;
      pendingCount = 1;
      if (minHoldCount <= 1) {
        currentChord = f.chord;
        filtered.push({ ...f });
      }
    }
  }

  if (!filtered.length) return [];

  const merged = [];
  for (const item of filtered) {
    const last = merged[merged.length - 1];
    const endTime = Number(item.endTime ?? item.time + 0.5);
    if (last && last.chord === item.chord) {
      last.endTime = Math.max(last.endTime, endTime);
    } else {
      if (last && last.endTime < item.time) {
        last.endTime = item.time;
      }
      merged.push({
        time: Number(item.time),
        endTime,
        chord: item.chord,
        notes: Array.isArray(item.notes) ? item.notes : [],
      });
    }
  }

  return merged;
}

/**
 * Estimates BPM from an onset-strength envelope using weighted autocorrelation.
 * @param {number[]} onsets
 * @param {number} frameRate frames per second
 * @returns {number} clamped between 55 and 180 BPM (rounded to 0.5)
 */
export function estimateBpmFromOnsets(onsets, frameRate) {
  if (!Array.isArray(onsets) || onsets.length < Math.ceil(frameRate * 2) || frameRate <= 0) {
    return 72;
  }

  const minBpm = 55;
  const maxBpm = 180;
  const minLag = Math.max(1, Math.floor((60 * frameRate) / maxBpm));
  const maxLag = Math.min(onsets.length - 1, Math.ceil((60 * frameRate) / minBpm));

  // Subtract mean for clean autocorrelation
  const mean = onsets.reduce((a, b) => a + b, 0) / onsets.length;
  const centered = onsets.map((v) => Math.max(0, v - mean));

  let bestLag = Math.round((60 * frameRate) / 72);
  let bestScore = -Infinity;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let ac = 0;
    const count = centered.length - lag;
    for (let i = 0; i < count; i++) {
      ac += centered[i] * centered[i + lag];
    }
    ac /= Math.max(1, count);

    const bpm = (60 * frameRate) / lag;
    // Gentle Gaussian prior around worship/pop tempo center (~92 BPM) to reduce octave errors
    const prior = Math.exp(-0.5 * Math.pow((Math.log2(bpm / 92)) / 0.65, 2));
    const weighted = ac * prior;

    if (weighted > bestScore) {
      bestScore = weighted;
      bestLag = lag;
    }
  }

  const rawBpm = (60 * frameRate) / bestLag;
  return Math.round(rawBpm * 2) / 2;
}

/**
 * Estimates time signature ('4/4', '3/4', '6/8', '2/4') by comparing downbeat periodicity across candidate meters.
 * @param {number[]} onsets
 * @param {number} bpm
 * @param {number} frameRate
 * @returns {'4/4'|'3/4'|'6/8'|'2/4'}
 */
export function estimateMeterFromOnsets(onsets, bpm, frameRate) {
  if (!Array.isArray(onsets) || !onsets.length || !bpm || !frameRate) {
    return '4/4';
  }

  const beatFrames = (60 / bpm) * frameRate;
  if (beatFrames < 1 || onsets.length < beatFrames * 6) {
    return '4/4';
  }

  const scorePeriod = (beatsPerBar) => {
    const lag = Math.round(beatFrames * beatsPerBar);
    if (lag >= onsets.length) return 0;
    let sum = 0;
    const count = onsets.length - lag;
    for (let i = 0; i < count; i++) {
      sum += onsets[i] * onsets[i + lag];
    }
    return sum / Math.max(1, count);
  };

  const s2 = scorePeriod(2);
  const s3 = scorePeriod(3);
  const s4 = scorePeriod(4);
  const s6 = scorePeriod(6);

  // Slight bias toward 4/4 unless 3/4 or 6/8 clearly dominates
  if (s3 > s4 * 1.15 && s3 > s2 * 1.1) {
    return bpm < 75 && s6 > s3 * 0.92 ? '6/8' : '3/4';
  }
  if (s6 > s4 * 1.18) {
    return '6/8';
  }
  if (s2 > s4 * 1.18) {
    return '2/4';
  }
  return '4/4';
}
