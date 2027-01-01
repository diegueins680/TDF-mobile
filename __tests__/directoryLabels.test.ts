import { directoryKindLabel, directoryResultCountLabel } from '../src/lib/directoryLabels';

describe('directory labels', () => {
  it('names each kind of directory entry in Spanish', () => {
    expect(directoryKindLabel('profile')).toBe('Perfil');
    expect(directoryKindLabel('classified')).toBe('Clasificado');
    expect(directoryKindLabel('event')).toBe('Evento');
    expect(directoryKindLabel('venue')).toBe('Lugar');
    expect(directoryKindLabel(' EVENT ')).toBe('Evento');
  });

  it('never shows a raw API identifier for an unknown kind', () => {
    expect(directoryKindLabel('something_new')).toBe('Resultado');
    expect(directoryKindLabel(null)).toBe('Resultado');
  });

  it('counts results in plain words', () => {
    expect(directoryResultCountLabel(0)).toBe('0 resultados');
    expect(directoryResultCountLabel(1)).toBe('1 resultado');
    expect(directoryResultCountLabel(24)).toBe('24 resultados');
  });
});

describe('directory labels in English', () => {
  it('names kinds and counts results in English for an English locale', () => {
    expect(directoryKindLabel('profile', 'en')).toBe('Profile');
    expect(directoryKindLabel('venue', 'en-US')).toBe('Venue');
    expect(directoryKindLabel('something_new', 'en')).toBe('Result');
    expect(directoryResultCountLabel(1, 'en')).toBe('1 result');
    expect(directoryResultCountLabel(3, 'en')).toBe('3 results');
    expect(directoryResultCountLabel(3, 'es')).toBe('3 resultados');
  });
});
