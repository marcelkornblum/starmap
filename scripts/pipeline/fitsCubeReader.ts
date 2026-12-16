import fs from 'node:fs';

const FITS_BLOCK_BYTES = 2880;
const FITS_CARD_BYTES = 80;
const FITS_CARDS_PER_BLOCK = FITS_BLOCK_BYTES / FITS_CARD_BYTES;
const PC_TO_KPC = 0.001;
const DEFAULT_MAX_VOXELS = 64_000_000;
const STREAM_CHUNK_BYTES = 4 * 1024 * 1024;
const ASCII_DECODER = new TextDecoder('ascii');
const WCS_AXIS_INDICES: readonly (1 | 2 | 3)[] = [1, 2, 3];
const WCS_MATRIX_PREFIXES = ['CD', 'PC'] as const;

export type FitsCardValue = string | number | boolean;

export interface FitsHeader {
  readonly cards: Record<string, FitsCardValue>;
  readonly dataOffset: number;
}

export interface FitsCubeBoundsKpc {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface FitsCubeLoadOptions {
  readonly fallbackBoundsKpc?: FitsCubeBoundsKpc;
  readonly maxVoxels?: number;
  readonly defaultAxisUnit?: 'pc' | 'kpc';
}

export interface FitsAxisSpec {
  readonly size: number;
  readonly crpix: number;
  readonly crvalKpc: number;
  readonly cdeltKpc: number;
  readonly firstCoordKpc: number;
  readonly minKpc: number;
  readonly maxKpc: number;
  readonly unit: string;
}

export interface FitsCube3D {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly bitpix: -32 | -64;
  readonly bscale: number;
  readonly bzero: number;
  readonly bunit?: string;
  readonly axes: readonly [FitsAxisSpec, FitsAxisSpec, FitsAxisSpec];
  readonly boundsMinKpc: readonly [number, number, number];
  readonly boundsMaxKpc: readonly [number, number, number];
  readonly data: Float32Array;
  readonly cards: Record<string, FitsCardValue>;
}

/**
 * Specification for generating a binary FITS 3D cube buffer in tests.
 * Raw voxel values supplied via `values` or `valueAt` are encoded before applying
 * `BSCALE` and `BZERO` on read.
 */
export interface SyntheticFitsCubeSpec {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly bitpix?: -32 | -64;
  readonly bscale?: number;
  readonly bzero?: number;
  readonly crpix?: readonly [number, number, number];
  readonly crval?: readonly [number, number, number];
  readonly cdelt?: readonly [number, number, number];
  readonly cunit?: readonly [string, string, string];
  readonly omitWcs?: boolean;
  readonly extraCards?: readonly string[];
  readonly values?: ArrayLike<number>;
  readonly valueAt?: (ix: number, iy: number, iz: number) => number;
}

function parseQuotedFitsString(rawRest: string): string {
  let out = '';
  for (let i = 1; i < rawRest.length; i++) {
    const ch = rawRest[i];
    if (ch === "'") {
      if (rawRest[i + 1] === "'") {
        out += "'";
        i += 1;
        continue;
      }
      return out.trim();
    }
    out += ch;
  }
  return out.trim();
}

function parseFitsCardValue(rawValueSection: string): FitsCardValue | undefined {
  const trimmedStart = rawValueSection.trimStart();
  if (trimmedStart.length === 0) return undefined;

  if (trimmedStart.startsWith("'")) {
    return parseQuotedFitsString(trimmedStart);
  }

  const slashIdx = trimmedStart.indexOf('/');
  const token = (slashIdx >= 0 ? trimmedStart.slice(0, slashIdx) : trimmedStart).trim();
  if (token.length === 0) return undefined;

  if (token === 'T') return true;
  if (token === 'F') return false;

  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?$/.test(token)) {
    const numeric = Number(token.replace(/[dD]/g, 'e'));
    if (Number.isFinite(numeric)) {
      return numeric;
    }
  }

  return token;
}

