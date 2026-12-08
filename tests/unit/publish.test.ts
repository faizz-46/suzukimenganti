import { describe, expect, it } from 'vitest';
import { imageVisible, isArticleLive, isPublic } from '../../src/lib/publish';
import { jakartaDay } from '../../src/lib/domain';

describe('isPublic', () => {
  it('only published', () => {
    expect(isPublic('published')).toBe(true);
    expect(isPublic('draft')).toBe(false);
    expect(isPublic('archived')).toBe(false);
  });
});

describe('isArticleLive', () => {
  const a = { status: 'published', publishedOn: '2026-11-30' };
  it('goes live at Jakarta midnight', () => {
    expect(isArticleLive(a, jakartaDay(new Date('2026-11-29T17:00:00Z')))).toBe(true);
    expect(isArticleLive(a, jakartaDay(new Date('2026-11-29T16:59:59Z')))).toBe(false);
  });
  it('requires published status and a date', () => {
    expect(isArticleLive({ status: 'draft', publishedOn: '2026-01-01' }, '2026-11-30')).toBe(false);
    expect(isArticleLive({ status: 'published', publishedOn: null }, '2026-11-30')).toBe(false);
  });
});

describe('imageVisible', () => {
  it('shows approved always, reference only in preview', () => {
    expect(imageVisible({ rights: 'approved' }, false)).toBe(true);
    expect(imageVisible({ rights: 'reference' }, false)).toBe(false);
    expect(imageVisible({ rights: 'reference' }, true)).toBe(true);
    expect(imageVisible(null, true)).toBe(false);
    expect(imageVisible(undefined, false)).toBe(false);
  });
});
