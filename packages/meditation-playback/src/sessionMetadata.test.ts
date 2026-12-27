import { sessionMetadataFor } from './sessionMetadata';

describe('sessionMetadataFor', () => {
  it('a talk asks the native engine not to write mindful minutes to Apple Health or Health Connect', () => {
    expect(sessionMetadataFor({ title: 'Why awareness', artist: 'Teacher', kind: 'talk' })).toEqual({
      title: 'Why awareness',
      artist: 'Teacher',
      writeHealthKit: false,
    });
  });

  it('a meditation leaves the flag unset, so the engine keeps its default of writing', () => {
    expect(sessionMetadataFor({ title: 'Breath', artist: 'Demo App' })).toEqual({
      title: 'Breath',
      artist: 'Demo App',
    });
  });

  it('hands the engine the signed session cover for the lock screen', () => {
    expect(
      sessionMetadataFor({ title: 'Breath', artist: 'Teacher', artworkUrl: 'https://signed.example.com/a.jpg' }),
    ).toEqual({ title: 'Breath', artist: 'Teacher', artworkUrl: 'https://signed.example.com/a.jpg' });
  });

  it('leaves artworkUrl out when there is no loadable cover, so the engine shows the app icon', () => {
    expect(sessionMetadataFor({ title: 'Breath', artist: 'Teacher', artworkUrl: undefined })).toEqual({
      title: 'Breath',
      artist: 'Teacher',
    });
    expect(sessionMetadataFor({ title: 'Breath', artist: 'Teacher', artworkUrl: 'storage://b/k.jpg' })).toEqual({
      title: 'Breath',
      artist: 'Teacher',
    });
  });
});