function parseHeaderBlock(
  blockBytes: Uint8Array,
  blockStart: number,
  cards: Record<string, FitsCardValue>,
): number | null {
  for (let cardIdx = 0; cardIdx < FITS_CARDS_PER_BLOCK; cardIdx++) {
    const cardStart = cardIdx * FITS_CARD_BYTES;
    const card = ASCII_DECODER.decode(
      blockBytes.subarray(cardStart, cardStart + FITS_CARD_BYTES),
    );
    const keyword = card.slice(0, 8).trim();

    if (keyword === 'END' && card.slice(8, 10) !== '= ') {
      return blockStart + FITS_BLOCK_BYTES;
    }

    if (keyword === '' || keyword === 'COMMENT' || keyword === 'HISTORY') {
      continue;
    }

    if (card.slice(8, 10) !== '= ') {
      continue;
    }

    const parsed = parseFitsCardValue(card.slice(10, FITS_CARD_BYTES));
    if (parsed !== undefined) {
      cards[keyword] = parsed;
    }
  }

  return null;
}

/**
 * Parses 2880-byte FITS ASCII header blocks (80-byte card records) until the `END` card.
 */
export function parseFitsHeader(bytes: Uint8Array): FitsHeader {
  if (bytes.byteLength < FITS_BLOCK_BYTES) {
    throw new Error(
      `Invalid FITS header: expected at least ${FITS_BLOCK_BYTES} bytes, got ${bytes.byteLength}.`,
    );
  }

  const cards: Record<string, FitsCardValue> = {};

  for (
    let blockStart = 0;
    blockStart + FITS_BLOCK_BYTES <= bytes.byteLength;
    blockStart += FITS_BLOCK_BYTES
  ) {
    const blockEndOffset = parseHeaderBlock(
      bytes.subarray(blockStart, blockStart + FITS_BLOCK_BYTES),
      blockStart,
      cards,
    );
    if (blockEndOffset !== null) {
      return { cards, dataOffset: blockEndOffset };
    }
  }

  throw new Error('Invalid FITS header: missing END card.');
}

function readExactBlockFromFd(fd: number, buf: Buffer, fileOffset: number): number {
  let filled = 0;
  while (filled < FITS_BLOCK_BYTES) {
    const bytesRead = fs.readSync(
      fd,
      buf,
      filled,
      FITS_BLOCK_BYTES - filled,
      fileOffset + filled,
    );
    if (bytesRead === 0) {
      break;
    }
    filled += bytesRead;
  }
  return filled;
}

function readFitsHeaderFromFd(fd: number): FitsHeader {
  const cards: Record<string, FitsCardValue> = {};
  const blockBuf = Buffer.allocUnsafe(FITS_BLOCK_BYTES);

  for (let blockStart = 0; ; blockStart += FITS_BLOCK_BYTES) {
    const bytesRead = readExactBlockFromFd(fd, blockBuf, blockStart);
    if (bytesRead < FITS_BLOCK_BYTES) {
      if (blockStart === 0) {
        throw new Error(
          `Invalid FITS header: expected at least ${FITS_BLOCK_BYTES} bytes, got ${bytesRead}.`,
        );
      }
      throw new Error('Invalid FITS header: missing END card.');
    }

    const blockEndOffset = parseHeaderBlock(blockBuf, blockStart, cards);
    if (blockEndOffset !== null) {
      return { cards, dataOffset: blockEndOffset };
    }
  }
}

function requirePositiveInt(value: FitsCardValue | undefined, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new Error(`Invalid FITS ${name}: expected positive integer, got ${String(value)}.`);
  }
  return value;
}

function resolveAxisUnitScale(
  rawUnit: FitsCardValue | undefined,
  defaultAxisUnit: 'pc' | 'kpc',
  axisIndex: 1 | 2 | 3,
): { scale: number; unit: string } {
  const unitText = typeof rawUnit === 'string' ? rawUnit.trim() : '';
  const unitLower = unitText.toLowerCase();

  if (unitLower === 'kpc') {
    return { scale: 1, unit: 'kpc' };
  }
  if (unitLower === 'pc') {
    return { scale: PC_TO_KPC, unit: 'pc' };
  }
  if (unitLower === '') {
    return defaultAxisUnit === 'kpc'
      ? { scale: 1, unit: 'kpc' }
      : { scale: PC_TO_KPC, unit: 'pc' };
  }

  throw new Error(
    `Unsupported FITS CUNIT${axisIndex}: "${unitText}". Expected "pc" or "kpc".`,
  );
}

