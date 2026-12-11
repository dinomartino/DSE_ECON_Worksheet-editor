import { checkNewPassword } from '@/vault/password';

/**
 * The Cloud storage password's strength rule and meter (PLAN § 3.6, esv1 § 4.1–4.2; k-0857).
 * - At least 15 characters (code points after NFC), and the meter must reach **Strong**.
 * - The meter is zxcvbn-ts (MIT) with its common-password and English lists plus our own words
 *   (DSEcon, Mentor, econ, 經濟 … and the teacher's email), run on this computer: nothing is sent.
 *   Loaded only when the password screen asks (`loadMeter`), never in the first bundle.
 * - No composition rules (NIST SP 800-63B-4).
 * - zxcvbn's own advice is in English only, so its warning keys map to our catalogue (`messages.ts`).
 */

export type StrengthLevel = 0 | 1 | 2 | 3; // Too weak · Weak · Good · Strong

/** zxcvbn warning keys we word ourselves; anything else gets the general line. */
export const KNOWN_WARNINGS = [
  'straightRow',
  'keyPattern',
  'simpleRepeat',
  'extendedRepeat',
  'sequences',
  'recentYears',
  'dates',
  'topTen',
  'topHundred',
  'common',
  'similarToCommon',
  'wordByItself',
  'namesByThemselves',
  'commonNames',
  'userInputs',
] as const;
export type MeterWarning = (typeof KNOWN_WARNINGS)[number] | 'other';

export interface Rating {
  level: StrengthLevel;
  /** At least 15 characters (esv1 § 4.2). */
  longEnough: boolean;
  /** Has full-width Latin letters, digits or U+3000 (esv1 § 4.1: warned, not refused). */
  fullWidth: boolean;
  warning: MeterWarning | null;
  /** Long enough and Strong: the only state that may be set. */
  ok: boolean;
}

/** Words that make a password easy to guess for a teacher using this app. */
export const OUR_WORDS = [
  'dsecon', 'mentor', 'dseconmentor', 'econ', 'economics', 'econstudio', 'studio', 'worksheet', 'dse', 'hkdse',
  'hkeaa', 'paper', 'teacher', 'school', 'student', 'exam', 'cloud', 'password', 'storage', 'google',
  '經濟', '經濟科', '老師', '學校', '試卷', '密碼', '雲端',
];

export interface Meter {
  rate(text: string, userWords?: string[]): Rating;
}

const FULL_WIDTH = /[！-～　]/;

export function levelFromScore(score: number): StrengthLevel {
  if (score >= 4) return 3;
  if (score === 3) return 2;
  if (score === 2) return 1;
  return 0;
}

let loading: Promise<Meter> | undefined;

/** The meter, built once; its word lists are a separate chunk. */
export function loadMeter(): Promise<Meter> {
  return (loading ??= (async () => {
    const [{ ZxcvbnFactory }, common, en] = await Promise.all([
      import('@zxcvbn-ts/core'),
      import('@zxcvbn-ts/language-common'),
      import('@zxcvbn-ts/language-en'),
    ]);
    const zxcvbn = new ZxcvbnFactory({
      dictionary: { ...common.dictionary, ...en.dictionary, userInputs: OUR_WORDS },
      graphs: common.adjacencyGraphs,
    });
    const meter: Meter = {
      rate(text: string, userWords: string[] = []): Rating {
        const longEnough = text.length > 0 && text.isWellFormed() && checkNewPassword(text) === 'ok';
        const fullWidth = FULL_WIDTH.test(text);
        if (!text) return { level: 0, longEnough: false, fullWidth: false, warning: null, ok: false };
        const result = zxcvbn.check(text.normalize('NFC'), userWords.filter(Boolean));
        const level = levelFromScore(result.score);
        const raw = result.feedback.warning;
        const warning: MeterWarning | null = !raw
          ? null
          : (KNOWN_WARNINGS as readonly string[]).includes(raw)
            ? (raw as MeterWarning)
            : 'other';
        return { level, longEnough, fullWidth, warning, ok: longEnough && level === 3 };
      },
    };
    return meter;
  })().catch((error) => {
    loading = undefined;
    throw error;
  }));
}

/** The teacher's own words for the blocklist: the email's parts. */
export function wordsOfEmail(email: string | null | undefined): string[] {
  if (!email) return [];
  const [user, host = ''] = email.toLowerCase().split('@');
  return [email.toLowerCase(), user, ...user.split(/[._+-]+/), host.split('.')[0]].filter((w) => w && w.length >= 3);
}
