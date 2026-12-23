import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMiville2017CoClouds } from './miville2017Co';
import { createSurveyTempDirTracker } from './surveyTestHelpers';

describe('miville2017Co', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on empty source files', () => {
    const dir = dirs.makeTempDir();
    const empty = path.join(dir, 'empty.tsv');
    fs.writeFileSync(empty, '');
    expect(() => loadMiville2017CoClouds(empty)).toThrow();
  });

  it('loads Miville-Deschenes 2017 CO clouds selecting near/far distance via INF', () => {
    const dir = dirs.makeTempDir();
    const mivillePath = path.join(dir, 'miville.tsv');
    fs.writeFileSync(
      mivillePath,
      [
        'Cloud\tGLON\tGLAT\ttheta\tVcent\tRmax\tRmin\tRang\tRgal\tINF\tDnear\tDfar\tRnear\tRfar\tMnear\tMfar',
        '-----\t----\t----\t-----\t-----\t----\t----\t----\t----\t---\t-----\t----\t-----\t----\t-----\t----',
        '1\t30.5\t0.2\t15.0\t85.0\t0.8\t0.4\t0.5\t4.6\t0\t5.1\t9.2\t42.0\t76.0\t120000\t390000',
        '2\t31.2\t-0.1\t-10.0\t90.0\t0.6\t0.3\t0.4\t4.5\t1\t5.3\t8.9\t35.0\t58.0\t95000\t270000',
      ].join('\n'),
    );
    const coClouds = loadMiville2017CoClouds(mivillePath);
    expect(coClouds).toHaveLength(2);
    expect(coClouds[0]!.distanceKpc).toBeCloseTo(5.1, 4);
    expect(coClouds[0]!.massSolar).toBe(120000);
    expect(coClouds[1]!.distanceKpc).toBeCloseTo(8.9, 4);
    expect(coClouds[1]!.massSolar).toBe(270000);
    expect(coClouds[0]!.confidence).toBe('candidate');
  });
});
