import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { galacticLbToHealpixNest } from '../healpix';
import {
  loadGaiaDr3StarGrid,
  sampleGaiaStarGridDensity,
} from './gaiaDr3StarGrid';
import {
  createSurveyTempDirTracker,
  galacticLbToIcrsHpx5,
} from './surveyTestHelpers';

describe('gaiaDr3StarGrid', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on empty source files', () => {
    const dir = dirs.makeTempDir();
    const empty = path.join(dir, 'empty.csv');
    fs.writeFileSync(empty, '');
    expect(() => loadGaiaDr3StarGrid(empty)).toThrow();
  });

  it('loads pre-binned Gaia DR3 star grid CSV and samples density', () => {
    const dir = dirs.makeTempDir();
    const hpx45 = galacticLbToIcrsHpx5(45.0, 0.0);
    const gaiaPath = path.join(dir, 'gaia.csv');
    fs.writeFileSync(
      gaiaPath,
      [
        'hpx5,dist_bin,glon,glat,star_count',
        `${hpx45},2,45.0,0.0,150`,
        `${hpx45},15,45.0,0.0,150`,
      ].join('\n'),
    );
    const gaia = loadGaiaDr3StarGrid(gaiaPath);
    expect(gaia.cells).toHaveLength(2);
    const nearDensity = sampleGaiaStarGridDensity(gaia, gaia.cells[0]!.xKpc, gaia.cells[0]!.yKpc, gaia.cells[0]!.zKpc);
    const farDensity = sampleGaiaStarGridDensity(gaia, gaia.cells[1]!.xKpc, gaia.cells[1]!.yKpc, gaia.cells[1]!.zKpc);
    expect(nearDensity).toBeGreaterThan(farDensity);
    expect(galacticLbToHealpixNest(16, 45.0, 0.0)).toBe(galacticLbToHealpixNest(32, 45.0, 0.0) >>> 2);
  });

  it('bins raw Gaia TAP random-index samples', () => {
    const dir = dirs.makeTempDir();
    const rawGaiaPath = path.join(dir, 'gaia_raw.csv');
    fs.writeFileSync(
      rawGaiaPath,
      [
        'source_id,l,b,parallax,parallax_error',
        '412562021448131328,127.5,-5.8,2.0,0.1',
        '412562021448131329,127.6,-5.7,1.9,0.1',
        '411500580411905792,124.6,-7.4,0.3,0.2',
      ].join('\n'),
    );
    const binned = loadGaiaDr3StarGrid(rawGaiaPath);
    expect(binned.cells).toHaveLength(1);
    expect(binned.cells[0]!.starCount).toBe(2);
  });

  it('recovers Galactic Centre meridian coordinates from ICRS hpx5 when pre-binned AVG(l) wraps to 180 deg', () => {
    const dir = dirs.makeTempDir();
    const gcHpx5 = galacticLbToIcrsHpx5(0.0, 0.0);
    const csvPath = path.join(dir, 'gaia_gc_wrap.csv');
    // Linear SQL AVG(l) across l=359.8 and l=0.2 collapses to 180.0 deg (-X anticentre)
    fs.writeFileSync(
      csvPath,
      [
        'hpx5,dist_bin,glon,glat,star_count',
        `${gcHpx5},10,180.0,0.0,500`,
      ].join('\n'),
    );

    const grid = loadGaiaDr3StarGrid(csvPath);
    expect(grid.cells).toHaveLength(1);
    const cell = grid.cells[0]!;
    // Must place the cell near l ~ 0 deg (+X toward Galactic Centre), not at l=180 deg (-X)
    expect(cell.xKpc).toBeGreaterThan(0.95);
    expect(Math.abs(cell.yKpc)).toBeLessThan(0.1);
    expect(cell.glonDeg < 5 || cell.glonDeg > 355).toBe(true);
    expect(sampleGaiaStarGridDensity(grid, cell.xKpc, cell.yKpc, cell.zKpc)).toBeGreaterThan(0);
    expect(sampleGaiaStarGridDensity(grid, -cell.xKpc, -cell.yKpc, -cell.zKpc)).toBe(0);
  });
});
