import { Asset } from '../types/ledger';

const CATEGORY_PREFIX_MAP: Record<string, string> = {
  instrument: 'INST',
  equipment: 'EQ',
  music: 'MUS',
  uniform: 'UNI',
  electronics: 'ELEC',
  percussion: 'PERC',
  'case / accessory': 'ACC',
  other: 'AST',
};

export function getCategoryAssetPrefix(category: string): string {
  const normalized = (category || '').trim().toLowerCase();
  if (!normalized) return 'AST';
  if (CATEGORY_PREFIX_MAP[normalized]) {
    return CATEGORY_PREFIX_MAP[normalized];
  }
  const lettersOnly = normalized.replace(/[^a-z0-9]/g, '').toUpperCase();
  if (!lettersOnly) return 'AST';
  return lettersOnly.slice(0, 4);
}

/**
 * Generates the next guaranteed-unique Asset ID for a given category
 * (e.g., INST-001, MUS-004), skipping any existing asset tags case-insensitively.
 */
export function generateNextAssetTag(
  category: string,
  existingAssets: Pick<Asset, 'assetTag'>[]
): string {
  const prefix = getCategoryAssetPrefix(category);
  const existingSet = new Set(
    existingAssets
      .map(a => (a.assetTag || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(`^${escapedPrefix}-(\\d+)$`, 'i');

  let maxNum = 0;
  for (const a of existingAssets) {
    const tag = (a.assetTag || '').trim();
    const m = matcher.exec(tag);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }

  let candidateNum = maxNum + 1;
  while (true) {
    const padded = String(candidateNum).padStart(3, '0');
    const candidate = `${prefix}-${padded}`;
    if (!existingSet.has(candidate.toLowerCase())) {
      return candidate;
    }
    candidateNum++;
  }
}
