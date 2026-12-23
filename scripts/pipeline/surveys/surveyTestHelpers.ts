import { DEG_TO_RAD } from '../../../src/config/galacticConstants';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { EQUATORIAL_TO_GALACTIC_MATRIX } from '../../../src/utils/astroCoordinates';
import { angToPixNest } from '../healpix';

export function padCard(card: string): string {
  return card.padEnd(80, ' ').slice(0, 80);
}

export function buildFitsHeader(cards: string[]): Buffer {
  const joined = [...cards, 'END'].map(padCard).join('');
  const len = Math.ceil(joined.length / 2880) * 2880;
  const buf = Buffer.alloc(len, 0x20);
  buf.write(joined, 0, 'ascii');
  return buf;
}

export function padFitsData(data: Buffer): Buffer {
  if (data.length === 0) return Buffer.alloc(0);
  const rem = data.length % 2880;
  return rem === 0 ? data : Buffer.concat([data, Buffer.alloc(2880 - rem, 0)]);
}

export function buildTarGz(files: Array<{ name: string; content: string }>): Buffer {
  const chunks: Buffer[] = [];
  for (const file of files) {
    const data = Buffer.from(file.content, 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(file.name, 0, Math.min(100, file.name.length), 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.fill(0x20, 148, 156);
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i]!;
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    chunks.push(header);
    const padLen = Math.ceil(data.length / 512) * 512 - data.length;
    chunks.push(data);
    if (padLen > 0) chunks.push(Buffer.alloc(padLen, 0));
  }
  chunks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(chunks));
}

export function writeAsciiFixed(buf: Buffer, offset: number, value: string, width: number): void {
  const padded = value.padEnd(width, ' ').slice(0, width);
  buf.write(padded, offset, 'ascii');
}

export function galacticLbToIcrsHpx5(lDeg: number, bDeg: number): number {
  const lRad = lDeg * DEG_TO_RAD;
  const bRad = bDeg * DEG_TO_RAD;
  const gx = Math.cos(bRad) * Math.cos(lRad);
  const gy = Math.cos(bRad) * Math.sin(lRad);
  const gz = Math.sin(bRad);
  const m = EQUATORIAL_TO_GALACTIC_MATRIX;
  const ex = m[0][0] * gx + m[1][0] * gy + m[2][0] * gz;
  const ey = m[0][1] * gx + m[1][1] * gy + m[2][1] * gz;
  const ez = m[0][2] * gx + m[1][2] * gy + m[2][2] * gz;
  const theta = Math.acos(Math.min(1, Math.max(-1, ez)));
  const phi = Math.atan2(ey, ex);
  return angToPixNest(32, theta, phi);
}

export function createSurveyTempDirTracker(prefix = 'starmap-test-loaders-'): {
  makeTempDir: () => string;
  cleanup: () => void;
} {
  const tempDirs: string[] = [];
  return {
    makeTempDir(): string {
      const dir = fs.mkdtempSync(path.join('/tmp', prefix));
      tempDirs.push(dir);
      return dir;
    },
    cleanup(): void {
      for (const dir of tempDirs) {
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
      tempDirs.length = 0;
    },
  };
}
