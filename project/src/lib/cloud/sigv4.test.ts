import { describe, expect, it } from 'vitest';
import { encodeSegment, sha256Hex, signS3 } from './sigv4';

// AWS's published SigV4 example "GET Object" (Amazon S3 API reference,
// "Signature calculations ... Example: GET Object").
describe('S3 request signing (AWS example)', () => {
  it('matches the documented signature', async () => {
    const h = await signS3({
      method: 'GET',
      url: 'https://examplebucket.s3.amazonaws.com/test.txt',
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      payloadHash: await sha256Hex(''),
      headers: { range: 'bytes=0-9' },
      amzDate: '20130524T000000Z',
    });
    expect(h.Authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });

  it('encodes key segments the way S3 expects', () => {
    expect(encodeSegment("2026-11-26 - Case 014 - Excision (lipoma)'s")).toBe('2026-11-26%20-%20Case%20014%20-%20Excision%20%28lipoma%29%27s');
  });
});
