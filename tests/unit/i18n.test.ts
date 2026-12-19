import { describe, expect, it } from 'vitest';
import { dateLabel } from '../../src/lib/domain';
import { ARTICLES_PAGE, CONTACT, DATE_LOCALE, HOME, LANGS, OG_LOCALE, UI, alternatesFor, isAltLang, isLang, langPath } from '../../src/lib/i18n';

describe('langPath / guards', () => {
  it('prefixes only non-Indonesian languages', () => {
    expect(langPath('id', '/artikel/x/')).toBe('/artikel/x/');
    expect(langPath('en', '/')).toBe('/en/');
    expect(langPath('jv', '/artikel/x/')).toBe('/jv/artikel/x/');
  });
  it('guards languages', () => {
    expect(isAltLang('id')).toBe(false);
    expect(isAltLang('en')).toBe(true);
    expect(isLang('fr')).toBe(false);
    expect(OG_LOCALE.jv).toBe('jv_ID');
  });
});

describe('alternatesFor', () => {
  const base = { status: 'published', live: true };
  it('lists only live members of a translation group, id/en/jv order', () => {
    const map = alternatesFor([
      { id: 3, slug: 'c', lang: 'jv', translationOf: 1, ...base, live: false },
      { id: 2, slug: 'b', lang: 'en', translationOf: 1, ...base },
      { id: 1, slug: 'a', lang: 'id', translationOf: null, ...base },
    ]);
    expect(map.get(1)).toEqual([{ lang: 'id', path: '/artikel/a/' }, { lang: 'en', path: '/en/artikel/b/' }]);
    expect(map.get(2)).toEqual(map.get(1));
    expect(map.get(3)).toEqual([]);
  });
  it('a lone article returns itself', () => {
    expect(alternatesFor([{ id: 9, slug: 'z', lang: 'id', translationOf: null, ...base }]).get(9))
      .toEqual([{ lang: 'id', path: '/artikel/z/' }]);
  });
});

describe('UI copy', () => {
  it('has the same non-empty keys in every language', () => {
    const keys = Object.keys(UI.id).sort();
    for (const lang of LANGS) {
      expect(Object.keys(UI[lang]).sort()).toEqual(keys);
      for (const value of Object.values(UI[lang])) expect(String(value).trim()).not.toBe('');
    }
  });
  it('has landing copy for en and jv without prices or placeholders', () => {
    for (const lang of ['en', 'jv'] as const) {
      const text = JSON.stringify([HOME[lang], CONTACT[lang], ARTICLES_PAGE[lang]]);
      expect(text).not.toMatch(/Rp ?\d|UNVERIFIED|PLACEHOLDER/);
      expect(HOME[lang].steps).toHaveLength(3);
      expect(HOME[lang].faqs).toHaveLength(4);
    }
  });
});

describe('dateLabel by language', () => {
  it('formats Indonesian, English and Javanese (the Workers runtime has no jv locale data)', () => {
    expect(dateLabel('2026-11-05', DATE_LOCALE.id)).toBe('5 November 2026');
    expect(dateLabel('2026-11-05', DATE_LOCALE.en)).toBe('5 November 2026');
    expect(dateLabel('2026-12-01', DATE_LOCALE.jv)).toBe('1 Desember 2026');
    expect(dateLabel('2026-08-17', DATE_LOCALE.jv)).toBe('17 Agustus 2026');
  });
});
