import { defineMessages } from '@/i18n/catalogue';

/** A whole DRQ or some of its parts into a paper (k-1078 step 5, u-055m): 題庫, its tab, the DRQ card, the past paper bank. */
export const DRQ_PARTS_MESSAGES = defineMessages({
  whole: { en: 'Insert whole DRQ', zh: '插入整條 DRQ' },
  wholeTitle: { en: 'Every Source and every part, as one question', zh: '全部資料及分題，作為一條題目' },
  insert: { en: (letters: string) => `Insert ${letters}`, zh: (letters: string) => `插入${letters}` },
  acceptWhole: { en: 'Accept whole DRQ', zh: '接受整條 DRQ' },
  accept: { en: (letters: string) => `Accept ${letters}`, zh: (letters: string) => `接受${letters}` },
  acceptTitle: {
    en: 'Put only this in the paper here, with the Sources it needs (⌘Z takes it out). The draft stays open.',
    zh: '只把所選分題連同所需資料放入試卷此處（⌘Z 可取消）。草稿會保留。',
  },
  addWhole: { en: 'Add whole DRQ', zh: '加入整條 DRQ' },
  add: { en: (letters: string) => `Add ${letters}`, zh: (letters: string) => `加入${letters}` },
  addTitle: { en: 'Opens the paper and adds only this, with the Sources it needs; the draft stays here', zh: '開啟試卷，並只加入所選分題及所需資料；草稿會保留在此' },
  listWhole: { en: 'Add whole DRQ to list', zh: '整條 DRQ 加入清單' },
  wholeListed: { en: '✓ Whole DRQ in your list', zh: '✓ 整條 DRQ 已在清單中' },
  comesWith: {
    en: (sources: string, many: boolean) => `With ${many ? 'Sources' : 'Source'} ${sources} and the marking scheme. Sources keep their letters.`,
    zh: (sources: string, many: boolean) => `連同資料${sources}及評卷參考，資料字母${many ? '均' : ''}不變。`,
  },
  printsAs: { en: (was: string, now: string) => `${was} will print as ${now}.`, zh: (was: string, now: string) => `${was}會印作${now}。` },
  asks: { en: (by: string, needs: string) => `${by} uses the answer to ${needs}.`, zh: (by: string, needs: string) => `${by}會用到${needs}的答案。` },
  also: { en: (letter: string) => `Take ${letter} too`, zh: (letter: string) => `一併選取${letter}` },
  already: { en: (letters: string) => `${letters} is already in this paper, so it was not added again.`, zh: (letters: string) => `此試卷已有${letters}，因此沒有再次加入。` },
  listSep: { en: ', ', zh: '、' },
});
