import { describe, expect, it } from 'vitest';
import { targetProgress } from './logbookTargets';

const s = (procedure_name: string, role: 'done_by_me' | 'assisted_by_me' = 'done_by_me', procedure_category: 'Major' | 'Minor' | null = null) =>
  ({ procedure_name, role, procedure_category, surgery_type: '' });

describe('logbook targets', () => {
  it('matches by words in the procedure name and by category', () => {
    const list = [s('Lichtenstein inguinal hernia repair'), s('Laparoscopic TEP hernia repair', 'assisted_by_me'), s('Lap cholecystectomy', 'done_by_me', 'Major')];
    expect(targetProgress(list, [{ match: 'hernias', target: 50 }, { match: 'major', target: 100 }, { match: 'lap chole', target: 10 }])).toEqual([
      { match: 'hernias', target: 50, done: 1, assisted: 1 },
      { match: 'major', target: 100, done: 1, assisted: 0 },
      { match: 'lap chole', target: 10, done: 1, assisted: 0 },
    ]);
  });
});
