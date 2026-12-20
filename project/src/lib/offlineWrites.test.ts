import { describe, expect, it } from 'vitest';
import { prepareInsert, syntheticResponse, tableOf } from './offlineWrites';

describe('saving without internet', () => {
  it('gives new rows an id, the entry time and the user', () => {
    const body = prepareInsert('https://x.supabase.co/rest/v1/patients?select=*', JSON.stringify({ patient_name: 'Ravi' }), 'u1', '2026-12-20T10:00:00Z', () => 'id-1');
    expect(JSON.parse(body!)).toEqual({ patient_name: 'Ravi', id: 'id-1', created_at: '2026-12-20T10:00:00Z', user_id: 'u1' });
  });
  it('leaves upserts and unknown tables alone', () => {
    const b = JSON.stringify({ hospital_id: 'h' });
    expect(prepareInsert('https://x/rest/v1/attendance?on_conflict=user_id,hospital_id,attendance_date', b, 'u1', 'now', () => 'x')).toBe(b);
    expect(prepareInsert('https://x/rest/v1/user_settings', b, 'u1', 'now', () => 'x')).toBe(b);
    expect(tableOf('https://x/rest/v1/rpc/thing')).toBeNull();
  });
  it('answers the screen as the server would', async () => {
    const r = syntheticResponse('POST', { accept: 'application/vnd.pgrst.object+json', prefer: 'return=representation' }, JSON.stringify({ id: 'a' }));
    expect(await r.json()).toEqual({ id: 'a' });
    expect(syntheticResponse('DELETE', {}, null).status).toBe(204);
  });
});
