import { DEG_TO_RAD, RAD_TO_DEG } from '../../src/config/galacticConstants';

export const HEALPIX_MAX_NSIDE = 8192;

const TWO_PI = 2 * Math.PI;
const HALF_PI = Math.PI / 2;

// Base-pixel ring and longitude anchors for faces 0..11
const JRLL: readonly number[] = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4];
const JPLL: readonly number[] = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7];

// Lookup tables for 8-bit bit-interleaving between (ix, iy) and nested sub-pixel index
const X2PIX = new Uint32Array(256);
const Y2PIX = new Uint32Array(256);
const PIX2X = new Uint16Array(256);
const PIX2Y = new Uint16Array(256);

for (let i = 0; i < 256; i++) {
  let vx = 0;
  let vy = 0;
  for (let b = 0; b < 8; b++) {
    const bit = (i >> b) & 1;
    vx |= bit << (2 * b);
    vy |= bit << (2 * b + 1);
  }
  X2PIX[i] = vx;
  Y2PIX[i] = vy;

  let dx = 0;
  let dy = 0;
  for (let b = 0; b < 4; b++) {
    dx |= ((i >> (2 * b)) & 1) << b;
    dy |= ((i >> (2 * b + 1)) & 1) << b;
  }
  PIX2X[i] = dx;
  PIX2Y[i] = dy;
}

function validateNside(nside: number): void {
  if (
    !Number.isInteger(nside) ||
    nside < 1 ||
    nside > HEALPIX_MAX_NSIDE ||
    (nside & (nside - 1)) !== 0
  ) {
    throw new RangeError(`HEALPix nside must be a power of 2 in [1, ${HEALPIX_MAX_NSIDE}], got ${nside}`);
  }
}

function validatePixelIndex(nside: number, ipix: number): number {
  const npix = nsideToNpix(nside);
  if (!Number.isInteger(ipix) || ipix < 0 || ipix >= npix) {
    throw new RangeError(`HEALPix pixel index ${ipix} out of range [0, ${npix - 1}] for nside=${nside}`);
  }
  return npix;
}

function normalizePhi(phiRad: number): number {
  const mod = phiRad % TWO_PI;
  const wrapped = mod < 0 ? mod + TWO_PI : mod;
  return wrapped >= TWO_PI || wrapped === 0 ? 0 : wrapped;
}

function clampTheta(thetaRad: number): number {
  if (thetaRad <= 0) return 0;
  if (thetaRad >= Math.PI) return Math.PI;
  return thetaRad;
}

function findPolarRing(ip0: number): number {
  let iring = Math.floor((1 + Math.sqrt(1 + 2 * ip0)) / 2);
  while (2 * iring * (iring - 1) > ip0) {
    iring--;
  }
  while (2 * iring * (iring + 1) <= ip0) {
    iring++;
  }
  return iring;
}

function xyToNestInFace(ix: number, iy: number): number {
  const loX = ix & 0xff;
  const hiX = (ix >> 8) & 0xff;
  const loY = iy & 0xff;
  const hiY = (iy >> 8) & 0xff;
  return (
    ((X2PIX[loX] ?? 0) | (Y2PIX[loY] ?? 0)) +
    (((X2PIX[hiX] ?? 0) | (Y2PIX[hiY] ?? 0)) << 16)
  );
}

function nestInFaceToXy(ipf: number): { ix: number; iy: number } {
  const b0 = ipf & 0xff;
  const b1 = (ipf >> 8) & 0xff;
  const b2 = (ipf >> 16) & 0xff;
  const b3 = (ipf >> 24) & 0xff;

  const ix =
    (PIX2X[b0] ?? 0) |
    ((PIX2X[b1] ?? 0) << 4) |
    ((PIX2X[b2] ?? 0) << 8) |
    ((PIX2X[b3] ?? 0) << 12);
  const iy =
    (PIX2Y[b0] ?? 0) |
    ((PIX2Y[b1] ?? 0) << 4) |
    ((PIX2Y[b2] ?? 0) << 8) |
    ((PIX2Y[b3] ?? 0) << 12);
  return { ix, iy };
}

export function nsideToNpix(nside: number): number {
  validateNside(nside);
  return 12 * nside * nside;
}