function assertNoRotatedWcsMatrix(cards: Record<string, FitsCardValue>): void {
  for (const prefix of WCS_MATRIX_PREFIXES) {
    for (const row of WCS_AXIS_INDICES) {
      for (const col of WCS_AXIS_INDICES) {
        if (row === col) continue;
        const key = `${prefix}${row}_${col}`;
        const value = cards[key];
        if (value === undefined) continue;
        if (typeof value !== 'number' || !Number.isFinite(value) || value !== 0) {
          throw new Error(
            `Unsupported rotated FITS WCS matrix: non-zero ${key} (${String(value)}) in CDi_j/PCi_j is not supported.`,
          );
        }
      }
    }
  }
}

function resolveAxisSpec(
  cards: Record<string, FitsCardValue>,
  axisIndex: 1 | 2 | 3,
  size: number,
  defaultAxisUnit: 'pc' | 'kpc',
  fallbackBoundsKpc?: FitsCubeBoundsKpc,
): FitsAxisSpec {
  const crvalCard = cards[`CRVAL${axisIndex}`];
  const cdeltCard = cards[`CDELT${axisIndex}`];
  const crpixCard = cards[`CRPIX${axisIndex}`];
  const cunitCard = cards[`CUNIT${axisIndex}`];

  const hasCrval = typeof crvalCard === 'number' && Number.isFinite(crvalCard);
  const hasCdelt =
    typeof cdeltCard === 'number' && Number.isFinite(cdeltCard) && cdeltCard !== 0;

  if (hasCrval && hasCdelt) {
    const crpix =
      typeof crpixCard === 'number' && Number.isFinite(crpixCard) ? crpixCard : 1;
    const { scale, unit } = resolveAxisUnitScale(cunitCard, defaultAxisUnit, axisIndex);
    const crvalKpc = crvalCard * scale;
    const cdeltKpc = cdeltCard * scale;
    const firstCoordKpc = crvalKpc + (1 - crpix) * cdeltKpc;
    const lastCoordKpc = crvalKpc + (size - crpix) * cdeltKpc;

    return {
      size,
      crpix,
      crvalKpc,
      cdeltKpc,
      firstCoordKpc,
      minKpc: Math.min(firstCoordKpc, lastCoordKpc),
      maxKpc: Math.max(firstCoordKpc, lastCoordKpc),
      unit,
    };
  }

  if (fallbackBoundsKpc) {
    const tupleIdx: 0 | 1 | 2 = axisIndex === 1 ? 0 : axisIndex === 2 ? 1 : 2;
    const minKpc = fallbackBoundsKpc.min[tupleIdx];
    const maxKpc = fallbackBoundsKpc.max[tupleIdx];
    if (
      !Number.isFinite(minKpc) ||
      !Number.isFinite(maxKpc) ||
      (size > 1 ? maxKpc <= minKpc : maxKpc < minKpc)
    ) {
      throw new Error(
        `Invalid fallbackBoundsKpc on axis ${axisIndex}: [${String(minKpc)}, ${String(maxKpc)}].`,
      );
    }
    const cdeltKpc = size > 1 ? (maxKpc - minKpc) / (size - 1) : 0;
    return {
      size,
      crpix: 1,
      crvalKpc: minKpc,
      cdeltKpc,
      firstCoordKpc: minKpc,
      minKpc,
      maxKpc,
      unit: 'kpc',
    };
  }

  throw new Error(
    `Missing FITS WCS cards (CRVAL${axisIndex}/CDELT${axisIndex}) and no fallbackBoundsKpc provided.`,
  );
}

interface PreparedFitsCubeMetadata {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly bitpix: -32 | -64;
  readonly bscale: number;
  readonly bzero: number;
  readonly bunit: string | undefined;
  readonly axes: readonly [FitsAxisSpec, FitsAxisSpec, FitsAxisSpec];
  readonly voxelCount: number;
  readonly bytesPerVoxel: 4 | 8;
  readonly payloadBytes: number;
  readonly dataOffset: number;
  readonly cards: Record<string, FitsCardValue>;
}

