import { describe, expect, it } from 'vitest';
import { levelFromScore, loadMeter, wordsOfEmail } from './strength';

/** The Cloud storage password rule (esv1 § 4.2: ≥ 15 code points) and the meter (PLAN § 3.6). */
describe('strength', () => {
  it('maps zxcvbn scores to the four plain steps', () => {
    expect([0, 1, 2, 3, 4].map(levelFromScore)).toEqual([0, 0, 1, 2, 3]);
  });

  it('only a long, Strong password may be set', async () => {
    const meter = await loadMeter();
    expect(meter.rate('password123456789').ok).toBe(false);
    expect(meter.rate('password123456789').warning).not.toBeNull();
    expect(meter.rate('Tr0ub4dor&3').longEnough).toBe(false);
    const good = meter.rate('lantern-gravel-oyster-thimble-cobalt');
    expect(good).toMatchObject({ longEnough: true, level: 3, ok: true });
    // Our own words and the teacher's email count against it.
    expect(meter.rate('dseconmentor-econ-2026').ok).toBe(false);
    expect(meter.rate('chan.taiman@school.edu.hk', wordsOfEmail('chan.taiman@school.edu.hk')).ok).toBe(false);
  });

  it('a Chinese passphrase counts each character once; full-width letters are flagged, not refused', async () => {
    const meter = await loadMeter();
    expect(meter.rate('今日天氣很好我們一起去海邊散步吧').longEnough).toBe(true);
    expect(meter.rate('今日天氣很好').longEnough).toBe(false);
    expect(meter.rate('ＡＢＣ　lantern gravel oyster thimble').fullWidth).toBe(true);
    expect(meter.rate('lantern gravel oyster thimble').fullWidth).toBe(false);
  });

  it('the email gives its parts as words', () => {
    expect(wordsOfEmail('Chan.TaiMan@school.edu.hk')).toEqual(['chan.taiman@school.edu.hk', 'chan.taiman', 'chan', 'taiman', 'school']);
    expect(wordsOfEmail(null)).toEqual([]);
  });
});
