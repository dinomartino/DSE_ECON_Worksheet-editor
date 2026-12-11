import LQ_STYLE_JSON from './lqStyle.json';

/**
 * The long-question house style data (k-0837): the dse-econ-wording skill's measurement of HKDSE
 * Economics Paper 2 (`house-style.json` → `lq`), copied by `scripts/sync-lq-style.mjs`. Counts and
 * generic templates only, no question text. The skill owns it; never edit `lqStyle.json` here.
 */

/** A command id the skill measured ("explain_whether", "diagram_explain", "calculate" …). */
export type LqCommandId = string;

export interface LqCommand {
  /** The command as the papers write it (English, then 中文); old forms after "/". */
  en: string;
  zh: string;
  /** Parts seen with it: [English, 中文]. The marks were read from the English parts. */
  n: readonly [number, number];
  /** How many English parts carried each mark ("3": 29). */
  marks: Readonly<Record<string, number>>;
  /** Lowest and highest marks the papers gave it. */
  range: readonly [number, number];
  /** The usual marks (median). */
  median: number;
  /** Parts per section ("A35B34C13"). */
  sections: string;
}

export interface LqTemplate {
  id: string;
  sections: string;
  marks: string;
  basisCount: number;
  en: string;
  zh: string;
}

export interface LqStyleData {
  profile: string;
  measured: string;
  coverage: {
    papers: readonly string[];
    nPapers: number;
    questions: number;
    leafParts: number;
    leafPartsWithMarks: number;
    missing: readonly string[];
    caveats: readonly string[];
  };
  markNotation: { en: string; zh: string };
  partMarks: { all: Readonly<Record<string, number>>; le4Pct: number; pointRule: string };
  commands: Readonly<Record<LqCommandId, LqCommand>>;
  phrases: Readonly<Record<string, string>>;
  zhPhrases: Readonly<Record<string, string>>;
  partLength: Readonly<Record<'en' | 'zh', { median: number; p90: number }>>;
  neverEn: readonly string[];
  neverZh: readonly string[];
  recent: readonly string[];
  templates: readonly LqTemplate[];
}

export const LQ_STYLE: LqStyleData = LQ_STYLE_JSON as unknown as LqStyleData;

/** A command's marks band is judged only when the papers used it this often (English parts, where marks were read). */
export const LQ_BAND_MIN_PARTS = 10;
