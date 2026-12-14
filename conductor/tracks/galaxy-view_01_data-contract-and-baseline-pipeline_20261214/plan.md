# Implementation Plan: Galaxy Binary Data Contract & Baseline Offline Pipeline

## Phase 1: Binary Codec, Schema Types & Seed Data
- [ ] **Red/Green/Refactor**: Define shared TypeScript contracts in `src/types/galaxyField.ts` (`GalaxyFieldHeader`, `DecodedGalaxyField`, `GalaxyFieldSample`, `GalaxyRegionKind`, `GalaxyConfidenceTier`, `GalaxyDataRegime`, `GalaxyRegionRecord`, `GalaxyCameraPreset`, `GalaxyRegionsCatalog`).
- [ ] **Red/Green/Refactor**: Implement `src/utils/galaxyFieldCodec.ts` and `src/utils/galaxyFieldCodec.test.ts` (48-byte little-endian header encode/decode, magic/version/channel/byte-length validation, `extractMidplaneSlice()`, zero-allocation `sampleGalaxyFieldTrilinear()`).
- [ ] **Red/Green/Refactor**: Author `data/seed/galaxy-regions.json` containing spiral arms, Galactic Bar / `Sgr A*`, dense gas clouds, superbubble cavities, Sol anchor (`diveTargetRoute: '/neighbourhood'`), camera presets, provenance, and confidence tiers migrated out of `poc/galaxy-view` into the offline seed layer, plus validation tests.
- [ ] **Phase 1 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npm run test:coverage`; commit checkpoint.

## Phase 2: Offline Pipeline Generator, CI Fixtures & Manifest Registration
- [ ] **Red/Green/Refactor**: Implement `scripts/pipeline/galaxyField.ts` and `scripts/pipeline/galaxyField.test.ts` generating both `RGBA8` dual-LOD binary 3D fields (`disc-density.bin`, `local-cavity-density.bin`) and precalculated `regions.json` in heliocentric `GALACTIC_FRAME` kpc from `data/seed/galaxy-regions.json` and existing Layer 3 catalogues.
- [ ] **Red/Green/Refactor**: Wire `galaxyField` generation into `scripts/pipeline/gaiaArtifactWriter.ts` / `scripts/build-data.ts`, `scripts/build-fixture-data.ts` (compact `32×32×8` & `16×16×8` fixture shards), and `scripts/pipeline/dataManifestWriter.ts` (`SHARD_SUBDIRS` + `scripts/pipeline/shardContract.test.ts`).
- [ ] **Red/Green/Refactor**: Raise `data.maxTotalBytes` in `scripts/guards/budgets.json` to `62914560` (`60 MiB`), run `npm run data:build` and `npm run data:fixture`, and confirm `npm run audit:budgets` passes cleanly with zero orphan files.
- [ ] **Phase 2 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:budgets`, and `npm run test:coverage`; commit checkpoint.

## Phase 3: Client Repository & Track Review
- [ ] **Red/Green/Refactor**: Implement `src/data/galaxyRepository.ts` and `src/data/galaxyRepository.test.ts` (manifest-resolved lazy loading for `disc-density.bin`, `local-cavity-density.bin`, and `regions.json`, in-flight promise deduplication, cache lookup/reset, and clean error propagation).
- [ ] **Phase 3 Checkpoint & Final Verification**: Run `standards` cleanup, full `npm run check`, `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, dual `code-review` + `architecture-review`, live dev-server smoke test, and append Track 01 entry to `CHANGELOG.md`.
