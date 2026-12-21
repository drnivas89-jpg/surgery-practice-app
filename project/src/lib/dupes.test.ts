import { describe, expect, it } from 'vitest';
import { findDuplicates, CasePhoto } from './casePhotos';

const p = (id: string, extra: Partial<CasePhoto>) => ({ id, status: 'pending', original_path: id, created_at: `2026-12-2${id.length}T00:00:00Z`, surgery_id: null, device_uri: null, content_hash: null, ...extra }) as CasePhoto;

describe('duplicate photos', () => {
  it('keeps one copy per picture, preferring the one filed into a case', async () => {
    const photos = [
      p('a', { content_hash: 'h1' }), p('bb', { content_hash: 'h1', surgery_id: 's' }),
      p('c', { device_uri: 'content://1', content_hash: 'h2' }), p('dd', { device_uri: 'content://1', content_hash: 'h2' }),
      p('e', { content_hash: 'h3' }),
    ];
    const extra = await findDuplicates(photos, {});
    expect(extra.map((x) => x.id).sort()).toEqual(['a', 'dd']);
  });
});

describe('duplicate approved photos', () => {
  it('finds the same shot filed twice into one case', async () => {
    const photos = [
      p('x', { status: 'approved', surgery_id: 's1', taken_at: '2026-12-01T10:00:00Z', clean_path: 'c1' }),
      p('yy', { status: 'approved', surgery_id: 's1', taken_at: '2026-12-01T10:00:00Z', clean_path: 'c2' }),
      p('z', { status: 'approved', surgery_id: 's2', taken_at: '2026-12-01T10:00:00Z', clean_path: 'c3' }),
    ];
    expect((await findDuplicates(photos, {})).map((x) => x.id)).toEqual(['yy']);
  });
});
