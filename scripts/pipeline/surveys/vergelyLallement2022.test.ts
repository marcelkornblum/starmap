import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  galacticLbToHealpixNest,
  healpixNestToGalacticLb,
  nsideToNpix,
} from '../healpix';
import { createSurveyTempDirTracker } from './surveyTestHelpers';
import {
  loadVergelyLallement2022,
  sampleVergelyLallementAtPc,
} from './vergelyLallement2022';

describe('vergelyLallement2022', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on missing source files', () => {
    const dir = dirs.makeTempDir();
    const missing = path.join(dir, 'does-not-exist.vot');
    expect(() => loadVergelyLallement2022(missing)).toThrow();
  });

  it('parses Lallement 2022 VOTable with null dust-free sightlines and samples by direction', () => {
    const dir = dirs.makeTempDir();
    const nside = 2;
    const npix = nsideToNpix(nside); // 48
    const rowsXml: string[] = [];
    const targetPix = galacticLbToHealpixNest(nside, 130, 0);
    for (let ipix = 0; ipix < npix; ipix++) {
      const { lDeg, bDeg } = healpixNestToGalacticLb(nside, ipix);
      const distCell = ipix === targetPix ? '<TD/>' : `<TD>${120 + ipix}</TD>`;
      rowsXml.push(`<TR><TD>${lDeg.toFixed(4)}</TD><TD>${bDeg.toFixed(4)}</TD><TD>${ipix}</TD>${distCell}</TR>`);
    }
    const vot = `<?xml version="1.0"?>
<VOTABLE version="1.4"><RESOURCE><TABLE>
<FIELD name="l" datatype="double"/>
<FIELD name="b" datatype="double"/>
<FIELD name="hpx" datatype="long"/>
<FIELD name="dist" datatype="float"/>
<DATA><TABLEDATA>${rowsXml.join('')}</TABLEDATA></DATA>
</TABLE></RESOURCE></VOTABLE>`;
    const votPath = path.join(dir, 'lallement.vot');
    fs.writeFileSync(votPath, vot);

    const map = loadVergelyLallement2022(votPath);
    expect(map.nside).toBe(nside);
    expect(map.npix).toBe(npix);
    expect(map.nullSightlineCount).toBe(1);
    expect(map.validSightlineCount).toBe(npix - 1);

    const nullSample = sampleVergelyLallementAtPc(map, -321, 383, 0); // l ~ 130 deg
    expect(nullSample.pixelIndex).toBe(targetPix);
    expect(nullSample.horizonDistPc).toBeNull();

    const wallSample = sampleVergelyLallementAtPc(map, 200, 0, 0);
    expect(wallSample.horizonDistPc).not.toBeNull();
    expect(wallSample.horizonDistPc!).toBeGreaterThanOrEqual(120);
  });
});
