/// <reference types="node" />
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * PlayerRoute wiring that a render test would need the whole native and catalog stack for. Each
 * expectation pins one shipped defect: no autoplay, a chunk silently dropped into silence, the
 * HealthKit sheet on every open, and a re-sign that only ran while the player was mounted.
 */
const route = readFileSync(path.join(__dirname, 'PlayerRoute.tsx'), 'utf8');

describe('PlayerRoute wiring', () => {
  it('starts the session once prepared, and hands the manager its re-signer', () => {
    expect(route).toMatch(/autoplay = true,/);
    expect(route).toMatch(/metadata: sessionMetadata,\s*\/\/[^\n]*\n\s*autoplay,\s*\.\.\.\(resign \? \{ resign \} : \{\}\),/);
    expect(route).not.toMatch(/useResignOnFailure/);
  });

  it('fails the load when a chunk cannot be resolved, instead of dropping it into silence', () => {
    expect(route).toMatch(/return resolveChunkSpecs\(chunks, \{/);
    expect(route).not.toMatch(/dropped chunk/);
    expect(route).toMatch(/extra: \{ chunkId: c\.id,/);
  });

  it('never asks for HealthKit as the player opens', () => {
    expect(route).not.toMatch(/requestHealthKitAuthorization/);
  });

  it('tells the player view whether it plays a talk', () => {
    expect(route).toMatch(/kind=\{kind\}/);
    expect(route).toMatch(/course: kind === 'talk' \? 'Talk' : themeLabelFor\(meditation\.theme\)/);
  });
});

describe('PlayerRoute session length (SAT-144)', () => {
  it('offers a length control only when asked, for a meditation of two or more chunks', () => {
    expect(route).toMatch(/adjustableLength = false,/);
    expect(route).toMatch(/if \(!args\.adjustable \|\| args\.kind === 'talk' \|\| args\.chunkCount < MIN_FLOORED_CHUNKS\) return undefined;/);
    expect(route).toMatch(/adjustable: adjustableLength,/);
  });

  it('re-prepares the loaded session only for a change the listener made', () => {
    expect(route).toMatch(/if \(next !== args\.minutes\) args\.request\(next\);/);
    expect(route).toMatch(/retargetPending\.current = true;\s*listenerChose\.current = id;\s*router\.setParams\(\{ minutes: next === null \? '' : String\(next\) \}\);/);
    expect(route).toMatch(/if \(!retargetPending\.current \|\| !lesson \|\| chunkSpecs\.length === 0\) return;\s*retargetPending\.current = false;\s*void playbackManager\.retargetSession\(/);
  });

  it('reopening the session in progress keeps its length over an older one in the route', () => {
    expect(route).toMatch(/const openedMinutes = useMemo\(\(\) => sessionMinutesOnOpen\(usePlaybackStore\.getState\(\), id\), \[id\]\);/);
    expect(route).toMatch(/openedMinutes === undefined \|\| listenerChose\.current === id\s*\? parseSessionMinutes\(minutes\)\s*: openedMinutes;/);
  });

  it('keeps the chosen length on the session, so the mini player reopens it at that length', () => {
    expect(route).toMatch(/\.\.\.sessionMinutesField\(chosenMinutes\),\s*\},\s*chunks: chunkSpecs,/);
  });
});

describe('PlayerRoute closing bell (SAT-146) and minimum gap (SAT-142)', () => {
  it('ends the loaded chunks with the bell, and its re-signer keeps it', () => {
    expect(route).toMatch(/sessionBell\(kind, findClosingBell, playbackManager\.loadedChunks\(meditation\.id\)\),/);
    expect(route).toMatch(/setChunkSpecs\(withClosingBell\(specs, bell\)\);/);
    expect(route).toMatch(/withBell\(resignerFor\(sessionChunks\(detail\.data\.meditation, detail\.data\.chunks\)\), closingBell\)/);
  });

  it('counts the bell and the catalog\'s minimum gap in the session length', () => {
    expect(route).toMatch(/closingBell \? \[\.\.\.spoken, closingBell\.durationMs \/ 1000\] : spoken,\s*CHUNK_MIN_GAP_MS,/);
  });

  it('keeps the bell\'s room from two spoken chunks, bell on or off, the length the row shows (review of #1225)', () => {
    expect(route).toMatch(/spoken\.length >= MIN_FLOORED_CHUNKS\s*\?\s*chunkedRecordedMs\(recorded, spoken, CHUNK_MIN_GAP_MS, CHUNK_BELL_RESERVE_MS\)/);
    const content = readFileSync(path.join(__dirname, '../supabase/content.ts'), 'utf8');
    expect(content).toMatch(/flooredMeditation\(m, CHUNK_SESSION_FLOOR_MS, durations\.get\(m\.id\) \?\? \[\], CHUNK_MIN_GAP_MS, CHUNK_BELL_RESERVE_MS\)/);
  });

  it('offers a length control by the spoken chunks only', () => {
    expect(route).toMatch(/chunkCount: spokenChunkCount\(chunkSpecs\),/);
  });
});
