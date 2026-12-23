import fs from 'node:fs';
import {
  parseRedfieldLinsky2008ClicFromTar,
  type RedfieldClicCloud,
} from '../tarGzReader';
import { assertNonEmptyFile } from './surveyParserUtils';

export type { RedfieldClicCloud } from '../tarGzReader';

/** Loads Redfield & Linsky (2008) 15 Local Interstellar Clouds from the arXiv tar.gz archive. */
export function loadRedfield2008Clic(tarGzPath: string): RedfieldClicCloud[] {
  assertNonEmptyFile(tarGzPath, 'Redfield & Linsky 2008 CLIC tar.gz');
  const clouds = parseRedfieldLinsky2008ClicFromTar(fs.readFileSync(tarGzPath));
  if (clouds.length === 0) {
    throw new Error(`Redfield & Linsky 2008 tar.gz yielded 0 CLIC clouds: ${tarGzPath}`);
  }
  return clouds;
}
