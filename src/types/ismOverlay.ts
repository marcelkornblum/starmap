import type { ObservationalConfidence } from './astro';

export type IsmHullKind = 'cloud' | 'bubble';

export interface IsmStructureRecord {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly kind: IsmHullKind;
  readonly type: 'InterstellarMedium';
  readonly positionPc: readonly [number, number, number];
  readonly radiusPc: number;
  readonly semiAxesPc: readonly [number, number, number];
  readonly yawDeg: number;
  readonly confidence: ObservationalConfidence;
}

export interface IsmStructuresOverlay {
  readonly v: 1;
  readonly structures: readonly IsmStructureRecord[];
}

const VALID_CONFIDENCES: ReadonlySet<string> = new Set<ObservationalConfidence>([
  'confirmed',
  'candidate',
  'projected',
]);

function isFiniteTuple3(value: unknown): value is readonly [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    typeof value[0] === 'number' &&
    Number.isFinite(value[0]) &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[1]) &&
    typeof value[2] === 'number' &&
    Number.isFinite(value[2])
  );
}

export function isIsmStructureRecord(value: unknown): value is IsmStructureRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const id = Reflect.get(value, 'id');
  const slug = Reflect.get(value, 'slug');
  const name = Reflect.get(value, 'name');
  const kind = Reflect.get(value, 'kind');
  const type = Reflect.get(value, 'type');
  const positionPc = Reflect.get(value, 'positionPc');
  const radiusPc = Reflect.get(value, 'radiusPc');
  const semiAxesPc = Reflect.get(value, 'semiAxesPc');
  const yawDeg = Reflect.get(value, 'yawDeg');
  const confidence = Reflect.get(value, 'confidence');

  return (
    typeof id === 'string' &&
    id.length > 0 &&
    typeof slug === 'string' &&
    slug.length > 0 &&
    typeof name === 'string' &&
    name.length > 0 &&
    (kind === 'cloud' || kind === 'bubble') &&
    type === 'InterstellarMedium' &&
    isFiniteTuple3(positionPc) &&
    typeof radiusPc === 'number' &&
    Number.isFinite(radiusPc) &&
    radiusPc > 0 &&
    isFiniteTuple3(semiAxesPc) &&
    semiAxesPc[0] > 0 &&
    semiAxesPc[1] > 0 &&
    semiAxesPc[2] > 0 &&
    typeof yawDeg === 'number' &&
    Number.isFinite(yawDeg) &&
    typeof confidence === 'string' &&
    VALID_CONFIDENCES.has(confidence)
  );
}

export function isIsmStructuresOverlay(value: unknown): value is IsmStructuresOverlay {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = Reflect.get(value, 'v');
  const structures = Reflect.get(value, 'structures');
  return (
    v === 1 &&
    Array.isArray(structures) &&
    structures.every((entry) => isIsmStructureRecord(entry))
  );
}