export function angToPixRing(nside: number, thetaRad: number, phiRad: number): number {
  const npix = nsideToNpix(nside);
  if (!Number.isFinite(thetaRad) || !Number.isFinite(phiRad)) {
    throw new RangeError(`HEALPix angles must be finite numbers, got thetaRad=${thetaRad}, phiRad=${phiRad}`);
  }
  const theta = clampTheta(thetaRad);
  const phi = normalizePhi(phiRad);

  const z = Math.cos(theta);
  const za = Math.abs(z);
  const tt = phi / HALF_PI; // in [0, 4)

  if (za <= 2 / 3) {
    const nl4 = 4 * nside;
    const temp1 = nside * (0.5 + tt);
    const temp2 = nside * z * 0.75;
    const jp = Math.floor(temp1 - temp2);
    const jm = Math.floor(temp1 + temp2);

    const ir = nside + 1 + jp - jm;
    const kshift = 1 - (ir & 1);
    let ip = Math.floor((jp + jm - nside + kshift + 1) / 2);
    ip = ((ip % nl4) + nl4) % nl4;

    const ncap = 2 * nside * (nside - 1);
    return ncap + (ir - 1) * nl4 + ip;
  }

  const tp = tt - Math.floor(tt);
  const tmp = nside * Math.sqrt(3 * Math.max(0, 1 - za));
  const jp = Math.floor(tp * tmp);
  const jm = Math.floor((1 - tp) * tmp);
  const ir = jp + jm + 1;

  let ip = Math.floor(tt * ir);
  const ringLen = 4 * ir;
  if (ip >= ringLen) ip -= ringLen;

  if (z > 0) {
    return 2 * ir * (ir - 1) + ip;
  }
  return npix - 2 * ir * (ir + 1) + ip;
}

export function pixToAngRing(nside: number, ipix: number): { thetaRad: number; phiRad: number } {
  const npix = validatePixelIndex(nside, ipix);
  const nl2 = 2 * nside;
  const nl4 = 4 * nside;
  const ncap = nl2 * (nside - 1);
  const fact2 = 4 / npix;
  const fact1 = nl2 * fact2;

  if (ipix < ncap) {
    const iring = findPolarRing(ipix);
    const iphi = ipix + 1 - 2 * iring * (iring - 1);
    const z = 1 - iring * iring * fact2;
    return {
      thetaRad: Math.acos(Math.min(1, Math.max(-1, z))),
      phiRad: (iphi - 0.5) * (HALF_PI / iring),
    };
  }

  if (ipix < npix - ncap) {
    const ip = ipix - ncap;
    const iring = Math.floor(ip / nl4) + nside;
    const iphi = (ip % nl4) + 1;
    const fodd = ((iring - nside) & 1) === 0 ? 0.5 : 1.0;
    const z = (nl2 - iring) * fact1;
    return {
      thetaRad: Math.acos(Math.min(1, Math.max(-1, z))),
      phiRad: (iphi - fodd) * (HALF_PI / nside),
    };
  }

  const ipFromEnd = npix - ipix; // 1..ncap
  const iring = findPolarRing(ipFromEnd - 1);
  const iphi = 2 * iring * (iring + 1) - ipFromEnd + 1;
  const z = -1 + iring * iring * fact2;
  return {
    thetaRad: Math.acos(Math.min(1, Math.max(-1, z))),
    phiRad: (iphi - 0.5) * (HALF_PI / iring),
  };
}

export function ringToNest(nside: number, ipixRing: number): number {
  const npix = validatePixelIndex(nside, ipixRing);
  const nl2 = 2 * nside;
  const nl4 = 4 * nside;
  const ncap = nl2 * (nside - 1);

  let face: number;
  let ix: number;
  let iy: number;

  if (ipixRing < ncap) {
    const jr = findPolarRing(ipixRing);
    const ip = ipixRing - 2 * jr * (jr - 1);
    face = Math.floor(ip / jr);
    const ipInFace = ip % jr;
    const jrt = nl2 - 1 - jr;
    const jpt = 2 * (ipInFace + 1) - 1 - jr;
    ix = (jrt + jpt) >> 1;
    iy = (jrt - jpt) >> 1;
  } else if (ipixRing < npix - ncap) {
    const ip = ipixRing - ncap;
    const jr = Math.floor(ip / nl4) + nside;
    const jp = (ip % nl4) + 1;
    const kshift = (jr - nside) & 1;
    let xScaled = 2 * jp - 1 - kshift;

    const a = Math.floor((xScaled + jr - nside) / nl2);
    const b = Math.floor((xScaled - jr + 3 * nside) / nl2);

    if (a === b) {
      face = 4 + (a & 3);
      if (a >= 4) {
        xScaled -= 8 * nside;
      }
    } else if (b === a + 1) {
      face = a & 3;
    } else {
      face = 8 + (b & 3);
    }

    const jrt = (JRLL[face] ?? 0) * nside - jr - 1;
    const jpt = xScaled - (JPLL[face] ?? 0) * nside;
    ix = (jrt + jpt) >> 1;
    iy = (jrt - jpt) >> 1;
  } else {
    const ipFromEnd = npix - ipixRing;
    const nr = findPolarRing(ipFromEnd - 1);
    const jp = 2 * nr * (nr + 1) - ipFromEnd + 1;
    const ip = jp - 1;
    face = 8 + Math.floor(ip / nr);
    const ipInFace = ip % nr;
    const jrt = nr - 1;
    const jpt = 2 * (ipInFace + 1) - 1 - nr;
    ix = (jrt + jpt) >> 1;
    iy = (jrt - jpt) >> 1;
  }

  return face * nside * nside + xyToNestInFace(ix, iy);
}

