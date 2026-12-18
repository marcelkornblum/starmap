import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { GalacticStructureRecord } from '../../src/types/astroStructures';
import { equatorialToGalacticCartesian } from '../../src/utils/astroCoordinates';
import {
  resolveDefaultStructureDescription,
  resolveStructureReticleType,
} from '../../src/utils/astroPrecalculation';
import { parseCsvRowsSync } from './csvParser';
import { FULL_GALACTIC_STRUCTURES } from './seedCatalogs';

export interface GalacticStructureSourcePaths {
  cantatGaudinPath?: string;
  harrisGlobularsPath?: string;
  atnfPulsarsPath?: string;
  openNgcPath?: string;
}

function resolveOptionalRawFile(overridePath: string | undefined, defaultRelPath: string): string | null {
  const target = overridePath ?? defaultRelPath;
  if (!target) return null;
  const resolved = path.resolve(target);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
  return resolved;
}

function readTextPossiblyGzipped(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    return zlib.gunzipSync(buf).toString('utf-8');
  }
  return buf.toString('utf-8');
}

function parseVizierAsuTsv(content: string): Array<Record<string, string>> | null {
  const lines = content.split(/\r?\n/);
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    headerIdx = i;
    break;
  }

  if (headerIdx === -1) {
    return null;
  }

  const headerLine = lines[headerIdx] ?? '';
  if (!headerLine.includes('\t')) {
    return null;
  }

  const headers = headerLine.split('\t').map((col) => col.trim());
  let separatorIdx = -1;
  for (let i = headerIdx + 1; i <= Math.min(headerIdx + 3, lines.length - 1); i++) {
    const candidate = lines[i] ?? '';
    if (!candidate.includes('\t')) {
      continue;
    }
    const cells = candidate.split('\t').map((c) => c.trim());
    if (cells.length === headers.length && cells.every((c) => /^-+$/.test(c))) {
      separatorIdx = i;
      break;
    }
  }

  if (separatorIdx === -1) {
    return null;
  }

  const rows: Array<Record<string, string>> = [];
  for (let i = separatorIdx + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const cells = line.split('\t');
    const row: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (key) {
        row[key] = (cells[c] ?? '').trim();
      }
    }
    rows.push(row);
  }

  return rows;
}

function parseSexagesimalHours(value: string): number {
  const parts = value.trim().split(/[\s:]+/).map(Number);
  const h = parts[0] ?? NaN;
  const m = parts[1] ?? 0;
  const s = parts[2] ?? 0;
  if (isNaN(h) || isNaN(m) || isNaN(s)) {
    return NaN;
  }
  return h + m / 60 + s / 3600;
}

function parseSexagesimalDeg(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) {
    return NaN;
  }
  const sign = trimmed.startsWith('-') ? -1 : 1;
  const parts = trimmed.replace(/^[+-]/, '').split(/[\s:]+/).map(Number);
  const d = parts[0] ?? NaN;
  const m = parts[1] ?? 0;
  const s = parts[2] ?? 0;
  if (isNaN(d) || isNaN(m) || isNaN(s)) {
    return NaN;
  }
  return sign * (d + m / 60 + s / 3600);
}

