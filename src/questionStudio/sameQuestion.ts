import { toTraditional } from '@/translate/simplified';
import { spellOutCost } from './questionKind';

/**
 * What a short message about a picked reference says (u-e05m): "New long question. Yeah, but
 * change the number." names no topic at all, and asks for that same question with other
 * figures. Two readings, both on the computer and both careful:
 *
 * - `onlyHowToWrite`: the words say nothing but how to write it ("one more like this", "5 marks",
 *   "easier"), so the topic is the reference's and nobody needs asking. Any other word ("ferry",
 *   「彈性」) makes it false, and the AI then reads the words together with the references;
 * - `asksNewFigures`: the words ask for the figures to change, or for the same question again.
 */

/** "MC" that means marginal cost is spelt out (k-1137): it is a topic, not a way to write. */
const normal = (text: string): string => spellOutCost(toTraditional(text.normalize('NFKC'))).toLowerCase().replace(/[’‘]/g, "'");

/** English words that carry no economic idea and no setting: a teacher's way of asking, and how to write it. */
const HOW_WORDS = new Set(
  (
    'a an the this that these those it its it\'s one ones i i\'m im i\'d me my we us our you your he she they them their there here ' +
    'is are was were be been being am do does did done don\'t dont have has had having can could will would should may might must let let\'s lets ' +
    'and or but so then than as if just only also too very really quite simply simple basically actually exactly exact precisely ' +
    'yeah yes yep yup no not ok okay oh ah um uh er hey hi hello well right now again still please pls plz thanks thank thx sorry ' +
    'want wanted wants need needs needed like liked likes love help ask asking request requests say said mean means ' +
    'to of in on at for from with without by about into out up over off per all any some every each both other others another more less few ' +
    'make making made give giving generate generating generated create creating created recreate recreating write writing written rewrite draft drafting drafts ' +
    'do redo produce set try use using keep keeping kept copy copied follow following based base similar same identical alike ' +
    'new fresh different change changes changed changing alter alters altered altering vary varied varying swap swapped swapping replace replaced replacing update updated updating modify modified modifying tweak tweaked adjust adjusted ' +
    'number numbers figure figures value values data digit digits numeric numerical everything anything something else rest thing things way ' +
    'question questions q qs lq lqs mc mcq mcqs multiple choice long short structured paper version versions reference references original example examples ' +
    'part parts sub subpart subparts sub-part sub-parts mark marks total totals point points scheme marking answer answers format structure layout style type kind level wording stem table tables ' +
    'easy easier hard harder difficult difficulty simpler tougher challenging ' +
    'english chinese language bilingual hkdse dse econ economics exam ' +
    'two three four five six seven eight nine ten first second third single couple pair ' +
    'b c d e ii iii iv above below attached picked selected chosen where what which how when'
  ).split(/\s+/),
);

/** The same in 中文, longest first: what is left after taking these out is what the message is about. */
const HOW_ZH = [
  '一模一樣', '資料回應題', '多項選擇題', '結構式題目', '結構題', '評卷參考', '長題目', '新題目', '選擇題', '參考題',
  '不好意思', '其他不變', '其餘不變', '長題', '新題', '原題', '題目', '問題', '試題', '例題', '變式', '分題', '小題', '題型', '題幹', '表格',
  '數字', '數據', '數值', '數目', '改變', '更改', '更換', '更新', '修改', '改動', '轉換', '替換', '不同', '相同', '同樣', '同一', '一樣', '類似', '相似', '相近', '參考', '參照', '仿照', '模仿', '根據', '跟住', '跟返', '照住', '按照', '按',
  '重新', '另外', '全新', '保持', '保留', '其他', '其餘', '全部', '所有', '不變', '結構', '格式', '形式', '內容', '答案', '分數', '版本', '難度', '程度', '簡單', '容易', '困難', '複雜',
  '中文', '英文', '英語', '雙語', '麻煩', '唔該', '多謝', '謝謝', '請', '幫我', '幫手', '幫忙', '需要', '希望', '應該', '可以', '只需', '只要', '只是', '但是', '不過', '然後', '還有', '就是', '這個', '那個', '這樣', '那樣', '呢個', '嗰個', '咁樣', '即是', '即係', '好似', '一些', '少少', '一點', '有點',
  '出', '擬', '寫', '作', '整', '做', '給', '俾', '畀', '生成', '製作', '我', '你', '佢', '它', '他', '想', '要', '只', '就', '但', '而', '再', '多', '另', '新', '改', '換', '轉', '變', '調', '同', '和', '與', '及', '跟', '照', '似', '像', '仿', '這', '那', '呢', '嗰', '此', '該', '咁', '樣', '的', '嘅', '了', '咗', '過', '晒', '哂', '啦', '吖', '呀', '吧', '喎', '囉', '嗎', '是', '係', '啱', '好', '在', '喺', '有', '把', '將', '用', '以', '成', '為', '個', '條', '道', '份', '題', '長', '短', '分', '難', '易', '深', '淺', '啲', '些', '更', '比', '較', '都', '也', '亦', '又', '全', '原', '本', '返', '下', '上', '中', '一', '二', '兩', '三', '四', '五', '六', '七', '八', '九', '十', '第', '幾', '不', '唔', '沒', '冇', '無', '可', '得', '即', '嗯', '哦', '喂', '對',
];
const HOW_ZH_RE = new RegExp(HOW_ZH.slice().sort((a, b) => b.length - a.length).join('|'), 'g');

