import type { CelestialClassification } from '../../../types/spatial';

function pushSegment(coords: number[], x1: number, y1: number, x2: number, y2: number): void {
  coords.push(x1, y1, 0, x2, y2, 0);
}

function appendCircleSegments(coords: number[], r: number, segs: number): void {
  for (let i = 0; i < segs; i++) {
    const th1 = (i / segs) * Math.PI * 2;
    const th2 = ((i + 1) / segs) * Math.PI * 2;
    pushSegment(coords, Math.cos(th1) * r, Math.sin(th1) * r, Math.cos(th2) * r, Math.sin(th2) * r);
  }
}

/**
 * Appends flat (x, y, z) line-segment coordinates for the 2D taxonomy bracket or footprint shape in the local XY plane.
 */
export function appendReticleBracketPoints(
  coords: number[],
  classification: CelestialClassification,
  s: number,
): void {
  switch (classification) {
    case 'star':
    case 'stellar-system': {
      pushSegment(coords, 0, s, s, 0);
      pushSegment(coords, s, 0, 0, -s);
      pushSegment(coords, 0, -s, -s, 0);
      pushSegment(coords, -s, 0, 0, s);
      break;
    }
    case 'brown-dwarf': {
      pushSegment(coords, -0.6 * s, 0.4 * s, 0, s);
      pushSegment(coords, 0, s, 0.6 * s, 0.4 * s);
      pushSegment(coords, -0.6 * s, -0.4 * s, 0, -s);
      pushSegment(coords, 0, -s, 0.6 * s, -0.4 * s);
      break;
    }
    case 'white-dwarf': {
      const leg = 0.35 * s;
      pushSegment(coords, -leg, s - leg, 0, s);
      pushSegment(coords, 0, s, leg, s - leg);
      pushSegment(coords, s - leg, leg, s, 0);
      pushSegment(coords, s, 0, s - leg, -leg);
      pushSegment(coords, leg, -s + leg, 0, -s);
      pushSegment(coords, 0, -s, -leg, -s + leg);
      pushSegment(coords, -s + leg, -leg, -s, 0);
      pushSegment(coords, -s, 0, -s + leg, leg);
      break;
    }
    case 'neutron-star':
    case 'hazard': {
      const leg = 0.35 * s;
      pushSegment(coords, -leg, s - leg, 0, s);
      pushSegment(coords, 0, s, leg, s - leg);
      pushSegment(coords, s - leg, leg, s, 0);
      pushSegment(coords, s, 0, s - leg, -leg);
      pushSegment(coords, leg, -s + leg, 0, -s);
      pushSegment(coords, 0, -s, -leg, -s + leg);
      pushSegment(coords, -s + leg, -leg, -s, 0);
      pushSegment(coords, -s, 0, -s + leg, leg);
      pushSegment(coords, 0, s, 0, 1.6 * s);
      pushSegment(coords, 0, -s, 0, -1.6 * s);
      pushSegment(coords, -s, 0, -1.4 * s, 0);
      pushSegment(coords, s, 0, 1.4 * s, 0);
      break;
    }
    case 'black-hole': {
      const inner = 0.25 * s;
      const outer = 1.0 * s;
      const barbL = 0.18 * s;
      const barbW = 0.12 * s;
      pushSegment(coords, -outer, 0, -inner, 0);
      pushSegment(coords, -inner - barbL, barbW, -inner, 0);
      pushSegment(coords, -inner - barbL, -barbW, -inner, 0);
      pushSegment(coords, outer, 0, inner, 0);
      pushSegment(coords, inner + barbL, barbW, inner, 0);
      pushSegment(coords, inner + barbL, -barbW, inner, 0);
      pushSegment(coords, 0, outer, 0, inner);
      pushSegment(coords, barbW, inner + barbL, 0, inner);
      pushSegment(coords, -barbW, inner + barbL, 0, inner);
      pushSegment(coords, 0, -outer, 0, -inner);
      pushSegment(coords, barbW, -inner - barbL, 0, -inner);
      pushSegment(coords, -barbW, -inner - barbL, 0, -inner);
      break;
    }
    case 'barycentre': {
      const arm = 0.6 * s;
      const gap = 0.15 * s;
      pushSegment(coords, -arm, 0, -gap, 0);
      pushSegment(coords, gap, 0, arm, 0);
      pushSegment(coords, 0, -arm, 0, -gap);
      pushSegment(coords, 0, gap, 0, arm);
      break;
    }
    case 'stellar-cluster': {
      pushSegment(coords, -0.6 * s, 0.25 * s, 0, 0.65 * s);
      pushSegment(coords, 0, 0.65 * s, 0.6 * s, 0.25 * s);
      pushSegment(coords, -0.6 * s, 0.55 * s, 0, 0.95 * s);
      pushSegment(coords, 0, 0.95 * s, 0.6 * s, 0.55 * s);
      break;
    }
    case 'construct': {
      const b = 0.75 * s;
      const leg = 0.35 * s;
      pushSegment(coords, -b, b - leg, -b, b);
      pushSegment(coords, -b, b, -b + leg, b);
      pushSegment(coords, b - leg, b, b, b);
      pushSegment(coords, b, b, b, b - leg);
      pushSegment(coords, b, -b + leg, b, -b);
      pushSegment(coords, b, -b, b - leg, -b);
      pushSegment(coords, -b + leg, -b, -b, -b);
      pushSegment(coords, -b, -b, -b, -b + leg);
      break;
    }
    case 'terrestrial': {
      appendCircleSegments(coords, 0.4 * s, 32);
      break;
    }
    case 'super-earth': {
      appendCircleSegments(coords, 0.35 * s, 32);
      appendCircleSegments(coords, 0.55 * s, 32);
      break;
    }
    case 'gas-giant': {
      const r = 0.8 * s;
      appendCircleSegments(coords, r, 32);
      const gap = 0.22 * s;
      const cos45 = Math.SQRT1_2;
      const sin45 = Math.SQRT1_2;
      pushSegment(coords, -r * cos45, -r * sin45, -gap * cos45, -gap * sin45);
      pushSegment(coords, gap * cos45, gap * sin45, r * cos45, r * sin45);
      break;
    }
    case 'ice-giant': {
      appendCircleSegments(coords, 0.55 * s, 32);
      const rInner = 0.6 * s;
      const rOuter = 0.95 * s;
      const cos45 = Math.SQRT1_2;
      const sin45 = Math.SQRT1_2;
      pushSegment(coords, -rOuter * cos45, -rOuter * sin45, -rInner * cos45, -rInner * sin45);
      pushSegment(coords, rInner * cos45, rInner * sin45, rOuter * cos45, rOuter * sin45);
      break;
    }
    case 'nebula': {
      const lobeCenters: readonly [number, number, number][] = [
        [0, 0.48 * s, Math.PI / 2],
        [0.48 * s, 0, 0],
        [0, -0.48 * s, -Math.PI / 2],
        [-0.48 * s, 0, Math.PI],
      ];
      const lobeR = 0.42 * s;
      const arcSegs = 6;
      const halfSpan = Math.PI * 0.45;
      for (const [cx, cy, baseAngle] of lobeCenters) {
        for (let i = 0; i < arcSegs; i++) {
          const a1 = baseAngle - halfSpan + (i / arcSegs) * halfSpan * 2;
          const a2 = baseAngle - halfSpan + ((i + 1) / arcSegs) * halfSpan * 2;
          pushSegment(
            coords,
            cx + Math.cos(a1) * lobeR,
            cy + Math.sin(a1) * lobeR,
            cx + Math.cos(a2) * lobeR,
            cy + Math.sin(a2) * lobeR,
          );
        }
      }
      break;
    }
    case 'ism': {
      const r = 0.78 * s;
      const arcCount = 8;
      const arcSpan = (Math.PI * 2) / arcCount;
      const duty = 0.52;
      for (let i = 0; i < arcCount; i++) {
        const a1 = i * arcSpan + arcSpan * 0.12;
        const a2 = a1 + arcSpan * duty;
        pushSegment(coords, Math.cos(a1) * r, Math.sin(a1) * r, Math.cos(a2) * r, Math.sin(a2) * r);
      }
      const tickIn = 0.34 * s;
      const tickOut = 0.52 * s;
      const cos45 = Math.SQRT1_2;
      pushSegment(coords, tickIn * cos45, tickIn * cos45, tickOut * cos45, tickOut * cos45);
      pushSegment(coords, -tickIn * cos45, tickIn * cos45, -tickOut * cos45, tickOut * cos45);
      pushSegment(coords, -tickIn * cos45, -tickIn * cos45, -tickOut * cos45, -tickOut * cos45);
      pushSegment(coords, tickIn * cos45, -tickIn * cos45, tickOut * cos45, -tickOut * cos45);
      break;
    }
    case 'supernova-remnant': {
      const shellR = 0.75 * s;
      const spikeOuter = 1.15 * s;
      const segs = 8;
      const step = (Math.PI * 2) / segs;
      for (let i = 0; i < segs; i++) {
        const a1 = i * step + step * 0.14;
        const a2 = (i + 1) * step - step * 0.14;
        pushSegment(
          coords,
          Math.cos(a1) * shellR,
          Math.sin(a1) * shellR,
          Math.cos(a2) * shellR,
          Math.sin(a2) * shellR,
        );
        const rayAngle = i * step;
        pushSegment(
          coords,
          Math.cos(rayAngle) * shellR,
          Math.sin(rayAngle) * shellR,
          Math.cos(rayAngle) * spikeOuter,
          Math.sin(rayAngle) * spikeOuter,
        );
      }
      break;
    }
  }
}
