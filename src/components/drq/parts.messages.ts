import { defineMessages } from '@/i18n/catalogue';

/** A whole DRQ or some of its parts into a paper (k-1078 step 5, u-055m): 題庫, its tab, the DRQ card, the past paper bank. */
export const DRQ_PARTS_MESSAGES = defineMessages({
  whole: { en: 'Insert whole DRQ', zh: '插入整條 DRQ' },
  wholeTitle: { en: 'Every Source and every part, as one question', zh: '全部資料及分題，作為一條題目' },
  tick: { en: 'Take this part. Only the Sources it needs come with it.', zh: '選取此分題。只會連同所需的資料。' },
  insert: { en: (letters: string) => `Insert ${letters}`, zh: (letters: string) => `插入${letters}` },
  comesWith: {
    en: (sources: string, many: boolean) => `With ${many ? 'Sources' : 'Source'} ${sources} and the marking scheme. Sources keep their letters.`,
    zh: (sources: string) => `連同資料${sources}及評卷參考，資料字母不變。`,
  },
  printsAs: { en: (was: string, now: string) => `${was} will print as ${now}.`, zh: (was: string, now: string) => `${was}會印作${now}。` },
  asks: { en: (by: string, needs: string) => `${by} uses the answer to ${needs}.`, zh: (by: string, needs: string) => `${by}會用到${needs}的答案。` },
  also: { en: (letter: string) => `Take ${letter} too`, zh: (letter: string) => `一併選取${letter}` },
  held: { en: (letters: string) => `${letters} already in this paper`, zh: (letters: string) => `此試卷已有${letters}` },
  listSep: { en: ', ', zh: '、' },
});