/** Whether the words say nothing but how to write it: no topic, no setting, no economic idea. Empty words too. */
export function onlyHowToWrite(textIn: string): boolean {
  const text = normal(textIn);
  const en = text.match(/[a-z]+(?:['-][a-z]+)*/g) ?? [];
  if (en.some((word) => word.length > 1 && !HOW_WORDS.has(word) && !word.split('-').every((w) => HOW_WORDS.has(w)))) return false;
  return (text.match(/[㐀-鿿豈-﫿]+/g) ?? []).join('').replace(HOW_ZH_RE, '') === '';
}

const CHANGE = "(?:chang(?:e|es|ed|ing)|alter(?:s|ed|ing)?|var(?:y|ied|ying)|swap(?:s|ped|ping)?|replac(?:e|es|ed|ing)|updat(?:e|ed|ing)|modif(?:y|ied|ying)|tweak(?:s|ed|ing)?|adjust(?:s|ed|ing)?)";
/** "number of firms" is an amount in the question, not its figures; one "figure" may be a diagram. */
const FIGURES = '(?:numbers?|figures|values|digits|data)(?!\\s+of\\b)';

const NEW_FIGURES: readonly RegExp[] = [
  // "change the number", "just change all the figures"
  new RegExp(`\\b${CHANGE}\\s+(?:(?:up|only|just|the|its|all|some|every|any|of|those|these|to)\\s+){0,4}${FIGURES}\\b`),
  // "with the number changes", "numbers changed", "the figures should be different"
  new RegExp(`\\b${FIGURES}\\s+(?:(?:are|is|be|being|should|to|must|all|only|just|get|got)\\s+){0,3}(?:${CHANGE}|different)\\b`),
  // "different numbers", "with a new set of figures"
  /\b(?:different|new|other|another|fresh)\s+(?:set\s+of\s+)?(?:numbers|figures|values)\b(?!\s+of\b)/,
  // 「改數字」「換過啲數字」「轉數據」; 「數字改一改」「數字唔同」
  /(?:改|換|轉|變|調)(?:[過咗晒哂變換動一下啲些的嘅返吓]|只|其中|所有|全部|裏面|裡面|入面|題目)*(?:數字|數據|數值|數目)/,
  /(?:數字|數據|數值|數目)(?:[就要都再只全]|可以|需要|應該|部分)*(?:改|換|轉|變|調|不同|唔同)/,
  /(?:不同|唔同|另一組|第二組|新)(?:的|嘅|啲)?(?:數字|數據|數值)/,
];
/** The same question again, with no word on its figures: only read so when the message says nothing else. */
const SAME_QUESTION = /\b(?:same|identical)\s+(?:\w+\s+)?(?:question|lq|one|mcq?)\b|\brecreat(?:e|ing)\b|一模一樣|同一[條道]?題|(?:相同|同樣)的?題目/;
/** Another way to write it asked at once: "the same question in Chinese", "the same one but harder". */
const OTHER_CHANGE = /\b(?:chinese|english|bilingual|language|easier|harder|simpler|tougher|difficult|mcq?s?|multiple choice)\b|中文|英文|英語|雙語|選擇題|難|易|簡單|深|淺/;
const KEEP_FIGURES = /\b(?:don'?t|do not|never|without|no need to|not)\s+(?:\w+\s+){0,2}(?:chang|alter|vary|swap|replac|updat|modif|tweak|adjust|touch)|\bkeep\s+(?:all\s+)?(?:the\s+)?(?:same\s+)?(?:numbers|figures|values|data)\b|\bsame\s+(?:numbers|figures|values|data)\b|(?:不要|不用|不需|無需|唔好|唔使|唔洗|唔駛|毋須|別)(?:再|要)?(?:改|換|轉|變)|(?:數字|數據|數值|數目)(?:要|都)?(?:不變|唔變|不要改|唔好改|保持|保留|一樣|照舊)|(?:保留|保持)(?:原本|原有|原來)?(?:的|嘅)?(?:數字|數據|數值)/;

/** Whether the words ask for a question's figures to change (or, alone, for that same question again). */
export function asksNewFigures(textIn: string): boolean {
  const text = normal(textIn).replace(/\s+/g, ' ');
  if (KEEP_FIGURES.test(text)) return false;
  if (NEW_FIGURES.some((re) => re.test(text))) return true;
  return SAME_QUESTION.test(text) && !OTHER_CHANGE.test(text) && onlyHowToWrite(text);
}

/** Every number in some words, as written ("1,200" = "1200"), each once. */
export function figuresIn(text: string): Set<string> {
  return new Set((text.normalize('NFKC').match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, '')).filter(Boolean));
}

/** Whether a rewritten question kept every figure of the original (and it has some): nothing was changed. */
export function sameFiguresAs(original: string, now: string): boolean {
  const before = figuresIn(original);
  const after = figuresIn(now);
  return before.size > 0 && before.size === after.size && [...before].every((n) => after.has(n));
}
