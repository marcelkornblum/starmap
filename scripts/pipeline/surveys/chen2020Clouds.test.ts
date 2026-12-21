import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadChen2020Clouds } from './chen2020Clouds';
import { createSurveyTempDirTracker } from './surveyTestHelpers';

describe('chen2020Clouds', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on empty source files', () => {
    const dir = dirs.makeTempDir();
    const empty = path.join(dir, 'empty.tsv');
    fs.writeFileSync(empty, '');
    expect(() => loadChen2020Clouds(empty)).toThrow();
  });

  it('loads Chen 2020 molecular clouds', () => {
    const dir = dirs.makeTempDir();
    const chenPath = path.join(dir, 'chen.tsv');
    fs.writeFileSync(
      chenPath,
      [
        'ID\tGLON\tGLAT\tr\td0\te_d0\tdeltad\tM',
        '--\t----\t----\t-\t--\t----\t------\t-',
        '101\t142.3\t1.5\t18.0\t950\t45\t60\t18500',
      ].join('\n'),
    );
    const chen = loadChen2020Clouds(chenPath);
    expect(chen).toHaveLength(1);
    expect(chen[0]!.distancePc).toBe(950);
    expect(chen[0]!.confidence).toBe('confirmed');
    expect(chen[0]!.xKpc).toBeLessThan(0);
  });
});
