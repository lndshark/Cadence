import { Asset } from '../types/ledger';

export const MUSIC_GENRES = [
  'Classical',
  'Concert Band',
  'March',
  'Jazz / Swing',
  'Pop / Rock',
  'Film / Broadway',
  'Contemporary',
  'Chamber Music',
  'Holiday / Seasonal',
  'Patriotic',
  'Folk / Traditional',
  'Method / Etude',
  'Solo & Ensemble',
  'Pep Band / Stands',
  'Other',
] as const;

export const MUSIC_DIFFICULTIES = [
  'Grade 0.5 (Beginning)',
  'Grade 1 (Beginner)',
  'Grade 1.5 (Very Easy)',
  'Grade 2 (Easy)',
  'Grade 2.5 (Medium Easy)',
  'Grade 3 (Medium)',
  'Grade 3.5 (Medium)',
  'Grade 4 (Medium Advanced)',
  'Grade 4.5 (Advanced)',
  'Grade 5 (Advanced)',
  'Grade 6 (Masterwork)',
] as const;

export const MUSIC_ENSEMBLE_TYPES = [
  'Solo',
  'Solo with Piano',
  'Duet',
  'Trio',
  'Quartet',
  'Quintet',
  'Small Ensemble',
  'Concert Band',
  'Symphonic Band',
  'Marching Band',
  'Jazz Ensemble',
  'Jazz Combo',
  'String Orchestra',
  'Full Orchestra',
  'Woodwind Ensemble',
  'Brass Ensemble',
  'Percussion Ensemble',
  'Choir / Vocal',
  'Pep Band',
] as const;

export const COMMON_INSTRUMENTS = [
  'Flute',
  'Piccolo',
  'Oboe',
  'Bassoon',
  'Clarinet',
  'Bass Clarinet',
  'Alto Saxophone',
  'Tenor Saxophone',
  'Baritone Saxophone',
  'Trumpet',
  'French Horn',
  'Trombone',
  'Euphonium / Baritone',
  'Tuba',
  'Percussion',
  'Mallets / Marimba',
  'Timpani',
  'Snare Drum',
  'Drum Set',
  'Violin',
  'Viola',
  'Cello',
  'Double Bass',
  'Piano',
  'Guitar',
  'Bass Guitar',
  'Full Band',
  'Full Orchestra',
  'Woodwind Quintet',
  'Brass Quintet',
  'Saxophone Quartet',
  'String Quartet',
] as const;

/**
 * Determines whether an Asset belongs to the Music Library.
 */
export function isMusicAsset(asset: Pick<Asset, 'category'> | { category?: string | null }): boolean {
  const cat = (asset.category || '').trim().toLowerCase();
  return cat === 'music' || cat === 'sheet music';
}

/**
 * Formats a concise single-line credit string for composer / arranger.
 */
export function formatMusicCredits(asset: Pick<Asset, 'composer' | 'arranger'>): string {
  const composer = asset.composer?.trim();
  const arranger = asset.arranger?.trim();
  if (composer && arranger) return `${composer} · arr. ${arranger}`;
  if (composer) return composer;
  if (arranger) return `arr. ${arranger}`;
  return '';
}

/**
 * Parses a comma-separated instrumentation string into clean tokens for filtering.
 */
export function parseInstrumentList(instrumentation?: string | null): string[] {
  if (!instrumentation) return [];
  return instrumentation
    .split(/[,;/]+/)
    .map(s => s.trim())
    .filter(Boolean);
}
