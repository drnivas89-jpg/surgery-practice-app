import { describe, expect, it } from 'vitest';
import { normalizePhone } from './phoneAuth';

describe('phone numbers', () => {
  it('turns Indian numbers into +91 form', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210');
    expect(normalizePhone('09876543210')).toBe('+919876543210');
    expect(normalizePhone('+91-98765-43210')).toBe('+919876543210');
    expect(normalizePhone('919876543210')).toBe('+919876543210');
    expect(normalizePhone('12345')).toBeNull();
  });
});
