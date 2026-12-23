import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadReid2019Masers } from './reid2019Masers';
import { createSurveyTempDirTracker } from './surveyTestHelpers';

describe('reid2019Masers', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on empty source files', () => {
    const dir = dirs.makeTempDir();
    const empty = path.join(dir, 'empty.tsv');
    fs.writeFileSync(empty, '');
    expect(() => loadReid2019Masers(empty)).toThrow();
  });

  it('loads Reid 2019 masers with confidence classification', () => {
    const dir = dirs.makeTempDir();
    const reidPath = path.join(dir, 'reid.tsv');
    fs.writeFileSync(
      reidPath,
      [
        '# Reid 2019',
        'Name\tOName\tRAJ2000\tDEJ2000\tplx\te_plx\tVLSR\tArm',
        '\t\t"h:m:s"\t"d:m:s"\tmas\tmas\tkm/s\t',
        '----\t-----\t-------\t-------\t---\t-----\t----\t---',
        'G049.48-00.36\tW51\t19 23 39.8\t+14 31 05\t0.185\t0.012\t58.0\tSgr',
        'G120.14+03.37\tOuter\t00 23 57.0\t+66 05 51\t0.100\t0.040\t-65.0\tOut',
      ].join('\n'),
    );
    const masers = loadReid2019Masers(reidPath);
    expect(masers).toHaveLength(2);
    expect(masers[0]!.confidence).toBe('confirmed');
    expect(masers[0]!.distanceKpc).toBeCloseTo(1 / 0.185, 4);
    expect(masers[1]!.confidence).toBe('candidate');
  });
});
