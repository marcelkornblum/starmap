import type { DataConfidence, CircumstellarDiskKind } from '../../types/astro';
import type { PlanetCompositionClass } from '../../content/guide';
import type { EntityHazardItem } from './detailsEntityTypes';

export interface FocusedStarTelemetry {
  readonly componentDesignation: string;
  readonly spectralType: string;
  readonly mag: number;
  readonly absmag: number;
  readonly massMsun?: number;
  readonly radiusRsun?: number;
  readonly luminosityLsun?: number;
  readonly effectiveTempK?: number;
}

export interface FocusedPlanetTelemetry {
  readonly composition: PlanetCompositionClass;
  readonly isHabitableCandidate: boolean;
  readonly semiMajorAxisAu?: number;
  readonly isProjectedOrbit?: boolean;
  readonly periodDays?: number;
  readonly eccentricity?: number;
  readonly inclinationDeg?: number;
  readonly axialTiltDeg?: number;
  readonly massMearth?: number;
  readonly radiusRearth?: number;
  readonly equilibriumTempK?: number;
  readonly esi?: number;
  readonly surfaceGravityG?: number;
  readonly isTidallyLocked: boolean;
  readonly discoveryYear?: number;
  readonly discoveryMethod?: string;
  readonly hazardCount: number;
  readonly hazards: readonly EntityHazardItem[];
}

export type MinorBodyClassification =
  | 'dwarf-planet'
  | 'moon'
  | 'asteroid'
  | 'comet'
  | 'construct';

export interface FocusedMinorBodyTelemetry {
  readonly classification: MinorBodyClassification;
  readonly categoryLabel: string;
  readonly parentBodyName?: string;
}

export type StructureSymbolType =
  | 'stellar-cluster'
  | 'nebula'
  | 'ism'
  | 'supernova-remnant'
  | 'neutron-star'
  | 'pulsar'
  | 'black-hole'
  | 'barycentre';

export interface StructuredDistanceQuantity {
  readonly value: number;
  readonly unit: 'kpc' | 'pc';
}

export interface StructuredDimensionsQuantity {
  readonly value: string;
  readonly semiAxes: readonly [number, number, number];
  readonly unit: 'kpc' | 'pc';
}

export interface FocusedStructureTelemetry {
  readonly structureType: string;
  readonly structureTypeLabel?: string;
  readonly symbolType: StructureSymbolType;
  readonly confidence?: DataConfidence;
  readonly sourceCitation?: string;
  readonly designations?: readonly string[];
  readonly distance?: StructuredDistanceQuantity;
  readonly distanceUncertainty?: StructuredDistanceQuantity;
  readonly radius?: StructuredDistanceQuantity;
  readonly radiusPc?: number;
  readonly dimensions?: StructuredDimensionsQuantity;
  readonly dimensionsPc?: readonly [number, number, number];
  readonly vlsr?: { readonly value: number; readonly unit: 'km/s' };
  readonly mass?: { readonly value: number; readonly unit: 'M☉' };
  readonly age?: { readonly value: number; readonly unit: 'Myr' | 'Gyr' };
  readonly memberCount?: number;
}

export interface FocusedDiskTelemetry {
  readonly classification: CircumstellarDiskKind;
  readonly classificationLabel: string;
  readonly innerRadiusAu: number;
  readonly outerRadiusAu: number;
  readonly semiMajorAxisAu: number;
  readonly tempK?: number;
  readonly composition: string;
  readonly confidence?: DataConfidence;
}
