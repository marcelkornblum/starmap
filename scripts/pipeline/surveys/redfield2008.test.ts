import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadRedfield2008Clic } from './redfield2008';
import {
  buildTarGz,
  createSurveyTempDirTracker,
} from './surveyTestHelpers';

describe('redfield2008', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on missing source files', () => {
    const dir = dirs.makeTempDir();
    const missing = path.join(dir, 'does-not-exist.tar.gz');
    expect(() => loadRedfield2008Clic(missing)).toThrow();
  });

  it('loads Redfield CLIC tar.gz tables', () => {
    const dir = dirs.makeTempDir();
    const tarPath = path.join(dir, 'redfield.tar.gz');
    const tex = `
\\begin{deluxetable}{lcccc}
\\tablecaption{Table 16: Cloud Velocity Vectors}
\\tablehead{\\colhead{Cloud} & \\colhead{V_0} & \\colhead{l_0} & \\colhead{b_0} & \\colhead{N}}
\\startdata
LIC & $23.84 \\pm 0.90$ & 187.0 & -16.4 & 79 \\\\
G & $29.6 \\pm 1.1$ & 184.5 & -20.5 & 21 \\\\
\\enddata
\\end{deluxetable}
\\begin{deluxetable}{lcccc}
\\tablecaption{Table 18: Physical Properties}
\\tablehead{\\colhead{Cloud} & \\colhead{l} & \\colhead{b} & \\colhead{d_max} & \\colhead{Area}}
\\startdata
LIC & 187.0 & -16.4 & 8.0 & 2500 \\\\
G & 184.5 & -20.5 & 5.2 & 1200 \\\\
\\enddata
\\end{deluxetable}
`;
    fs.writeFileSync(tarPath, buildTarGz([{ name: 'ms.tex', content: tex }]));
    const clic = loadRedfield2008Clic(tarPath);
    expect(clic).toHaveLength(2);
    expect(clic[0]!.code).toBe('LIC');
  });
});
