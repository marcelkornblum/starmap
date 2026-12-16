import fs from 'node:fs';
import path from 'node:path';
import {
  isIsmStructuresOverlay,
  type IsmStructureRecord,
  type IsmStructuresOverlay,
} from '../../src/types/ismOverlay';
import { FULL_GALACTIC_STRUCTURES, type GalacticStructureEntry } from './seedCatalogs';

/**
 * Builds the validated neighbourhood-scale ISM structures overlay from galactic structure seed entries.
 */
export function buildIsmStructuresOverlay(
  seedEntries: readonly GalacticStructureEntry[] = FULL_GALACTIC_STRUCTURES,
): IsmStructuresOverlay {
  const structures: IsmStructureRecord[] = [];

  for (const entry of seedEntries) {
    if (
      entry.type !== 'InterstellarMedium' ||
      entry.ismKind === undefined ||
      typeof entry.radiusPc !== 'number' ||
      !Number.isFinite(entry.radiusPc) ||
      entry.radiusPc <= 0
    ) {
      continue;
    }

    const r = entry.radiusPc;
    structures.push({
      id: entry.id,
      slug: entry.id,
      name: entry.name,
      kind: entry.ismKind,
      type: 'InterstellarMedium',
      positionPc: [entry.x, entry.y, entry.z],
      radiusPc: r,
      semiAxesPc: entry.semiAxesPc ?? [r, r, r],
      yawDeg: entry.yawDeg ?? 0,
      confidence: entry.confidence ?? 'confirmed',
    });
  }

  const overlay: IsmStructuresOverlay = {
    v: 1,
    structures,
  };

  if (!isIsmStructuresOverlay(overlay)) {
    throw new Error('Invalid ISM structures overlay payload generated from seed catalogue.');
  }

  return overlay;
}

/**
 * Writes `ism-structures.json` inside `overlaysDir` and returns the structure count and byte size.
 */
export function writeIsmStructuresOverlay(
  overlaysDir: string,
  seedEntries?: readonly GalacticStructureEntry[],
): { readonly structureCount: number; readonly bytes: number } {
  const resolvedDir = path.resolve(overlaysDir);
  if (!fs.existsSync(resolvedDir)) {
    fs.mkdirSync(resolvedDir, { recursive: true });
  }

  const overlay = buildIsmStructuresOverlay(seedEntries);
  const payload = JSON.stringify(overlay);
  const bytes = Buffer.byteLength(payload, 'utf8');
  fs.writeFileSync(path.join(resolvedDir, 'ism-structures.json'), payload, 'utf8');

  return {
    structureCount: overlay.structures.length,
    bytes,
  };
}
