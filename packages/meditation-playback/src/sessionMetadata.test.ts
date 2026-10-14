import { sessionMetadataFor } from './sessionMetadata';

describe('sessionMetadataFor (SAT-130)', () => {
  it('a talk asks the native engine not to write mindful minutes to Apple Health or Health Connect', () => {
    expect(sessionMetadataFor({ title: 'Why awareness', artist: 'Example', kind: 'talk' })).toEqual({
      title: 'Why awareness',
      artist: 'Example',
      writeHealthKit: false,
    });
  });

  it('a meditation leaves the flag unset, so the engine keeps its default of writing', () => {
    expect(sessionMetadataFor({ title: 'Breath', artist: 'BecomingOne' })).toEqual({
      title: 'Breath',
      artist: 'BecomingOne',
    });
  });

  it('hands the engine the signed session cover for the lock screen', () => {
    expect(
      sessionMetadataFor({ title: 'Breath', artist: 'Example', artworkUrl: 'https://signed.example.com/a.jpg' }),
    ).toEqual({ title: 'Breath', artist: 'Example', artworkUrl: 'https://signed.example.com/a.jpg' });
  });

  it('leaves artworkUrl out when there is no loadable cover, so the engine shows the app icon', () => {
    expect(sessionMetadataFor({ title: 'Breath', artist: 'Example', artworkUrl: undefined })).toEqual({
      title: 'Breath',
      artist: 'Example',
    });
    expect(sessionMetadataFor({ title: 'Breath', artist: 'Example', artworkUrl: 'storage://b/k.jpg' })).toEqual({
      title: 'Breath',
      artist: 'Example',
    });
  });
});
