import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadAnderson2014WiseHii } from './anderson2014WiseHii';
import { createSurveyTempDirTracker } from './surveyTestHelpers';

describe('anderson2014WiseHii', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on empty source files', () => {
    const dir = dirs.makeTempDir();
    const empty = path.join(dir, 'empty.tsv');
    fs.writeFileSync(empty, '');
    expect(() => loadAnderson2014WiseHii(empty)).toThrow();
  });

  it('loads Anderson 2014 WISE H II regions using direct Dist and VLSR solver', () => {
    const dir = dirs.makeTempDir();
    const andersonPath = path.join(dir, 'anderson.tsv');
    fs.writeFileSync(
      andersonPath,
      [
        'WISE\tCl\tGLON\tGLAT\tRad\tHIIName\tName\tVi1\tVm1\tDist\te_Dist\tMeth',
        '----\t--\t----\t----\t---\t-------\t----\t---\t---\t----\t------\t----',
        'G049.5-0.4\tK\t49.5\t-0.4\t120\tW51\tW51\t58.0\t\t5.4\t0.3\tP',
        'G133.7+1.2\tK\t133.7\t1.2\t90\tW3\tW3\t-42.0\t\t\t\tK',
      ].join('\n'),
    );
    const hii = loadAnderson2014WiseHii(andersonPath);
    expect(hii).toHaveLength(2);
    expect(hii[0]!.confidence).toBe('confirmed');
    expect(hii[0]!.distanceKpc).toBeCloseTo(5.4, 4);
    expect(hii[0]!.radiusPc).toBeCloseTo(5.4 * 1000 * Math.tan((120 / 3600) * (Math.PI / 180)), 3);
    expect(hii[1]!.confidence).toBe('candidate');
    expect(hii[1]!.distanceKpc).toBeGreaterThan(1.5);
    expect(hii[1]!.distanceKpc).toBeLessThan(6.0);
  });

  it('resolves WISE H II KDA/Dnear and Group associations', () => {
    const dir = dirs.makeTempDir();
    const wiseGroupPath = path.join(dir, 'wise_group.tsv');
    fs.writeFileSync(
      wiseGroupPath,
      [
        'WISE\tCl\tGLON\tGLAT\tRad\tHIIName\tGroup\tName\tVi1\tVm1\tDnear\tDfar\tDtp\tKDA\tDist\te_Dist\tMeth',
        '----\t--\t----\t----\t---\t-------\t-----\t----\t---\t---\t-----\t----\t---\t---\t----\t------\t----',
        'G010.16-00.35\tK\t10.16\t-0.35\t240\tW31\tW31-Group\tW31\t13.0\t\t\t\t\t\t4.95\t0.4\tP',
        'G010.18-00.36\tG\t10.18\t-0.36\t65\t\tW31-Group\t\t\t\t\t\t\t\t\t\t',
        'G002.10+00.05\tC\t2.10\t0.05\t48\t\t\t\t\t\t3.2\t13.1\t\tN\t\t\t',
      ].join('\n'),
    );
    const wise = loadAnderson2014WiseHii(wiseGroupPath);
    expect(wise).toHaveLength(3);
    expect(wise[1]!.distanceKpc).toBeCloseTo(4.95, 3);
    expect(wise[1]!.confidence).toBe('candidate');
    expect(wise[2]!.distanceKpc).toBeCloseTo(3.2, 3);
  });

  it('selects conservative near kinematic distance when WISE KDA is blank with both Dnear and Dfar present', () => {
    const dir = dirs.makeTempDir();
    const wisePath = path.join(dir, 'wise_blank_kda.tsv');
    fs.writeFileSync(
      wisePath,
      [
        'WISE\tCl\tGLON\tGLAT\tRad\tHIIName\tGroup\tName\tVi1\tVm1\tDnear\tDfar\tDtp\tKDA\tDist\te_Dist\tMeth',
        '----\t--\t----\t----\t---\t-------\t-----\t----\t---\t---\t-----\t----\t---\t---\t----\t------\t----',
        'G025.00+02.00\tK\t25.0\t2.0\t60\tHighZFar\t\t\t40.0\t\t2.8\t12.5\t\t\t\t\t',
        'G026.00+00.20\tK\t26.0\t0.2\t60\tThinZFar\t\t\t42.0\t\t3.1\t11.8\t\t\t\t\t',
      ].join('\n'),
    );
    const regions = loadAnderson2014WiseHii(wisePath);
    expect(regions).toHaveLength(2);
    expect(regions[0]!.distanceKpc).toBeCloseTo(2.8, 3);
    expect(regions[1]!.distanceKpc).toBeCloseTo(3.1, 3);
  });
});
