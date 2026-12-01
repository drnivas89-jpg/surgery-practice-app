import { describe, expect, it } from 'vitest';
import { suggestTopics } from './topics';

describe('suggestTopics', () => {
  it('suggests topics from procedure and diagnosis', () => {
    expect(suggestTopics('Lap cholecystectomy', 'Gallstone disease')).toEqual(['Hepatobiliary', 'Laparoscopy']);
    expect(suggestTopics('Total thyroidectomy', 'Multinodular goitre')).toEqual(['Thyroid']);
    expect(suggestTopics('Lichtenstein hernioplasty', 'Right inguinal hernia')).toEqual(['Hernia']);
    expect(suggestTopics('MRM', 'Carcinoma left breast')).toEqual(['Breast', 'Surgical oncology']);
  });
  it('returns nothing for empty text', () => {
    expect(suggestTopics('', null)).toEqual([]);
  });
});
