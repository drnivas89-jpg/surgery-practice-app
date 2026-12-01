import { describe, expect, it } from 'vitest';
import { autoBackupDue } from './autoBackup';

describe('autoBackupDue', () => {
  const today = '2026-12-01';
  it('never runs without a connected cloud', () => {
    expect(autoBackupDue({}, today, false)).toBe(false);
  });
  it('runs the first time, then weekly', () => {
    expect(autoBackupDue({}, today, true)).toBe(true);
    expect(autoBackupDue({ lastSuccess: '2026-11-26', lastAttempt: '2026-11-26' }, today, true)).toBe(false);
    expect(autoBackupDue({ lastSuccess: '2026-11-24', lastAttempt: '2026-11-24' }, today, true)).toBe(true);
  });
  it('retries a failed backup the next day', () => {
    expect(autoBackupDue({ lastSuccess: '2026-11-28', lastAttempt: '2026-12-01', lastError: 'x' }, today, true)).toBe(false);
    expect(autoBackupDue({ lastSuccess: '2026-11-28', lastAttempt: '2026-11-30', lastError: 'x' }, today, true)).toBe(true);
  });
});
