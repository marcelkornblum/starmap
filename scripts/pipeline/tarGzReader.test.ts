import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  extractTarGzEntries,
  parseRedfieldLinsky2008ClicFromTar,
  parseRedfieldLinsky2008Latex,
} from './tarGzReader';

function createTarHeader(
  name: string,
  size: number,
  typeflag = '0',
  prefix = '',
): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, Math.min(100, name.length), 'utf8');
  header.write('0000644\0', 100, 'ascii');
  header.write('0000000\0', 108, 'ascii');
  header.write('0000000\0', 116, 'ascii');
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
  header.write('00000000000\0', 136, 'ascii');
  header.fill(0x20, 148, 156); // spaces for checksum calculation
  header.write(typeflag, 156, 1, 'ascii');
  header.write('ustar\0', 257, 'ascii');
  header.write('00', 263, 'ascii');
  if (prefix) {
    header.write(prefix, 345, Math.min(155, prefix.length), 'utf8');
  }

  let sum = 0;
  for (let i = 0; i < 512; i++) {
    sum += header[i]!;
  }
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return header;
}

function padTarPayload(data: Buffer): Buffer {
  const rem = data.length % 512;
  if (rem === 0) return data;
  return Buffer.concat([data, Buffer.alloc(512 - rem, 0)]);
}

function buildTarGz(entries: Array<{ name: string; content: string; prefix?: string; useLongLink?: boolean }>): Buffer {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const payload = Buffer.from(entry.content, 'utf8');
    if (entry.useLongLink) {
      const namePayload = Buffer.from(`${entry.name}\0`, 'utf8');
      chunks.push(createTarHeader('././@LongLink', namePayload.length, 'L'));
      chunks.push(padTarPayload(namePayload));
      chunks.push(createTarHeader(entry.name.slice(0, 99), payload.length, '0'));
      chunks.push(padTarPayload(payload));
    } else {
      chunks.push(createTarHeader(entry.name, payload.length, '0', entry.prefix ?? ''));
      chunks.push(padTarPayload(payload));
    }
  }
  chunks.push(Buffer.alloc(1024, 0)); // two zero-blocks end of archive
  return zlib.gzipSync(Buffer.concat(chunks));
}

