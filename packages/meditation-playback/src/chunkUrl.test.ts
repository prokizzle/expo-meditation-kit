import { GCS_BUCKET_PREFIX, isPlayableWithoutSigning } from './chunkUrl';

describe('isPlayableWithoutSigning', () => {
  it('passes absolute Supabase-mode URLs straight through', () => {
    expect(isPlayableWithoutSigning('https://x.supabase.co/storage/v1/object/public/a.mp3', true)).toBe(true);
  });

  it('never bypasses signing for a raw GCS URL, even in Supabase mode', () => {
    // The Supabase seed copies Firestore audioUrl values unchanged, and raw GCS URLs 403.
    expect(isPlayableWithoutSigning(`${GCS_BUCKET_PREFIX}meditations/chunks/a.mp3`, true)).toBe(false);
  });

  it('does not bypass signing outside Supabase mode', () => {
    expect(isPlayableWithoutSigning('https://x.supabase.co/a.mp3', false)).toBe(false);
  });

  it('does not treat a bare storage path as playable', () => {
    expect(isPlayableWithoutSigning('meditations/chunks/a.mp3', true)).toBe(false);
  });
});

test('private catalog audio is never played unsigned (SAT-126)', () => {
  expect(isPlayableWithoutSigning('storage://example-content/example/a.mp3', true)).toBe(false);
});
