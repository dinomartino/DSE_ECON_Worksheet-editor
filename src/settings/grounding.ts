import { groundedClient } from '@/ai/grounding';
import type { AiClient, AiFeature, GroundingAsk, GroundingReceipt, ProviderId } from '@/ai/types';
import { readAiStatus, useAiStatus } from './aiSettings';
import { mentorSession, useMentorAccount, type MentorState } from './mentorAccount';
import { appSettings, useSettings } from './store';
import type { SettingsSchema } from './types';
import { bool } from './validators';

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

/**
 * "Use my notes" (k-0812, u-3mwo, u-c6fd): the teacher's own on/off for every use of their notes:
 * the AI writing actions (Draft this question, Modify, Regenerate explanation, Draft an LQ, the
 * ✦ Write tab's studio drafts, k-0819, and its DRQs, k-1077) and the hints in Check syllabus coverage and ✦ Tag topics.
 * On by default, kept on this device. It
 * only narrows what Mentor offers: off, no request carries `grounding` and nothing asks
 * `/ai/ground`, so each request is exactly what it was before grounding. Who may ground at all
 * stays Mentor's call (`groundingAllowed`).
 */
export interface NotesSettings {
  useMyNotes: boolean;
}

export const NOTES_SETTINGS: SettingsSchema<NotesSettings> = {
  section: 'notes',
  version: 1,
  storageKey: 'econgen.settings.notes',
  defaults: () => ({ useMyNotes: true }),
  fields: { useMyNotes: bool },
};

/** The teacher's choice, read when an action starts (so a run already going keeps its own). */
export const notesWanted = (): boolean => appSettings.read(NOTES_SETTINGS).useMyNotes;

/**
 * Whether the "Use my notes" switch has anything to switch: the DSEcon Mentor account is the
 * provider and `/ai/credits` said `grounding.status: "on"`. Otherwise it isn't shown at all
 * (never a dead switch): `desktop_only`, own key, signed out, not read yet.
 */
export function notesOffered(provider: ProviderId, mentor: MentorState): boolean {
  return provider === 'mentor' && mentor.kind === 'signedIn' && mentor.account?.grounding === 'on';
}

/** `notesOffered`, live. */
export function useNotesOffered(): boolean {
  const status = useAiStatus();
  const mentor = useMentorAccount();
  return notesOffered(status.provider, mentor);
}

/** Whether a writing request sent now would carry the teacher's notes: offered, and the switch on. For what it costs (k-1077). */
export const notesOn = (): boolean => notesWanted() && notesOffered(readAiStatus().provider, mentorSession().current());

/** `notesOn`, live. */
export function useNotesOn(): boolean {
  const offered = useNotesOffered();
  const [{ useMyNotes }] = useSettings(NOTES_SETTINGS);
  return offered && useMyNotes;
}

/**
 * A writing action's client: grounded on `ask` while the teacher wants their notes, the client
 * itself when "Use my notes" is off (nothing added, nothing seen). `only`: just these features'
 * requests are grounded (the studio's drafting, k-0819), every other one goes as it is.
 */
export function notesClient(client: AiClient, ask: GroundingAsk | null | undefined, seen: (receipt: GroundingReceipt) => void, only?: readonly AiFeature[]): AiClient {
  return notesWanted() ? groundedClient(client, ask, seen, only) : client;
}

/**
 * A notes-hints job's run deps (Check syllabus coverage, ✦ Tag topics; u-c6fd): as they are while
 * the teacher wants their notes, else the same client without `ground()`, which those jobs read
 * as "no hints": no `/ai/ground` call and every request exactly as before grounding.
 */
export function notesHintsDeps<D extends { client: AiClient }>(deps: D): D {
  if (notesWanted() || !deps.client.ground) return deps;
  const { ground: _off, ...client } = deps.client;
  void _off;
  return { ...deps, client };
}
