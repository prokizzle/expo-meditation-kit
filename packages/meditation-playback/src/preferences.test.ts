import { CLOSING_BELL_MS } from '@prokizzle/meditation-catalog';
import {
  CLOSING_BELL_DEFAULT_ON,
  DEFAULT_CLOSING_BELL_KEY,
  DEFAULT_SESSION_LENGTH_KEY,
  createClosingBellPreference,
  createSessionLengthPreference,
  findClosingBell,
  initialSessionMinutes,
  parseStoredClosingBell,
  parseStoredSessionMinutes,
} from './index';

const STANDARD = [10, 15, 20, 30] as const;
const FILE_URL = 'file:///cache/bell.mp3';

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: jest.fn(async (key: string) => items.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      items.set(key, value);
    }),
  };
}

describe('parseStoredSessionMinutes', () => {
  it('reads back only a length in the list', () => {
    expect(parseStoredSessionMinutes('15', STANDARD)).toBe(15);
    expect(parseStoredSessionMinutes('12', STANDARD)).toBeNull();
    expect(parseStoredSessionMinutes('recorded', STANDARD)).toBeNull();
    expect(parseStoredSessionMinutes(null, STANDARD)).toBeNull();
    expect(parseStoredSessionMinutes('15abc', STANDARD)).toBeNull();
    expect(parseStoredSessionMinutes('', STANDARD)).toBeNull();
  });

  it('without a list, reads any whole length the player accepts', () => {
    expect(parseStoredSessionMinutes('12')).toBe(12);
    expect(parseStoredSessionMinutes('0')).toBeNull();
    expect(parseStoredSessionMinutes('181')).toBeNull();
    expect(parseStoredSessionMinutes('-5')).toBeNull();
  });
});

describe('initialSessionMinutes', () => {
  it('starts at the stored length when the recording is shorter than it', () => {
    expect(initialSessionMinutes(20, 8)).toBe(20);
  });

  it('falls back to as recorded when the recording already reaches the stored length', () => {
    expect(initialSessionMinutes(10, 10)).toBeNull();
    expect(initialSessionMinutes(10, 12)).toBeNull();
    expect(initialSessionMinutes(null, 8)).toBeNull();
  });
});

describe('createSessionLengthPreference', () => {
  it('saves a length and as recorded, and loads each back for the same id only', async () => {
    const storage = memoryStorage();
    const preference = createSessionLengthPreference(storage, { minutes: STANDARD });
    await preference.save('device-a', 30);
    expect(await preference.load('device-a')).toBe(30);
    expect(await preference.load('device-b')).toBeNull();
    await preference.save('device-a', null);
    expect(await preference.load('device-a')).toBeNull();
    expect(storage.items.get(`${DEFAULT_SESSION_LENGTH_KEY}:device-a`)).toBe('recorded');
  });

  it('keeps its value under the key it is given', async () => {
    const storage = memoryStorage();
    await createSessionLengthPreference(storage, { key: 'my-app:length' }).save('d', 15);
    expect([...storage.items.keys()]).toEqual(['my-app:length:d']);
  });

  it('drops a stored length the list no longer offers', async () => {
    const storage = memoryStorage();
    await createSessionLengthPreference(storage).save('d', 12);
    expect(await createSessionLengthPreference(storage, { minutes: STANDARD }).load('d')).toBeNull();
  });

  it('plays as recorded when the stored choice cannot be read', async () => {
    const storage = memoryStorage();
    storage.getItem.mockRejectedValueOnce(new Error('disk'));
    await expect(createSessionLengthPreference(storage).load('d')).resolves.toBeNull();
  });

  it('reports a failed save to the caller', async () => {
    const storage = memoryStorage();
    storage.setItem.mockRejectedValueOnce(new Error('disk'));
    await expect(createSessionLengthPreference(storage).save('d', 15)).rejects.toThrow('disk');
  });
});

describe('closing bell preference', () => {
  it('is on unless "off" is stored', () => {
    expect(CLOSING_BELL_DEFAULT_ON).toBe(true);
    expect(parseStoredClosingBell(null)).toBe(true);
    expect(parseStoredClosingBell('on')).toBe(true);
    expect(parseStoredClosingBell('garbage')).toBe(true);
    expect(parseStoredClosingBell('off')).toBe(false);
  });

  it('honours an app default for a missing or unknown value', () => {
    expect(parseStoredClosingBell(null, false)).toBe(false);
    expect(parseStoredClosingBell('garbage', false)).toBe(false);
    expect(parseStoredClosingBell('on', false)).toBe(true);
  });

  it('is kept per id under its key', async () => {
    const storage = memoryStorage();
    const preference = createClosingBellPreference(storage);
    await preference.save('device-a', false);
    expect(storage.items.get(`${DEFAULT_CLOSING_BELL_KEY}:device-a`)).toBe('off');
    expect(await preference.load('device-a')).toBe(false);
    expect(await preference.load('device-b')).toBe(true);
    await createClosingBellPreference(storage, { key: 'my-app:bell' }).save('d', true);
    expect(storage.items.get('my-app:bell:d')).toBe('on');
  });

  it('reads as the default when the stored value cannot be read', async () => {
    const storage = memoryStorage();
    storage.getItem.mockRejectedValue(new Error('disk'));
    expect(await createClosingBellPreference(storage).load('d')).toBe(true);
    expect(await createClosingBellPreference(storage, { defaultOn: false }).load('d')).toBe(false);
  });

  it('uses neutral default keys', () => {
    expect(DEFAULT_SESSION_LENGTH_KEY.startsWith('meditation-playback:')).toBe(true);
    expect(DEFAULT_CLOSING_BELL_KEY.startsWith('meditation-playback:')).toBe(true);
  });
});

describe('findClosingBell', () => {
  const localUri = async () => FILE_URL;

  it('rings the bell when the switch is on, at the shared bell length by default', async () => {
    expect(await findClosingBell({ id: 'd', isOn: async () => true, localUri })).toEqual({
      url: FILE_URL,
      durationMs: CLOSING_BELL_MS,
    });
    expect(await findClosingBell({ id: 'd', isOn: async () => true, localUri, durationMs: 5000 })).toEqual({
      url: FILE_URL,
      durationMs: 5000,
    });
  });

  it('rings none when the switch is off, and never loads the sound', async () => {
    const load = jest.fn(localUri);
    expect(await findClosingBell({ id: 'd', isOn: async () => false, localUri: load })).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('uses the default before the id is known', async () => {
    const isOn = jest.fn(async () => false);
    expect(await findClosingBell({ id: null, isOn, localUri })).not.toBeNull();
    expect(await findClosingBell({ id: null, isOn, localUri, defaultOn: false })).toBeNull();
    expect(isOn).not.toHaveBeenCalled();
  });

  it('rings none when the sound will not load', async () => {
    expect(await findClosingBell({ id: 'd', isOn: async () => true, localUri: async () => null })).toBeNull();
    const throws = async (): Promise<string | null> => {
      throw new Error('asset');
    };
    expect(await findClosingBell({ id: 'd', isOn: async () => true, localUri: throws })).toBeNull();
  });

  it('falls back to the default when the switch cannot be read', async () => {
    const isOn = async (): Promise<boolean> => {
      throw new Error('disk');
    };
    expect(await findClosingBell({ id: 'd', isOn, localUri })).not.toBeNull();
  });
});