function prepareFitsCubeMetadata(
  cards: Record<string, FitsCardValue>,
  dataOffset: number,
  options?: FitsCubeLoadOptions,
): PreparedFitsCubeMetadata {
  if (cards.SIMPLE !== true) {
    throw new Error(`Invalid FITS cube: SIMPLE must be true, got ${String(cards.SIMPLE)}.`);
  }

  const bitpix = cards.BITPIX;
  if (bitpix !== -32 && bitpix !== -64) {
    throw new Error(
      `Unsupported FITS BITPIX: ${String(bitpix)}. Expected -32 (float32) or -64 (float64).`,
    );
  }

  if (cards.NAXIS !== 3) {
    throw new Error(
      `Expected 3D FITS cube (NAXIS=3), got NAXIS=${String(cards.NAXIS)}.`,
    );
  }

  const nx = requirePositiveInt(cards.NAXIS1, 'NAXIS1');
  const ny = requirePositiveInt(cards.NAXIS2, 'NAXIS2');
  const nz = requirePositiveInt(cards.NAXIS3, 'NAXIS3');

  const voxelCount = nx * ny * nz;
  const maxVoxels = options?.maxVoxels ?? DEFAULT_MAX_VOXELS;
  if (!Number.isFinite(maxVoxels) || maxVoxels < 0) {
    throw new Error(
      `Invalid maxVoxels option: expected non-negative finite number, got ${String(maxVoxels)}.`,
    );
  }
  if (voxelCount > maxVoxels) {
    throw new Error(
      `FITS cube voxel count ${voxelCount} exceeds maxVoxels cap (${maxVoxels}).`,
    );
  }

  assertNoRotatedWcsMatrix(cards);

  const defaultAxisUnit = options?.defaultAxisUnit ?? 'pc';
  const ax1 = resolveAxisSpec(cards, 1, nx, defaultAxisUnit, options?.fallbackBoundsKpc);
  const ax2 = resolveAxisSpec(cards, 2, ny, defaultAxisUnit, options?.fallbackBoundsKpc);
  const ax3 = resolveAxisSpec(cards, 3, nz, defaultAxisUnit, options?.fallbackBoundsKpc);

  const bytesPerVoxel: 4 | 8 = bitpix === -32 ? 4 : 8;
  const payloadBytes = voxelCount * bytesPerVoxel;
  const bscale =
    typeof cards.BSCALE === 'number' && Number.isFinite(cards.BSCALE) ? cards.BSCALE : 1;
  const bzero =
    typeof cards.BZERO === 'number' && Number.isFinite(cards.BZERO) ? cards.BZERO : 0;
  const rawBunit = typeof cards.BUNIT === 'string' ? cards.BUNIT.trim() : '';
  const bunit = rawBunit.length > 0 ? rawBunit : undefined;

  return {
    nx,
    ny,
    nz,
    bitpix,
    bscale,
    bzero,
    bunit,
    axes: [ax1, ax2, ax3],
    voxelCount,
    bytesPerVoxel,
    payloadBytes,
    dataOffset,
    cards,
  };
}

function scaleVoxelValue(raw: number, bscale: number, bzero: number): number {
  if (!Number.isFinite(raw)) {
    return Number.NaN;
  }
  const scaled = raw * bscale + bzero;
  return Number.isFinite(scaled) ? scaled : Number.NaN;
}

function buildFitsCubeResult(meta: PreparedFitsCubeMetadata, data: Float32Array): FitsCube3D {
  const [ax1, ax2, ax3] = meta.axes;
  return {
    nx: meta.nx,
    ny: meta.ny,
    nz: meta.nz,
    bitpix: meta.bitpix,
    bscale: meta.bscale,
    bzero: meta.bzero,
    ...(meta.bunit !== undefined ? { bunit: meta.bunit } : {}),
    axes: meta.axes,
    boundsMinKpc: [ax1.minKpc, ax2.minKpc, ax3.minKpc],
    boundsMaxKpc: [ax1.maxKpc, ax2.maxKpc, ax3.maxKpc],
    data,
    cards: meta.cards,
  };
}

/**
 * Parses a 3D Cartesian FITS image cube (`BITPIX = -32` or `-64`, `NAXIS = 3`)
 * into a compact `Float32Array` with Heliocentric Galactic kpc axis bounds.
 */
