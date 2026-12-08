import { describe, expect, test } from 'bun:test';
import { shortShareUrl } from '../src/app/share-url';

describe('shortShareUrl', () => {
  test('drops the scheme, www and a bare root path', () => {
    expect(shortShareUrl('https://www.example.org/')).toBe('example.org');
    expect(shortShareUrl('http://localhost:5183/?bg=dss2')).toBe('localhost:5183/?bg=dss2');
  });

  test('cuts long links from the middle to the requested length', () => {
    const url = 'https://example.org/?ra=83.8186&dec=-5.3897&fov=0.25&bg=dss2';
    const short = shortShareUrl(url, 30);
    expect(short).toHaveLength(30);
    expect(short.startsWith('example.org/?ra')).toBe(true);
    expect(short.endsWith('&bg=dss2')).toBe(true);
    expect(short).toContain('…');
  });

  test('falls back to stripping the scheme from unparseable input', () => {
    expect(shortShareUrl('not a url')).toBe('not a url');
  });
});