const SAMPLE_REDFIELD_LATEX = `
\\begin{deluxetable}{lcccccc}
\\tablecaption{Table 16: Local Interstellar Cloud Velocity Vectors}
\\tablehead{
  \\colhead{Cloud} & \\colhead{$N_{\\rm sight}$} & \\colhead{$V_0$ (km s$^{-1}$)} &
  \\colhead{$l_0$ (deg)} & \\colhead{$b_0$ (deg)} & \\colhead{$\\chi_\\nu^2$} & \\colhead{Notes}
}
\\startdata
LIC & 79 & $23.84 \\pm 0.90$ & $187.0 \\pm 3.4$ & $-12.0 \\pm 2.5$ & 1.8 & \\nodata \\\\
G & 21 & $29.6 \\pm 1.1$ & $184.5 \\pm 1.9$ & $-20.5 \\pm 2.3$ & 1.3 & \\nodata \\\\
Blue & 10 & $13.89 \\pm 0.89$ & $203.0 \\pm 6.7$ & $-1.2 \\pm 4.5$ & 1.1 & \\nodata \\\\
Aql & 7 & $58.0 \\pm 2.0$ & $179.0 \\pm 4.0$ & $-28.0 \\pm 3.0$ & 0.9 & \\nodata \\\\
Eri & 8 & $20.1 \\pm 1.2$ & $185.0 \\pm 5.0$ & $-15.0 \\pm 4.0$ & 1.0 & \\nodata \\\\
Leo & 5 & $15.4 \\pm 1.5$ & $189.0 \\pm 6.0$ & $-2.0 \\pm 4.0$ & 0.8 & \\nodata \\\\
Mic & 6 & $26.1 \\pm 1.4$ & $193.0 \\pm 4.0$ & $-22.0 \\pm 3.5$ & 1.2 & \\nodata \\\\
Vel & 6 & $42.5 \\pm 1.8$ & $181.5 \\pm 3.0$ & $-9.0 \\pm 2.5$ & 1.4 & \\nodata \\\\
Cet & 5 & $47.2 \\pm 2.1$ & $183.0 \\pm 4.5$ & $-19.5 \\pm 3.0$ & 1.0 & \\nodata \\\\
Dor & 5 & $54.1 \\pm 2.5$ & $178.0 \\pm 5.0$ & $-36.0 \\pm 4.0$ & 1.5 & \\nodata \\\\
Gem & 5 & $35.0 \\pm 1.6$ & $188.0 \\pm 4.0$ & $-8.5 \\pm 3.0$ & 0.7 & \\nodata \\\\
Aur & 9 & $25.2 \\pm 1.3$ & $211.0 \\pm 4.5$ & $-10.0 \\pm 3.5$ & 1.1 & \\nodata \\\\
Hyades & 15 & $14.3 \\pm 0.9$ & $190.0 \\pm 4.0$ & $-16.0 \\pm 3.0$ & 1.2 & \\nodata \\\\
NGP & 7 & $36.0 \\pm 1.7$ & $183.5 \\pm 4.0$ & $-21.0 \\pm 3.0$ & 0.9 & \\nodata \\\\
Oph & 6 & $29.0 \\pm 1.5$ & $186.0 \\pm 4.0$ & $-17.0 \\pm 3.0$ & 1.1 & \\nodata \\\\
\\enddata
\\end{deluxetable}

\\begin{deluxetable}{lccccccc}
\\tablecaption{Table 18: Physical Properties of LISM Clouds}
\\tablehead{
  \\colhead{Cloud} & \\colhead{$l$ (deg)} & \\colhead{$b$ (deg)} &
  \\colhead{$d_{\\rm max}$ (pc)} & \\colhead{Area (deg$^2$)} &
  \\colhead{$T$ (K)} & \\colhead{$\\xi$ (km s$^{-1}$)} & \\colhead{$N$}
}
\\startdata
LIC & 150.0 & $-10.0$ & $< 3.0$ & 18275 & $7500 \\pm 1300$ & $1.62 \\pm 0.75$ & 79 \\\\
G & 345.0 & $-5.0$ & $< 5.1$ & 6188 & $5500 \\pm 400$ & $2.15 \\pm 0.34$ & 21 \\\\
Blue & 246.0 & $-38.0$ & $13.89 \\pm 0.89$ & 205.5 & $3900 \\pm 2300$ & $4.3 \\pm 0.8$ & 10 \\\\
Aql & 35.0 & $-15.0$ & $11.2$ & 1590 & $6000$ & $2.5$ & 7 \\\\
Eri & 210.0 & $-45.0$ & $10.5$ & 2400 & $5300$ & $2.0$ & 8 \\\\
Leo & 240.0 & $+45.0$ & $11.5$ & 1800 & $5400$ & $1.8$ & 5 \\\\
Mic & 15.0 & $-35.0$ & $10.8$ & 1200 & $6200$ & $2.2$ & 6 \\\\
Vel & 265.0 & $-5.0$ & $14.0$ & 2100 & $8100$ & $3.1$ & 6 \\\\
Cet & 175.0 & $-60.0$ & $12.2$ & 950 & $4800$ & $1.9$ & 5 \\\\
Dor & 270.0 & $-35.0$ & $11.8$ & 840 & $5900$ & $2.4$ & 5 \\\\
Gem & 195.0 & $+15.0$ & $13.1$ & 1750 & $5100$ & $2.1$ & 5 \\\\
Aur & 165.0 & $+5.0$ & $9.8$ & 2600 & $6400$ & $2.7$ & 9 \\\\
Hyades & 180.0 & $-22.0$ & $5.4$ & 1120 & $6200$ & $2.0$ & 15 \\\\
NGP & 330.0 & $+72.0$ & $10.2$ & 2900 & $6700$ & $2.3$ & 7 \\\\
Oph & 0.0 & $+18.0$ & $9.4$ & 1650 & $5600$ & $2.0$ & 6 \\\\
\\enddata
\\end{deluxetable}
`;