export function parseFitsCube3D(
  bytes: Uint8Array,
  options?: FitsCubeLoadOptions,
): FitsCube3D {
  const { cards, dataOffset } = parseFitsHeader(bytes);
  const meta = prepareFitsCubeMetadata(cards, dataOffset, options);

  if (bytes.byteLength < dataOffset + meta.payloadBytes) {
    throw new Error(
      `Truncated FITS data payload: expected at least ${dataOffset + meta.payloadBytes} bytes, got ${bytes.byteLength}.`,
    );
  }

  const data = new Float32Array(meta.voxelCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset + dataOffset, meta.payloadBytes);

  for (let i = 0; i < meta.voxelCount; i++) {
    const raw =
      meta.bitpix === -32 ? view.getFloat32(i * 4, false) : view.getFloat64(i * 8, false);
    data[i] = scaleVoxelValue(raw, meta.bscale, meta.bzero);
  }

  return buildFitsCubeResult(meta, data);
}

function readFitsVoxelsFromFd(fd: number, meta: PreparedFitsCubeMetadata): Float32Array {
  const data = new Float32Array(meta.voxelCount);
  const chunkSize = Math.min(STREAM_CHUNK_BYTES, meta.payloadBytes);
  const chunkBuf = Buffer.allocUnsafe(chunkSize);

  let fileOffset = meta.dataOffset;
  let remainingBytes = meta.payloadBytes;
  let voxelIdx = 0;
  let carryBytes = 0;

  while (voxelIdx < meta.voxelCount) {
    const toRead = Math.min(chunkBuf.length - carryBytes, remainingBytes);
    const bytesRead =
      toRead > 0 ? fs.readSync(fd, chunkBuf, carryBytes, toRead, fileOffset) : 0;
    if (bytesRead === 0 && carryBytes < meta.bytesPerVoxel) {
      throw new Error(
        `Truncated FITS data payload: expected at least ${meta.dataOffset + meta.payloadBytes} bytes, got ${fileOffset}.`,
      );
    }

    fileOffset += bytesRead;
    remainingBytes -= bytesRead;

    const availableBytes = carryBytes + bytesRead;
    const completeVoxels = Math.floor(availableBytes / meta.bytesPerVoxel);
    const consumedBytes = completeVoxels * meta.bytesPerVoxel;

    for (let i = 0; i < completeVoxels; i++) {
      const raw =
        meta.bitpix === -32
          ? chunkBuf.readFloatBE(i * 4)
          : chunkBuf.readDoubleBE(i * 8);
      data[voxelIdx++] = scaleVoxelValue(raw, meta.bscale, meta.bzero);
    }

    carryBytes = availableBytes - consumedBytes;
    if (carryBytes > 0) {
      chunkBuf.copy(chunkBuf, 0, consumedBytes, availableBytes);
    }
  }

  return data;
}

function isErrnoEnoent(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}

/**
 * Loads and parses a 3D FITS cube from disk via bounded file-descriptor streaming,
 * returning `null` if the file does not exist.
 */
