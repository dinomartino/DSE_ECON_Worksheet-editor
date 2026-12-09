import type { ProviderId } from '@/ai/types';
import { mentorSession } from './mentorAccount';

/**
 * Whether this run's AI jobs may ask DSEcon Mentor for notes grounding (k-0806, CONTRACT v1.10
 * §3b): only on the account, and only when `/ai/credits` said `grounding.status: "on"` (Mentor
 * decides who: SUPER_ADMIN, from the desktop app). Before the account's first read this run reads
 * it once (`refresh` shares a read already going). Any trouble reads as no: the run then goes
 * exactly as it did before grounding existed.
 */
export async function groundingAllowed(provider: ProviderId): Promise<boolean> {
  if (provider !== 'mentor' || typeof window === 'undefined') return false;
  try {
    const session = mentorSession();
    let state = session.current();
    if (state.kind === 'signedIn' && !state.account) {
      await session.refresh();
      state = session.current();
    }
    return state.kind === 'signedIn' && state.account?.grounding === 'on';
  } catch {
    return false;
  }
}