describe('tarGzReader', () => {
  it('extracts POSIX/USTAR tar.gz entries including prefix paths and GNU LongLink filenames', () => {
    const longPath = 'arxiv-0709.4480/tables/very_long_directory_name_for_redfield_linsky_2008_clic_table16_supplemental_data.tex';
    const gzBuffer = buildTarGz([
      { name: 'ms.tex', prefix: 'paper/src', content: '% main manuscript\n' },
      { name: longPath, content: '\\section{Tables}\n', useLongLink: true },
    ]);

    const entries = extractTarGzEntries(gzBuffer);
    expect(entries).toHaveLength(2);
    expect(entries[0]!.name).toBe('paper/src/ms.tex');
    expect(entries[0]!.type).toBe('file');
    expect(entries[0]!.data.toString('utf8')).toBe('% main manuscript\n');
    expect(entries[1]!.name).toBe(longPath);
    expect(entries[1]!.data.toString('utf8')).toBe('\\section{Tables}\n');
  });

  it('parses all 15 LISM CLIC clouds from Redfield & Linsky 2008 AASTeX deluxetable into 3D Galactic envelopes', () => {
    const clouds = parseRedfieldLinsky2008Latex(SAMPLE_REDFIELD_LATEX);
    expect(clouds).toHaveLength(15);

    const codes = clouds.map((c) => c.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'LIC', 'G', 'Blue', 'Aql', 'Eri', 'Leo', 'Mic', 'Vel',
        'Cet', 'Dor', 'Gem', 'Aur', 'Hyades', 'NGP', 'Oph',
      ]),
    );

    const lic = clouds.find((c) => c.code === 'LIC')!;
    expect(lic.v0Kms).toBeCloseTo(23.84, 2);
    expect(lic.v0ErrKms).toBeCloseTo(0.9, 2);
    expect(lic.l0Deg).toBeCloseTo(187.0, 2);
    expect(lic.b0Deg).toBeCloseTo(-12.0, 2);
    expect(lic.centerLDeg).toBeCloseTo(150.0, 2);
    expect(lic.centerBDeg).toBeCloseTo(-10.0, 2);
    expect(lic.projectedAreaDeg2).toBeCloseTo(18275, 1);
    expect(lic.solidAngleSr).toBeGreaterThan(5);
    expect(lic.positionGalacticPc[0]).toBeLessThan(0); // l = 150 -> negative X

    const blue = clouds.find((c) => c.code === 'Blue')!;
    expect(blue.distanceUpperLimitPc).toBeCloseTo(13.89, 2);
    expect(blue.temperatureK).toBeCloseTo(3900, 1);
    expect(blue.turbulentVelocityKms).toBeCloseTo(4.3, 1);

    const oph = clouds.find((c) => c.code === 'Oph')!;
    // l = 0, b = +18 -> +X and +Z
    expect(oph.positionGalacticPc[0]).toBeGreaterThan(0);
    expect(oph.positionGalacticPc[2]).toBeGreaterThan(0);
    expect(oph.semiAxesPc.every((axis) => Number.isFinite(axis) && axis > 0)).toBe(true);
  });

  it('extracts and parses Redfield & Linsky 2008 CLIC clouds directly from a tar.gz archive', () => {
    const gzBuffer = buildTarGz([
      { name: 'README', content: 'Redfield & Linsky 2008 arXiv source' },
      { name: 'ms.tex', content: SAMPLE_REDFIELD_LATEX },
    ]);

    const clouds = parseRedfieldLinsky2008ClicFromTar(gzBuffer);
    expect(clouds).toHaveLength(15);
    expect(clouds.every((c) => Number.isFinite(c.distancePc) && c.distancePc > 0)).toBe(true);
  });

  it('throws an explicit error if a tar.gz contains no Redfield & Linsky CLIC clouds', () => {
    const gzBuffer = buildTarGz([{ name: 'empty.tex', content: '\\begin{document}No tables\\end{document}' }]);
    expect(() => parseRedfieldLinsky2008ClicFromTar(gzBuffer)).toThrow(/CLIC/i);
  });

  it('handles multi-line AASTeX tablehead headers, \\phn padding, and math signs', () => {
    const multilineTex = `
\\begin{deluxetable}{lcccc}
\\tablecaption{Table 16: Velocity Vectors}
\\tablehead{
  \\colhead{Cloud} & \\colhead{$V_0$} & \\colhead{$l_0$} & \\colhead{$b_0$} & \\colhead{$N$} \\\\
  \\colhead{} & \\colhead{(km s$^{-1}$)} & \\colhead{(deg)} & \\colhead{(deg)} & \\colhead{}
}
\\startdata
LIC & \\phn$23.84 \\pm 0.90$ & $187.0$ & $-12.0$ & 79 \\\\
\\enddata
\\end{deluxetable}`;

    const clouds = parseRedfieldLinsky2008Latex(multilineTex);
    expect(clouds).toHaveLength(1);
    expect(clouds[0]!.code).toBe('LIC');
    expect(clouds[0]!.v0Kms).toBeCloseTo(23.84, 2);
    expect(clouds[0]!.l0Deg).toBeCloseTo(187.0, 2);
    expect(clouds[0]!.b0Deg).toBeCloseTo(-12.0, 2);
    expect(clouds[0]!.nSightlines).toBe(79);
  });

  it('rejects malformed octal sizes, negative base-256 sizes, and truncated tar archives while accepting valid base-256 sizes', () => {
    const badOctalHeader = createTarHeader('bad.txt', 0);
    badOctalHeader.write('12xyz000000\0', 124, 'ascii');
    const badOctalTar = Buffer.concat([badOctalHeader, Buffer.alloc(1024, 0)]);
    expect(() => extractTarGzEntries(zlib.gzipSync(badOctalTar))).toThrow(/octal/i);

    const negBase256Header = createTarHeader('neg.txt', 0);
    negBase256Header.fill(0xff, 124, 136);
    const negBase256Tar = Buffer.concat([negBase256Header, Buffer.alloc(1024, 0)]);
    expect(() => extractTarGzEntries(zlib.gzipSync(negBase256Tar))).toThrow(/negative|size/i);

    const truncHeader = createTarHeader('trunc.txt', 500);
    const truncTar = Buffer.concat([truncHeader, Buffer.alloc(100, 0x41)]);
    expect(() => extractTarGzEntries(zlib.gzipSync(truncTar))).toThrow(/truncated/i);

    const validBase256Header = createTarHeader('b256.txt', 0);
    validBase256Header.fill(0, 124, 136);
    validBase256Header[124] = 0x80;
    validBase256Header[135] = 5;
    const b256Payload = padTarPayload(Buffer.from('hello', 'utf8'));
    const validBase256Tar = Buffer.concat([validBase256Header, b256Payload, Buffer.alloc(1024, 0)]);
    const entries = extractTarGzEntries(zlib.gzipSync(validBase256Tar));
    expect(entries).toHaveLength(1);
    expect(entries[0]!.size).toBe(5);
    expect(entries[0]!.data.toString('utf8')).toBe('hello');
  });

  it('expands \\multicolumn headers in Redfield tab:sumprop so real sky centres, distances, and surface areas are parsed', () => {
    const sumpropTex = `
\\begin{deluxetable}{lcccccccccccccc}
\\tablecaption{Summary of Cloud Properties\\label{tab:sumprop}}
\\tablehead{Cloud & \\# of & \\multicolumn{2}{c}{Central Coord.} &
Closest & Surface Area & $\\langle T \\rangle$ & \\# of & $\\langle \\xi \\rangle$ & \\# of & $\\langle D({\\rm Fe}) \\rangle$ & \\# of & $\\langle D({\\rm Mg}) \\rangle$ & \\# of & Morphology \\\\
Name & Sight Lines & $l(^{\\circ})$ & $b(^{\\circ})$ &
Star (pc) & (sq. deg) & (K) & Stars & (km s$^{-1}$) & Sight Lines & & Sight Lines & & Sight Lines & \\\\}
\\startdata
LIC & 79 & 170 & $-10$ & ~2.6 & 18270 & ~7500 $\\pm$ 1300 & 19 & 1.62 $\\pm$ 0.75 & 19 & --1.12 $\\pm$ 0.10 & 12 & --0.97 $\\pm$ 0.23 & 21 & compact \\\\
G   & 21 & 315 & $+00$ & ~1.3 & 8230  & ~5500 $\\pm$ 400  & ~5 & 2.2 $\\pm$ 1.1  & ~5 & --0.54 $\\pm$ 0.11 & 4  & --0.36 $\\pm$ 0.35 & ~5 & compact \\\\
NGP & 15 & ~~5 & $+75$ & ~8.5 & 4020  & ~8000 $\\pm$ 600  & ~4 & 1.23 $\\pm$ 0.43 & ~4 & --1.04 $\\pm$ 0.23 & 4  & --0.89 $\\pm$ 0.15 & ~3 & compact \\\\
Aur & ~9 & 210 & $+10$ & ~3.5 & 1640  & ~(6710)\\tablenotemark{a} & ~1 & (1.2)\\tablenotemark{a} & ~1 & (--1.13)\\tablenotemark{a} & 1 & (--0.79)\\tablenotemark{a} & ~1 & filamentary \\\\
\\enddata
\\end{deluxetable}`;

    const clouds = parseRedfieldLinsky2008Latex(sumpropTex);
    expect(clouds).toHaveLength(4);

    const lic = clouds.find((c) => c.code === 'LIC')!;
    expect(lic.centerLDeg).toBeCloseTo(170, 2);
    expect(lic.centerBDeg).toBeCloseTo(-10, 2);
    expect(lic.distanceUpperLimitPc).toBeCloseTo(2.6, 2);
    expect(lic.projectedAreaDeg2).toBeCloseTo(18270, 1);
    expect(lic.temperatureK).toBeCloseTo(7500, 1);
    expect(lic.semiAxesPc[0]).toBeGreaterThan(0.8);
    expect(lic.semiAxesPc[1]).toBeGreaterThan(1.0);

    const g = clouds.find((c) => c.code === 'G')!;
    expect(g.centerLDeg).toBeCloseTo(315, 2);
    expect(g.centerBDeg).toBeCloseTo(0, 2);
    expect(g.distanceUpperLimitPc).toBeCloseTo(1.3, 2);
    expect(g.projectedAreaDeg2).toBeCloseTo(8230, 1);
    expect(g.positionGalacticPc[0]).toBeGreaterThan(0);
    expect(g.positionGalacticPc[1]).toBeLessThan(0);

    const ngp = clouds.find((c) => c.code === 'NGP')!;
    expect(ngp.centerLDeg).toBeCloseTo(5, 2);
    expect(ngp.centerBDeg).toBeCloseTo(75, 2);
    expect(ngp.distanceUpperLimitPc).toBeCloseTo(8.5, 2);
    expect(ngp.projectedAreaDeg2).toBeCloseTo(4020, 1);
    expect(ngp.positionGalacticPc[2]).toBeGreaterThan(3);

    const aur = clouds.find((c) => c.code === 'Aur')!;
    expect(aur.temperatureK).toBeCloseTo(6710, 1);
    expect(aur.turbulentVelocityKms).toBeCloseTo(1.2, 2);
  });
});
