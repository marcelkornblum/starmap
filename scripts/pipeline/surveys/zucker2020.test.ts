import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSurveyTempDirTracker } from './surveyTestHelpers';
import { loadZucker2020Handbook } from './zucker2020';

describe('zucker2020', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on missing source files', () => {
    const dir = dirs.makeTempDir();
    const missing = path.join(dir, 'does-not-exist.dat');
    expect(() => loadZucker2020Handbook(missing)).toThrow();
  });

  it('loads Zucker Handbook in both ASCII and VizieR ASU-TSV formats', () => {
    const dir = dirs.makeTempDir();
    const zuckerAsciiPath = path.join(dir, 'zucker_ascii.dat');
    fs.writeFileSync(
      zuckerAsciiPath,
      [
        'name l b n16 n50 n84 f16 f50 f84 m16 m50 m84 d16 d50 d84 x y z',
        'CygnusX 78.5 1.2 1 2 3 0.1 0.2 0.3 0.1 0.2 0.3 1350 1400 1450 279 1372 29',
        'CygnusX 80.1 0.5 1 2 3 0.1 0.2 0.3 0.1 0.2 0.3 1380 1420 1460 244 1398 12',
      ].join('\n'),
    );
    const zucker = loadZucker2020Handbook(zuckerAsciiPath);
    expect(zucker.sightlines).toHaveLength(2);
    expect(zucker.complexes).toHaveLength(1);
    expect(zucker.complexes[0]!.name).toBe('CygnusX');
    expect(zucker.complexes[0]!.sightlineCount).toBe(2);

    const zuckerTsvPath = path.join(dir, 'zucker_vizier.tsv');
    fs.writeFileSync(
      zuckerTsvPath,
      '# VizieR fallback\nName\tGLON\tGLAT\td16\td50\td84\n\tdeg\tdeg\tpc\tpc\tpc\n----\t----\t----\t---\t---\t---\nMonR2\t213.7\t-12.6\t850\t880\t910\n',
    );
    const zuckerTsv = loadZucker2020Handbook(zuckerTsvPath);
    expect(zuckerTsv.complexes[0]!.name).toBe('MonR2');
    expect(zuckerTsv.complexes[0]!.xPc).toBeLessThan(0);
  });
});