export function nestToRing(nside: number, ipixNest: number): number {
  const npix = validatePixelIndex(nside, ipixNest);
  const faceSize = nside * nside;
  const face = Math.floor(ipixNest / faceSize);
  const ipf = ipixNest - face * faceSize;
  const { ix, iy } = nestInFaceToXy(ipf);

  const jrt = ix + iy;
  const jpt = ix - iy;
  const jr = (JRLL[face] ?? 0) * nside - jrt - 1;

  let nr: number;
  let kshift: number;
  let nBefore: number;
  if (jr < nside) {
    nr = jr;
    kshift = 0;
    nBefore = 2 * jr * (jr - 1);
  } else if (jr > 3 * nside) {
    nr = 4 * nside - jr;
    kshift = 0;
    nBefore = npix - 2 * nr * (nr + 1);
  } else {
    nr = nside;
    kshift = (jr - nside) & 1;
    nBefore = 2 * nside * (nside - 1) + (jr - nside) * 4 * nside;
  }

  let jp = ((JPLL[face] ?? 0) * nr + jpt + 1 + kshift) >> 1;
  const ringLen = 4 * nr;
  if (jp > ringLen) jp -= ringLen;
  if (jp < 1) jp += ringLen;

  return nBefore + jp - 1;
}

export function angToPixNest(nside: number, thetaRad: number, phiRad: number): number {
  if (!Number.isFinite(thetaRad) || !Number.isFinite(phiRad)) {
    throw new RangeError(`HEALPix angles must be finite numbers, got thetaRad=${thetaRad}, phiRad=${phiRad}`);
  }
  return ringToNest(nside, angToPixRing(nside, thetaRad, phiRad));
}

export function pixToAngNest(nside: number, ipix: number): { thetaRad: number; phiRad: number } {
  return pixToAngRing(nside, nestToRing(nside, ipix));
}

export function galacticLbToHealpixRing(nside: number, lDeg: number, bDeg: number): number {
  if (!Number.isFinite(lDeg) || !Number.isFinite(bDeg)) {
    throw new RangeError(`Galactic coordinates must be finite numbers, got l=${lDeg}, b=${bDeg}`);
  }
  const thetaRad = (90 - bDeg) * DEG_TO_RAD;
  const phiRad = lDeg * DEG_TO_RAD;
  return angToPixRing(nside, thetaRad, phiRad);
}

export function galacticLbToHealpixNest(nside: number, lDeg: number, bDeg: number): number {
  if (!Number.isFinite(lDeg) || !Number.isFinite(bDeg)) {
    throw new RangeError(`Galactic coordinates must be finite numbers, got l=${lDeg}, b=${bDeg}`);
  }
  const thetaRad = (90 - bDeg) * DEG_TO_RAD;
  const phiRad = lDeg * DEG_TO_RAD;
  return angToPixNest(nside, thetaRad, phiRad);
}

export function healpixRingToGalacticLb(nside: number, ipix: number): { lDeg: number; bDeg: number } {
  const { thetaRad, phiRad } = pixToAngRing(nside, ipix);
  return {
    lDeg: normalizePhi(phiRad) * RAD_TO_DEG,
    bDeg: 90 - thetaRad * RAD_TO_DEG,
  };
}

export function healpixNestToGalacticLb(nside: number, ipix: number): { lDeg: number; bDeg: number } {
  const { thetaRad, phiRad } = pixToAngNest(nside, ipix);
  return {
    lDeg: normalizePhi(phiRad) * RAD_TO_DEG,
    bDeg: 90 - thetaRad * RAD_TO_DEG,
  };
}

export function galacticCartesianToHealpixNest(nside: number, x: number, y: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    throw new RangeError(`Galactic Cartesian coordinates must be finite numbers, got (${x}, ${y}, ${z})`);
  }
  const r = Math.hypot(x, y, z);
  if (r === 0) {
    validateNside(nside);
    return 0;
  }
  const cosTheta = Math.min(1, Math.max(-1, z / r));
  const thetaRad = Math.acos(cosTheta);
  const phiRad = Math.atan2(y, x);
  return angToPixNest(nside, thetaRad, phiRad);
}

export function healpixNestToGalacticUnitVector(nside: number, ipix: number): [number, number, number] {
  const { thetaRad, phiRad } = pixToAngNest(nside, ipix);
  const sinTheta = Math.sin(thetaRad);
  return [
    sinTheta * Math.cos(phiRad),
    sinTheta * Math.sin(phiRad),
    Math.cos(thetaRad),
  ];
}
