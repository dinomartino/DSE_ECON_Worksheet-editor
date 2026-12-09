/**
 * Every AI verb registers itself on import (`registerVerb`). One import per verb file,
 * e.g. `import './translate';` — `AiHost` imports this module for its side effects.
 */
import './translate';
import './checkTerms';
import './fromSource';
import './quality';
import './writeAnswers';
import './regenerateExplanation';
import './coverage';
import './importCheck';
import './polish';
import './recreate';
import './makeDiagrams';
import './rewrite';
import './questionChat';
import './studio';
import './lqDraft';