export function loadFitsCube3D(
  filePath: string,
  options?: FitsCubeLoadOptions,
): FitsCube3D | null {
  let fd: number;
  try {
    fd = fs.openSync(filePath, 'r');
  } catch (error: unknown) {
    if (isErrnoEnoent(error)) {
      return null;
    }
    throw error;
  }

  try {
    const fileStat = fs.fstatSync(fd);
    const { cards, dataOffset } = readFitsHeaderFromFd(fd);
    const meta = prepareFitsCubeMetadata(cards, dataOffset, options);
    const expectedMinFileBytes = dataOffset + meta.payloadBytes;
    if (fileStat.size < expectedMinFileBytes) {
      throw new Error(
        `Truncated FITS data payload: expected at least ${expectedMinFileBytes} bytes, got ${fileStat.size}.`,
      );
    }
    const data = readFitsVoxelsFromFd(fd, meta);
    return buildFitsCubeResult(meta, data);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Performs zero-allocation trilinear interpolation across a `FitsCube3D` in Heliocentric Galactic kpc.
 * Returns `null` when `(xKpc, yKpc, zKpc)` is outside the cube bounds or all
 * contributing corners are `NaN` (ignoring individual `NaN` corners via weighted average).
 */
export function sampleFitsCube3D(
  cube: FitsCube3D,
  xKpc: number,
  yKpc: number,
  zKpc: number,
): number | null {
  if (!Number.isFinite(xKpc) || !Number.isFinite(yKpc) || !Number.isFinite(zKpc)) {
    return null;
  }

  const ax = cube.axes[0];
  const ay = cube.axes[1];
  const az = cube.axes[2];

  if (
    xKpc < ax.minKpc ||
    xKpc > ax.maxKpc ||
    yKpc < ay.minKpc ||
    yKpc > ay.maxKpc ||
    zKpc < az.minKpc ||
    zKpc > az.maxKpc
  ) {
    return null;
  }

  let x0 = 0;
  let x1 = 0;
  let tx = 0;
  if (ax.size > 1) {
    const rawX = (xKpc - ax.firstCoordKpc) / ax.cdeltKpc;
    const maxX = ax.size - 1;
    const fx = rawX < 0 ? 0 : rawX > maxX ? maxX : rawX;
    x0 = Math.floor(fx);
    x1 = x0 + 1 < ax.size ? x0 + 1 : maxX;
    tx = fx - x0;
  }

  let y0 = 0;
  let y1 = 0;
  let ty = 0;
  if (ay.size > 1) {
    const rawY = (yKpc - ay.firstCoordKpc) / ay.cdeltKpc;
    const maxY = ay.size - 1;
    const fy = rawY < 0 ? 0 : rawY > maxY ? maxY : rawY;
    y0 = Math.floor(fy);
    y1 = y0 + 1 < ay.size ? y0 + 1 : maxY;
    ty = fy - y0;
  }

  let z0 = 0;
  let z1 = 0;
  let tz = 0;
  if (az.size > 1) {
    const rawZ = (zKpc - az.firstCoordKpc) / az.cdeltKpc;
    const maxZ = az.size - 1;
    const fz = rawZ < 0 ? 0 : rawZ > maxZ ? maxZ : rawZ;
    z0 = Math.floor(fz);
    z1 = z0 + 1 < az.size ? z0 + 1 : maxZ;
    tz = fz - z0;
  }

  const { nx, ny, data } = cube;
  const ox = 1 - tx;
  const oy = 1 - ty;
  const oz = 1 - tz;

  const w000 = ox * oy * oz;
  const w100 = tx * oy * oz;
  const w010 = ox * ty * oz;
  const w110 = tx * ty * oz;
  const w001 = ox * oy * tz;
  const w101 = tx * oy * tz;
  const w011 = ox * ty * tz;
  const w111 = tx * ty * tz;

  const row00 = (z0 * ny + y0) * nx;
  const row10 = (z0 * ny + y1) * nx;
  const row01 = (z1 * ny + y0) * nx;
  const row11 = (z1 * ny + y1) * nx;

  let weightedSum = 0;
  let weightSum = 0;

  if (w000 > 0) {
    const v = data[row00 + x0];
    if (v !== undefined && Number.isFinite(v)) { weightedSum += v * w000; weightSum += w000; }
  }
  if (w100 > 0) {
    const v = data[row00 + x1];
    if (v !== undefined && Number.isFinite(v)) { weightedSum += v * w100; weightSum += w100; }
  }
  if (w010 > 0) {
    const v = data[row10 + x0];
    if (v !== undefined && Number.isFinite(v)) { weightedSum += v * w010; weightSum += w010; }
  }
  if (w110 > 0) {
    const v = data[row10 + x1];
    if (v !== undefined && Number.isFinite(v)) { weightedSum += v * w110; weightSum += w110; }
  }
  if (w001 > 0) {
    const v = data[row01 + x0];
    if (v !== undefined && Number.isFinite(v)) { weightedSum += v * w001; weightSum += w001; }
  }
  if (w101 > 0) {
    const v = data[row01 + x1];
    if (v !== undefined && Number.isFinite(v)) { weightedSum += v * w101; weightSum += w101; }
  }
  if (w011 > 0) {
    const v = data[row11 + x0];
    if (v !== undefined && Number.isFinite(v)) { weightedSum += v * w011; weightSum += w011; }
  }
  if (w111 > 0) {
    const v = data[row11 + x1];
    if (v !== undefined && Number.isFinite(v)) { weightedSum += v * w111; weightSum += w111; }
  }

  return weightSum > 0 ? weightedSum / weightSum : null;
}

function formatFitsCard(keyword: string, value: FitsCardValue): string {
  const key = keyword.toUpperCase().padEnd(8, ' ').slice(0, 8);
  let formattedValue: string;
  if (typeof value === 'boolean') {
    formattedValue = (value ? 'T' : 'F').padStart(20, ' ');
  } else if (typeof value === 'number') {
    formattedValue = String(value).padStart(20, ' ');
  } else {
    const escaped = value.replace(/'/g, "''");
    formattedValue = `'${escaped.padEnd(8, ' ')}'`;
  }
  return `${key}= ${formattedValue}`.padEnd(FITS_CARD_BYTES, ' ').slice(0, FITS_CARD_BYTES);
}

/**
 * Generates a spec-compliant big-endian 3D FITS image cube `Buffer` for offline tests.
 */
export function createSyntheticFitsCube3D(spec: SyntheticFitsCubeSpec): Buffer {
  const bitpix = spec.bitpix ?? -32;
  const cards: string[] = [
    formatFitsCard('SIMPLE', true),
    formatFitsCard('BITPIX', bitpix),
    formatFitsCard('NAXIS', 3),
    formatFitsCard('NAXIS1', spec.nx),
    formatFitsCard('NAXIS2', spec.ny),
    formatFitsCard('NAXIS3', spec.nz),
  ];

  if (spec.bscale !== undefined) cards.push(formatFitsCard('BSCALE', spec.bscale));
  if (spec.bzero !== undefined) cards.push(formatFitsCard('BZERO', spec.bzero));

  if (!spec.omitWcs) {
    const crpix = spec.crpix ?? [1, 1, 1];
    const crval = spec.crval ?? [0, 0, 0];
    const cdelt = spec.cdelt ?? [1, 1, 1];
    const axisIndices: readonly (0 | 1 | 2)[] = [0, 1, 2];
    for (const axis of axisIndices) {
      const n = axis + 1;
      cards.push(formatFitsCard(`CRPIX${n}`, crpix[axis]));
      cards.push(formatFitsCard(`CRVAL${n}`, crval[axis]));
      cards.push(formatFitsCard(`CDELT${n}`, cdelt[axis]));
      if (spec.cunit) {
        cards.push(formatFitsCard(`CUNIT${n}`, spec.cunit[axis]));
      }
    }
  }

  if (spec.extraCards) {
    for (const rawCard of spec.extraCards) {
      cards.push(rawCard.padEnd(FITS_CARD_BYTES, ' ').slice(0, FITS_CARD_BYTES));
    }
  }

  cards.push('END'.padEnd(FITS_CARD_BYTES, ' '));

  const headerBlocks = Math.ceil((cards.length * FITS_CARD_BYTES) / FITS_BLOCK_BYTES);
  const headerBytes = headerBlocks * FITS_BLOCK_BYTES;
  const headerBuf = Buffer.alloc(headerBytes, 0x20);
  cards.forEach((card, index) => {
    headerBuf.write(card, index * FITS_CARD_BYTES, FITS_CARD_BYTES, 'ascii');
  });

  const bytesPerVoxel = bitpix === -32 ? 4 : 8;
  const voxelCount = spec.nx * spec.ny * spec.nz;
  const rawPayloadBytes = voxelCount * bytesPerVoxel;
  const paddedPayloadBytes =
    Math.ceil(rawPayloadBytes / FITS_BLOCK_BYTES) * FITS_BLOCK_BYTES;
  const payloadBuf = Buffer.alloc(paddedPayloadBytes, 0);

  for (let iz = 0; iz < spec.nz; iz++) {
    for (let iy = 0; iy < spec.ny; iy++) {
      for (let ix = 0; ix < spec.nx; ix++) {
        const idx = ix + spec.nx * (iy + spec.ny * iz);
        const val = spec.values
          ? (spec.values[idx] ?? Number.NaN)
          : spec.valueAt
            ? spec.valueAt(ix, iy, iz)
            : 0;
        if (bitpix === -32) {
          payloadBuf.writeFloatBE(val, idx * 4);
        } else {
          payloadBuf.writeDoubleBE(val, idx * 8);
        }
      }
    }
  }

  return Buffer.concat([headerBuf, payloadBuf]);
}
