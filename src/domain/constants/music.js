export const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const SCALES = ['neutral', 'major', 'minor'];

export const METERS = ['4/4', '3/4', '2/4', '6/8', '12/8'];

export const CLICK_TONES = ['digital', 'wood', 'rim', 'cow', 'soft'];

export const PAD_TONES = ['ambient', 'organic', 'classic'];

export const MIN_BPM = 30;
export const MAX_BPM = 250;

export const DEFAULT_SONGS = [
  { name: 'Meia Noite', key: 'B', scale: 'minor', bpm: '98', meter: '4/4' },
  { name: 'Quando a Luz Se Apagar / É Tudo Sobre Você', key: 'Bb', scale: 'major', bpm: '68', meter: '4/4' },
  { name: 'Volto os Meus Olhos / Vem Derrama', key: 'E', scale: 'major', bpm: '71.5', meter: '4/4' },
  { name: 'Toda Terra', key: 'Bb', scale: 'major', bpm: '68', meter: '4/4' },
  { name: 'Aclame ao Senhor', key: 'Bb', scale: 'major', bpm: '70', meter: '4/4' },
  { name: 'Jesus, Filho de Deus', key: 'B', scale: 'major', bpm: '76', meter: '4/4' },
];

export const STEM_DEFINITIONS = [
  { id: 'vocals', label: 'Voz', shortLabel: 'Voz', color: '#90ded0' },
  { id: 'drums', label: 'Bateria', shortLabel: 'Bat', color: '#ffd28b' },
  { id: 'bass', label: 'Baixo', shortLabel: 'Bx', color: '#8ab4f8' },
  { id: 'guitar', label: 'Guitarra / Violão', shortLabel: 'Gtr', color: '#f28b82' },
  { id: 'piano', label: 'Teclado / Piano', shortLabel: 'Tec', color: '#c58af9' },
  { id: 'other', label: 'Outros / Ambiente', shortLabel: 'Out', color: '#a8c7fa' },
];

export const CHORD_TEMPLATES = {
  '': [0, 4, 7],
  'm': [0, 3, 7],
  '7': [0, 4, 7, 10],
  'maj7': [0, 4, 7, 11],
  'm7': [0, 3, 7, 10],
  'sus4': [0, 5, 7],
  'sus2': [0, 2, 7],
  'dim': [0, 3, 6],
  '5': [0, 7],
};

// Krumhansl-Schmuckler key-finding profiles (C-aligned pitch classes)
export const KRUMHANSL_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
export const KRUMHANSL_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export const NOTE_ALIASES = {
  'Db': 'C#',
  'D#': 'Eb',
  'Gb': 'F#',
  'G#': 'Ab',
  'A#': 'Bb',
  'Cb': 'B',
  'Fb': 'E',
  'E#': 'F',
  'B#': 'C',
};
