import { describe, expect, it } from 'vitest';
import {
  emptyProcedureCounts, procedureCountsFromEntry, procedureCountsPayload, procedureSummary, validateProcedureCounts, ProcedureCountsForm,
} from './procedureCounts';

const form = (total: string, major = '', minor = '', bedside = '', endo = ''): ProcedureCountsForm => ({
  total, split: { procedures_major: major, procedures_minor: minor, procedures_bedside: bedside, procedures_endoscopy: endo },
});

describe('daily procedure numbers', () => {
  it('accepts a split that adds up to the total, or nothing at all', () => {
    expect(validateProcedureCounts(form('5', '2', '1', '1', '1'))).toBeNull();
    expect(validateProcedureCounts(emptyProcedureCounts())).toBeNull();
  });

  it('rejects a split that does not match the total', () => {
    expect(validateProcedureCounts(form('5', '2', '1'))).toMatch(/is 5.*= 3/);
    expect(validateProcedureCounts(form('', '2'))).toMatch(/is 0.*= 2/);
  });

  it('saves nothing when empty, so older databases keep working', () => {
    expect(procedureCountsPayload(emptyProcedureCounts(), false)).toEqual({});
  });

  it('saves zeros when an existing count is cleared', () => {
    expect(procedureCountsPayload(emptyProcedureCounts(), true)).toEqual({
      procedures_major: 0, procedures_minor: 0, procedures_bedside: 0, procedures_endoscopy: 0,
    });
  });

  it('saves the split as numbers', () => {
    expect(procedureCountsPayload(form('3', '1', '', '2'), false)).toEqual({
      procedures_major: 1, procedures_minor: 0, procedures_bedside: 2, procedures_endoscopy: 0,
    });
  });

  it('round-trips a saved entry back into the form', () => {
    expect(procedureCountsFromEntry({ procedures_major: 1, procedures_minor: 0, procedures_bedside: 2, procedures_endoscopy: 0 })).toEqual(form('3', '1', '', '2'));
  });

  it('summarises an entry for tables', () => {
    expect(procedureSummary({ procedures_major: 1, procedures_bedside: 2 })).toBe('3 (Major 1, Bedside 2)');
    expect(procedureSummary({})).toBe('');
  });
});
