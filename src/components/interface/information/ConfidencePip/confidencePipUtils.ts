export type ConfidenceLevel =
  | 'confirmed'
  | 'candidate'
  | 'projected'
  | 'unverified'
  | 'high'
  | 'medium'
  | 'moderate'
  | 'low';

export function normalizeConfidence(confidence: ConfidenceLevel): {
  canonical: 'confirmed' | 'candidate' | 'projected' | 'unverified';
  defaultLabel: string;
} {
  switch (confidence) {
    case 'confirmed':
    case 'high':
      return { canonical: 'confirmed', defaultLabel: 'Confirmed' };
    case 'candidate':
    case 'medium':
    case 'moderate':
      return { canonical: 'candidate', defaultLabel: 'Candidate' };
    case 'projected':
    case 'low':
      return { canonical: 'projected', defaultLabel: 'Projected' };
    case 'unverified':
    default:
      return { canonical: 'unverified', defaultLabel: 'Unverified' };
  }
}