export function loadAllGalacticStructures(paths?: GalacticStructureSourcePaths): GalacticStructureRecord[] {
  const structures: GalacticStructureRecord[] = FULL_GALACTIC_STRUCTURES.map(
    (seed): GalacticStructureRecord => ({
      ...seed,
      confidence: 'confirmed',
      description: seed.description || resolveDefaultStructureDescription(seed.type),
      reticleType: resolveStructureReticleType(seed.type),
    }),
  );

  const seenKeys = new Set<string>();
  const addSeen = (key: string) => {
    const k = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (k) seenKeys.add(k);
  };

  for (const s of structures) {
    addSeen(s.id);
    for (const d of s.designations) addSeen(d);
  }

  const appendOpenCluster = (
    name: string,
    raDeg: number,
    decDeg: number,
    nbStars: number,
    plx: number,
    logAge: number,
    dmode: number,
  ) => {
    const dist = !isNaN(dmode) && dmode > 0
      ? Math.round(dmode * 100) / 100
      : !isNaN(plx) && plx > 0
        ? Math.round((1000 / plx) * 100) / 100
        : NaN;

    if (isNaN(dist) || dist <= 0 || !name || isNaN(raDeg) || isNaN(decDeg)) return;

    const structId = `cluster-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    if (seenKeys.has(name.toLowerCase().replace(/[^a-z0-9]/g, '')) || seenKeys.has(structId.replace(/[^a-z0-9]/g, ''))) {
      return;
    }

    const [x, y, z] = equatorialToGalacticCartesian(raDeg / 15, decDeg, dist);
    addSeen(structId);
    addSeen(name);
    structures.push({
      id: structId,
      name: name.replace(/_/g, ' '),
      type: 'OpenCluster',
      x,
      y,
      z,
      dist,
      ageMyr: !isNaN(logAge) ? Math.round(Math.pow(10, logAge) / 1e6) : undefined,
      memberCount: !isNaN(nbStars) ? nbStars : undefined,
      designations: [name],
      description: resolveDefaultStructureDescription('OpenCluster'),
      confidence: 'confirmed',
      reticleType: resolveStructureReticleType('OpenCluster'),
    });
  };

  const appendGlobularCluster = (
    id: string,
    name: string,
    raHours: number,
    decDeg: number,
    distPc: number,
  ) => {
    if (!id || isNaN(raHours) || isNaN(decDeg) || isNaN(distPc) || distPc <= 0) return;
    const structId = `globular-${id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    if (seenKeys.has(id.toLowerCase().replace(/[^a-z0-9]/g, '')) || seenKeys.has(name.toLowerCase().replace(/[^a-z0-9]/g, ''))) {
      return;
    }

    const [x, y, z] = equatorialToGalacticCartesian(raHours, decDeg, distPc);
    addSeen(structId);
    addSeen(id);
    if (name) addSeen(name);

    structures.push({
      id: structId,
      name: name ? `${id} (${name})` : id,
      type: 'GlobularCluster',
      x,
      y,
      z,
      dist: distPc,
      designations: [id, ...(name && name !== id ? [name] : [])],
      description: resolveDefaultStructureDescription('GlobularCluster'),
      confidence: 'confirmed',
      reticleType: resolveStructureReticleType('GlobularCluster'),
    });
  };

  const appendPulsar = (jname: string, raDeg: number, decDeg: number, distKpc: number) => {
    if (isNaN(raDeg) || isNaN(decDeg) || isNaN(distKpc) || distKpc <= 0 || !jname) return;

    const distPc = Math.round(distKpc * 1000 * 100) / 100;
    const structId = `pulsar-${jname.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    if (seenKeys.has(jname.toLowerCase().replace(/[^a-z0-9]/g, '')) || seenKeys.has(structId.replace(/[^a-z0-9]/g, ''))) {
      return;
    }

    const [x, y, z] = equatorialToGalacticCartesian(raDeg / 15, decDeg, distPc);
    addSeen(structId);
    addSeen(jname);

    structures.push({
      id: structId,
      name: `PSR ${jname}`,
      type: 'Pulsar',
      x,
      y,
      z,
      dist: distPc,
      designations: [jname, `PSR ${jname}`],
      description: resolveDefaultStructureDescription('Pulsar'),
      confidence: 'confirmed',
      reticleType: resolveStructureReticleType('Pulsar'),
    });
  };

  // 1. Cantat-Gaudin Open Clusters (AUD-044)
  const cgPath = resolveOptionalRawFile(paths?.cantatGaudinPath, 'data/raw/cantat_gaudin_clusters.dat');
  if (cgPath) {
    const cgContent = readTextPossiblyGzipped(cgPath);
    const cgTsvRows = parseVizierAsuTsv(cgContent);
    if (cgTsvRows) {
      for (const row of cgTsvRows) {
        appendOpenCluster(
          row['Cluster'] ?? row['Name'] ?? '',
          parseFloat(row['RA_ICRS'] ?? row['RAdeg'] ?? row['RAJ2000'] ?? row['_RA.icrs'] ?? ''),
          parseFloat(row['DE_ICRS'] ?? row['DEdeg'] ?? row['DEJ2000'] ?? row['_DE.icrs'] ?? ''),
          parseInt(row['N'] ?? row['NbStars07'] ?? row['NbStars'] ?? row['Nstars'] ?? '', 10),
          parseFloat(row['plx'] ?? ''),
          parseFloat(row['AgeNN'] ?? row['logAge'] ?? ''),
          parseFloat(row['DistPc'] ?? row['dmode'] ?? ''),
        );
      }
    } else {
      for (const line of cgContent.split('\n')) {
        if (!line.trim()) continue;
        const tokens = line.trim().split(/\s+/);
        appendOpenCluster(
          tokens[0] ?? '',
          parseFloat(tokens[1] ?? ''),
          parseFloat(tokens[2] ?? ''),
          parseInt(tokens[6] ?? '', 10),
          parseFloat(tokens[11] ?? ''),
          parseFloat(tokens[14] ?? ''),
          parseFloat(tokens[17] ?? ''),
        );
      }
    }
  }

  // 2. Harris Globular Clusters
  const harrisPath = resolveOptionalRawFile(paths?.harrisGlobularsPath, 'data/raw/harris_globulars.dat.gz');
  if (harrisPath) {
    const content = readTextPossiblyGzipped(harrisPath);
    const harrisTsvRows = parseVizierAsuTsv(content);
    if (harrisTsvRows) {
      for (const row of harrisTsvRows) {
        const id = row['ID'] ?? '';
        const name = row['Name'] || id;
        const distPc = parseFloat(row['Rsun'] ?? row['R_Sun'] ?? row['Dist'] ?? '') * 1000;
        const raRaw = row['RAJ2000'] ?? '';
        const decRaw = row['DEJ2000'] ?? '';
        const raHours = /[\s:]/.test(raRaw.trim())
          ? parseSexagesimalHours(raRaw)
          : parseFloat(row['_RA.icrs'] ?? row['RAdeg'] ?? '') / 15;
        const decDeg = /[\s:]/.test(decRaw.trim())
          ? parseSexagesimalDeg(decRaw)
          : parseFloat(row['_DE.icrs'] ?? row['DEdeg'] ?? '');
        appendGlobularCluster(id, name, raHours, decDeg, distPc);
      }
    } else {
      for (const line of content.split('\n')) {
        if (line.length < 50) continue;
        const id = line.substring(1, 10).trim();
        const name = line.substring(11, 22).trim() || id;
        const raH = parseFloat(line.substring(23, 25));
        const raM = parseFloat(line.substring(26, 28));
        const raS = parseFloat(line.substring(29, 33));
        const decSign = line.substring(34, 35) === '-' ? -1 : 1;
        const decD = parseFloat(line.substring(35, 37));
        const decM = parseFloat(line.substring(38, 40));
        const decS = parseFloat(line.substring(41, 43));
        const distPc = parseFloat(line.substring(55, 61)) * 1000;
        appendGlobularCluster(
          id,
          name,
          raH + raM / 60 + raS / 3600,
          decSign * (decD + decM / 60 + decS / 3600),
          distPc,
        );
      }
    }
  }

  // 3. Green's Supernova Remnants (DEC-R026: skipped - no real distance column in raw file)

  // 4. ATNF Pulsars (AUD-044)
  const atnfPath = resolveOptionalRawFile(paths?.atnfPulsarsPath, 'data/raw/atnf_pulsars.dat');
  if (atnfPath) {
    const atnfContent = readTextPossiblyGzipped(atnfPath);
    const atnfTsvRows = parseVizierAsuTsv(atnfContent);
    if (atnfTsvRows) {
      for (const row of atnfTsvRows) {
        const raDegDirect = parseFloat(row['RAdeg'] ?? row['_RA.icrs'] ?? row['RA_ICRS'] ?? '');
        const decDegDirect = parseFloat(row['DEdeg'] ?? row['_DE.icrs'] ?? row['DE_ICRS'] ?? '');
        appendPulsar(
          row['PSR'] ?? row['JName'] ?? row['Name'] ?? '',
          !isNaN(raDegDirect) ? raDegDirect : parseSexagesimalHours(row['RAJ2000'] ?? '') * 15,
          !isNaN(decDegDirect) ? decDegDirect : parseSexagesimalDeg(row['DEJ2000'] ?? ''),
          parseFloat(row['Dist'] ?? row['D'] ?? row['d'] ?? ''),
        );
      }
    } else {
      for (const line of atnfContent.split('\n')) {
        if (line.length < 137) continue;
        appendPulsar(
          line.substring(0, 12).trim(),
          parseFloat(line.substring(22, 36).trim()),
          parseFloat(line.substring(64, 78).trim()),
          parseFloat(line.substring(129, 137).trim()),
        );
      }
    }
  }

  // 5. Barnard Dark Nebulae (DEC-R026: skipped - no real distance column in raw file)

  // 6. OpenNGC Deep Sky Landmarks (DEC-R026)
  const ngcPath = resolveOptionalRawFile(paths?.openNgcPath, 'data/raw/open_ngc.csv');
  if (ngcPath) {
    const rows = parseCsvRowsSync(fs.readFileSync(ngcPath, 'utf-8'), ';');
    for (let i = 1; i < rows.length; i++) {
      const parts = rows[i];
      if (!parts) continue;
      const name = parts[0]?.trim();
      const type = parts[1]?.trim();
      const raStr = parts[2]?.trim();
      const decStr = parts[3]?.trim();
      const commonNames = parts[28]?.trim() || '';
      const messier = parts[23]?.trim();

      if (!name || !raStr || !decStr || (!messier && !commonNames && type !== 'OCl' && type !== 'GCl' && type !== 'PN')) {
        continue;
      }

      const pax = parseFloat(parts[15] ?? '');
      const distPc = !isNaN(pax) && pax > 0 ? Math.round((1000 / pax) * 100) / 100 : NaN;
      if (isNaN(distPc) || distPc <= 0) continue;

      const [raH, raM = 0, raS = 0] = raStr.split(':').map(Number);
      const decParts = decStr.split(':').map(Number);
      const decSign = decStr.startsWith('-') ? -1 : 1;
      const decD = Math.abs(decParts[0] ?? NaN);
      const decM = decParts[1] ?? 0;
      const decS = decParts[2] ?? 0;
      if (raH === undefined || isNaN(raH) || isNaN(decD)) continue;

      const structType: GalacticStructureRecord['type'] =
        type === 'OCl' ? 'OpenCluster' : type === 'GCl' ? 'GlobularCluster' : type === 'PN' ? 'PlanetaryNebula' : type === 'Neb' ? 'EmissionNebula' : 'DeepSkyLandmark';

      const messierNum = messier ? parseInt(messier, 10) : NaN;
      const messierDesignations = messier && !isNaN(messierNum)
        ? [`M${messierNum}`, `M ${messierNum}`, `Messier ${messierNum}`, `M ${messier}`]
        : messier ? [`M ${messier}`] : [];

      const structId = `ngc-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      const allDesigs = [name, ...messierDesignations, ...(commonNames ? [commonNames] : [])];
      if (allDesigs.some((d) => seenKeys.has(d.toLowerCase().replace(/[^a-z0-9]/g, '')))) continue;

      const raHours = raH + raM / 60 + (raS || 0) / 3600;
      const decDeg = decSign * (decD + decM / 60 + decS / 3600);
      const [x, y, z] = equatorialToGalacticCartesian(raHours, decDeg, distPc);

      addSeen(structId);
      for (const d of allDesigs) addSeen(d);

      structures.push({
        id: structId,
        name: commonNames ? `${name} (${commonNames})` : name,
        type: structType,
        x,
        y,
        z,
        dist: distPc,
        designations: allDesigs,
        description: resolveDefaultStructureDescription(structType),
        confidence: 'confirmed',
        reticleType: resolveStructureReticleType(structType),
      });
    }
  }

  return structures;
}
