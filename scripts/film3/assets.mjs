// Film 3's asset registry (browser-safe): id → file in the footage store, and the scenes allowed to
// load it. Scenes load assets by id only (ctx.load), never by path.
//   kind     'clip' (JPEG frame sequence: <path>.json + <path>/00000.jpg …) | 'image'
//   store    'v3' (demo-media/film-promo/assets, served at /assets/, the default) or
//            'v1' (scripts/film's store, demo-media/film/assets, served at /assets-v1/)
//   capture  how to (re)make it
//   moments  (clips) the take's named moments in clip seconds: the scenes and timeline.mjs anchor to
//            these, never to a literal frame number
//   rects    (clips) the take's UI boxes [x, y, w, h] in source CSS px (marks.rects in <path>.json): a
//            scene frames them with lib/camera.js, it never measures a picture; points: named click positions
//   standIn  true = a take answered by a stand-in AI (made-up content, no real run): render.mjs refuses a FINAL
//            video while any asset has it, and the doctor warns. No clip has it any more (stage 3, below).
//
// Film 3's footage is REAL runs of the real app (k-0860 stage 3): a release-flag build of develop (db66cc21, after
// k-0827 and the k-0859 flip) recorded in virtual time (capture/common.mjs), every ✦ call going once to Mentor's DEV
// server with the dev account (capture/ai-relay.mjs: dev credits only; what each call cost is in the credits ledger
// and each answer is kept in capture/fixtures/<id>.json, so a take can be re-recorded for free with --ai=replay).
// The papers are made up (a teacher's draft) and the model's words are the real ones; only the WAITING is composed:
// the held request is released on a frame count, so "Working…" lasts 1.2–1.5 s on screen where the call took 6–12 s.
// A capture is a script, so a stale clip is one re-run plus a check of its `moments` and `rects`.
export const ASSETS = {
  // ---- film 3 v3: the same teacher demo on the one ✦ chat (k-0860 v3, Outbox/k-0860/v3/STORYBOARD.md; develop 8c13046e with k-0905..k-0908).
  // Take A (46.9 s, 2814 frames, 1440×900 CSS px at 2×): open ✦ Write (the empty chat), "A price ceiling question with a table", + Reference →
  // HKDSE 2018 Paper 1 Q18, Send: the chat reads the request first (studio.pick 3.96 credits) and shows its plan card; Go: the Studio picks (7.37),
  // writes (20.75) and checks by solving again (4.96); the draft lands on the lift; Accept (Q2); the reference chip's ✕; "make Q2 harder" (its
  // plan under the box before Send; feature `rewrite`, 18.75): only the changes, Accept. 5 real calls on the dev Mentor, 55.8 credits (ledger
  // Outbox/k-0860/v3/credits-ledger-v3.jsonl). The chat it leaves (localStorage) starts Take B (--chats=).
  'v3-write': {
    kind: 'clip',
    path: 'clips/v3-write',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/v3-write.mjs --out=<dir> --ai=replay --dpr=2 --no-video (the saved answers in capture/fixtures/v3-write.json, free; --ai=live = new runs on dev credits), then copy <dir>/take1 → <store>/clips/v3-write and <dir>/take1.json → <store>/clips/v3-write.json; <dir>/paper-final.json and <dir>/chats-final.json start Take B',
    scenes: ['job', 'open', 'say', 'pick', 'plan', 'send', 'draft', 'accept', 'change', 'hook'],
    moments: {
      writeTab: 266 / 60, // ✦ Write is clicked: the one chat opens empty
      composer: 416 / 60, // the message box is clicked
      typing: [435 / 60, 571 / 60], // "A price ceiling question with a table"
      addRef: 639 / 60, // + Reference: the picker opens
      part: 717 / 60, // Market and Price
      topic: 799 / 60, // Price Ceiling
      cardInView: 901 / 60, // the list has scrolled to the card
      card: 939 / 60, // HKDSE 2018 Paper 1 Q18 is picked
      use: 996 / 60, // Use as reference: the chip is in the box
      send: 1070 / 60, // Send: the chat reads the request (the intent read)
      readLands: 1150 / 60, // the plan card: Write 1 new MC · at the end · Go · about 39
      go: 1352 / 60, // Go: the Studio starts
      call1Lands: 1462 / 60, // the key point is picked
      call2Lands: 1607 / 60, // the draft is written
      reply: 1786 / 60, // the draft is checked and lands on the page: THE LIFT anchors here
      accept: 2108 / 60, // Accept on the draft: it is Q2
      chipX: 2216 / 60, // the past paper reference chip's ✕
      composer2: 2285 / 60, // the box is clicked again
      typing2: [2304 / 60, 2354 / 60], // "make Q2 harder"
      send2: 2456 / 60, // Send (the plan was under the box before it)
      modifyLands: 2536 / 60, // the proposal lands: only the changes
      proposalTop: 2600 / 60, // read from its top
      proposalFoot: 2745 / 60, // its foot: Accept
      accept2: 2783 / 60, // Accept on the proposal
      end: 2814 / 60,
    },
    rects: {
      paper: [161.1, 111, 793.7, 1122.5], q1: [253.1, 262.3, 609.7, 96], writeTab: [1312.3, 55, 87.8, 39.5], panel: [1041, 95.5, 399, 804.5], composer: [1064, 764, 353, 42], pickBtn: [1057, 320.5, 148.8, 34.3], typed: [1064, 744.2, 353, 42], addRef: [1064, 797.7, 82.7, 26], line: [1053, 872.2, 283.2, 15.8], picker: [0, 0, 1440, 900], cardList: [442, 132, 837, 638.5], card: [867.5, 144, 395.5, 472.8], useBtn: [1132, 784.5, 127, 31.5], chip: [1053, 705.9, 182.8, 23.3], composerRef: [1064, 744.2, 353, 42], send: [1385, 794.7, 32, 32], lineRef: [1053, 872.2, 283.2, 15.8], planCard: [1057, 270.3, 367, 169.4], go: [1070, 377.1, 103.2, 30.8], notThat: [1181.2, 376.1, 79.5, 32.8], steps: [1057, 348.6, 367, 99.5], ghost: [257.1, 390.3, 601.7, 316], ghostHead: [251.1, 365.3, 613.7, 17.1], ghostAccept: [807.6, 365.3, 57.2, 17.1], draftCard: [1058, 562, 365, 39.3], stepsDone: [1057, 343.6, 367, 123], spent: [1057, 529.2, 367, 15.8], q2: [253.1, 319.3, 609.7, 316], chipX: [1216.8, 731.4, 16, 12], line2: [1146.3, 868.1, 193.6, 15.8], proposal: [1079, 81.3, 345, 801.4], changeList: [1096, 124.3, 311, 701.4], proposalTop: [1079, 200.3, 345, 801.4], accept2: [1352.3, 543.6, 54.7, 28], q2after: [253.1, 319.3, 609.7, 316],
    },
  },

  // v3 Take B (16.9 s, 1014 frames): the same chat, reopened from Take A's (--chats=). "write an 8-mark LQ on price ceilings": ⚙ Auto reads LQ
  // before Send ("→ Write a new LQ · ~31"); 2 real calls (studio.pick 3.83, studio.write 14.07 credits = 17.9): an 8-mark LQ on a rent ceiling for
  // subdivided units, "Written like 3 real LQ: HKDSE 2018 Paper 2 Q10(d), (e), HKCEE 2007 Paper 1 Q9(c), HKCEE 2001 Paper 1 Q9(b)"; the AI's own
  // marking scheme opens (the card says it is the AI's, not HKEAA's); Accept: Q3. The clip is a free replay of that live run (its check fixed).
  'v3-long': {
    kind: 'clip',
    path: 'clips/v3-long',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/v3-long.mjs --out=<dir> --paper=<Take A\'s paper-final.json> --chats=<Take A\'s chats-final.json> --ai=replay --dpr=2 --no-video (the saved answers in capture/fixtures/v3-long.json, free; --ai=live = a new run on dev credits), then copy <dir>/take1 → <store>/clips/v3-long and <dir>/take1.json → <store>/clips/v3-long.json; <dir>/paper-final.json starts Take C',
    scenes: ['long'],
    moments: {
      box: 80 / 60, // the box is clicked (the same chat, Take A's turns above)
      typed: 247 / 60, // "write an 8-mark LQ on price ceilings" is typed: "→ Write a new LQ · ~31" under the box
      send: 387 / 60, // Send
      call1Lands: 479 / 60, // the LQ topic is picked
      reply: 577 / 60, // the long question lands: 8 marks, "Written like 3 real LQ"
      scheme: 687 / 60, // "Marking scheme ▸": the AI's own scheme opens
      accept: 872 / 60, // Accept: it is Q3
      end: 1014 / 60,
    },
    rects: {
      paper: [161.1, 111, 793.7, 1122.5], panel: [1041, 95.5, 399, 804.5], composer: [1041, 744, 399, 156], box: [1064, 764, 353, 42], planLine: [1146.3, 868.1, 189.5, 15.8], composerTyped: [1041, 744, 399, 156], send: [1385, 814.5, 32, 32], working: [1041, 95.5, 399, 804.5], draft: [1057, 747.9, 367, 597], draftSheet: [1058, 802.9, 365, 332], schemeBtn: [1070, 577.4, 97.4, 16.5], draftOpen: [1057, 178.4, 367, 1013], accept: [1070, 621.9, 75.5, 32], paperAfter: [161.1, -214, 793.7, 1122.5],
    },
  },

  // v3 Take C (4.2 s, 252 frames): capture/v2-export.mjs (unchanged but for a longer download wait) on Take B's paper: 3 questions, 10 marks,
  // 1 page; the dialog also says "2 questions are AI-made and not checked yet. Q2–Q3". The .docx is the app's own: LibreOffice → PDF → pdftoppm
  // at 200 dpi gives v3-export-page-1. No AI call.
  'v3-export': {
    kind: 'clip',
    path: 'clips/v3-export',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/v2-export.mjs --out=<dir> --paper=<v3 Take B\'s paper-final.json> --balance=205.907 --dpr=2 --no-video (needs LibreOffice and pdftoppm), then copy <dir>/take1 → <store>/clips/v3-export, <dir>/take1.json → <store>/clips/v3-export.json and <dir>/pages/page-1.png → <store>/images/v3-export-page-1.png',
    scenes: ['export'],
    moments: {
      exportBtn: 44 / 60, // Export… is clicked: the dialog opens
      docx: 113 / 60, // Format → .docx
      go: 170 / 60, // "Export .docx": the file is made
      closed: 193 / 60, // the dialog closes (measured on the frames, as in v2)
      end: 252 / 60,
    },
    rects: {
      paper: [161.1, 111, 793.7, 1122.5], exportBtn: [1290.4, 10, 97.6, 34], dialog: [480, 96.8, 480, 706.5], goBtn: [819.7, 756.3, 119.3, 34], toast: [1083, 853, 296, 17.2],
    },
  },
  'v3-export-page-1': {
    kind: 'image',
    path: 'images/v3-export-page-1.png',
    capture: 'node scripts/film3/capture/v2-export.mjs on v3 Take B\'s paper (copy <dir>/pages/page-1.png → <store>/images/v3-export-page-1.png)',
    scenes: ['done'],
    fileName: 'S5 Price controls quiz (Student) (EN).docx',
    size: { w: 1654, h: 2339 },
  },

  // ---- film 3 v2: the teacher demo (STORYBOARD.md, k-0860 v2). One real ✦ Write session in three takes (capture/v2-*.mjs, the
  // app of branch develop with the release flags, every ✦ call a real run on Mentor's DEV server, kept in capture/fixtures/v2-*.json
  // so a take can be re-recorded for free with --ai=replay). Take A → B → C run on one paper ("S5 Price controls quiz"): B starts from
  // A's last paper (--paper) and C exports B's. The credits chip counts down through the takes (440 → 426), so the numbers on screen
  // follow on from act to act. Frame numbers are at 60 fps from the take's own marks (tools/take-marks.mjs); clip second = hero second
  // for A (the take starts on the hero's first frame), B starts on bar 25 and C on bar 34.

  // Take A (46.8 s, 2808 frames, 1440×900 CSS px at 2×): the teacher's quiz has one question and needs one more. Open ✦ Write, say "A price
  // ceiling question with a table", + Reference → Market and Price → Price Ceiling → HKDSE 2018 Paper 1 Q18, Use as reference, Send. The
  // Studio reads the reference, picks the key point, writes one draft and checks it by solving it again (3 real calls: studio.pick 6.9,
  // studio.write 19.9, studio.solve 4.5 credits); the draft lands on the page at the lift, Accept writes it, then ✦ AI → Write with AI… →
  // Harder (1 real call, feature `rewrite`, 15.3 credits): the proposal shows only the changes, Accept. 46.6 credits in all.
  'v2-write': {
    kind: 'clip',
    path: 'clips/v2-write',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/v2-write.mjs --out=<dir> --ai=replay --dpr=2 (the saved answers in capture/fixtures/v2-write.json, free; --ai=live = new runs on dev credits), then copy <dir>/take1 → <store>/clips/v2-write and <dir>/take1.json → <store>/clips/v2-write.json; <dir>/paper-final.json starts Take B',
    scenes: ['job', 'open', 'say', 'pick', 'send', 'draft', 'accept', 'change', 'hook'], // the hero's acts; `hook` is the Reels' first act
    moments: {
      writeTab: 266 / 60, // ✦ Write (the panel's tab) is clicked: the Studio opens
      composer: 416 / 60, // the message box is clicked
      typing: [435 / 60, 571 / 60], // "A price ceiling question with a table"
      addRef: 680 / 60, // "+ Reference": the picker opens
      part: 776 / 60, // Market and Price (the rail's group)
      topic: 876 / 60, // Price Ceiling (its topic): the cards filter
      cardInView: 993 / 60, // the list has scrolled to the card
      card: 1037 / 60, // HKDSE 2018 Paper 1 Q18 is picked
      use: 1148 / 60, // "Use as reference": the picker closes, the reference is a chip in the box
      send: 1256 / 60, // Send is clicked: the Studio starts (its steps)
      call1Lands: 1390 / 60, // the Studio has read the reference and picked the key point
      call2Lands: 1559 / 60, // the draft is written
      reply: 1786 / 60, // the draft is checked and lands on the page: THE LIFT anchors here
      accept: 2108 / 60, // Accept on the draft
      chipAI: 2234 / 60, // the question's ✦ AI chip: its menu opens
      menuRow: 2306 / 60, // "Write with AI…": the chat is on this question
      harder: 2384 / 60, // "Harder" is clicked: the app asks for a harder version
      modifyLands: 2464 / 60, // the proposal lands (the app shows its foot)
      proposalTop: 2528 / 60, // the proposal is read from its top: the changes, in red and blue
      proposalFoot: 2673 / 60, // its foot: Discard and Accept
      accept2: 2711 / 60, // Accept on the proposal
      end: 2808 / 60,
    },
    // UI boxes [x, y, w, h], CSS px in the 1440×900 viewport (marks.rects in <path>.json; the scenes read the take's own).
    rects: {
      paper: [161.1, 111, 793.7, 1122.5], q1: [253.1, 262.3, 609.7, 96], writeTab: [1312.3, 55, 87.8, 39.5], panel: [1041, 95.5, 399, 804.5],
      composer: [1064, 773, 353, 42], pickBtn: [1057, 266.5, 148.8, 34.3], typed: [1064, 773, 353, 42], addRef: [1064, 822, 82.7, 26], picker: [0, 0, 1440, 900],
      cardList: [442, 132, 837, 638.5], card: [867.5, 144, 395.5, 472.8], useBtn: [1132, 784.5, 127, 31.5], chip: [1171.4, 734.8, 182.8, 23.3],
      composerRef: [1064, 773, 353, 42], send: [1385, 819, 32, 32], steps: [1057, 265, 367, 99.5], ghost: [257.1, 390.3, 601.7, 316],
      ghostHead: [251.1, 365.3, 613.7, 17.1], ghostAccept: [807.6, 365.3, 57.2, 17.1], draftCard: [1058, 463.6, 365, 39.3], stepsDone: [1057, 265, 367, 123],
      q2: [253.1, 319.3, 609.7, 316], chipAI: [867.1, 319, 40.9, 24], menuRow: [553, 616.5, 350, 80.9], qchat: [1057, 458.6, 367, 122], harder: [1271.2, 672.8, 58.7, 24],
      proposal: [1079, 519.1, 345, 885.9], changeList: [1096, 476.1, 311, 785.9], proposalTop: [1079, 172.6, 345, 885.9], accept2: [1352.3, 573.5, 54.7, 28], q2after: [253.1, 319.3, 609.7, 316],
    },
  },

  // Take B (16.1 s, 966 frames): a NEW chat for a long question (✦ Write is open on Take A's paper, three questions by the end). The composer's
  // settings say LQ; + Reference opens the picker on long questions, the search "price ceiling" finds HKDSE 2012 Paper 2 Q5(a), Use as
  // reference, Send. One real call (feature `studio.write`, 14.3 credits): a long question of 4 marks with its marking scheme and "Written
  // like 4 real LQ: …". The teacher opens "Marking scheme ▸" (the AI's own, in the answer colour, "Marked AI-made … its marking scheme is
  // the AI's, not HKEAA's") and Accepts: the question is Q3 on the page. HKEAA's own marking scheme is never drawn (the picker's sheets
  // come out of capture/common.mjs without it).
  'v2-long': {
    kind: 'clip',
    path: 'clips/v2-long',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/v2-long.mjs --out=<dir> --paper=<Take A\'s paper-final.json> --ai=replay --dpr=2 (the saved answer in capture/fixtures/v2-long.json, free; --ai=live = a new run on dev credits), then copy <dir>/take1 → <store>/clips/v2-long and <dir>/take1.json → <store>/clips/v2-long.json; <dir>/paper-final.json starts Take C',
    scenes: ['long'],
    moments: {
      settings: 44 / 60, // the composer's ⚙ (1 question · Same level · English)
      kindOpt: 110 / 60, // Question type → LQ
      addRef: 201 / 60, // + Reference: the picker opens on long questions
      search: 276 / 60, // the picker's search box
      searched: 324 / 60, // "price ceiling" is typed
      cardInView: 406 / 60, // HKDSE 2012 Paper 2 Q5(a) is in view
      card: 450 / 60, // it is picked
      use: 519 / 60, // Use as reference
      send: 591 / 60, // Send
      reply: 643 / 60, // the long question lands as a draft: its marks, "Written like …"
      scheme: 736 / 60, // "Marking scheme ▸": the AI's own marking scheme opens
      accept: 928 / 60, // Accept: the question is on the page
      end: 966 / 60,
    },
    rects: {
      paper: [161.1, 111, 793.7, 1122.5], panel: [1041, 95.5, 399, 804.5], composer: [1064, 773, 353, 42], addRef: [1064, 822, 82.7, 26],
      settings: [1150.7, 822.8, 204.1, 24.5], settingsPop: [1150, 534.1, 80.7, 30], picker: [0, 0, 1440, 900], cardList: [442, 132, 837, 638.5],
      card: [458, 539.5, 805, 140.8], useBtn: [1132, 784.5, 127, 31.5], chip: [1171.4, 734.8, 201.1, 23.3], composerRef: [1064, 773, 353, 42], send: [1385, 819, 32, 32],
      working: [1041, 95.5, 399, 804.5], draft: [1057, 421.6, 367, 437.5], draftSheet: [1058, 479.6, 365, 156], examples: [1070, 667.1, 341, 49.5],
      schemeBtn: [1070, 557.1, 97.4, 16.5], draftOpen: [1057, 334.1, 367, 613.5], accept: [1070, 633.1, 75.5, 32], paperAfter: [161.1, -158, 793.7, 1122.5],
    },
  },

  // Take C (4.2 s, 252 frames): the finished quiz (Take B's paper: the teacher's MC, the AI's MC with its table, the AI's long question; 3 questions,
  // 6 marks, 1 page) goes through the app's own Export dialog as a .docx (Format .docx · Question paper · EN · Student) and "Exported .docx" shows.
  // The file is the real one: LibreOffice → PDF → pdftoppm at 200 dpi gives page 1 (v2-export-page-1, A4, 1654 × 2339 px), nothing drawn by hand.
  // No AI call, no credit (the chip is not on screen in this take).
  'v2-export': {
    kind: 'clip',
    path: 'clips/v2-export',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/v2-export.mjs --out=<dir> --paper=<Take B\'s paper-final.json> --balance=426.538 --dpr=2 (needs LibreOffice and pdftoppm), then copy <dir>/take1 → <store>/clips/v2-export, <dir>/take1.json → <store>/clips/v2-export.json and <dir>/pages/page-1.png → <store>/images/v2-export-page-1.png',
    scenes: ['export'],
    moments: {
      exportBtn: 44 / 60, // Export… (top right) is clicked: the dialog opens
      docx: 113 / 60, // Format → .docx
      go: 170 / 60, // "Export .docx" is clicked: the file is made
      closed: 193 / 60, // the dialog closes (the picture changes at once: the dimmed paper and the dialog give way to the editor)
      end: 252 / 60,
    },
    rects: {
      paper: [161.1, 111, 793.7, 1122.5], exportBtn: [1290.4, 10, 97.6, 34], dialog: [480, 96.8, 480, 706.5], goBtn: [819.7, 756.3, 119.3, 34], toast: [1083, 853, 296, 17.2],
    },
  },
  'v2-export-page-1': {
    kind: 'image',
    path: 'images/v2-export-page-1.png',
    capture: 'node scripts/film3/capture/v2-export.mjs (it renders the exported .docx through LibreOffice; copy <dir>/pages/page-1.png → <store>/images/v2-export-page-1.png)',
    scenes: ['done'],
    fileName: 'S5 Price controls quiz (Student) (EN).docx',
    size: { w: 1654, h: 2339 },
  },

  // R1: ✦ Write drafts an empty MC and Accept writes it. 17.0 s, 60 fps, 1021 frames, 1440×900 CSS px at 2×. A REAL run
  // (1 call, feature `rewrite`, 11.05 credits, 11.8 s of real waiting): the model wrote a combination question (three
  // statements, the options "(1) and (2) only" …, key A, an explanation; English only). The frames up to the reply are
  // byte for byte the stage-1 proof take (capture/ai-proof.mjs, the take the user approved) except the credits chip, which
  // reads the dev account's real balance ("AI credits 583", "572" after). The proposal card is 642 px tall (taller than the
  // chat: its foot, Discard and Accept, is what the pane shows, and the pane settles 33 px higher within 0.6 s); it
  // dwells 3.7 s (two bars) before Accept and the new question stays 3.9 s (the act is four bars from the reply).
  'ai-write-mc': {
    kind: 'clip',
    path: 'clips/ai-write-mc',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/ai-write-mc.mjs --out=<dir> --ai=replay (the saved answer in capture/fixtures/ai-write-mc.json, free; --ai=live = a new run on dev credits), then copy <dir>/take1 → <store>/clips/ai-write-mc and <dir>/take1.json → <store>/clips/ai-write-mc.json',
    scenes: ['ask', 'hook', 'breath', 'r1'],
    // Frame numbers at 60 fps from the take's own events and marks (<path>.json).
    moments: {
      select: 67 / 60, // the empty question is selected
      chip: 135 / 60, // its ✦ AI chip is clicked
      pane: 206 / 60, // "Write with AI…": the ✦ Write pane opens
      composer: 286 / 60, // the composer is clicked
      typing: [287 / 60, 416 / 60], // the request is typed
      send: 472 / 60, // Send is clicked: the app shows "Working…"
      reply: 563 / 60, // the proposal lands: THE LIFT anchors here
      accept: 786 / 60, // Accept is clicked (two bars after the reply)
      appears: 787 / 60, // the new question is on the page
      end: 1021 / 60,
    },
    // UI boxes [x, y, w, h], CSS px in the 1440×900 viewport (marks.rects in <path>.json).
    rects: {
      question: [253.1, 390.3, 609.7, 96], // the empty question, before
      panel: [1041, 95.5, 399, 804.5], // the ✦ Write pane
      composer: [1064, 773, 353, 42],
      send: [1385, 819, 32, 32],
      proposal: [1079, 153, 345, 641.8], // the proposal card as it lands (its top is above the chat's edge; the pane shows its foot)
      accept: [1352.3, 667, 54.7, 28], // Accept once the pane has settled (the click is on it); as the card lands it is 33 px lower
      result: [253.1, 390.3, 609.7, 160], // the new question on the page, after
    },
    // Named UI points, CSS px in the 1440×900 viewport (the clicks' own positions, device px ÷ 2).
    points: { chip: [887.5, 402], accept: [1380, 681] },
  },

  // R2: ✦ Write drafts an EMPTY long question ("S5 Price controls quiz", the Teacher version, bilingual, the only question on
  // the paper: a long answer on a two-question paper ran onto a second page and the editor re-laid itself out on Accept). A
  // REAL run (1 call, feature `rewrite`, 13.11 credits, 11.7 s of real waiting): the model wrote "Suppose the government
  // imposes a rent ceiling on residential flats" with (a) 1 mark, (b) 3 marks, (c) 2 marks and a marking scheme under each,
  // English and 中文; Accept writes it and the marking points show on the page in the answer colour. 15.7 s, 60 fps, 943
  // frames, 1440×900 CSS px at 2×. The credits chip reads 572 (the balance R1 left; the take was recorded last, at 500, and is replayed with
  // --show-balance so the numbers on screen follow on from act to act). The paper is not scrolled. The proposal card is 1,478 px tall in a 584 px chat: it lands
  // with its first line at the top of the chat (the app's own scroll to the foot is replaced), is read from there, then
  // scrolls to its foot, Discard and Accept (1.5 s from 1.6 s after the reply) and Accept is clicked 3.75 s after the reply;
  // the new question (528 px) stays 2.3 s. The app's hint toast "Click any text to type" (bottom centre) is gone before the
  // acts start and outside every camera window.
  'ai-write-lq': {
    kind: 'clip',
    path: 'clips/ai-write-lq',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/ai-write-lq.mjs --out=<dir> --ai=replay --show-balance=572.891 (the saved answer in capture/fixtures/ai-write-lq.json, free; --show-balance: the chip starts at 572, where the acts before it left it, not at the 500 of the day it was recorded; --ai=live = a new run on dev credits), then copy <dir>/take1 → <store>/clips/ai-write-lq and <dir>/take1.json → <store>/clips/ai-write-lq.json',
    scenes: ['r2', 'build'],
    // Frame numbers at 60 fps from the take's own events and marks (<path>.json).
    moments: {
      select: 67 / 60, // the empty long question is selected
      chip: 135 / 60, // its ✦ AI chip is clicked
      pane: 206 / 60, // "Write with AI…": the ✦ Write pane opens
      composer: 286 / 60, // the composer is clicked
      typing: [287 / 60, 449 / 60], // the request is typed
      send: 504 / 60, // Send is clicked: the app shows "Working…"
      reply: 577 / 60, // the proposal lands, its first line at the top of the chat
      scroll: [673 / 60, 762 / 60], // the card scrolls to its foot (part (c), Discard, Accept)
      accept: 802 / 60, // Accept is clicked (3.75 s after the reply)
      appears: 803 / 60, // the new question is on the page
      end: 943 / 60,
    },
    // UI boxes [x, y, w, h], CSS px in the 1440×900 viewport (marks.rects in <path>.json).
    rects: {
      question: [253.1, 317.5, 609.7, 112], // the empty long question, before
      chip: [867.1, 318, 40.9, 24], // its ✦ AI chip
      menu: [553, 536.1, 350, 80.9], // the "Write with AI…" row of the chip's menu
      panel: [1041, 95.5, 399, 804.5], // the ✦ Write pane
      log: [1041, 130.5, 399, 584.3], // its chat (the box the card scrolls in)
      composer: [1064, 764, 353, 42],
      send: [1385, 814.5, 32, 32],
      proposal: [1079, 142.4, 345, 1478], // the proposal card as it lands (its top edge at y 142; 1,478 px tall, the chat shows 584 of it)
      accept: [1352.3, 657.9, 54.7, 28], // Accept, once the card has scrolled to its foot
      result: [253.1, 317.5, 609.7, 528], // the new question on the page, after
    },
    // Named UI points, CSS px (the clicks' own positions, device px ÷ 2).
    points: { chip: [887.5, 330], send: [1401, 830.5], accept: [1379.5, 672] },
  },

  // R3: ✦ AI → "Improve wording (HKDSE style)" on the teacher's own clumsy MC, Q2 of "S5 Demand quiz" (Student view,
  // bilingual; Q1, in the exam's wording, is left alone): the app marks the stem and two options on the page (amber
  // squiggles), the card opens on the first suggestion and shows the words out (struck) and in, with its reason; Accept all
  // writes the three changes. 11.0 s, 60 fps, 660 frames, 1440×900 CSS px at 2×. The paper is scrolled 32 px, which is where
  // the app itself centres a question it opens a suggestion for, so the page never moves; that puts the stem, the card
  // and the bar at the foot of the window in one 800 × 450 close-up. The chip's menu opens at the top of the window (its
  // row is high on the page). The reply lands 1.2 s after Send; the card is opened 1.15 s after the reply and Accept all is
  // clicked 3.75 s after the reply; the new wording stays 2.35 s. A REAL run (1 call, feature `polish`, 9.39 credits, 7.1 s
  // of real waiting): the model offered the same three changes the stand-in had (the stem's "one" and "not" → "NOT", "The
  // price of tea falls.", "Consumers do not like coffee as much.") with its own reasons, so the bar, the card and every box
  // are where they were.
  'ai-wording': {
    kind: 'clip',
    path: 'clips/ai-wording',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/ai-wording.mjs --out=<dir> --ai=replay (the saved answer in capture/fixtures/ai-wording.json, free; --ai=live = a new run on dev credits), then copy <dir>/take1 → <store>/clips/ai-wording and <dir>/take1.json → <store>/clips/ai-wording.json',
    scenes: ['r3', 'build'],
    // Frame numbers at 60 fps from the take's own events and marks (<path>.json).
    moments: {
      select: 67 / 60, // the question is selected
      chip: 135 / 60, // its ✦ AI chip is clicked
      send: 221 / 60, // "Improve wording (HKDSE style)" is clicked in the chip's menu
      working: 226 / 60, // the dark bar "Improving the wording of 1 question" is up
      reply: 294 / 60, // the answer lands: "3 suggested changes in 1 question", the marks on the page
      next: 363 / 60, // the bar's › is clicked: the card opens on the first suggestion
      card: 370 / 60, // the card is fully on the page, the stem's words out (struck) and in
      accept: 519 / 60, // Accept all is clicked (3.75 s after the reply)
      appears: 520 / 60, // the new wording is on the page
      end: 660 / 60,
    },
    // UI boxes [x, y, w, h], CSS px in the 1440×900 viewport (marks.rects in <path>.json).
    rects: {
      question: [253.1, 461.5, 609.7, 176], // the clumsy question (Q2), before (stem + four options, English and 中文)
      chip: [867.1, 462, 40.9, 24], // its ✦ AI chip
      menu: [553, 210.5, 350, 31.5], // the "Improve wording (HKDSE style)" row of the chip's menu (the menu is at the top of the window)
      barWorking: [339, 798, 438.1, 38], // the dark bar while it works
      bar: [208.6, 798, 698.7, 38], // the dark bar with the answer: counts, ‹ 1/3 ›, Accept all (3), Discard
      next: [722.6, 804, 20, 26], // the bar's › button
      acceptAll: [750.6, 804, 86, 26],
      questionMarked: [253.1, 461.5, 609.7, 176], // the question with its marks, as the answer lands
      card: [257.1, 501.5, 416, 270.5], // the suggestion card (opened under the stem; it covers the options)
      diffEn: [270.1, 558.5, 390, 68], // the English stem: "one" and "not" struck, "NOT" in
      diffZh: [270.1, 634.5, 390, 48.5], // the 中文 stem, character by character
      result: [253.1, 461.5, 609.7, 176], // the question after Accept all
    },
    // Named UI points, CSS px (the clicks' own positions, device px ÷ 2).
    points: { select: [274.5, 482.5], chip: [887.5, 474], row: [728, 226.5], next: [732.5, 817], acceptAll: [793.5, 817] },
  },

  // R4: diagrams. A made-up long question ("S5 Rent control test", the Teacher version, bilingual) needs the supply and
  // demand figure its stem points to. ⌘K → "Make diagrams for this question" → the app's own working state → the figure
  // lands as a proposal (every check passed) → Accept → the figure is on the page; then the part's "✦ Draw on the diagram"
  // → "Reading the answer and drawing it…" → the proposed answer drawing (the ceiling P_max, Qs, Qd and the shortage
  // in red, four steps) → Accept → the red layer is on the page's own diagram. 10.8 s, 60 fps, 650 frames,
  // 1440×900 CSS px at 2×. The figure lands 1.2 s after the row is clicked (the one-frame landing the proposal dialog
  // makes); it dwells 2.5 s before Accept; the second Draw lands 1.0 s after the button; its proposal dwells 2.0 s before
  // Accept and the finished page stays 1.3 s. The footage after the figure lands is 7.5 s (the act is 7.44 s from its reply).
  // A REAL run (2 calls: features `studio.diagram` then `diagram.answer`; 36.14 + 10.48 = 46.62 credits, 10.3 s and 9.0 s of
  // real waiting): the model drew the supply and demand figure itself (axes in English and 中文, S and D, the equilibrium E₀
  // with P₀ and Q₀) and then the red answer layer in four steps (the ceiling P_c below E₀, Q_s, Q_d and the bracket between
  // them, "shortage 短缺"), each step with its quote from the teacher's answer; both pass the app's own checks. The dialogs
  // say "Used 37 credits" and "Used 11 credits" (the app rounds a call up). Every box is where the stand-in's was.
  'ai-diagram': {
    kind: 'clip',
    path: 'clips/ai-diagram',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/ai-diagram.mjs --out=<dir> --ai=replay (the saved answers in capture/fixtures/ai-diagram.json, free; --ai=live = a new run on dev credits), then copy <dir>/take1 → <store>/clips/ai-diagram and <dir>/take1.json → <store>/clips/ai-diagram.json',
    scenes: ['r4', 'build'],
    // Frame numbers at 60 fps from the take's own events and marks (<path>.json).
    moments: {
      palette: 30 / 60, // ⌘K: the command palette opens
      typing: [43 / 60, 77 / 60], // "make diagrams" is typed
      send: 125 / 60, // the row "Make diagrams for this question" is clicked: the app shows "Working on diagram 1 of 1…"
      reply: 198 / 60, // the figure lands as a proposal: THE LIFT of the act anchors here
      accept: 348 / 60, // Accept on the figure (2.5 s after the reply)
      close: 360 / 60, // Esc: the dialog closes, the figure is on the page and the part's "✦ Draw on the diagram" is in the panel
      send2: 390 / 60, // "✦ Draw on the diagram" is clicked: "Reading the answer and drawing it…"
      reply2: 451 / 60, // the proposed answer drawing lands (the app cross-fades the dialog in over four frames)
      accept2: 571 / 60, // Accept on the drawing (2.0 s after reply2)
      end: 650 / 60,
    },
    // UI boxes [x, y, w, h], CSS px in the 1440×900 viewport (marks.rects in <path>.json). `working`, `dialog`,
    // `proposal`, `working2` and `proposal2` are the dialogs' inner bodies; the dialogs themselves are a little larger
    // (the Make dialog is x 241–1199, y 286–612 while it works, y 63–837 with the figure; the Draw one x 490–950, y 338–562
    // while it works, then x 260–1180, y 184–716).
    rects: {
      question: [253.1, 317.5, 609.7, 192], // the question as it starts (stem + part (a) with its answer)
      panel: [1040, 55, 400, 845], // the right panel (the question's settings)
      palette: [440, 108, 560, 169], // the command palette with "make diagrams" typed
      row: [447, 164, 546, 36.3], // its first row, "Make diagrams for this question"
      working: [241, 353.4, 958, 201.1], // the Make dialog while it works
      proposal: [261, 179, 918, 522], // the figure's card once it has landed
      dialog: [241, 131, 958, 650],
      figure: [287, 229, 502, 360], // the proposed figure
      accept: [1096.3, 654, 65.8, 34], // Accept on the figure
      page: [253.1, 317.5, 609.7, 543], // the question after the figure is on the page
      result: [358, 413.5, 400, 335], // the figure on the page, before the red layer
      draw: [1073, 600.1, 142.8, 28], // "✦ Draw on the diagram" in the panel's answer box
      working2: [490, 338, 460, 224], // the Draw dialog while it works
      proposal2: [260, 184, 920, 532], // the proposed answer drawing's dialog
      figure2: [290, 277, 385.9, 323.2], // its picture: the red layer on the same axes
      steps2: [700.9, 332, 458.1, 280], // its four steps (ticked)
      accept2: [1093.3, 669, 65.8, 34], // Accept on the drawing
      result2: [358, 413.5, 400, 335], // the page's diagram with the red layer, after
      page2: [253.1, 317.5, 609.7, 543],
    },
    // Named UI points, CSS px (the clicks' own positions, device px ÷ 2).
    points: { row: [720, 182], accept: [1129, 671], draw: [1144.5, 614], accept2: [1126, 686] },
  },

  // The fifth reveal (scenes/r5.js): "A new explanation in one tap" and the credits chip, on a made-up paper ("S5
  // Production quiz": two bilingual MC questions; question 2 has the thin explanation "52 − 40 = 12."). Question 2 is
  // selected, its ✦ Write pane is open on it and the paper is scrolled so that the explanation stands in the middle of the
  // window (where the app itself puts the text it opens a card for: the page does not move when the card lands). One tap on
  // "✦ New explanation" in the pane's quick row → the dark bar "Writing the explanation again…" → the new explanation lands
  // as a card by the page's text (English and 中文, the words out struck and the words in marked) and the bar asks for
  // Accept → Accept → the explanation is in the page and the bar says "All suggestions dealt with" → Done on the bar closes
  // the review → the pointer glides to the pane's credits chip and rests on its right end. 6.27 s, 60 fps, 376 frames,
  // 1440×900 CSS px at 2×. The card lands 1.2 s after the tap (the app works that long); it dwells 1.85 s before Accept;
  // Done follows 0.57 s after Accept and the take ends 1.43 s after Done. The footage after the card lands is 3.85 s (the
  // act is 3.72 s from its reply).
  // A REAL run (1 call, feature `answers`, 4.12 credits, 5.8 s of real waiting): the model wrote "Marginal product is the
  // change in total output resulting from employing one additional unit of labour, which is 52 − 40 = 12 lessons." and its
  // 中文. The chip reads the dev account's real balance: "AI credits 504" at the tap, "500" from the reply (the cost line
  // beside it, the app's own estimate for the next run, says "Uses about 11 credits"). The card is 39 px taller than the
  // stand-in's (the English runs to three lines, the 中文 to two), so Accept is 39 px lower (y 732).
  'ai-explain': {
    kind: 'clip',
    path: 'clips/ai-explain',
    capture: 'FILM_APP=<a release-flag build of develop> node scripts/film3/capture/ai-explain.mjs --out=<dir> --ai=replay (the saved answer in capture/fixtures/ai-explain.json, free; --ai=live = a new run on dev credits), then copy <dir>/take1 → <store>/clips/ai-explain and <dir>/take1.json → <store>/clips/ai-explain.json',
    scenes: ['r5', 'build'],
    // Frame numbers at 60 fps from the take's own events and marks (<path>.json).
    moments: {
      send: 72 / 60, // "✦ New explanation" is tapped: the bar says "Writing the explanation again…"
      reply: 145 / 60, // the card lands with the new explanation: THE LIFT of the act anchors here
      accept: 256 / 60, // Accept on the card (1.85 s after the reply)
      done: 290 / 60, // Done on the bar: the review closes, the page shows only the new explanation
      chip: 329 / 60, // the pointer rests on the credits chip
      end: 376 / 60,
    },
    // UI boxes [x, y, w, h], CSS px in the 1440×900 viewport (marks.rects in <path>.json). `card` and `bar` are the review
    // as it lands (the card is the dialog by the explanation; the bar is the dark status bar at the page's bottom);
    // `barAccepted` / `barDone` are the bar after Accept ("All suggestions dealt with ‹ › Done"). `question` is the
    // question's box on the page (its first line, the stem, is at the top); `result` the same after Accept (one line
    // taller: the new explanation is longer); `explanation` the new text on the page (the English lines).
    rects: {
      question: [253.1, 253.5, 609.7, 240], // question 2 as it starts, the thin explanation last (x 273..863 with its dashed outline)
      panel: [1041, 95.5, 399, 804.5], // the right panel: the ✦ Write pane
      quickRow: [1041, 672.8, 399, 54], // its two rows of quick buttons
      pill: [1053, 702.8, 124.1, 24], // "✦ New explanation"
      chip: [1053, 864, 85.3, 24], // the credits chip "AI credits 504": 12 px above the viewport's bottom edge
      chipRow: [1053, 864, 375, 24], // the chip with the cost line beside it ("Uses about 10 credits")
      composer: [1064, 773, 353, 42], // the message box
      barWorking: [358.2, 798, 399.5, 38], // the bar while the app works
      card: [273.1, 501.5, 416, 271.5], // the new explanation's card
      accept: [286.1, 732, 54.7, 28], // Accept on the card
      bar: [282.5, 798, 551, 38], // the bar when the card is up ("compare it with the old one, then Accept")
      questionCard: [253.1, 253.5, 609.7, 240], // the question while the card is up
      barAccepted: [415.2, 798, 285.6, 38], // the bar after Accept
      barDone: [650.1, 804, 44.7, 26], // Done on the bar
      result: [253.1, 253.5, 609.7, 256], // the question after Accept: the new explanation in the page
      explanation: [273.1, 461.5, 551.2, 32], // the new explanation's English text
      chipAfter: [1053, 864, 85.3, 24], // the chip after the run: "AI credits 500"
    },
    // Named UI points, CSS px (the clicks' own positions, device px ÷ 2; `chip` is where the pointer rests).
    points: { pill: [1115, 715], accept: [314, 746], done: [673, 817], chip: [1134.9, 871.2] },
  },

  // The end act's Word file (scenes/end.js): a REAL export. A made-up paper ("S4 Elasticity quiz": four bilingual
  // MC questions, one long question with its diagram) opened in the app and exported through its own Export dialog
  // as a .docx, then LibreOffice → PDF → pdftoppm at 200 dpi: A4 pages of 1654 × 2339 px, nothing drawn by hand.
  // `fileName` is the name the app gave the download (the end act's window shows it in its title bar).
  'export-page-1': {
    kind: 'image',
    path: 'images/export-page-1.png',
    capture: 'node scripts/film3/capture/export-page.mjs (a build in out/; it writes every page into <store>/images)',
    scenes: ['end'],
    fileName: 'S4 Elasticity quiz (Student) (Bilingual).docx',
    size: { w: 1654, h: 2339 },
  },
  'export-page-2': {
    kind: 'image',
    path: 'images/export-page-2.png',
    capture: 'node scripts/film3/capture/export-page.mjs (a build in out/; it writes every page into <store>/images)',
    scenes: ['end'],
    fileName: 'S4 Elasticity quiz (Student) (Bilingual).docx',
    size: { w: 1654, h: 2339 },
  },
};

export function asset(id) {
  const a = ASSETS[id];
  if (!a) throw new Error(`asset "${id}" is not in scripts/film3/assets.mjs`);
  return { store: 'v3', ...a };
}

/** The URL the stage serves an asset's path at. */
export const assetUrl = (a) => `${a.store === 'v1' ? '/assets-v1/' : '/assets/'}${a.path}`;
