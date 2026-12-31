// Generated from CHANGELOG.md by scripts/sync-changelog.mjs — do not edit.
// Run `npm run changelog` after changing CHANGELOG.md.
export const CHANGELOG_MD = `# Changelog

What each release of Econ Studio contains, newest first. Written for teachers: name
the thing they can now do, not the file that changed.

Rules: every feature or fix that lands on \`develop\` adds a line under **Unreleased** in
the same commit, with its 繁體中文 as an indented \`<!-- zh: … -->\` line under it (What's
new shows it in 中文; the release body leaves it out). At release, that section is
renamed to the version and date, and its text becomes the GitHub release body (see
\`RELEASING.md\`). Sections are grouped as **Added**, **Changed**, **Fixed**. Nothing below
a version heading is edited afterwards.

## Unreleased

### Added

- **A new mock paper starts with HKEAA's targets.** Paper 1 aims at 45 MCQ, 45 marks and 60 minutes. Paper 2 aims at
  44 marks for Section A, 60 for Section B and 16 for Section C: 120 marks and 150 minutes. Section C counts one question,
  so two electives of 16 marks still read as 16. Setup → Paper plan shows how far each section and the whole paper have
  got, such as 12 / 44. Change or clear the paper's targets there, and a section's by clicking its heading. Targets are
  never printed. Worksheets, imported papers and the papers you already have are not changed.
  <!-- zh: **新的 Mock 試卷預設採用考評局的目標分數。** Paper 1 的目標為 45 題 MCQ、45 分、60 分鐘；Paper 2 的目標為Section A（甲部）44 分、Section B（乙部）60 分、Section C（丙部）16 分，全卷 120 分、150 分鐘。Section C 只計一題，因此放入兩條 16 分的選修題目，仍計作 16 分。「頁面設定」→「試卷規劃」會顯示各部分及全卷的進度，例如 12 / 44。全卷目標可在該處更改或清除；各部分的目標可點選其標題更改。目標不會印在試卷上。工作紙、匯入的試卷及現有試卷不受影響。 -->

- **Take a whole DRQ, or only some of its parts, from 題庫 and from a new DRQ's card, in preview.** As in the past
  paper bank: one button takes the whole question, and the letters beside it take only the parts you want, with the
  Sources those parts need. In preview builds only for now.
  <!-- zh: **從題庫及新擬 DRQ 題目卡加入整條 DRQ，或只加入部分分題（預覽）。** 與歷屆試題庫一樣：可一按加入整條題目，或在旁邊選取所需分題，並連同這些分題所需的資料一併加入。暫時只在預覽版提供。 -->

- **Write a DRQ with no paper, in preview.** In the studio's DRQ tab, "Put it in" now starts on "No paper: write it
  here". The plan, the DRQ and every change stay in that tab and are saved with the topic, so you can close the app and
  go on later. Each topic in the list says how far it is, and whether its DRQ is in your 題庫. When it is ready, keep it
  in 題庫 or add it to a paper. With no article, describe the DRQ you want instead. In preview builds only for now.
  <!-- zh: **毋須試卷也可擬寫資料回應題（預覽）。** 在擬題工作室的 DRQ 分頁，「放入」現預設為「不放入試卷：在此擬寫」。計劃、題目及每次修改都留在該分頁，並隨題材儲存，關閉程式後可繼續。題材清單會顯示每個題材的進度，以及其 DRQ 是否已存入題庫。完成後可存入題庫或加入試卷。沒有報道時，可直接說明想要的 DRQ。暫時只在預覽版提供。 -->

- **Keep an AI-written DRQ in your 題庫, in preview.** A finished DRQ's card now has "Keep in my 題庫": the whole
  question, its Sources, answers and marking scheme are saved in your question bank without going into a paper. Undo is
  on the notice. If you change the DRQ and keep it again, the saved copy is updated, unless you edited that copy
  yourself: then the new version goes in beside it. In preview builds only for now.
  <!-- zh: **把 AI 擬寫的資料回應題存入題庫（預覽）。** 完成的資料回應題卡現有「存入我的題庫」：整條題目連同資料、答案及評卷參考會直接存入題庫，毋須放入試卷，並可在通知中復原。修改後再次存入會更新題庫內的副本；如你曾自行修改該副本，新版本會另存一份。暫時只在預覽版提供。 -->

- **Several DRQs in progress, in preview.** What happened is now saved by itself as a topic. "Topics" in the
  tab's header opens, renames or deletes one, with Undo, and "New topic" starts another. Up to 30 are kept on this
  computer; at 30 the app asks which to delete and never drops one by itself. An article's text, headline and link are
  never saved, so reading a topic again, or using a new figure, asks for the article's text once more. In preview
  builds only for now.
  <!-- zh: **可同時處理多個 DRQ（預覽）。** 「事件經過」現會自動儲存為題材。在分頁頂部的「題材」可開啟、重新命名或刪除題材（可復原），按「新題材」則可另開一個。這部電腦最多保留 30 個；滿 30 個時，程式會請你選擇刪除哪一個，不會自行刪除。報道的文字、標題及連結不會儲存，因此重新整理題材或加入新數字時，需要再次加入報道文字。暫時只在預覽版提供。 -->

- **Use my notes for a DRQ, in preview.** If your DSEcon Mentor account offers "Use my notes", the switch now covers a
  whole DRQ: its plan, its writing and every change you ask for, and it also stands beside "Plan the DRQ" on the DRQ
  page. The reply says how many passages were used, and the credits shown include them. Notes guide the
  questions, answers and marking scheme only: the AI is told never to take a Source, a figure or a view from them, and
  the card warns you if a Source is credited to notes. In preview builds only for now.
  <!-- zh: **擬寫資料回應題亦可參考你的筆記（預覽）。** 如你的 DSEcon Mentor 帳戶提供「使用我的筆記」，這個開關現適用於整條資料回應題：題目大綱、撰寫，以及你要求的每次修改；「DRQ」分頁的「計劃 DRQ」按鈕旁亦有同一開關。回覆會註明參考了多少段筆記，顯示的點數亦已計算在內。筆記只用於題目、答案及評卷參考：AI 已獲指示不得從筆記取用資料、數字或意見；如有資料把筆記列為出處，題目卡會提醒你。暫時只限預覽版。 -->

- **Change any part of an AI-written DRQ by typing, on the paper too, in preview.** The DRQ's card now says how, with
  examples from that DRQ: "Make (c) harder", "Give (b) 5 marks", "Turn Source B into a line chart". It works after you
  accept the DRQ and after you open the paper again: ask in ✦ Write, or press Modify on the question. The new version
  waits on the card until you press Put it in; then only what changed goes into the question, your own edits elsewhere
  stay, and one ⌘Z takes it out. If it would write over something you typed, the card says where first. When you change
  the figures of a DRQ from the news, the Source's printed credit says "(figures changed for this exercise)". When a
  part's marks change, its marking scheme is asked to match. In preview builds only for now.
  <!-- zh: **用文字修改 AI 擬寫的資料回應題任何部分，放入試卷後亦可（預覽）。** 題目卡現會說明做法，並按該題舉例：「把(c)改難一點」、「把(b)改為 5 分」、「把資料B改為折線圖」。接受題目後，以及重新開啟試卷後均可使用：在 ✦ 擬寫中提出，或在該題按「修改」。新版本會先留在題目卡上，按「放入第 n 題」後才放入，而且只放入改動的部分；你在其他地方的修改會保留，按一次 ⌘Z 即可取消。如會覆蓋你自行輸入的內容，題目卡會先指出位置。修改根據新聞擬寫的 DRQ 的數字後，該資料列印的來源會註明「（數字經改動）」。更改分題分數時，會同時要求評卷參考配合。暫時只限預覽版。 -->

- **DRQ, a preview.** In the Question studio, the DRQ tab starts from a real event: paste a link to
  an article (the desktop app reads that one page from your own computer), paste its text, or add a screenshot, and a
  second article or a table if you have one. What happened then sums it up in new words, lists the facts with where
  each comes from and whether it is clear, and suggests one to three syllabus concepts. Beside each fact you see the
  sentence its figures stand in, so a right number on the wrong fact is easy to spot. You can correct all of it, and a
  figure that no source states can't be used. Then press Plan the DRQ: a new worksheet, or a paper you choose, opens
  with the plan in its AI chat, made only from the facts you left as usable. Check it, press Write the DRQ, and accept
  it when you are happy. Articles are never sent for this step or saved; while the app stays open, the finished DRQ is
  checked against them for copied sentences. A plain fact in standard wording ("the unemployment rate rose to 3.9%")
  is not taken for copying. Views the AI made up say "Views written for this exercise" and never name the news
  outlet, and credits print a plain name and date. In preview builds only for now.
  <!-- zh: **DRQ（預覽）。** 擬題工作室新增「DRQ」分頁，由真實事件開始：貼上報道連結（桌面版會在你的電腦上讀取該網頁）、貼上報道文字，或加入截圖；如有第二篇報道或數據表，也可加入。「整理事件」會以新的文字概述事件，列出各項事實、出處及是否清楚，並建議一至三個課程概念。每項事實旁會顯示數字在原文的句子，讓你容易發現數字正確但配錯事實的情況。全部內容都可由你更正；資料來源沒有的數字不可使用。然後按「計劃 DRQ」：新工作紙或你選擇的試卷會開啟，AI 對話中會有只根據可用事實而作的計劃。檢查後按「擬寫題目」，滿意便可接受。這一步不會傳送報道原文，亦不會儲存；程式開啟期間，完成的 DRQ 會與報道核對有否抄錄句子。以慣常寫法陳述的事實（「失業率上升至3.9%」）不當作抄錄。AI 擬寫的意見會註明「意見為本練習而擬寫」，不會列出新聞機構；資料來源只印名稱及日期。暫時只在預覽版本提供。 -->

- **Twin set 變式題, a preview of new questions on the concepts of past-paper questions you went through in class.**
  In the Question studio, the Twin set tab lets you pick several MC questions from the Past paper bank or your own
  papers, shows what each one teaches (its key point, its concept and the trap behind each wrong option) so you can
  correct it or add what you said in class, then writes one new question for each: a new context and new numbers,
  the same concept, with its answer and explanation. You see each original beside its new question with the
  studio's checks (one too close to the original is never offered as finished), accept the ones you want, and build
  a new worksheet from them in your order. In preview builds only for now.
  <!-- zh: **變式題（預覽）：按你在課堂講解過的歷屆試題，擬寫考同一概念的新題目。** 在擬題工作室的「變式題」分頁，你可以從歷屆試題庫或自己的試卷選取多條 MC；系統會先列出每題考的內容（課題要點、概念及每個錯誤選項背後的誤解），讓你修改或補上你在課堂講過的重點，然後為每題擬寫一條新題目：新情境、新數字、同一概念，附答案及解釋。你可以把原題和新題並排比較，查看擬題工作室的檢查結果（與原題太相似的題目不會當作完成），接受想要的題目，再按你的次序建立新工作紙。暫時只在預覽版本提供。 -->

- **A whole data-response question from the ✦ Write chat, in preview.** On a long-question paper, ask for a DRQ in
  the chat ("Write a DRQ on a ferry fare rise"), or just describe one ("four sources on ferry fares and an essay on
  two policies"). The AI first plans it: the sources, the parts, the key point and marks
  of each. Change anything in the plan, then press Write the DRQ. You get the sources as they will print, the parts with their
  marks, the marking scheme, and a Sources & facts tab that says which figures came from you and which are made up.
  Anything that needs your eye stays on the card. Accept puts it on your paper as one step you can undo, with the AI-made label; Try again
  writes another from the same plan. Say what to change in your own words ("Make (c) plainer"): only that is written
  again, the rest stays word for word, and the chat tells you if anything else had to move with it. In preview builds only for now.
  <!-- zh: **在 ✦ 擬寫對話擬寫整條資料回應題（預覽）。** 在長題目試卷的對話中要求一條 DRQ（例如「出一條 DRQ，關於渡輪加價」），或直接描述（例如「用四項資料出一條題，最後比較兩項策略」），AI 會先列出計劃：資料、分題，以及每個分題的課題要點和分數。你可以修改計劃的任何部分，然後按「擬寫題目」。完成後可查看按列印樣式顯示的資料、附分數的分題、評卷參考，以及「資料與事實」分頁，列明哪些數字由你提供、哪些屬虛構。需要你留意的地方會一直顯示在卡片上。按「接受」便會一次過加入試卷（可一步復原），並附 AI 製作標籤；「再試一次」會按同一計劃重新擬寫。你也可以用自己的說法提出修改（例如「把(c)寫得淺白一點」）：AI 只會重寫該部分，其餘逐字不變；如有其他部分須一併改動，對話會逐一列明。暫時只在預覽版本提供。 -->

### Changed

- **A DRQ's plan and card are plainer, in preview.** The plan is set out like the printed question, and the card is as
  plain as a past paper question's: one line on top, the paper, and what to check in plain words. In preview builds only
  for now.
  <!-- zh: **資料回應題的計劃及題目卡更簡潔（預覽）。** 計劃按題目列印的樣子排列；題目卡亦與歷屆試題一樣簡潔：頂部一行、試卷內容，以及以文字列出的檢查事項。暫時只在預覽版提供。 -->

### Fixed

- **AI diagrams for "which is the new equilibrium point?" show every point.** When the options were Ea, Eb, Ec and Ed (or
  just A to D), the diagram could leave those points out, so the question could not be answered. Every point an option
  names is now printed, and a diagram that misses one is drawn again. The curves are evenly spaced and clear of the axes,
  each point's name stands clear of the lines, and there are no shift arrows when a curve is shown on both sides of the
  original.
  <!-- zh: **「新的均衡點在哪裡？」的 AI 圖表現會標示所有點。** 以往選項為 Ea、Eb、Ec、Ed（或只有 A 至 D）時，圖上可能漏去這些點，令題目無法作答。現在選項提及的每一點都會印出，漏了會重新繪畫。曲線間距平均，不會碰到座標軸，各點名稱不會與曲線重疊；若原來的曲線左右兩邊都有移動後的曲線，便不會畫上移動箭嘴。 -->

- **A whole DRQ picked as the reference, with nothing typed, plans a DRQ, in preview.** In ✦ Write it used to plan an
  ordinary long question. The plan still waits for Go, and MC, LQ or DRQ can be changed on it. In preview builds only
  for now.
  <!-- zh: **以整條資料回應題作參考而沒有輸入文字時，會計劃一條資料回應題（預覽）。** 在 ✦ 擬題中，以往會計劃成普通長題目。計劃仍會等你按「開始」，亦可在計劃卡上改選 MC、LQ 或資料回應題。暫時只在預覽版提供。 -->

## 1.0.5 — 2026-12-28

### Added

- **Ready for HKEAA's Sample Paper (2025).** The past paper bank will soon have the new questions of the sample paper for the
  exam from 2028. This version shows and prints them as "Sample Paper (2025)", a paper of its own in By year, never as the
  2025 exam.
  <!-- zh: **可顯示考評局的樣本試卷（2025）。** 歷屆試題庫即將加入 2028 年起考試的樣本試卷新題目。這個版本會把它們顯示及列印為「樣本試卷（2025）」，在「按年份」中自成一份，不會當作 2025 年的考試。 -->

- **Get Encrypted cloud going again if DSEcon Mentor goes back to a backup.** If DSEcon Mentor ever has to restore an
  older backup, Encrypted cloud stops instead of taking in old papers. Settings → Storage now has "Re-publish from this
  computer". It puts your papers back in the cloud copy and keeps what is there too; if a paper differs, you get both
  versions. A paper you deleted recently may come back. You allow it on the website first, and your other computers may
  each ask you to do it once. A save made just after such a restore can no longer be mixed up with an older file.
  <!-- zh: **DSEcon Mentor 還原備份後，可讓「加密雲端」重新運作。** 如 DSEcon Mentor 需要還原較舊的備份，「加密雲端」會停止同步，不會取用舊試卷。「設定 → 儲存位置」現有「從這部電腦重新發佈」：把你的試卷放回雲端副本，同時保留雲端現有的試卷；如同一份試卷內容不同，兩個版本都會保留。你最近刪除的試卷可能會再次出現。你需要先在網站上允許，其他電腦亦可能各要求你做一次。還原後隨即儲存的試卷，亦不會再與舊檔案混淆。 -->

### Changed

- **Data-response questions look like the rest of the app.** In a question's panel, Sources are now plain lines
  instead of green cards.
  <!-- zh: **資料回應題的外觀與程式其他部分一致。** 題目面板中的資料現以簡單的一行顯示，不再是綠色方格。 -->

- **Turning Encrypted cloud off also ends its sign-in.** "Turn off on this computer" now tells DSEcon Mentor to end the cloud
  sign-in this computer used, instead of leaving it valid. If DSEcon Mentor can't be reached, the app says so and where to
  end it. Your papers and the cloud copy are kept, as before.
  <!-- zh: **關閉「加密雲端」時，會同時結束它的登入。** 「在這部電腦關閉」現會通知 DSEcon Mentor 結束這部電腦的雲端登入，不再讓它保持有效。如未能連上 DSEcon Mentor，程式會告訴你，並說明在哪裏結束。你的試卷和雲端副本會照舊保留。 -->

- **On Windows, a saved AI key stays on the computer where you typed it.** On some school networks, saved keys travelled with
  your Windows account to every computer you signed in to. Keys you have already saved are moved over by themselves on the
  first computer where you open this version. If you use a second computer, the app tells you there that the key is gone and
  asks you to type it once more. The DSEcon Mentor sign-in works the same way.
  <!-- zh: **在 Windows 上，已儲存的 AI API key 只會留在你輸入它的那部電腦。** 在部分學校網絡，已儲存的 API key 會隨你的 Windows 帳戶帶到你登入的每部電腦。你已儲存的 API key 會在你首次開啟這個版本的電腦上自動轉存。如你使用另一部電腦，程式會在那裏告訴你 API key 已不在，並請你再輸入一次。DSEcon Mentor 的登入亦一樣。 -->

- **A reply that is cut off part-way is no longer asked for twice.** If the connection drops while AI is answering, the part
  that arrived may already be charged. The app now stops, says so and offers Try again, instead of asking for the whole reply
  again by itself.
  <!-- zh: **AI 回應中途中斷時，不會再自動重複要求。** AI 回應期間如連線中斷，已收到的部分可能已經計費。程式現會停下並說明情況，由你決定是否按「再試一次」，不會自行重新要求整個回應。 -->

- **Typing in a long paper is quicker.** Each key now redraws only the question you are typing in. Before, the frame
  around every question, every header and footer, and every page in the side rail were redrawn too.
  <!-- zh: **在長試卷中輸入文字更快。** 現在每次按鍵只會重新繪製正在輸入的題目；以往每條題目的外框、所有頁首頁尾及側欄的每一頁縮圖都會一併重新繪製。 -->

- **A new Custom AI address asks for its own key.** If you change the server address of your Custom AI, the key saved for
  the old address is never sent to the new one. Paste the new address's key, or change the address back to use the saved one.
  <!-- zh: **更改自訂 AI 的位址後，會要求新的 API key。** 更改自訂 AI 的伺服器位址後，為舊位址儲存的 API key 不會傳送到新位址。請貼上新位址的 API key，或改回原來的位址以繼續使用已儲存的 API key。 -->

- **AI asks before it uses your own paid key.** When DSEcon Mentor ends your sign-in, AI used to move to your own saved key
  by itself. Now it waits: sign in again, or choose your own key. Signing out yourself works as before.
  <!-- zh: **使用你自己的收費 API key 前，AI 會先詢問。** 以往 DSEcon Mentor 結束你的登入後，AI 會自行改用你已儲存的 API key。現在會先等待：你可重新登入，或選擇使用自己的 API key。自行登出的做法不變。 -->

### Fixed

- **No false mark warning when a mark is printed before a part's last sub-part.** Where one mark after (ii) is for
  (i) and (ii) together and (iii) has its own (DSE 2013 Paper 2 Q14(a)), the two marking schemes are now added up
  before they are compared with it. A total that is really wrong still warns, and the warning names both sub-parts.
  <!-- zh: **分數印在分題最後一個小分題之前時，不再誤報分數不符。** 若 (ii) 後印出的分數是 (i) 及 (ii) 合共的分數，而 (iii) 另有分數（DSE 2013 Paper 2 第 14(a) 題），現會先把兩個評分方案相加，才與該分數比較。總分確實有誤時仍會提示，並列明兩個小分題。 -->

## 1.0.4 — 2026-12-28

### Changed

- **Settings → AI says more fully what is sent to AI services.** It now names pictures as well as text, covers every AI
  feature and not only translation, and says that DSEcon Mentor credits also send some text to TypeSafe when you tag
  topics or use the AI chat. What the app sends has not changed, only the words that describe it.
  <!-- zh: **「設定」→「AI」更完整說明會傳送甚麼內容到 AI 服務。** 現會註明除文字外亦可能傳送圖片，並涵蓋所有 AI 功能，不再只提及翻譯；亦說明使用 DSEcon Mentor 點數標記課題或使用 AI 對話時，部分文字會傳送到 TypeSafe。程式傳送的內容沒有改變，只是說明更清楚。 -->

### Fixed

- **Ask ✦ for a long question on "P = MC" and you get a long question.** "MC" for marginal cost was read as "multiple
  choice", so a request for a long question could come back as an MC. The type you name now always wins. When "MC" could
  mean either, ✦ asks which you want before spending anything. "Turn it into an LQ" now writes a new one like it and
  leaves the original as it is.
  <!-- zh: **向 ✦ 要一條關於「P = MC」的長題目，得到的就是長題目。** 以往邊際成本的「MC」會被當作選擇題，要求長題目時可能得到 MC。現在以你指明的題型為準；如「MC」兩種意思都有可能，✦ 會先問你想要哪一種，才使用點數。「改成 LQ」現會仿照原題另寫一條，原題維持不變。 -->

- **A paper that can't be saved is never lost when you leave it.** If saving failed (the disk was full, or a folder
  was busy) and you opened another paper, those edits were gone. Econ Studio now keeps them, says so, and
  offers "Try saving again" and "Go back to it"; closing the app asks first. It also tries again by itself while you
  work. If the paper was changed some other way meanwhile, both versions are kept. Going home from a paper that can't be
  saved now says why it stays open.
  <!-- zh: **離開未能儲存的試卷，內容不會遺失。** 以往如儲存失敗（例如磁碟已滿或資料夾正被使用）而你開啟另一份試卷，該次修改便會遺失。現在 Econ Studio 會保留這些修改並提示你，可按「再試一次儲存」或「返回該試卷」；關閉程式前亦會先詢問。編輯期間程式亦會自動再試。如該試卷同時在其他地方有改動，兩個版本均會保留。如試卷未能儲存而你想返回主頁，程式現會說明試卷為何繼續開啟。 -->

- **A paper that can't be shown no longer blanks the whole window.** You now get a short message with a way back to your
  papers. The saved paper stays as it was, and edits not saved yet are kept as a separate copy.
  <!-- zh: **無法顯示的試卷不會再令整個視窗變成空白。** 現在會顯示簡短訊息，可返回試卷列表；已儲存的試卷維持不變，未儲存的修改會另存為副本。 -->

- **Worksheet files from someone else are checked as they open.** A damaged or badly made .json, backup or Word file
  can no longer stop the app, stop your list of papers from showing, or fetch pictures from the internet. Words are never
  changed; only values that can't be used are left out. Very large compressed files are refused with a message.
  <!-- zh: **開啟他人提供的檔案時會先檢查。** 已損壞或格式不正確的 .json、備份檔或 Word 檔，不會再令程式停止、令試卷清單無法顯示，或從互聯網下載圖片。文字內容不會更改，只會略去無法使用的數值。解壓後過大的檔案會拒絕開啟並提示。 -->

- **Undo on an AI change only undoes that change.** If you had edited the question since, Undo in the chat or on
  "Rewrite" could take your own edit out too. Deleting a studio chat, or opening another one, now also stops the
  request it was still making, so no more credits are used for it.
  <!-- zh: **復原 AI 修改時，只會復原該次修改。** 以往如你其後曾修改該題，在對話或「改寫」按「復原」可能會一併移除你的修改。另外，刪除擬題工作室的對話或開啟另一個對話，現在會停止尚在進行的要求，不會再為此使用點數。 -->

- **The answer key for spreadsheets opens safely.** An answer written like a spreadsheet formula is now shown as
  text, never run.
  <!-- zh: **以試算表開啟答案檔更安全。** 寫法與試算表公式相同的答案現會顯示為文字，不會執行。 -->

- **Your folders on the start screen stay when their file can't be read for a moment.** The desktop app used to start
  again with no folders. It now leaves the file alone and tries again.
  <!-- zh: **開始畫面的資料夾檔案一時無法讀取時，資料夾不會消失。** 以往桌面版會當作沒有資料夾。現在會保留該檔案並稍後再試。 -->

- **Encrypted cloud keeps going, and tells you what really happened.** It no longer waits for ever when Wi-Fi drops
  without a word, and work in Settings → Storage can't get in the way of a sync. Your last changes are sent when you leave
  the window or close the app, and a long spell of typing is saved to the cloud every few minutes. If the line drops
  while you change your password, backup code or key, it finds out whether the change was made, instead of saying
  "Nothing was changed". The notice now changes with the reason: full, signed out, or a new password needed.
  <!-- zh: **加密雲端更可靠，並會如實說明情況。** Wi-Fi 突然中斷時，不會再無了期等候；在「設定 → 儲存位置」的操作亦不會影響同步。離開視窗或關閉程式時，會先傳送最後的修改；長時間不停輸入時，每隔數分鐘亦會儲存到雲端。更改密碼、備用復原碼或金鑰期間如斷線，會查明更改是否已完成，不會再誤稱「沒有任何改動」。提示亦會按原因更新，例如空間已滿、已登出或需要新密碼。 -->

- **Adding a computer to Encrypted cloud is quicker and can be interrupted.** Each paper is downloaded once instead of
  twice, and if the first sync is cut short it goes on from where it stopped while the app stays open. When your cloud
  space is full, papers from your other computers still arrive.
  <!-- zh: **加入新電腦到加密雲端更快，亦可中途停止。** 每份試卷只會下載一次，不再下載兩次；首次同步如中途停止，只要程式仍開啟，便會從停下之處繼續。雲端空間已滿時，仍可收到其他電腦的試卷。 -->

- **A paper you delete forever stays deleted.** If you moved a paper to Trash and deleted it forever before the next sync,
  it came back. Your other computers now move it to their Trash.
  <!-- zh: **永久刪除的試卷不會再次出現。** 以往如把試卷移到垃圾桶並在下次同步前永久刪除，該試卷會重新出現。現在不會，其他電腦則會把它移到垃圾桶。 -->

- **Encrypted cloud says so when it can't start.** If this computer's keychain refused the key when the app opened, syncing
  stopped without a word until the next start. You now see why, with "Try again".
  <!-- zh: **加密雲端未能啟動時會提示。** 以往如開啟程式時鑰匙圈拒絕提供金鑰，同步會停止而沒有任何提示。現在會說明原因，並可按「再試一次」。 -->

- **A paper missing from the start screen is found again.** If the desktop app was cut off at the wrong moment, a paper
  could stay on the disk but not in the list. The app now looks for such papers each time it starts.
  <!-- zh: **找回在開始畫面消失的試卷。** 以往桌面版如在不適當的時刻中斷，試卷檔案可能仍在磁碟上，卻不在清單內。現在每次啟動都會檢查並重新列出這些試卷。 -->

- **On Windows, starting Econ Studio twice shows the window you already have.** Two copies used to open, and each could
  save its own version of the same paper over the other's.
  <!-- zh: **在 Windows 再次啟動 Econ Studio 時，會顯示已開啟的視窗。** 以往會開啟兩個程式，各自儲存同一份試卷的不同版本，互相覆蓋。 -->

- **The desktop window recovers and stays on the app.** If macOS shuts down the page to save memory, it loads again
  instead of staying white. A link dropped on the window no longer replaces the editor. If the app stops responding
  while it asks about unsaved work, closing the window a second time closes it.
  <!-- zh: **桌面版視窗會自行恢復，亦不會離開程式。** 如 macOS 為節省記憶體而關閉頁面，現會重新載入，不再停留在空白視窗。把連結拖放到視窗，不會再取代編輯畫面。如程式在詢問是否儲存時停止回應，再次關閉視窗便可離開。 -->

- **Your sync folder is not forgotten when its settings can't be read for a moment.** The desktop app used to treat that
  as no folder chosen, and could save over the setting.
  <!-- zh: **同步資料夾的設定一時無法讀取時，不會再被遺忘。** 以往桌面版會當作沒有選擇資料夾，並可能覆蓋該設定。 -->

- **Importing a PDF or pasted text no longer hangs on long runs of numbers.** A table cell with about forty digits in a
  row, or a very long line of figures, could freeze the import for good.
  <!-- zh: **匯入 PDF 或貼上文字時，不會再因一長串數字而停頓。** 以往如表格內某一格有約四十個連續數字，或某一行數據很長，匯入可能會一直沒有反應。 -->

- **Small privacy fixes.** An email address typed in feedback is left out of a public GitHub report. "Forget" on an AI key
  says so if the keychain kept the key. "Reset all" in the past paper bank's Arrange view asks first in the desktop app too.
  <!-- zh: **私隱及其他小修正。** 在意見回饋輸入的電郵地址，不會寫入公開的 GitHub 報告。移除 AI key 時，如鑰匙圈未能移除，程式會提示。歷屆試題庫「排列」檢視的「全部還原」，在桌面版亦會先詢問。 -->

- **What you type while an update installs is saved before the restart.** After "Restart to update", anything typed in the
  few seconds before the app closed could be lost. It is now saved first, and if it can't be saved the app stays open.
  <!-- zh: **安裝更新期間輸入的內容，會先儲存才重新啟動。** 以往按「重新啟動以更新」後，在程式關閉前數秒內輸入的內容可能會遺失。現在會先儲存；如無法儲存，程式會保持開啟。 -->

- **One very large paper no longer stops Encrypted cloud.** A paper over 25 MB (usually many page scans) made every sync
  end at that paper with a "failed a safety check" message, so the papers after it were never saved to the cloud. Now
  only that paper stays on its computer, Settings → Storage names it and says why, and all the others sync.
  <!-- zh: **一份過大的試卷不會再令加密雲端停止同步。** 以往如有試卷超過 25 MB（通常是有很多掃描頁），每次同步都會在該試卷停止並顯示「未能通過安全檢查」，其後的試卷便不會上載。現在只有該試卷留在本機，「設定」→「儲存」會列出它並說明原因，其他試卷照常同步。 -->

- **Opening a worksheet file never replaces the paper you already have.** If you opened an older .json of a paper you had
  kept working on, or a colleague's edited copy of it, the file took the place of your saved paper. The file now opens
  as a separate paper, with "(from file)" in its name, and yours is not changed. A file that is the same as your saved
  paper simply opens that paper.
  <!-- zh: **開啟工作紙檔案，不會再取代你已有的試卷。** 以往如開啟同一份試卷較舊的 .json，或同事修改過的版本，你已儲存的試卷會被該檔案取代。現在檔案會開啟為另一份試卷，名稱加上「（來自檔案）」，原有的一份不變。如檔案與你已儲存的試卷相同，則直接開啟該試卷。 -->

- **A paper that could not be read once is no longer removed from your computer.** If a paper's file was busy or damaged
  at the moment you opened it, the desktop app said it was gone and deleted the file. It now says the paper could not be
  opened and leaves the file and its place in the list as they are, so you can try again. Duplicate and Download say when
  they could not read a paper, too.
  <!-- zh: **試卷一時無法讀取時，不會再從電腦移除。** 以往如開啟試卷時其檔案正被使用或已損壞，桌面版會顯示試卷已不存在並刪除檔案。現在只會提示無法開啟，檔案及其在清單的位置均保持不變，可稍後再試。建立副本及下載時如無法讀取試卷，亦會提示。 -->

## 1.0.3 — 2026-12-25

### Fixed

- **Word files of data-response questions open again.** A Word file with a framed Source in it was written with a fault
  that can stop Word from opening it. Export the paper again to get a good file. PDFs and your saved papers were never affected.
  <!-- zh: **資料回應題的 Word 檔案可正常開啟。** 以往含有加框資料的 Word 檔案有錯誤，可能令 Word 無法開啟。請重新匯出試卷，即可取得正常的檔案。PDF 及已儲存的試卷不受影響。 -->

## 1.0.2 — 2026-12-24

### Added

- **Take a whole data-response question from the past paper bank, or only some of its parts.** One button takes the
  whole question, and the letters beside it take only the parts you want. A part now brings only the Sources it needs,
  not all of them, and every Source keeps its letter. Parts already in your paper cannot be added twice, and you are
  told when a part uses the answer to an earlier one.
  <!-- zh: **從歷屆試題庫加入整條資料回應題，或只加入部分分題。** 可一按加入整條題目，或在旁邊選取所需分題。只選部分分題時，現在只會加入這些分題所需的資料，不再加入全部資料，而資料的字母維持不變。試卷已有的分題不會重複加入；如分題會用到前面分題的答案，亦會提示你。 -->

- **See the real question a draft is close to, beside the draft.** When ✦ Write says a long question is very close to a
  real one, the question's name is now a button. It opens that question next to your draft, each with its tables or
  diagrams, parts, marks and marking scheme, so you can compare the two; in a narrow window one stands under the other.
  It works for past paper questions and your own, and for MC drafts with the same warning. It is only for reading:
  close it and you are back where you were, with nothing changed. If the question can't be loaded, it says why.
  <!-- zh: **草稿與真實題目相似時，可並排比較。** 當 ✦ 擬題提示一條長題目與真實題目非常相似，該題的名稱現在是一個按鈕。按下後，該題會與你的草稿並排顯示，兩者均附表格或圖、分題、分數及評卷參考，方便比較；視窗較窄時則上下排列。歷屆試題和你自己的題目都適用，有同樣提示的 MC 草稿亦可使用。這裏只供閱讀：關閉後會返回原來位置，不會更改任何內容。如未能載入該題，會說明原因。 -->

- **Whole data-response questions in the past paper bank, by year.** In Past paper bank 歷屆試題庫 → By year, the new
  LQ switch lists HKDSE data-response questions as printed: every Source with its letter and caption, every part, and
  HKEAA's marks and marking scheme. Add the whole question, or tick only the parts you want; the Sources they need come
  along. Parts already in your paper are marked.
  <!-- zh: **歷屆試題庫可按年份加入整條資料回應題。** 在歷屆試題庫 →「按年份」，新增的 LQ 選項會列出 HKDSE 的資料回應題，與試卷所印一樣：每項資料連字母及標題、每個分題，以及考評局的分數和評卷參考。可加入整條題目，或只剔選所需分題，並連同所需資料一併加入。工作紙已有的分題會標示出來。 -->

- **Every long question by year, in the bank and in the reference picker.** Choose LQ and By year together: a year
  lists all its long questions in number order. A question whose parts are filed under different topics shows them
  together under its number, and data-response questions show whole. This works in Past paper bank 歷屆試題庫, in the
  editor's 題庫 tab and when you choose a past paper question as a reference, where LQ used to send you back to By
  topic. The picker also opens again on MC or LQ, whichever you chose last, and
  shows clearly which of By topic and By year is on. **Marks ≤** works by year too.
  <!-- zh: **題庫及選擇參考題目時，均可按年份瀏覽所有長題目。** LQ 與「按年份」現可一併選用：每個年份按題號列出全部長題目。分題屬不同課題的題目，會在同一題號下一併列出；資料回應題則整條顯示。歷屆試題庫、編輯器的「題庫」分頁，以及選擇歷屆試題作參考時均適用；以往在選擇參考題目時按 LQ，會跳回「按課題」。再次開啟選擇視窗時，亦會保留你上次所選的 MC 或 LQ，並清楚顯示現正「按課題」還是「按年份」。**分 ≤** 亦可按年份使用。 -->

### Changed

- **Data-response questions are easy to find in My questions 題庫.** Their rows now say DRQ and how many parts they
  have, instead of LQ. A DRQ with only one part shows that part's own words, not the opening line every DRQ starts with.
  <!-- zh: **在題庫更容易找到資料回應題。** 題目列現會標明「資料回應題」及分題數目，不再只寫 LQ。只有一個分題的資料回應題會顯示該分題的文字，而不是每條資料回應題都相同的開首句。 -->

### Fixed

- **"Make a 中文 version" shows for a diagram whose 中文 labels are still English.** If a label's 中文 only repeated the
  English word ("Firms" in both), the button on the diagram's bar was missing, although "Fill 中文" would translate it.
  The button now shows and counts those labels. A label whose 中文 holds different English is still left as you typed it.
  <!-- zh: **圖中的中文標籤仍是英文時，會顯示「製作中文版」。** 如標籤的中文只是重複英文字詞（兩邊都是 Firms），圖表工具列以往不會出現這個按鈕，雖然「填寫中文」會翻譯它。現在按鈕會出現，並計入這些標籤。如中文標籤是另一些英文字詞，仍會保留你輸入的內容。 -->

- **The last line of a marking scheme stays inside its card.** On some long questions in the past paper bank and the
  reference picker, a last line such as "max: 2" hung over the bottom edge of the white card.
  <!-- zh: **評卷參考的最後一行不再超出題目卡。** 在歷屆試題庫及選取參考題目時，部分長題目的最後一行（例如「最高：2」）會超出白色題目卡的下緣，現已修正。 -->

- **A new Source no longer repeats a letter.** In a question whose Sources are C and D, or A and C after you deleted B,
  "Source" now adds the next letter after the last one instead of a second C.
  <!-- zh: **新增資料時字母不再重複。** 如題目只有資料C及D，或刪去資料B後餘下資料A及C，按「資料」加入時會順着最後一個字母編排，不會再出現兩個資料C。 -->

- **Fill no longer writes over English you typed in the 中文 box.** If the 中文 box holds English that differs from the
  English box, or the two boxes are mixed up (Chinese under English), "Fill 中文" used to replace your words with a
  translation. It now leaves them. Fill says how many such boxes it left and marks them, Export's paper check lists
  them, and a side-panel field says "check 中文" or "check languages". A 中文 box that only repeats the English box is
  still filled. To replace one on purpose, use "Re-translate 中文".
  <!-- zh: **填寫功能不再覆蓋你在中文欄輸入的英文。** 如中文欄的英文與英文欄不同，或中英文放錯欄（英文欄內是中文），「填寫中文」以往會用譯文取代你的文字；現在會保持原樣。填寫後會說明保留了多少個這類中文欄並標示出來，匯出前的試卷檢查會逐一列出，右側面板的欄位亦會顯示「檢查中文欄」或「檢查中英文」。只重複英文欄內容的中文欄仍會照常填寫。如確實要取代，可使用「重新翻譯中文」。 -->

- **Paper codes and web addresses are no longer counted as untranslated.** A new mock paper said it had one untranslated
  text, its footer's paper code, and nothing could clear it. Paper codes, web and email addresses and option labels such
  as "(i), (iii)" now count as the same in both languages. A copy of the English left in the 中文 box is still counted. So
  are names typed the same in both (such as "Peter"), which the app cannot tell from ordinary words.
  <!-- zh: **試卷編號及網址不再算作未翻譯文字。** 新的模擬試卷會顯示有一項未翻譯文字（頁尾的試卷編號），而且無法清除。現在試卷編號、網址、電郵地址及「(i), (iii)」等選項標號，均視為中英文相同。遺留在中文欄的英文副本仍會計算；中英文輸入相同的人名或名稱（例如「Peter」）亦然，因為程式無法把它們與一般英文字詞分辨。 -->

- **"The same question, but change the numbers" now does exactly that.** Pick a question in "Pick a question to write
  like" and ask ✦ Write for it with new numbers ("New long question. Yeah, but change the number."). The new question
  keeps the original's situation, parts, marks and wording, changes its figures, and works out the marking scheme from
  the new ones. Before, a short message like this could give a question on another topic, such as elasticity. A picked
  question now sets the topic unless you name another one, and "like this" means the question you picked, not the draft
  the chat wrote last. This works for long questions and MC, in English and Chinese.
  "A new question like this" still gives a new situation, never a copy.
  <!-- zh: **「同一題，但改數字」現在會照做。** 在「選一條題目作參考」選一條題目，再叫 ✦ 擬題改數字（例如「出一條新長題目，不過改數字」），新題目會保留原題的情境、分題、分數和字眼，只更改數字，並按新數字重新計算評卷參考。以往這類簡短要求有時會寫出另一個課題（例如彈性）的題目；現在除非你指明其他課題，否則一律跟從所選題目的課題；「仿照這題」也是指你所選的題目，而不是對話中最後擬寫的草稿。長題目和 MC、英文和中文都適用。「出一條類似的新題目」則仍會寫出新情境，不會抄原題。 -->

- **Encrypted cloud no longer stops for good after a dropped connection.** If the connection dropped just as an upload
  finished while more papers were waiting, that computer could refuse its own upload and never sync again, saying "The
  cloud copy failed a safety check". That can't happen any more. A computer already stuck starts syncing again by itself
  after this update, as long as the paper it was uploading hasn't been changed since. If the message stays, open
  Settings → Storage, turn Encrypted cloud off on this computer, then turn it on again with your Cloud storage password
  or backup code (have one ready first). Your papers stay, and a paper that differs from the cloud's is kept in both
  versions.
  <!-- zh: **「加密雲端」不會再因連線中斷而永久停止同步。** 以往如有多份試卷等候上載，而連線剛好在其中一份完成時中斷，該電腦可能會拒絕自己上載的內容，之後一直無法同步，並顯示「雲端副本未能通過安全檢查」。現已修正。已受影響的電腦更新後會自動恢復同步，前提是當時上載的試卷其後沒有修改。如訊息仍然出現，請開啟「設定」→「儲存」，在這部電腦關閉「加密雲端」，再以雲端儲存密碼或備用碼重新開啟（請先準備好其中一項）。你的試卷會保留；與雲端不同的試卷，兩個版本都會保留。 -->

- **One mark for several sub-parts is checked against the whole part.** When a paper prints one "(10 marks)" after (iii)
  for (i) to (iii) together, the past paper card, the paper check, the AI quality check and the question's panel used
  to compare it with (iii)'s marking scheme alone and warn. Now they add up the whole part. If the marking scheme says
  "Maximum for (b) is 10 marks", its points may add up to more. You still get a warning when the marks really differ.
  <!-- zh: **數個小題共用一個分數時，會按整個分題檢查。** 試卷在 (iii) 之後只印一個「(10 分)」，代表 (i) 至 (iii) 合共的分數；以往歷屆試題卡、試卷檢查、AI 質素檢查和題目面板只會用 (iii) 的評卷參考比較，因而錯誤提示。現在會計算整個分題。如評卷參考列明「(b) 部最高可得 10 分」，要點的分數可以多於 10 分。分數真的不符時，仍會提示。 -->

- **"Not yet" stays on a topic until a question covers it.** In "Pick a question to write like", adding one
  question without a topic tag used to clear every "Not yet" badge on its tab. Now each badge goes only when the paper
  has a question on that topic: an MC question for the MC tab, a long question for the LQ tab. Interest and Types of
  Expansion follow the same rule; they used to lose the badge as soon as any other topic was covered.
  <!-- zh: **有題目涵蓋課題之前，「未有」會一直保留。** 在「選一條題目作參考」中，以往只要加入一條沒有課題標籤的題目，該分頁上所有「未有」便會消失。現在要試卷中有題目屬於該課題，該課題的「未有」才會消失：MC 分頁看 MC 題，LQ 分頁看長題目。「利息」和「擴張與結合」亦一樣；以往只要涵蓋了任何其他課題，這兩個課題的「未有」便會消失。 -->

## 1.0.1 — 2026-12-23

### Added
- **Save a worksheet's settings and start the next one from them.** After an export, Econ Studio offers to save how
  the worksheet looks: its watermark, header, footer, page, fonts, spacing, section headings, versions, cover and
  answer key style. Next time, pick it under Start with in New worksheet: the new paper opens with everything set and
  no question copied, and the words that change (the title, the topic or quiz number in the header) are there to type
  over. In Setup → Saved settings you can also save, use, rename, update or delete them, choose one to start every new
  worksheet with, and turn the offer off. Changing a worksheet never changes the saved settings unless you press
  Update. They stay on this computer; they are not in backups, the sync folder or Encrypted cloud.
  <!-- zh: **儲存工作紙的設定，下一份直接沿用。** 匯出後，Econ Studio 會詢問是否儲存這份工作紙的外觀：浮水印、頁首、頁尾、頁面、字型、行距、部分標題、版本、封面及評卷參考格式。下次在「新增工作紙」的「開始方式」選用，新工作紙便會套用全部設定，而且不會複製任何題目；每次不同的文字（標題、頁首的課題或小測編號）可即時改寫。你也可以在「頁面設定 → 已存設定」儲存、套用、重新命名、更新或刪除，選一組作為新增工作紙的預設，以及關閉匯出後的詢問。更改工作紙不會影響已存設定，除非你按「更新」。這些設定只儲存在這部電腦，不包括在備份、同步資料夾或加密雲端內。 -->

- **Gemini Helium to choose from.** In Settings → AI, Google Gemini and OpenRouter now offer Gemini Helium, Google's
  newest Gemini model. It costs the same as Gemini 4 Hydrogen and, in our tests, used fewer credits for the same work.
  The default is unchanged.
  <!-- zh: **新增 Gemini Helium 模型選擇。** 在「設定 → AI」，Google Gemini 和 OpenRouter 新增 Gemini Helium（Google 最新的 Gemini 模型）。價格與 Gemini 4 Hydrogen 相同，在我們的測試中做同樣的工作用的點數較少。預設模型不變。 -->

- **A long question the AI drafts comes with answer lines.** When ✦ Write drafts a long question (or Draft this
  question writes one), each part now gets dotted answer lines under it, scaled to its marks (1 mark → 4 lines,
  4 marks → 8, 8 marks → 14), on any worksheet, as a long question copied from the past paper bank does. Before,
  only a Question-Answer Book got them. Change or remove them as any other answer lines. A Paper 1 still gets none.
  <!-- zh: **AI 擬寫的長題目會附上答題線。** ✦ Write 擬寫長題目（或「擬寫這條題目」寫出長題目）時，每個分題下面都會有點線答題空間，行數按分數而定（1 分 → 4 行，4 分 → 8 行，8 分 → 14 行），在任何工作紙上都會加上，與從歷屆試題庫複製的長題目一樣。以前只有試題答題簿才會加上。答題線可以像其他答題線一樣修改或刪除。Paper 1 仍然不會加上。 -->

- **✦ Write can lay out a marking scheme, not just reword it.** When ✦ Write writes a long question's answer, or
  you ask it to change one ("Part (b): give several possible answers, max 2 marks each"), it can now build the
  marking scheme the way the editor holds one: groups with a heading, "Any ONE of the following", "max: 2",
  "2@", "Mark the FIRST … only", "/" for other wordings and OR for another approach. The model answer stays as
  one student's answer in sentences, not a list of options. The marks are checked before you see them (each
  group's max, each part's total). A change shows the part as it is now and after the change on one card;
  Accept replaces only that part, and Undo puts it back. A part whose scheme has levels, EC or its own diagram
  is left to Modify as before.
  <!-- zh: **✦ Write 可以編排評分準則，不只是改字眼。** ✦ Write 為長題目撰寫答案，或你要求修改答案時（例如「(b) 要列出幾個可能的答案，每個最高 2 分」），現在可以按編輯器本身的格式編排評分準則：附標題的組別、「以下任何一項」、「最高：2」、「2@」、「只批閱首…項」、以「/」列出其他寫法，以及以「或」列出另一種答法。建議答案仍是一位考生以句子寫出的答案，不會變成選項清單。你看到之前，分數已經核對（每組的最高分及每個分題的總分）。修改會在同一張卡片上顯示該分題現時及修改後的內容；按「接受」只會取代該分題，按「復原」可還原。評分準則有等級、有效傳意或附圖的分題，仍交由「修改」處理。 -->

- **✦ Write can write the answer for a question that has none.** Ask in the ✦ Write tab ("write the answer for
  Q3", "幫第3題寫答案"), or tap **✦ Write the answer** while a question with no answer is attached. For a long
  question you get a model answer and marking points for each part that has none, with the points adding up to
  the part's marks, in English and 中文 as the paper prints; a long question tagged with a key point follows how
  real HKEAA marking schemes on that point are written. For an MC you get its explanation, and if the AI thinks a
  different option is correct it tells you (your answer is never changed). The answer shows on a card first:
  Accept puts it in the teacher version, where you can edit it, or tell the chat what to change. An answer you
  already wrote is never replaced. Before, these requests went to Modify, which couldn't write an answer that
  wasn't there.
  <!-- zh: **✦ 擬題可為未有答案的題目撰寫答案。** 在「✦ 擬題」分頁輸入要求（例如「幫第3題寫答案」、「write the answer for Q3」），或在附上一條未有答案的題目時按「✦ 撰寫答案」。長題目會為每個未有答案的分題寫建議答案及評分要點，要點分數合共等於該分題的分數，並按試卷所用語言提供英文及中文；已標示課題重點的長題目會參考該重點的真實 HKEAA 評卷參考寫法。MC 會寫解說；如 AI 認為另一個選項才正確，會提醒你（答案不會自動更改）。答案會先以卡片顯示：按「接受」後放入教師版，你可在那裏修改，亦可先在對話中說明要改甚麼。你已寫的答案不會被取代。以往這類要求會交給「修改」，但「修改」無法寫出原本沒有的答案。 -->

- **A change to an AI draft shows what changed, and you can Keep it, Undo it or Try again.** When you ask ✦ Write
  to change part of a draft ("rethink option D", or the Options D chip), the AI is told to keep everything else
  word for word, and the computer checks that it did; if it changed more, it is asked once more. The draft then
  shows only what changed (old words struck, new words marked), lists what stayed the same ("Unchanged: the
  stem · options A–C · key C"), and names anything it still changed that you did not ask for. Keep closes the
  review, Undo shows the version before the change (the change stays in the version list), and Try again asks
  for the same change again.
  <!-- zh: **修改 AI 草稿後會顯示改了甚麼，你可選擇保留、復原或再試。** 當你要求 ✦ Write 修改草稿的某部分（例如「重新構思選項 D」，或按「選項 D」標籤），AI 會被要求其餘部分逐字保留，電腦亦會檢查；如果改多了，會再要求一次。草稿之後只顯示改了的地方（舊字劃線、新字標示），列出沒有改的部分（「未改：題幹 · 選項 A–C · 答案 C」），並指出仍然改了但你沒有要求的地方。「保留」會關閉這個檢視；「復原」會顯示修改前的版本（修改仍留在版本清單中）；「再試」會再要求同一修改。 -->

- **Past paper cards in "Pick a question to write like" show the answer.** Each MC card from the past paper bank
  now has a small "Answer D" in its top right corner, so you can see the correct answer before you pick it. A
  question with no answer in the bank shows none. Your own questions and this paper's already show it when you
  click one.
  <!-- zh: **「選一條題目作參考」的歷屆試題卡片會顯示答案。** 題庫內每張 MC 卡片的右上角現在有一個小小的「答案 D」，選用前就能看到正確答案。題庫未有答案的題目不會顯示。「我的題目」和「這份試卷」的題目，按一下後本來已會顯示答案。 -->

- **✦ Write shows which part of the question a message will change, and you can tap to change it.** While you
  work on one MC question or draft, chips under the box show what your message touches: Stem, Options (A B C D),
  Key, Explanation, Whole, or + New and ? Ask. They light up as you type ("change option A and option D" lights
  A and D); tap them to correct it, and Send does exactly what is lit, without reading your message first. When
  you pick parts, a change to a question in the paper keeps everything else as it was, and the card names
  anything the AI changed outside your pick and left alone. The Now line says which question your messages
  change ("Working on Q16. Messages change Q16 unless you say "new"."); a topic alone no longer writes a new
  question while one is open. "The explanation of option D" asks you which you mean on a card first (nothing is
  spent), dictated letters such as "option dot" are read as option D, and a change still waiting above says so
  beside the box with an Accept button.
  <!-- zh: **✦ 擬題會顯示訊息將修改題目的哪一部分，並可按一下更改。** 處理一條 MC 題目或草稿時，輸入框下方的標籤會顯示訊息涉及的部分：題幹、選項（A B C D）、答案、解釋、整題，或＋新題、？問。輸入時標籤會亮起（「改選項 A 和選項 D」會亮起 A 和 D）；按一下即可更正，傳送時只會做亮起的部分，不用先讀訊息。揀了部分後，修改試卷上的題目時其他內容會保持原樣，卡片亦會列出 AI 在你揀的部分以外改了、但已保留原樣的地方。「現在」一行會說明訊息會修改哪一題（「正在處理第 16 題。訊息會修改第 16 題，除非你說「新題」。」）；開着一條題目時，只寫一個課題不會再擬寫新題。「選項 D 的解釋」會先在卡片上問你指哪一樣（不用點數），口述的字母如「option dot」會讀作選項 D，而上面仍有修改等你決定時，輸入框旁會提示並附「接受」按鈕。 -->

### Changed
- **The DSEcon Mentor account runs Gemini Helium.** DSEcon Mentor now answers with Gemini Helium instead of Gemini 4
  Hydrogen: the same price per token, and in our tests the same quality for fewer credits (about 6–18% on most jobs).
  Settings → AI names it. Nothing to change on your side.
  <!-- zh: **DSEcon Mentor 帳戶改用 Gemini Helium。** DSEcon Mentor 現以 Gemini Helium 代替 Gemini 4 Hydrogen 作答：每個 token 價格相同，在我們的測試中質素相同而所用點數較少（大部分工作少約 6–18%）。「設定 → AI」會顯示這個模型。你毋須作任何更改。 -->

- **The answer key is easier to read: blank lines between answers.** The Marking scheme view, its PDF and its
  Word file now leave an empty line between numbered MC explanations, under each long question's number, between
  its parts and sub-parts ((a), (b), (i), (ii)…), and above headed groups such as "Advantage:" and
  "Disadvantage:". This is the default in every style, papers you saved before included. To print the lines close
  together as before, untick Layout → Show → Blank lines between answers; that choice is saved with the paper.
  <!-- zh: **評卷參考更易閱讀：答案之間留空行。** 評卷參考檢視、其 PDF 及 Word 檔案現在會在已編號的 MC 解說之間、每條長題目的題號之下、各分題及子分題（(a)、(b)、(i)、(ii)⋯⋯）之間，以及「Advantage:」、「Disadvantage:」等附標題的組別之上留一行空行。所有樣式都預設如此，包括你以前儲存的試卷。如要像以前一樣緊密排列，可在「版面」→「顯示」取消剔選「答案之間留空行」；此選擇會隨試卷儲存。 -->

### Fixed
- **Answers from your own Claude key have room to finish.** Newer Claude models think before they answer, and that
  used up the space meant for the answer, so ✦ Write and the other AI tools could stop halfway or say the reply
  wasn't readable. They now get enough space for both, as do OpenAI, OpenRouter and your own server. When Claude says
  its reply came out in the wrong form, Econ Studio asks once more instead of using it. Gemini and DSEcon Mentor
  credits work as before.
  <!-- zh: **使用自己的 Claude API key 時，答案有足夠空間完成。** 較新的 Claude 模型會先思考再作答，思考佔用了答案的空間，所以 ✦ Write 及其他 AI 工具有時會中途停止，或顯示無法讀取回覆。現在兩者都有足夠空間；OpenAI、OpenRouter 及自設伺服器亦一樣。如 Claude 表示回覆格式不符，Econ Studio 會再問一次，不會採用該回覆。Gemini 及 DSEcon Mentor 點數的運作不變。 -->

- **Long AI answers are no longer stopped at two minutes, and a slow AI is not asked twice.** With your own Claude key,
  a long job (several questions, a long question, a diagram) can now take up to 10 minutes: Econ Studio stops waiting
  only when nothing has arrived for about 90 seconds. The same goes for questions you watch being written with any of
  your own keys. When the AI does take too long, the Question studio and ✦ Write no longer ask again by themselves:
  they keep what was finished, say what happened and show Try again.
  <!-- zh: **較長的 AI 回覆不再於兩分鐘後中斷，AI 太慢時亦不會自動重問。** 使用自己的 Claude API key 時，較長的工作（數條題目、長題目、圖表）現在最多可進行 10 分鐘，只有約 90 秒沒有收到任何內容，Econ Studio 才會停止等候。使用任何一個自己的 API key 時，即時顯示的擬題過程也一樣。如 AI 回應逾時，擬題工作室和 ✦ Write 不會再自動重問，而會保留已完成的部分、說明情況，並顯示「再試一次」。 -->

- **Wide pictures inside a Source are no longer cut off in Word.** In a data-response question, a chart wider than its
  Source's box printed whole on the page and in the PDF, but the Word file cut off its right side. It is now scaled
  to fit the box, as on the page.
  <!-- zh: **資料框內的闊圖片在 Word 不再被裁去。** 在資料回應題中，比資料框闊的圖表在頁面及 PDF 會完整顯示，但 Word 檔會裁去右邊部分。現在會按資料框縮放，與頁面一致。 -->

- **Papers open at once while Econ Studio is syncing.** With Encrypted cloud or a sync folder on, opening a paper
  could wait several seconds for the sync under way. It now opens straight away from this computer, and syncing
  carries on in the background. If a newer version then arrives from your other computer, the open paper updates and
  says so, as before; if you have already typed in it, both versions are kept.
  <!-- zh: **Econ Studio 同步期間，試卷即時開啟。** 使用加密雲端或同步資料夾時，開啟試卷有時要等數秒，直至正在進行的同步完成。現在會立即開啟這部電腦上的版本，同步在背景繼續。如其後收到另一部電腦的較新版本，已開啟的試卷會如以往般更新並通知你；如你已開始輸入，兩個版本都會保留。 -->
- **Typing in a long worksheet is quicker.** Every key you typed in a question redrew every question on the paper, so
  typing fell behind in a mock paper and lagged badly in a very long one. Now only the question you are typing in is
  redrawn. The same goes for tables, captions and sources, resizing a picture, and Undo. Scrolling a very long
  worksheet, and the moment after you stop typing, no longer freeze either.
  <!-- zh: **在長工作紙中輸入文字更快。** 以往在題目中每按一個鍵，整份工作紙的所有題目都會重新繪畫，所以在模擬試卷中輸入會跟不上，在很長的工作紙中更明顯卡頓。現在只會重新繪畫你正在輸入的題目。表格、圖片說明、資料、調整圖片大小及「復原」亦一樣。捲動很長的工作紙時，以及剛停止輸入的一刻，亦不再停頓。 -->
- **✦ Write shows its plan when it needs your Go.** When ✦ Write was not sure what a message about a question
  meant, it waited for you to press Go, but its card could sit above the last suggestion, out of sight, so nothing
  seemed to happen. The chat now moves to that card.
  <!-- zh: **✦ 擬題等你按「開始」時，會顯示計劃。** 當 ✦ 擬題不肯定你對題目的要求時，會等你按「開始」才動筆，但計劃卡有時會在上一個建議的上方，超出畫面，看似沒有反應。現在對話會自動移到該計劃卡。 -->
- **Labels and whole shapes in a diagram no longer stick as they pass a point.** When you slowly dragged a label, an
  axis title, an axis number, a whole shaded area or a whole span, it stopped for a moment near each point. It now
  moves freely. Points, the ends of lines, arrows and spans, and the corners of areas still catch on points and
  crossings.
  <!-- zh: **在圖表中拖動標籤和整個圖形時，經過其他點不會再被吸住。** 以往慢慢拖動標籤、軸標題、軸上的數值、整個陰影區域或整個跨距時，每次經過一點都會停頓一下。現在可以自由移動。點、線、箭頭和跨距的兩端，以及區域的角位，仍會對齊其他點和線的相交位置。 -->
- **A point in a diagram moves smoothly when you drag it slowly.** It used to catch on its own last position and move in
  small jumps. The end of a line did the same near a point that sits on that line. Both now stay under the mouse, and
  still catch on other points and on places where lines cross.
  <!-- zh: **在圖表中慢慢拖動一點時，移動順暢了。** 以往該點會被自己剛才的位置吸住，一跳一跳地移動；拖動線的一端時，若附近有一點落在該線，也有同樣情況。現在兩者都會緊貼滑鼠移動，並仍會對齊其他點和線的相交位置。 -->
- **One Undo takes back a whole drag in a diagram.** After you dragged a label, a curve, a point or anything else in
  a diagram, Undo used to move it back only a tiny step at a time. One Undo now puts it back where it was, and one
  Redo moves it again. Moving something with the arrow keys works the same way: holding a key, or tapping it quickly,
  is one step. Press Esc while dragging to put it back; a drag you stop, or bring back to where it started, leaves
  nothing to undo. Flow charts, forum bubbles and the crop frame follow the same rules, and so do your saved graphs.
  <!-- zh: **在圖表中拖動一次，按一次「復原」便可還原。** 以往在圖表中拖動標籤、曲線、點或其他部分後，每按一次「復原」只會退回一小步。現在按一次「復原」便會回到原來的位置，按一次「重做」便會再次移動。用方向鍵移動也一樣：按住不放或快速連按只算一步。拖動途中按 Esc 可放回原位；取消了的拖動，或拖回起點的拖動，不會留下任何復原步驟。流程圖、論壇對話氣泡、裁剪框及你儲存的圖表也依照相同規則。 -->
- **A curve's new label starts in its usual place.** In a diagram, if you dragged a curve's label (S, D…), deleted it
  and then typed a new one, the new label appeared where the old one had been dragged. It now starts at the end of
  the curve, as labels of points, arrows and areas already did. Undo still brings the old label back where you put it.
  <!-- zh: **曲線的新標籤會在原來的預設位置出現。** 在圖表中，如果你拖動過曲線的標籤（S、D 等），刪除後再輸入新標籤，新標籤以往會出現在舊標籤被拖到的位置。現在新標籤會在曲線末端出現，與點、箭頭和區域的標籤一致。按「復原」仍會把舊標籤還原到你放置的位置。 -->
- **The home screen's preview shows the header and footer.** A worksheet's card on the home screen now draws its
  page header and footer (the rows at the top and bottom of page 1, and the page number) where the page prints them,
  over the watermark as before. A paper whose page 1 has its own header, or none, shows what page 1 prints. A mock
  exam's card still shows its cover.
  <!-- zh: **主頁的預覽會顯示頁首和頁尾。** 主頁上工作紙卡片現在會顯示頁首和頁尾（第 1 頁頂部和底部的各行，以及頁碼），位置與列印時相同，浮水印照舊顯示。第 1 頁設定了不同頁首或不顯示頁首的試卷，會顯示第 1 頁實際列印的內容。模擬試卷的卡片仍然顯示封面。 -->
- **The page thumbnails on the left show every answer line.** A thumbnail is a small copy of its page, but at that
  size the thin dotted answer lines (and ruled lines and table rules) mostly disappeared, so a question with eleven
  lines showed two or three. Each line now shows in the thumbnail, in its place and dotted as on the page, and the
  thumbnail no longer cuts off a sliver at the right and bottom of the page.
  <!-- zh: **左邊的頁面縮圖會顯示所有答題線。** 縮圖是頁面的縮小版，但縮得這麼小，幼細的點線答題線（以及橫線和表格線）大多看不見，有十一行答題線的題目只顯示兩三行。現在每一行都會在縮圖中原位顯示，並與頁面一樣是點線；縮圖亦不再切去頁面右邊和底部的一小截。 -->

- **A question no longer sits at the bottom of a page without its answer lines.** When a question's lines don't
  fit the space left on a page, the whole question now moves to the next page, as on an exam paper, instead of
  leaving its question text and a line or two at the bottom. A single answer line never spills onto the next
  page on its own, and adding a line never moves a question back to the page before. A long question still
  breaks between its parts, (a) and (b) or (i) and (ii), each part keeping its text with its lines; a question
  taller than a whole page keeps at least three lines under its text and carries at least two over. The page,
  the PDF, the Word file and the page thumbnails all break in the same places. Also fixed: on the editing page a
  question could be drawn into the bottom margin, past where the PDF and Word file ended the page.
  <!-- zh: **題目不會再留在頁底而沒有答題線。** 如果題目的答題線放不進該頁餘下的空間，整條題目現在會移到下一頁，與試卷一樣，不會只把題目文字和一兩行答題線留在頁底。答題線不會只剩一行獨自跑到下一頁，加一行答題線也不會令題目退回上一頁。長題目仍會在分題之間分頁，即 (a) 與 (b) 或 (i) 與 (ii) 之間，每個分題的文字都與它的答題線放在一起；比一整頁還長的題目，文字下至少保留三行，並至少有兩行延續到下一頁。頁面、PDF、Word 檔案及頁面縮圖都在相同位置分頁。另已修正：在編輯頁面上，題目有時會畫進頁底邊界，超出 PDF 及 Word 檔案該頁的結束位置。 -->

- **Changing a long question's layout in ✦ Write is read straight away.** "Merge (b) and (c)", "split (b)",
  "move (c) first", "swap (a) and (b)", "remove (c)", "no (i)(ii)", "only (a) and (b)" (and 合併, 分拆, 對調,
  搬, 刪除, 只要) now change the question you are working on, or the long question you selected, at once:
  nothing is spent on reading the message, and it is never taken as a request for a new question. With no
  question named or selected, ✦ Write asks which long question you mean.
  <!-- zh: **在 ✦ Write 修改長題目的結構會即時讀懂。**「合併 (b) 同 (c)」、「分拆 (b)」、「把 (c) 搬到最前」、「對調 (a) 同 (b)」、「刪除 (c)」、「不要 (i)(ii)」、「只要 (a) 同 (b)」等，現在會即時修改你正在處理的題目或你選取的長題目，不用花點數閱讀訊息，也不會被當成要擬寫新題目。如果沒有指明或選取題目，✦ Write 會問你是哪一條長題目。 -->

- **A drafted long question follows the layout you ask for: (a) and (b), not an empty (a) over (i) and (ii).** Asking
  ✦ Write to copy a past paper part such as HKDSE 2025 Q2(b), with "the first sub-part … the second …", could
  give an empty (a) with (i) and (ii) under it, and asking it to change that did nothing. Now the tasks you describe
  in order become parts (a), (b), …; (i) and (ii) appear only when you ask for them by those labels. "Make it (a)
  and (b) only" or "no (i)(ii)" on a draft now changes it, each part keeping its words, marks and marking scheme. You can
  change the layout of a drafted long question in the chat in general too: remove, swap, move or reorder parts,
  merge two parts, put parts under one as (i) and (ii) or take them out again (done at once, without asking the
  AI), or split a part, add one, or give a part new marks (the AI rewrites the words and marking scheme to fit).
  The reply shows the layout before and after, part by part with its marks.
  <!-- zh: **AI 擬寫的長題目會跟你要求的格式：(a) 和 (b)，不再是一個空白的 (a) 下面有 (i) 和 (ii)。** 在 ✦ Write 要求仿照 HKDSE 2025 Q2(b) 這類歷屆試題分題，並寫明「第一個分題……第二個……」時，以前可能得出一個空白的 (a)，下面再分 (i) 和 (ii)；要求修改也改不到。現在你按次序描述的題目會成為分題 (a)、(b)……；只有你明確寫出 (i)、(ii) 時才會有小題。對草稿說「只要 (a) 和 (b)」或「不要 (i)(ii)」現在會改好，每個分題的文字、分數和評卷參考都保留。你也可以在對話中改動 AI 擬寫長題目的整體版面：刪除、對調、移動或重新排列分題，合併兩個分題，把分題併入同一題成為 (i) 和 (ii) 或再拆回來（即時完成，不用 AI），或拆分分題、加一個分題、改某分題的分數（由 AI 改寫文字和評卷參考配合）。回覆會逐個分題列出改動前後的版面和分數。 -->

- **Change the layout of a long question already on your paper from the ✦ Write chat.** Attach or name the
  question and say what you want: "Q6: make it (a) and (b) only", "merge (b) and (c)", "move (c) before (b)",
  "put (b) and (c) under one part as (i) and (ii)" or "remove (b)(ii)". A card shows the layout now and after
  Accept, part by part with its marks, and nothing changes until you accept (one Undo). Each part keeps its words,
  marks, marking scheme and answer lines, and your own number of answer lines is kept. This is done on your
  computer, without the AI, so it costs no credits. "Split (a) into (i) and (ii)" asks the AI to write the new
  parts' words. The card shows those words, and your marking points move to the new parts exactly as you wrote
  them. New marks ("(a) 3 marks, (b) 5") still go to Modify, which changes the marking points' marks too. When a
  change can't be made exactly, for example sub-parts sharing one "(6 marks)", the chat says why and changes
  nothing.
  <!-- zh: **可在 ✦ 擬題對話中修改試卷上長題目的版面。** 附上或指明題目，再說明要求：「第6題：只要 (a) 和 (b)」、「合併 (b) 和 (c)」、「把 (c) 移到 (b) 之前」、「把 (b) 和 (c) 併成 (i) 和 (ii)」或「刪除 (b)(ii)」。卡片會逐個分題列出現在和接受後的版面及分數，接受之前題目不會改動（可一次復原）。每個分題的文字、分數、評分準則和答題線都會一併移動，你設定的答題線數目亦會保留。這些改動在你的電腦上完成，不用 AI，不用點數。「把 (a) 拆成 (i) 和 (ii)」會由 AI 撰寫新分題的文字，卡片會顯示這些文字，你的評分點會原封不動地移到新分題。改分數（「(a) 3 分、(b) 5 分」）仍由「修改」處理，評分點的分數會一併更改。未能準確改動時（例如幾個小題共用一個「(6 分)」），對話會說明原因，題目不會改動。 -->

- **A long question's answer lines no longer snap back to one.** When a long question with no parts sat at the
  foot of a page, so its answer lines carried on onto the next page, the editor cut its lines one by one until
  only one was left, even just from opening the paper, and every line you added came straight back off. Now it
  keeps the number you set. A question that lost its lines this way needs them set again once.
  Draft this question also keeps the answer lines a question already had instead of replacing them.
  <!-- zh: **長題目的答題線不會再自動變回一行。** 沒有分題的長題目如果位於頁底，令答題線要延續到下一頁，編輯器會把答題線逐行刪減至只剩一行，連打開試卷時也會這樣，而且每加一行都會即時被刪走。現在會保留你設定的行數。之前因此失去答題線的題目，需要再設定一次。「擬寫這條題目」也會保留題目原有的答題線，不會再改用預設行數。 -->
- **"Not yet" shows on every topic the paper has no questions for, on the LQ tab too.** In "Pick a question to
  write like", a paper with only MC questions now marks every one of its topics "Not yet" on the LQ tab (and a
  paper with only long questions on the MC tab), as an empty paper already did. Interest and Types of Expansion,
  which never showed it, are marked too when the paper has no questions of that kind.
  <!-- zh: **未有題目的課題都會顯示「未有」，LQ 分頁亦然。** 在「選一條題目作參考」中，只有 MC 題的試卷，現在於 LQ 分頁會把每個課題標為「未有」（只有長題目的試卷在 MC 分頁亦然），與空白試卷一樣。以往從不顯示的「利息」和「擴張與結合」，在試卷未有該類題目時亦會標示。 -->
- **✦ Write no longer mistakes words like "second" for a question number.** Asking for a new question such as
  "Draft a new long question about wage payment methods, comparing time rate only with the second one, time rate
  plus equity" now writes a new long question. Before, "the second one" was read as Q2, so it asked which
  question you meant or wrote "a new LQ like Q2". A place counts as a question only with a question word ("the
  second question", "第二題", "Q2"). A request for a new question is never turned into a change of the question
  that is open, and uses it as a model only when you say so ("like this one").
  <!-- zh: **✦ 擬題不會再把「second」等字誤當作題號。** 要求擬寫新題目，例如「Draft a new long question about wage payment methods, comparing time rate only with the second one, time rate plus equity」，現在會擬寫一條新的長題目。以前「the second one」會被當成第 2 題，於是問你指哪一題，或寫成「仿照第 2 題擬寫新 LQ」。只有連着題目字眼（「the second question」、「第二題」、「Q2」）才算題號。要求擬寫新題目時，不會變成修改正在開啟的題目，亦只會在你說明時（「like this one」）才仿照它。 -->
- **✦ Write checks which question you mean by "the first one".** With several drafts or several questions
  attached, "the second one" or "the first one" on its own no longer picks a question by itself: the AI reads
  which one you mean, and when it is not sure it asks with one button ("two more like Q6?"). "The second
  question", "第二題" or "Q7" still names a question at once.
  <!-- zh: **✦ 擬題遇到「the first one」會先確定你指哪一題。** 有幾份草稿或附上幾條題目時，單說「the second one」或「the first one」不會再自行選定一題：由 AI 判斷你指哪一題，未能確定時會以一個按鈕問你（例如「仿照第 6 題再出兩題？」）。說「the second question」、「第二題」或「Q7」仍會即時指明該題。 -->
- **✦ Write understands "change this option" better.** Asking to change part of the question you are working on
  no longer writes a new question or answers you instead: "change option D into another wrong answer", "modify
  the option D text", "rethink option D" and words in quotes (what an option should say) now change that
  question. When the AI decides that a question you asked is really a change, it shows the change with a Go
  button instead of "No answer came back". "Check if my explanation is correct" is no longer read as "change
  the explanation".
  <!-- zh: **✦ 擬題更能理解「改這個選項」。** 要求修改正在處理的題目的一部分時，不會再擬寫一條新題目或改為回答你：「把選項 D 改成另一個錯誤答案」、「修改選項 D 的字眼」、「重新想想選項 D」，以及引號內的字（選項應寫的內容），現在都會修改該題。若 AI 判斷你的提問其實是要修改，會顯示該修改和「開始」按鈕，而不是「未能取得回答」。「幫我看看我的解釋對不對」亦不會再被當成「修改解釋」。 -->
- **A paper's preview on the start screen now shows the watermark through its diagrams, as the page does.**
  Before, a diagram in the small preview kept a white background that covered the watermark behind it, while
  the page and the printed paper show the watermark through it.
  <!-- zh: **開始畫面的試卷預覽圖，浮水印現在會透過圖表顯示，與頁面一致。** 以前預覽圖中的圖表保留白色背景，遮住後面的浮水印；頁面和列印出來的試卷則會讓浮水印透過圖表顯示。 -->
- **English words left in the 中文 box are now translated.** Some diagram labels (for example the boxes of a flow
  chart the AI drew) had English in their 中文 box, so a 中文 paper printed them in English and "Fill missing
  中文" skipped them because the box was not empty. Fill missing 中文 and Re-translate 中文 now treat a 中文 box that
  holds only English words as untranslated, in diagrams and every other two-language box, and the count of
  texts to translate includes them. A box with any Chinese in it is never changed by Fill, and symbols such as
  "S₁" or "GDP" are left as they are.
  <!-- zh: **留在中文欄的英文字詞現在會被翻譯。** 部分圖表標籤（例如 AI 繪畫的流程圖方框）的中文欄內是英文，所以中文試卷會印出英文，而「補上缺少的中文」因該欄不是空白而略過它們。現在「補上缺少的中文」和「重新翻譯中文」會把只有英文字詞的中文欄當作未翻譯，圖表和其他所有中英雙語欄位都一樣，待翻譯的數目亦會計算它們。只要欄內有任何中文，「補上缺少的中文」都不會改動；「S₁」、「GDP」等符號亦會保持不變。 -->
- **The window no longer slides up after you accept a change from the ✦ Write chat.** After a long chat, clicking a
  question on the page (for example to look at the change you just accepted) could push the whole window up: the
  top bar was half hidden, an empty strip appeared at the bottom, and only quitting the app brought it back. The
  window now always stays in place.
  <!-- zh: **在 ✦ 擬題對話中接受修改後，整個視窗不會再向上移。** 對話較長時，按一下頁面上的題目（例如查看剛接受的修改），整個視窗可能會向上移：頂部工具列被遮住一半，底部出現一條空白，只有關閉程式再開才能還原。現在視窗會一直保持原位。 -->
- **✦ Write chat: after Go, the message box is empty again.** A reference you added (for example HKDSE 2018 Paper 1
  Q18, or one of your own questions) used to stay in the box after Go, so it went into your next request too. It now
  leaves with your message; the reply still writes like it, and Try again uses it again.
  <!-- zh: **✦ 擬題對話：按「開始」後，訊息框會再次清空。** 你加入的參考題目（例如 HKDSE 2018 Paper 1 Q18，或你自己的題目）以往在按「開始」後仍留在訊息框，會一併用於下一個要求。現在它會連同你的訊息一起送出；回覆仍會仿照它擬寫，「再試一次」亦會再用它。 -->
- **A draft on the page no longer covers the question above it.** The small tags over a draft (AI draft, Key,
  Ask, Reject, Accept) could sit on the last lines of the question before it, such as its option D. They now have
  their own space above the draft until you accept it.
  <!-- zh: **頁面上的草稿不會再遮住上一題。** 草稿上方的小標籤（AI 草稿、答案、提問、不要、接受）以往可能蓋住上一題的最後幾行，例如選項 D。現在接受草稿之前，這些標籤會在草稿上方有自己的位置。 -->
- **New explanation for several questions names them in 中文.** With the app in 中文, the reason it can't run and its
  cards now say 「第 3 題」, not "Question 3".
  <!-- zh: **為多條題目「重寫解釋」時，以中文標示題號。** 程式介面設為中文時，不能執行的原因和結果卡片現在會寫「第 3 題」，而不是 "Question 3"。 -->
- **More of the ✦ Write chat works on long questions and on several questions.** Ask for a new explanation (a new
  marking scheme) or better wording for an LQ draft, as for an MC draft. "One more like Q3 (draft)" on an LQ draft
  writes a new LQ modelled on that draft, on its topic. And when you attach several questions, New explanation is
  offered beside Reword and Improve wording.
  <!-- zh: **✦ 擬題對話可以處理更多長題目及多條題目的要求。** 你可以像 MC 草稿一樣，要求為 LQ 草稿重寫解釋（新的評分準則）或改善字眼。對 LQ 草稿說「再出一題似第 3 題（草稿）」，會以該草稿為範本，在同一課題擬寫一條新的 LQ。附加多條題目時，「換個說法」及「改善字眼」旁邊亦會提供「重寫解釋」。 -->
- **Encrypted cloud: your cloud storage password works again on a computer that was turned off or added.** In
  1.0.0, typing the right password always said "Something went wrong. Nothing was changed. Try again." The
  password never left the computer, so no wrong try was counted and your cloud copy was not touched. It now
  unlocks. Changing your password in Settings → Storage had the same problem and is fixed too.
  <!-- zh: **加密雲端：在關閉過或新加入的電腦上，雲端儲存密碼再次可用。** 在 1.0.0，即使輸入正確的密碼，也總是顯示「出現問題，沒有任何改動。請再試。」密碼從未離開這部電腦，所以沒有計算為錯誤嘗試，你的雲端副本亦沒有受影響。現在可以正常解鎖。在「設定 → 儲存位置」更改密碼也有同樣問題，現已一併修正。 -->
- **Encrypted cloud: your backup code now prints.** In 1.0.0, Print and Save as PDF on the backup code sheet gave
  a blank page. The sheet now prints with the code on it, in English and 中文. In the desktop app, Save as PDF asks
  where to save and writes the file itself, without the print window. If you saved a blank PDF, open Settings →
  Storage and choose **Replace with a new code** to make a new sheet.
  <!-- zh: **加密雲端：備用復原碼現在可以列印。** 在 1.0.0，備用復原碼頁面的「列印」和「儲存為 PDF」只會得到一張空白頁。現在列印出來的頁面會有復原碼，英文和中文都一樣。在桌面版，「儲存為 PDF」會問你儲存位置，然後直接寫入檔案，不用經過列印視窗。如果你之前儲存了一份空白的 PDF，請打開「設定 → 儲存位置」，選擇「以新復原碼取代」，製作一張新的復原碼頁面。 -->
- **Encrypted cloud: "Suggest a passphrase" always gives five clear words.** About one suggestion in 400 used a
  word that has a hyphen of its own, such as "drop-down" or "t-shirt", so it looked like six words and was easy
  to misread when you typed it on another computer. Those words are no longer suggested. A passphrase you
  already use is not affected.
  <!-- zh: **加密雲端：「建議一組密碼短語」一定是清楚的五個字。** 以前約每 400 個建議中有一個用了本身已有連字號的字，例如 "drop-down" 或 "t-shirt"，看起來像六個字，在另一部電腦輸入時容易看錯。現在不會再建議這些字。你已在使用的密碼短語不受影響。 -->
- **Saving chats on a full computer no longer stalls the window.** When this computer's browser storage was nearly
  full and pictures could not be kept separately, saving the ✦ Write chats could freeze Econ Studio for a second or
  more while it worked out how many chats would fit. It now takes a fraction of that time, and keeps the same chats.
  <!-- zh: **電腦儲存空間將滿時，儲存對話不再令視窗停頓。** 以往當瀏覽器儲存空間將滿，而圖片又未能分開保存時，儲存「✦ 擬題」分頁的對話可能令 Econ Studio 停頓一秒或更久，因為它要計算可以保留多少個對話。現在所需時間大幅縮短，保留的對話亦完全相同。 -->
- **✦ Write: a topic quiz is no longer told to add other topics.** On a paper where nearly every question is on
  one to three topics (say, a quiz on topic B), the Write panel no longer suggests a question on a topic the quiz
  is not about. It suggests a part of the quiz's own topic that no question covers yet, such as "B · Types/stages
  of production", or one more question on that topic. A paper that spans the syllabus still gets the first
  topic it has no question on.
  <!-- zh: **✦ 擬題：課題測驗不會再被建議加入其他課題。** 如果試卷差不多全部題目都屬於一至三個課題（例如 B 課題的小測），擬題面板不會再建議你為測驗以外的課題擬題，而會建議該課題中還沒有題目的部分，例如「B · 生產的種類／階段」，或再為該課題加一題。涵蓋整個課程的試卷，仍會建議第一個還沒有題目的課題。 -->

## 1.0.0 — 2026-12-15

### Added
- **Encrypted cloud: replace your backup code, not remove it.** Settings → Storage no longer has "Remove the backup
  code", because the code is now required. If your code may have been seen, choose **Replace with a new code**: you
  print or save the new one and type two groups back, and only then does the old code stop working.
  <!-- zh: **加密雲端：可以更換備用復原碼，但不能移除。** 「設定 → 儲存」不再有「移除備用復原碼」，因為復原碼現在是必須的。如果你的復原碼可能已被看到，請選擇「以新復原碼取代」：列印或儲存新復原碼，並輸入其中兩組核對，核對完成後，舊的復原碼才會失效。 -->
- **Encrypted cloud: a backup code is now part of setup.** Setting up Encrypted cloud no longer finishes until you
  have made a backup code and typed two of its groups back. Print it or save it in a password manager. You also tick
  a statement that you are responsible for your cloud storage password and backup code: without the password, the
  code or a computer that is already set up, nobody, including us, can decrypt your cloud copy. If you set it up
  earlier without a code, Settings → Storage reminds you to make one (you can dismiss the reminder).
  <!-- zh: **加密雲端：備用復原碼現在是設定的一部分。** 設定「加密雲端」時，必須先製作備用復原碼，並輸入其中兩組核對，才能完成設定。你可以列印復原碼，或存入密碼管理工具。你亦需要自行剔選聲明，確認你有責任妥善保管雲端儲存密碼及備用復原碼：如果沒有密碼、復原碼，也沒有已設定好的電腦，任何人（包括我們）都無法解密你的雲端副本。如果你之前設定時沒有製作復原碼，「設定 → 儲存」會提醒你製作（你可以關閉提醒）。 -->
- **AI in Econ Studio: sign in and go, or use your own key.** The **✦ AI** button on the toolbar (⌘J, Ctrl+J on
  Windows) opens one menu of AI tools for what you have selected: translate and fill in the other language,
  write new questions or change the ones you have, check a paper's syllabus coverage and wording, suggest
  topics for your questions, and turn a picture into a diagram you can edit. **Sign in with DSEcon Mentor** in
  Settings → AI and there is no API key to find: new accounts get free trial credits, then you pay only for what
  you use, and **Buy credits** is in the same place. Or use your own API key (Google Gemini, DeepSeek, Qwen,
  OpenAI, Anthropic and more, or Ollama on your own computer) and choose which one each job uses. AI runs only
  when you press a button, and Settings → AI says what is sent and where.
  <!-- zh: **Econ Studio 的 AI：登入即用，或使用你自己的 API key。** 工具列的 **✦ AI** 按鈕（⌘J，Windows 用 Ctrl+J）會按你選取的內容列出 AI 工具：翻譯及補上另一語言、擬寫新題目或修改現有題目、檢查試卷的課程覆蓋和用詞、為題目建議課題，以及把圖片重繪為可編輯的圖表。在「設定 → AI」**以 DSEcon Mentor 登入**，毋須自行尋找 API key：新帳戶可獲免費試用點數，之後按用量付費，同一處亦可**購買點數**。你也可以使用自己的 API key（Google Gemini、DeepSeek、Qwen、OpenAI、Anthropic 等，或你電腦上的 Ollama），並選擇每項工作使用哪一個。AI 只會在你按下按鈕時運行，「設定 → AI」會說明傳送了甚麼內容及傳送到哪裏。 -->
- **The AI can now change a table.** Ask Modify this question to change a number or a word in a table's cells (and the answer or
  explanation that quoted it), or to add or remove a row or column, and the table changes with the rest of the question:
  you see each cell before and after, and one Accept (and one Undo) writes it all.
  <!-- zh: **AI 現在可以修改表格。** 請「修改此題」更改表格儲存格內的數字或文字（以及引用該數字的答案或解說），或增減一行、一欄，表格會連同題目其餘部分一併更改：你可看到每個儲存格更改前後的內容，按一次接受（及一次還原）即可全部寫入。 -->
- **The AI can now change a diagram too.** Ask Modify this question to rename a curve or an axis, move or redraw a curve
  ("demand falls"), draw the shift to a second curve, add or remove a curve, change an axis scale, or change the numbers of a pie
  or bar chart. Each change is listed before you accept it, and one Accept (and one Undo) writes it with the rest.
  <!-- zh: **AI 現在也可以修改圖表。** 請「修改此題」重新命名曲線或坐標軸、移動或重繪曲線（例如「需求下降」）、畫出移至第二條曲線的平移、加入或刪除曲線、更改坐標軸刻度，或更改圓餅圖及棒型圖的數字。每項更改在接受前都會列出，按一次接受（及一次還原）即可連同其餘更改一併寫入。 -->
- **Encrypted cloud: a copy of your papers that only your computers can read.** In the desktop app (Mac and
  Windows), Settings → **Storage** now offers a third place for a copy of your papers: **Encrypted cloud (we
  can't read it)**. Your papers are locked on your computer with a **cloud storage password** you choose before
  a copy goes to DSEcon Mentor, so only your own computers can read it. Setup explains what nobody can recover,
  checks the password is strong (or suggests five random words), and a second computer joins with the same
  password.
  <!-- zh: **加密雲端：只有你的電腦能閱讀的試卷副本。** 桌面版（Mac 及 Windows）「設定 → 儲存位置」新增第三個存放試卷副本的地方：**加密雲端（我們無法閱讀）**。試卷會先在你的電腦用你設定的**雲端儲存密碼**上鎖，才把副本上載到 DSEcon Mentor，所以只有你自己的電腦能閱讀。設定時會說明哪些內容無人能救回、檢查密碼是否夠強（或建議五個隨機英文字），第二部電腦以同一密碼加入。 -->
- **Encrypted cloud: a cloud storage password can now be 10 characters.** The minimum was 15; it is now 10 (the
  password must still reach Strong, and the five-word suggestion is unchanged). Passwords already set keep working.
  <!-- zh: **加密雲端：雲端儲存密碼最少 10 個字元。** 原本最少 15 個，現改為 10 個（密碼強度仍須達到「強」，建議的五個英文字不變）。已設定的密碼照常使用。 -->
- **Encrypted cloud: computers, password and backup code.** Settings → Storage lists the computers using your
  Encrypted cloud and can remove one. You can change your cloud storage password, set a new one if you forgot it
  (on a computer that is still set up), or, if it may have leaked, change every key: all papers are locked again
  under a new password and your other computers ask for it once. A **backup code** you print (and type back to
  check) lets a new computer in when nobody remembers the password. Every 30 days the app can check you still
  remember the password, on this computer only. **Start over** deletes the cloud copy when it can't be opened
  any more.
  <!-- zh: **加密雲端：電腦、密碼與備用復原碼。** 「設定 → 儲存位置」列出使用你加密雲端的電腦，並可移除其中一部。你可以更改雲端儲存密碼；忘記密碼時，可在仍然設定好的電腦上設定新密碼；如密碼可能已外洩，可更換所有金鑰：全部試卷以新密碼重新上鎖，其他電腦會要求你輸入一次新密碼。列印（並輸入其中兩組核對）的**備用復原碼**，讓新電腦在沒有人記得密碼時仍可加入。程式每 30 日可在這部電腦上檢查你是否仍記得密碼，不會傳送任何資料。無法再開啟雲端副本時，可用**重新開始**刪除它。 -->
- **Encrypted cloud: add a computer without the password.** A computer that's already set up can approve a new
  one: each shows a 6-digit code that you type on the other.
  <!-- zh: **加密雲端：不用密碼加入電腦。** 已設定好的電腦可以批准新電腦：兩部電腦各自顯示一個 6 位數號碼，請在另一部電腦輸入。 -->
- **Switch where your papers are kept in one step.** In Settings → Storage you can now pick any of This device,
  My own cloud folder and Encrypted cloud while another one is in use. A pop-up says which one is on now and turns
  it off for you (a folder syncs once more first, so papers from your other computers come along), then the new
  one's setup opens. Nothing is deleted or moved; if you cancel the setup, your papers stay on this computer.
  <!-- zh: **一步轉換試卷儲存位置。** 在「設定 → 儲存位置」，即使正在使用其中一種，你現在也可以直接選擇「只在這部電腦」、「我自己的雲端資料夾」或「加密雲端」。彈出視窗會說明現正使用哪一種，並替你關閉它（資料夾會先再同步一次，讓其他電腦的試卷一併帶過來），然後開啟新選擇的設定。不會刪除或搬動任何檔案；如果你取消設定，試卷會保留在這部電腦。 -->
- **Write new questions with AI.** In **Library → Question studio**, pick any past-paper question or one of your
  own as the example, or just say what you need: the AI picks the syllabus key point, writes MC drafts (with
  diagrams) as you watch, and adds the ones you accept. Beside a paper, the **✦ Write** tab does the same on the
  page, long questions too: the drafts appear where they would go, and Accept puts each one in.
  <!-- zh: **用 AI 擬寫新題目。** 在「資源庫 → 擬題工作室」，選一條歷屆試題或你自己的題目作範例，或直接說明你需要甚麼：AI 會選出課程重點，邊寫邊讓你看到 MC 初稿（連圖表），你接受的就會加入。在試卷旁開啟 **✦ 擬題** 分頁亦可在頁面上進行，長題目也適用：初稿會出現在它們該放的位置，按「接受」即加入。 -->
- **✦ Make diagrams for a question or the whole paper.** From the ✦ AI menu or ⌘K, one click reads the question
  with its answers and marking points and makes the diagrams it needs: editable copies of its pictures, a figure
  the words name but the paper lacks, the answer drawn in red on the figure, and model answer diagrams for "with
  the aid of a diagram". For the whole paper you first see the list and the cost, and can leave questions out.
  Each diagram is a proposal you accept, edit or discard; nothing changes before you accept, and the ones you
  haven't decided on stay on your computer for 7 days.
  <!-- zh: **✦ 為一題或整份試卷製作圖表。** 在 ✦ AI 選單或 ⌘K，一按即可按題目、答案及評分要點製作所需圖表，包括把圖片轉為可編輯圖表、補回文字提及而試卷欠缺的圖、在圖上以紅色繪製答案，以及為「試以圖解釋」繪製參考答案圖表。為整份試卷製作時，會先顯示清單及所需點數，你可略過個別題目。每個圖表都只是建議，你可接受、編輯或捨棄；接受之前不會有任何改動，未決定的圖表會在你的電腦上保留 7 天。 -->
- **✦ Draw from the answer: the AI draws the answer on a diagram.** In the diagram editor, beside **Draw answer**,
  press **✦ Draw from the answer**, or press **✦ Draw on the diagram** at a part's answer. From the part's answer
  and marking points, the AI proposes the answer drawing (shifts, the new equilibrium, price lines, shaded areas,
  brackets) in red on the question's diagram. You tick the steps you want and accept; the Student version never
  shows it.
  <!-- zh: **✦ 按答案繪圖：AI 在圖表上繪出答案。** 在圖表編輯器中，「繪製答案」旁按「✦ 按答案繪圖」，或在小題的答案處按「✦ 在圖表上繪製」。AI 按小題的答案及評分要點，在題目的圖表上以紅色建議答案繪圖（曲線移動、新均衡點、價格線、陰影面積、括號）。你勾選需要的步驟後接受即可；學生版不會顯示。 -->
- **Use your own AI app with Econ Studio** (desktop). Turn on **Settings → AI → Your AI app** and connect Claude
  Desktop, Antigravity or Codex with one click (Claude Code with one command). The AI plan you already pay for
  (Claude Pro or Max, Google AI Pro, ChatGPT Plus) can open, make and edit your papers (you never need to open one
  first, and it starts Econ Studio if it is closed), draw their diagrams, check their syllabus coverage and search
  your questions and past papers; every change shows at once and can be undone. Nothing is sent to us.
  <!-- zh: **在 Econ Studio 使用你自己的 AI 應用程式**（桌面版）。開啟「設定 → AI → 你的 AI 應用程式」，一按即可連接 Claude Desktop、Antigravity 或 Codex（Claude Code 只需一個指令）。你已付費的 AI 計劃（Claude Pro 或 Max、Google AI Pro、ChatGPT Plus）可開啟、建立及修改你的試卷（你不必先自行開啟，如 Econ Studio 已關閉亦會自動啟動）、繪製試卷的圖表、檢查課程覆蓋，以及搜尋你的題目和歷屆試題；每項修改即時顯示，並可復原。不會傳送任何資料給我們。 -->
- **Check that a download is ours.** Each new desktop release comes with a GitHub build attestation and
  SHA-256 sums, so anyone can confirm an installer was built from this project's public source
  (\`gh attestation verify <file> -R dinomartino/DSE_ECON_Worksheet-editor\`).
  <!-- zh: **核實下載的檔案出自我們。** 每個新的桌面版本都附有 GitHub 建置證明（build attestation）及 SHA-256 檢查碼，任何人都可確認安裝檔是由本專案的公開原始碼建置（\`gh attestation verify <檔案> -R dinomartino/DSE_ECON_Worksheet-editor\`）。 -->
- **Long questions sorted by the Past paper bank's LQ topics everywhere.** My questions (on its **LQ** side) and
  the **題庫** now group, filter and name your own long questions by the same topics as the Past paper bank's long
  questions (Tax, Government Intervention, Balance sheet…), not the MC topics. **✦ Tag topics** fits each long
  question to one of them, with at most one more, and keeps the syllabus codes underneath. Long questions you
  tagged before open as they were and are filed under the matching topic where their codes tell it; nothing
  changes in a paper until you save new topics.
  <!-- zh: **長題目到處都按歷屆試題庫的 LQ 課題分類。** 「我的題目」（**LQ** 一邊）及 **題庫** 現在按歷屆試題庫長題目的課題（稅項、政府干預、資產負債表……）把你自己的長題目分組、篩選及命名，不再用 MC 課題。**✦ 標記課題** 會把每條長題目配對到其中一個課題，最多再加一個，並保留課程代號。以前標記過的長題目照樣打開，如課程代號能判斷，便歸入相應課題；在你儲存新課題之前，試卷內容不會改變。 -->
- **Pick an LQ or a question from this paper as the AI's reference.** In **Draft this question** in the **✦ Write**
  tab, **Add a reference** now has an **MC | LQ** switch, so a long question from the Past paper bank or from My
  questions can be the one the AI follows, with its parts, marks and marking scheme. A third side, **This paper**,
  lists the questions of the paper you have open, by number ("one more like Q4"); the question you are drafting
  is shown but can't be picked. The paper's chat in ✦ Write gets This paper too. References can mix kinds, as DSE
  papers do: an MC drafted from an LQ reference, or an LQ from an MC one. Still up to three references in all.
  <!-- zh: **可選 LQ 或這份試卷的題目作 AI 參考。** 在 **✦ 擬題** 分頁的「擬寫此題」中，**加入參考** 現在有 **MC | LQ** 切換，歷屆試題庫或「我的題目」中的長題目都可作 AI 依循的題目，連同分題、分數及評分準則。新增第三個來源 **這份試卷**，按題號列出你正打開的試卷中的題目（例如「多出一題像第 4 題」）；正在擬寫的題目會顯示但不能選取。✦ 擬題的試卷對話亦可選 **這份試卷**。參考題可以混合兩類，一如 DSE 試卷：可用 LQ 參考題擬寫 MC，亦可用 MC 參考題擬寫 LQ。參考題合共仍然最多三條。 -->
- **Draft and Modify a question in the same ✦ Write chat.** **Draft this question** and **Modify this question**
  no longer open a separate panel: they open the ✦ Write tab's chat with that question as the first chip in the
  message box ("Draft Question 3"), the cursor ready in the box. Draft's settings (key point, level, MC form or LQ
  marks and parts) are under ⚙, and **＋ Reference** adds up to three questions to follow. Once the question has
  words, quick buttons sit above the box: **Reword**, **Change the focus**, **Harder** and **Easier**. Selecting
  another question on the page shows it as a dashed chip; tap it to work on that one instead. The chip's **✕** takes
  you back to writing new questions in the same chat, and the question's replies stay in the conversation.
  <!-- zh: **在同一個 ✦ 擬題對話中擬寫及修改題目。** 「擬寫這條題目」及「修改這條題目」不再開啟獨立面板，而是開啟 ✦ 擬題分頁的對話，訊息框的第一個標籤就是該題（例如「擬寫第 3 題」），游標已在訊息框內。擬寫的設定（課題重點、程度、MC 形式或 LQ 分數及分題）放在 ⚙ 內，按 **＋ 參考題** 可加入最多三條要仿照的題目。題目有內容後，訊息框上方會有快速按鈕：**換個說法**、**改變考核重點**、**較難**及**較易**。在試卷上選取另一條題目時，它會以虛線標籤顯示，按一下即可改為處理該題。按標籤上的 **✕** 便回到在同一對話中撰寫新題目，該題的回覆仍會留在對話中。 -->
- **One ✦ Write chat that reads your message first and says what it will do.** Every way in (Draft or Modify
  this question, a question's ✦ AI, ⌘K, Write with AI…, Rewrite selected questions) opens the same chat and message
  box; the questions you came from show as **attached** chips, with **✕** to take them away. At the top, **History**
  lists this paper's chats, **New chat** starts a clean one and **✕** closes the chat (it is kept for next time); a
  **Now** line says what is happening, with **Stop**. As you type, the line under the box shows what Send will do
  and about what it costs ("→ Make Q2 harder · ~7"), with **Not right?** for other readings. When your words are
  unclear, it reads them first (under 1 credit, a little more for a closer look) and shows a plan such as "Write 1
  new MC like Q1" with **Go** and its cost: nothing is written until you press Go, and **Not that** lists the other
  readings; "Q2" on its own gets a question back. Plans name questions by their numbers on the page, and a draft by
  the number it would get. The chat also answers questions about your paper ("why is B wrong in Q3?") without
  changing anything, and runs New explanation and Improve wording from your words (New explanation for several
  questions of the paper goes as one request, with one card to compare and Accept all, as for several drafts). ⚙ **New questions** is **Auto · MC · LQ**: on Auto, your
  words ("an 8-mark LQ"), the section you are in and your references decide, and the plan card's **MC | LQ**
  switch changes it before Go. **Use my notes** now covers Rewrite too, and a plan card says "with your notes" when
  it will. On DSEcon Mentor credits, each chat reply, each rewrite, and each New explanation or Improve wording
  ends with what it actually cost ("Used 7.2 credits"). A Modify or Rewrite you finish stays in the chat, so History brings it back after a reload, and chats
  saved by earlier versions open as they were.
  <!-- zh: **一個 ✦ 擬題對話：先讀你的訊息，再說明會做甚麼。** 所有入口（擬寫或修改這條題目、題目的 ✦ AI、⌘K、用 AI 擬題…、改寫所選題目）都會開啟同一個對話及訊息框；你從哪條題目進入，它就會以 **已附上** 的標籤顯示，按 **✕** 可移除。頂部的 **對話紀錄** 列出這份試卷的對話，**新對話** 會開始一個空白對話，**✕** 會關閉對話（下次會保留）；**現在** 一行會說明正在進行甚麼，並提供 **停止**。輸入時，訊息框下方會顯示按傳送後會做甚麼及約用多少點數（例如「→ 把第 2 題改難 · 約 7」），按 **不對？** 可看其他理解。如果意思不清楚，對話會先讀你的訊息（少於 1 點，需要細讀時會多一點），然後列出計劃，例如「仿照第 1 題擬寫 1 條新 MC」，附 **開始** 按鈕及所需點數：按「開始」前不會擬寫任何內容，**不是這個** 會列出其他理解；只輸入「第 2 題」時，對話會反問你想做甚麼。計劃按頁面上的題號稱呼題目，初稿則按它加入後的題號。對話亦會解答有關試卷題目的問題（例如「第 3 題點解 B 唔啱？」），不會修改任何內容；你也可以用文字要求「重寫解釋」及「改善字眼」（試卷上幾條題目的「重寫解釋」會一次過傳送，在同一張卡比較及「全部接受」，與多條草稿一樣）。⚙ **新題目** 有 **自動 · MC · LQ**：選「自動」時，會按你的字眼（例如「一條 8 分 LQ」）、你所在的部分及參考題決定，計劃卡上的 **MC | LQ** 切換可在按「開始」前更改。**使用我的筆記** 現在亦適用於改寫；會參考筆記時，計劃卡會註明「參考你的筆記」。使用 DSEcon Mentor 點數時，對話中每個回覆、每次改寫，以及每次「重寫解釋」或「改善字眼」最後都會顯示實際用了多少點數（例如「用了 7.2 點」）。完成的修改或改寫會留在對話中，重新載入後可在對話紀錄找回；舊版本儲存的對話會照原樣開啟。 -->
- **The Question studio reads your message first too, and the ✦ Write chat names drafts by their page number.** The
  full-screen Question studio now has the same message box and plan card as the ✦ Write chat: the line under the box
  says what Send will do ("→ Make draft 2 harder"), and unclear words get a plan with **Go** and **Not that** before
  anything is written. It writes MC questions and changes its own drafts. In the ✦ Write chat, the buttons under a
  draft and its jump button use the number it would get on the page: **Make Q7 harder**, **Another like Q7**, **→ Q7**.
  <!-- zh: **擬題工作室也會先讀你的訊息；✦ 擬題對話按頁面題號稱呼草稿。** 全屏幕的擬題工作室現在有與 ✦ 擬題對話相同的訊息框及計劃卡：訊息框下方會顯示按傳送後會做甚麼（例如「→ 把第 2 份草稿改難」），意思不清楚時會先列出計劃，附 **開始** 及 **不是這個**，才會擬寫。工作室擬寫 MC 題目及修改它自己的草稿。在 ✦ 擬題對話中，草稿下方的按鈕及跳轉按鈕會用它加入後在頁面上的題號：**把第 7 題改難**、**仿照第 7 題再擬一題**、**→ 第 7 題**。 -->
- **One ✦ AI row for writing: Write with AI….** The ✦ AI menu's writing tools are now one row that opens the
  **✦ Write** chat on what you selected: nothing selected → new questions; one question → draft it (or change it
  if it has words); several → rewrite them. ⌘K still finds **Draft this question**, **Modify this question** and
  **Draft an LQ** by name. **New explanation** and **Improve wording** are quick buttons in the chat for the
  question(s) you're on; their suggestions appear beside the text as before, and Improve wording stays in ✦ AI →
  Check for the whole paper. Where earlier notes say ✦ AI → Draft, Modify, Draft an LQ, Rewrite selected questions
  or Regenerate explanation, use **Write with AI…**.
  <!-- zh: **✦ AI 只有一個擬題選項：用 AI 擬題…。** ✦ AI 選單中的擬題工具合併為一個選項，會按你選取的內容開啟 **✦ 擬題** 對話：未選取任何內容 → 擬寫新題目；一條題目 → 擬寫該題（已有內容則修改）；多條題目 → 改寫這些題目。在 ⌘K 仍可按名稱找到「**擬寫這條題目**」、「**修改這條題目**」及「**草擬 LQ**」。**重寫解釋** 及 **改善字眼** 成為對話中的快速按鈕，處理你正在處理的題目；建議會一如以往顯示在原文旁，整份試卷的「改善字眼」仍在 ✦ AI → 檢查。較早的說明如提到 ✦ AI →「擬寫」、「修改」、「草擬 LQ」、「改寫所選題目」或「重寫解釋」，請改用「**用 AI 擬題…**」。 -->
- **Rewrite several questions in the same ✦ Write chat.** **Rewrite selected questions** no longer opens a
  window over the page: it opens the ✦ Write tab's chat with the questions as chips in the message box. Press
  **Reword**, or type what they should test instead (**Change the focus**) and send. Each question gets its own
  card, the original above the rewrite, and **Accept all** takes them in one step (⌘Z undoes it). A new request
  keeps the last run above it in the chat; the **✕** by the chips takes you back to writing new questions.
  <!-- zh: **在同一個 ✦ 擬題對話中改寫多條題目。** 「改寫所選題目」不再在頁面上開啟視窗，而是開啟 ✦ 擬題分頁的對話，所選題目會以標籤顯示在訊息框中。按 **換個說法**，或輸入要改為考核甚麼（**改變考核重點**）再傳送。每條題目各有一張卡，原題在上、改寫後在下，按 **全部接受** 可一次過接受（⌘Z 可復原）。提出新要求時，上一次的結果會保留在對話上方；按標籤旁的 **✕** 便回到撰寫新題目。 -->
- **Draft an LQ in the ✦ Write chat.** The **Draft an LQ** dialog is gone: in the **✦ Write** tab, ask for an
  LQ (or set ⚙ New questions to **LQ**, with a total or Any) and say what it should test. The AI picks the key point, finds real long
  questions on it, and writes a whole LQ with parts, marks and a marking scheme. It shows as a card in the chat
  and as a dashed draft on the page where it would go; **Accept** puts it in (⌘Z takes it out), **Try again**
  writes another and keeps the first as an older version. An LQ reference can be the one it follows. ✦ AI → **Draft an
  LQ…** now opens this chat.
  <!-- zh: **在 ✦ 擬題對話中草擬 LQ。** 「草擬 LQ」對話框已移除：在 **✦ 擬題** 分頁要求擬寫 LQ（或把 ⚙ 新題目設為 **LQ**，可選總分或「不限」），再說明題目要考核甚麼。AI 會選出學習要點、搜尋該課題的真實長題目，並撰寫一整條 LQ，包括分題、分數及評卷參考。它會在對話中以卡片顯示，並以虛線草稿顯示在試卷上將放入的位置；按 **接受** 便放入試卷（⌘Z 可取消），按 **再試一次** 會另擬一條，並把第一條保留為舊版本。LQ 參考題亦可作為依循的題目。✦ AI →「**草擬 LQ…**」現在會開啟這個對話。 -->
- **Change an LQ draft and ask about it in the ✦ Write chat.** An LQ the chat drafted no longer has to go into the
  paper before you can change it: ask "make it harder", "use new numbers" or "make it 8 marks" and the same card gets
  a new version, keeping the case, parts and marks you didn't ask to change, with its marking scheme rewritten to
  fit (the earlier version stays). It costs less than writing a new LQ. The chat also answers questions about an LQ
  draft, such as "why is part (b) worth 4 marks?" or "what would a full answer look like?", from its parts and
  marking scheme, without changing it.
  <!-- zh: **在 ✦ 擬題對話中修改 LQ 草稿及提問。** 對話擬寫的 LQ 不再需要先加入試卷才可修改：輸入「改難啲」、「換過啲數字」或「改成 8 分」，同一張卡便會出現新版本，你沒有要求更改的個案、分題及分數都會保留，評卷參考亦會相應改寫（舊版本會保留）。所用點數比擬寫一條新 LQ 少。對話亦會按 LQ 草稿的分題及評卷參考，解答「點解 (b) 有 4 分？」或「完整答案會是怎樣？」等問題，不會修改草稿。 -->
- **An LQ drafted in the ✦ Write chat is on one of the Past paper bank's LQ topics.** The AI now files each request
  under one of the LQ topics My questions and the **題庫** use (Elasticity, Tax, Government Intervention…), looks for
  real long questions in that topic first, and the card names the topic in the paper's language. To choose it
  yourself, set **Topic** in ⚙ or name it in your message; **Change** on the reply lists the same topics. The
  question goes in tagged with its topic and keeps its syllabus codes underneath, so search, My questions and
  older versions still find it. LQ drafts made before keep their key point.
  <!-- zh: **在 ✦ 擬題對話中草擬的 LQ 會歸入歷屆試題庫的 LQ 課題。** AI 現在會把每個要求歸入「我的題目」及 **題庫** 所用的其中一個 LQ 課題（彈性、稅項、政府干預……），先搜尋該課題的真實長題目，卡片亦會以試卷語言顯示課題。如要自行選擇，可在 ⚙ 設定 **課題**，或在訊息中說明；回覆中的 **更改** 會列出同樣的課題。題目放入試卷時會加上該課題的標籤，並保留課程代號，因此搜尋、「我的題目」及舊版本仍能找到它。之前草擬的 LQ 會保留原來的學習要點。 -->
- **Page breaks in the Content list.** Each page break you insert now shows in the Content sidebar too, in its
  place between the questions, as a dashed line with the same **Page break** label as on the page. Click or tap it
  to select that break and jump to it on the page; press Delete or use its **×** to remove it, and Undo brings it
  back. A question's own *Start on a new page* and the pages that simply fill up get no line.
  <!-- zh: **「內容」列表顯示分頁。** 你插入的每個分頁現在亦會在「內容」側欄中顯示，位於題目之間的相應位置，以虛線及與頁面上相同的「分頁」標示表示。按一下標示即可選取該分頁並跳到頁面上的位置；按 Delete 鍵或旁邊的 **×** 可移除，按「復原」可以還原。題目本身的「此題由新頁開始」及頁面寫滿時自動換頁，都不會顯示這條線。 -->
- **See and remove your page breaks.** Every page break you insert now shows on the page as a dashed line with a
  **Page break** label, in the gap above the page it starts. Click or tap the label to select it and press Delete, or
  use its **×**, to remove it; Undo brings it back. It is only there while you edit: Preview, printing, PDF and Word
  never show it. A question's own *Start on a new page* setting is unchanged and has no marker.
  <!-- zh: **看見並移除分頁。** 你插入的每個分頁現在都會在頁面上顯示為一條虛線，並標示「分頁」，位於它所開始的那一頁上方的空隙。按一下標示選取後按 Delete 鍵，或按旁邊的 **×**，即可移除；按「復原」可以還原。標示只在編輯時出現：預覽、列印、PDF 和 Word 都不會顯示。題目本身的「由新一頁開始」設定不變，也不會有這個標示。 -->
- **Past chats in the ✦ Write sidebar.** After New chat, the earlier chat is no longer out of reach: **History**
  beside it lists this paper's saved chats, newest first, with the first request, date and time and how many drafts
  each made. Tap one to open it again; the open one is marked. You can delete a chat there (it asks first). The list
  is off while the AI is writing. This computer keeps the newest 30 chats across all papers.
  <!-- zh: **✦ 擬題側欄的過往對話。** 按「新對話」之後，之前的對話不會再找不回來：旁邊的「對話紀錄」會列出這份試卷已儲存的對話（最新的在最上面），顯示第一個要求、日期時間和草稿數目。按一下就可重新開啟，目前開啟的會有標記。你也可以在這裡刪除對話（會先確認）。AI 撰寫期間，這個清單會暫時停用。這部電腦會保留最新的 30 個對話（所有試卷合計）。 -->
- **Delete your chat history.** In **History**, *Delete all chats for this paper* clears that paper's chats after
  asking, with how many it will delete. For everything, **Settings → AI → Chat history → Delete all chat history on
  this computer** removes every saved chat from ✦ Write and Econ Studio, together with the pictures in them, and
  leaves a fresh blank chat. Both ask first, say it can't be undone, and wait while the AI is writing. Questions you
  already added to a paper stay in the paper.
  <!-- zh: **刪除對話紀錄。** 在「對話紀錄」中，「刪除這份試卷的所有對話」會在確認後清除該試卷的對話，並顯示會刪除多少個。要清除全部，可到**設定 → AI → 對話紀錄 → 刪除這部電腦上的所有對話紀錄**：✦ 擬題和 Econ Studio 的所有已儲存對話連同其中的圖片都會移除，並留下一個全新的空白對話。兩者都會先確認、說明此操作無法復原，而且在 AI 撰寫期間不能使用。已加入試卷的題目會保留在試卷中。 -->
- **Balance the answer key of an MC paper.** Too many Ds, or the same letter four times running? Open **Setup →
  Worksheet → Answer key spread** (or ⌘K, *Balance answer key*). It shows how often each letter is the answer now
  and after, and which questions would move: only as many as needed, each by swapping the right option with the
  one at its new letter, so A, B, C and D come out about even with no letter more than 3 times in a row. Questions
  whose order matters stay as they are, and it says which and why: "(1) and (2) only" options, numbers in order,
  "All of the above" or "Both A and B", a pinned answer. Option letters in the explanation ("A is correct", "選項A")
  follow the move; letters that might be labels on a diagram ("point A") are left alone and listed for you to check.
  One click applies it all and one Undo takes it all back. It is one paper changed in place, not paper versions.
  <!-- zh: **平均 MC 試卷的答案分佈。** D 太多，或同一字母連續四題是答案？開啟 **頁面設定 → 工作紙 → 答案分佈**（或按 ⌘K 搜尋「平均答案分佈」）。它會顯示現時及調動後每個字母作為答案的次數，以及會調動哪些題目：只調動所需最少的題目，每題只把正確選項與新字母位置的選項對調，令 A、B、C、D 大致平均，同一字母不會連續超過 3 題是答案。次序有意義的題目會保持不變，並列明原因：「只有 (1) 及 (2)」一類選項、按次序排列的數字、「以上皆是」或「A 和 B 皆是」、已固定的答案。解釋中的選項字母（例如「A is correct」、「選項A」）會跟隨調動；可能是圖中標示的字母（例如「A點」）不會更改，並列出供你檢查。按一下即全部套用，復原一次即全部還原。這是直接改動同一份試卷，並非製作不同版本。 -->
- **Regenerate an MC question's explanation after you edit it.** Changed the question, the options or the answer
  by hand? Select the question, press its **✦ AI** and choose **Regenerate explanation**: the AI writes its
  explanation (and any option's rationale you had) again to fit the question as it is now, in the paper's languages
  with EDB terms. Each new text shows beside the old one, words taken out and put in; nothing changes until you press
  **Accept** (or **Accept all**), and one Undo puts the old one back. The question, its options and its answer are
  never changed. A question with no explanation yet tells you how to write one.
  <!-- zh: **修改 MC 題目後重寫解釋。** 自行改了題目、選項或答案？選取題目，按 **✦ AI**，再選 **重寫解釋**：AI 會按題目現時的內容重寫解釋（以及你已寫的各選項理據），使用試卷的語言及 EDB 用詞。每段新文字會與舊文字並排顯示，標出刪去及加入的字眼；按 **接受**（或 **全部接受**）前不會更改任何內容，復原一次即可還原。題目、選項及答案一概不會更改。未有解釋的題目會提示你如何撰寫。 -->
- **Draft or modify a question with the AI.** Select a question and press its **✦ AI**: two new choices.
  **Draft this question…** opens the **✦ Write** tab in the right sidebar with the settings for that question
  already filled in (its key point from its topic tags, the level, MC or statements, a long question's marks and
  parts). Change any of them, add past paper questions or your own as references, say anything else if you like,
  and press **Draft**: it writes the question for you (an MC question with its options, answer and explanation; a
  long question with its parts, marks, model answers and marking points; for a long question with a key point it
  can also learn from real long questions on it). **Modify this question…** opens in the same **✦ Write** tab: say
  what to change and it changes the question you have (its words, the MC answer, a long question's marks per part
  and per marking point, and its answer and marking scheme). Two quick buttons there do the common jobs in one tap:
  **Change the focus** asks what the question should test instead, and **Reword** says the same thing in other
  words, keeping its meaning, numbers and answer. EDB terms and your chosen wordings are kept, and you are warned
  when the answer or marking scheme may no longer fit, when an MC question's correct option seems to have moved
  (the answer is never changed for you), and, for Reword, when a number or the order of the options changed. Each
  reply shows exactly what would change, the text before and after; nothing is written until you press **Accept**,
  and **Undo** puts it back. Keep asking to refine it. It always edits the question you selected and never adds a
  new one. Pictures, tables and charts already in the question stay.
  <!-- zh: **用 AI 擬寫或修改題目。** 選取題目後按 **✦ AI**，新增兩個選項。**擬寫這條題目…** 會在右側欄開啟 **✦ 擬題** 分頁，並已按這條題目填好設定（按題目的課題標籤填上課題重點、程度、一般或陳述題、長題目的分數及分題數目）。你可更改任何設定、加入歷屆試題或你自己的題目作參考題、補充其他要求，然後按 **擬寫**，AI 便會寫出題目（MC 題連選項、答案及解說；長題目連分題、分數、參考答案及評分要點；有課題重點的長題目亦可參考該重點的真實長題目）。**修改這條題目…** 亦在同一 **✦ 擬題** 分頁開啟：說明要修改甚麼，AI 便會修改現有題目（文字、MC 答案、長題目每個分題及每個評分要點的分數，以及答案和評分準則）。分頁內有兩個快速按鈕：**改變考核重點** 會問你要改為考核甚麼；**換個說法** 會保留原有意思、數字及答案，只改用另一種說法。會保留 EDB 用詞及你選定的字眼；如答案或評分準則可能已不適用、MC 題的正確選項似乎改變了（答案不會自動更改），或在「換個說法」時數字或選項次序有改動，都會提示你。每個回覆都會清楚顯示將會更改甚麼，列出修改前後的文字；你按 **接受** 前不會寫入任何內容，按 **復原** 即可還原。可繼續提出要求再作修改。它只會修改你選取的題目，不會新增題目；題目內已有的圖片、表格及圖表會保留。 -->
- **Keep the watermark off a mock paper's cover.** A new tick, **Watermark on the cover** in Document
  setup → Cover (Cover options) and **Print it on the cover** in Page → Watermark. Untick it and the cover has no
  watermark, on screen, in print, PDF and Word, while every other page keeps it. Papers you
  already have look the same: the tick starts on.
  <!-- zh: **Mock 試卷封面可不印浮水印。** 「頁面設定 → 封面」的封面選項新增 **封面印上浮水印**，「頁面 → 浮水印」新增 **在封面列印**（同一設定）。取消剔選後，封面在屏幕、列印、PDF 及 Word 都不會有浮水印，其他頁面照常顯示。已有的試卷不變：此選項預設為剔選。 -->
- **Choose whether the AI uses your notes.** Where Mentor lets your account use your teaching notes, a **Use my
  notes** switch sits right beside the **Draft** / **Send** button in the **✦ Write** tab (in the paper's chat and in
  Draft this question) and beside **Draft** in Draft an LQ: one switch, the same everywhere. It starts on and this
  device remembers it. Turn it off and nothing uses your notes: questions from the ✦ Write chat, Draft this question,
  Modify this question, Regenerate explanation and Draft an LQ are written without them, and Check syllabus coverage and ✦ Tag topics get no hints from them, exactly as before notes existed.
  Accounts without notes see no switch.
  <!-- zh: **自行選擇 AI 是否使用你的筆記。** 若 Mentor 允許你的帳戶使用教學筆記，**✦ 擬題** 分頁的 **擬寫**／**傳送** 按鈕旁（試卷的擬題對話及「擬寫此題」）、以及「草擬 LQ」的 **擬寫** 按鈕旁會有 **使用我的筆記** 開關：各處是同一個開關。開關預設為開，並會記在這部裝置上。關上後，一律不使用你的筆記：✦ 擬題對話擬寫的題目、「擬寫此題」、「修改此題」、「重新產生解釋」及「草擬 LQ」都不會參考筆記，「檢查課程覆蓋」及「✦ 標記課題」亦不會以筆記作提示，與未有筆記功能前完全一樣。未有筆記功能的帳戶不會看到這個開關。 -->
- **The ✦ Write chat shows its options in full.** On a computer or an iPad, the options line beside **＋ Reference**
  (how many questions, the level, the language) now shows whole, over two or three short lines if needed, instead of
  being cut off with “…”. On a phone it stays on one line, shortened, so the row still fits; tap it for all the options.
  <!-- zh: **✦ 擬題對話會完整顯示選項。** 在電腦或 iPad 上，**＋ 參考題** 旁的選項（題數、程度、語言）現在會完整顯示，有需要時分兩三行，不再以「…」截斷。在手機上仍只佔一行並會縮短，讓整行放得下；點按即可看到所有選項。 -->
- **Admin accounts can use their DSEcon Mentor teaching notes (desktop app, when Mentor turns it on).** On an
  account Mentor allows, questions from the ✦ Write chat, Draft this question, Modify this question, Regenerate
  explanation and Draft an LQ are written with passages from your notes on Mentor, and say **Grounded in your notes (N)** when they were. Check syllabus
  coverage and ✦ Tag topics get Mentor's closest key points and past-paper topics as hints, and Tag shows **Mentor
  suggests** beside the AI's pick. The notes stay on Mentor: the editor never receives them. Every other account, and
  every own API key, works exactly as before.
  <!-- zh: **管理員帳戶可使用自己在 DSEcon Mentor 的教學筆記（桌面版，須 Mentor 開啟）。** 在 Mentor 允許的帳戶上，✦ 擬題對話擬寫的題目、「擬寫此題」、「修改此題」、「重新產生解釋」及「草擬 LQ」會參考你在 Mentor 上的筆記撰寫，並顯示 **已參考你的筆記（N）**。「檢查課程覆蓋」及「✦ 標記課題」會以 Mentor 找到最接近的課題要點及歷屆試題課題作參考，標記時並在 AI 建議旁顯示 **Mentor 建議**。筆記只留在 Mentor，編輯器不會收到。其他帳戶及你自己的 API key 一切如常。 -->
- **Admin accounts show unlimited credits.** Signed in with a DSEcon Mentor admin account, Settings → AI and the AI chip
  say **Admin account: unlimited credits** instead of a balance (which read 0 before the first job), with no Buy
  credits and no "running low" warning. Jobs on such an account were never refused for credits.
  <!-- zh: **管理員帳戶顯示不限點數。** 以 DSEcon Mentor 管理員帳戶登入時，「設定 → AI」及 AI 標籤會顯示 **管理員帳戶：不限點數**，不再顯示結餘（第一次使用前會顯示 0），亦不會顯示「購買點數」或「點數快將用完」。這類帳戶的工作從來不會因點數不足而被拒。 -->
- **Long questions in the Past paper bank (once they are published).** When the bank adds
  Paper 2 questions, an **MC | LQ** switch appears beside By topic / By year: LQ lists the
  long questions topic by topic, each with its marks and its parts as the paper numbers them
  in the source line (Q4(b), (c)). Search reads every part, and **Marks ≤** keeps short ones.
  Parts of one question filed under different topics can each go into your paper, and
  **New Paper 2** is offered for them. Their marks and marking schemes will be HKEAA's
  official ones only. Nothing changes until the bank publishes them.
  <!-- zh: **歷屆試題庫加入長題目（待發布後）。** 題庫發布卷二題目後，「按課題／按年份」旁會出現 **MC | LQ** 切換：LQ 按課題列出長題目，每題顯示分數，出處行保留原卷分題編號（第 4(b)、(c) 題）。搜尋會讀取每個分題，**分 ≤** 可篩出較短的題目。同一題分屬不同課題的分題可各自加入試卷，亦可用 **新 Paper 2**。長題目的分數及評卷參考只會採用香港考評局的官方版本。題庫發布前一切不變。 -->
- **Long questions from the Past paper bank: their marking scheme, room to write, and the HKEAA key.**
  Each long question's card has a **Marking scheme** button: it shows the official answers and
  marking scheme under each part, as your teacher version will print them, and flags a part
  whose scheme adds up to more or less than its marks. A card says when it is only part of a
  question ("part of a 3-part question"). Questions go into your paper with dotted lines
  from their marks, and blank axes where a part asks for a diagram (untick **Answer space** to
  leave them out). A new Paper 2 made from them opens its marking scheme in the HKEAA style,
  with a Marks column. On an iPhone or iPad the questions read at full size, and a long
  question's bar stays in view as you scroll.
  <!-- zh: **歷屆試題庫的長題目：評卷參考、答題空間及考評局格式答案。** 每張長題目卡新增 **評卷參考** 按鈕，在每個分題下顯示官方答案及評卷參考，與教師版所印的相同；分題的評卷參考合計與分數不符時會標示出來。卡片亦會註明是否只節錄題目的部分分題（「全題共 3 個分題，此為其中部分」）。題目放入試卷時會按分數加上虛線，分題要求以圖解釋時加上空白坐標軸（取消剔選 **答題空間** 即不加）。以這些題目新增的 Paper 2，評卷參考會以考評局格式（右方分數欄）開啟。在 iPhone 或 iPad 上，題目以原大顯示，捲動時長題目的標題列會保持可見。 -->
- **Long questions' marking schemes read as a scheme does, and their topics keep the bank's names.**
  Where a long question's official scheme is kept as plain text, its "@2; max: 4" now shows on the
  card the way a marking scheme shows it: **2@** and **max: 4** in the marks column on the right.
  Long-question topics are named as the bank names them, so a topic the bank renames shows its
  new name without an update.
  <!-- zh: **長題目的評卷參考按評卷格式顯示，課題名稱跟隨題庫。** 長題目的官方評卷參考以純文字保存時，卡片上的「@2; max: 4」現時與評卷參考的顯示方式相同：**2@** 及 **最高：4** 列於右方分數欄。長題目課題按題庫的名稱顯示，題庫更改課題名稱後毋須更新即可看到新名稱。 -->
- **Choose a paper's topics.** New worksheet, Document setup → Paper plan (⌘K → Topics) and a paper set's
  Set details now have a **Topics** field: tick whole topics A–J and the electives, or open a
  topic to pick its sub-topics, with quick picks **All topics**, **Compulsory Part** and
  **This term** (save your own term's topics on this device). Every paper starts on all
  topics, mock sets too, so nothing changes until you choose. Once chosen, Paper plan
  shows how many of those sub-topics your questions are tagged with and which are not yet,
  a question tagged with a topic outside the paper's topics gets a gentle note (and a dot in
  Content), and the 題庫 tab shows this paper's topics first. Set details copies the topics to
  every paper of the set and tells you when they differ. Files with topics still open in
  older versions.
  <!-- zh: **選擇試卷的課題範圍。** 「新增工作紙」、「頁面設定」→「試卷規劃」（⌘K → 課題範圍）及試卷組的「試卷組資料」新增**課題範圍**：可剔選整個課題 A–J 及選修部分，或打開課題逐個選擇細項；快速選擇有**全部課題**、**必修部分**及**本學期**（可在這部裝置儲存本學期的課題）。每份試卷（包括模擬試卷組）預設為全部課題，未選擇前一切不變。選好後，「試卷規劃」會顯示題目已標記多少個範圍內的細項、哪些尚未標記；標記了範圍以外課題的題目會有溫和提示（「內容」亦有小圓點），題庫分頁會先顯示這份試卷的課題。「試卷組資料」會把課題範圍套用到試卷組的每份試卷，不一致時會提示。設有課題範圍的檔案在舊版本仍可開啟。 -->
- **✦ The syllabus coverage report counts within the paper's topics.** With topics chosen,
  coverage percentages and gaps count only those topics (a whole set uses all its papers'
  topics), questions outside them are listed, and topics outside are shown greyed.
  <!-- zh: **✦ 課程覆蓋報告按試卷的課題範圍計算。** 選了課題範圍後，覆蓋百分比及缺口只計算範圍內的課題（整個試卷組按各份試卷的範圍合計），會列出範圍以外的題目，範圍以外的課題以灰色顯示。 -->
- **✦ Rewrite several questions with AI: change what they test, or say them another way.** Select
  two or more questions, press **✦ AI** (or right-click → ✦ AI…, or ⌘J), then **Rewrite selected
  questions…**. (For one question, the same two choices are quick buttons in **Modify this
  question…**.) Pick **Change the focus** and say what they should test instead (for
  example "price elasticity of supply instead of demand"), or **Reword** to keep the meaning,
  numbers and answer in other words. It works for MC and long questions, in English, 中文 or
  both. You see each original and rewritten
  question side by side, the words taken out and put in marked, and nothing changes until you
  press **Accept** (one step to undo); **Try again** asks for a different version, **Keep
  original** leaves it as it is. EDB terms and your chosen wordings are kept. The dialog warns
  you when the answer or marking scheme may no longer fit, when an MC question's correct option
  seems to have moved, and, for Reword, when a number or the order of the options changed.
  <!-- zh: **✦ 用 AI 一次改寫多條題目：改變考核重點，或換個說法。** 選取兩條或以上題目後按「✦ AI」（或按右鍵 →「✦ AI…」，或按 ⌘J），再選「改寫所選題目…」。（只改一條題目時，同樣兩個選擇是「修改這條題目…」內的快速按鈕。）選「改變考核重點」並說明要改考甚麼（例如「改考供應的價格彈性而非需求」），或選「換個說法」，保留原有意思、數字及答案，只改用另一種說法。適用於 MC 及長題目，英文、中文或雙語皆可。原題與改寫後的題目會並排顯示，刪去和加入的字眼都有標示；按「接受」前不會更改任何內容（一步即可復原）；「再試一次」會要求另一個版本，「保留原題」則維持原樣。會保留 EDB 用詞及你選定的字眼。如答案或評分準則可能已不適用、MC 題的正確選項似乎改變了，或在「換個說法」時數字或選項次序有改動，對話框都會提示你。 -->
- **✦ Draft a long question with AI, written like real HKDSE questions.** In **✦ AI** choose
  **Draft an LQ…** and say what it should test (for example "unit tax on cigarettes, with a diagram
  part"), and pick a total if you like. The AI picks the topic itself (you can change it), reads real
  long questions on that topic, past papers from the Past paper bank and your own saved long
  questions, and writes a whole question: the case and its data table, parts (a), (b) and (i), (ii)
  with marks, and a marking scheme for every part in HKEAA's style (marks per point, "any 2",
  "max"). You see it as your teacher version will print it, with anything to check (a scheme
  that does not add up to its part, a total you did not ask for, EDB terms, words too close to a
  real question), and nothing goes in until you press **Add to paper** (one step to undo); **Try
  again** writes a different one. It is marked AI-made until you check it, and its marking scheme
  is the AI's, not HKEAA's. Point-marked parts only for now.
  <!-- zh: **✦ 用 AI 草擬長題目，參考真實 HKDSE 題目撰寫。** 在「✦ AI」選「草擬 LQ…」，說明題目要考核甚麼（例如「香煙從量稅，包括繪圖分題」），亦可選總分。AI 會自行選出課題（你可更改），參考該課題的真實長題目：試題庫的歷屆試題及你儲存的長題目，然後撰寫整條題目：個案及數據表、(a)、(b) 及 (i)、(ii) 分題連分數，以及每個分題按考評局格式的評卷參考（每點分數、「任何兩點」、「最多」）。你會先看到教師版的樣子，連同需要檢查的地方（評卷參考與分題分數不符、總分與要求不同、EDB 用詞、與真實題目太相似），按「加入試卷」前不會加入（可一步復原）；按「再試一次」會寫另一條。題目會標示為 AI 製作，直至你檢查；評卷參考由 AI 撰寫，並非考評局的。現時只有按要點給分的分題。 -->
- **✦ Turn an imported picture into a diagram you can edit.** Select a picture on the page (for
  example a graph that came in from a PDF) and choose **✦ Recreate as diagram** on its bar, or find
  it in ⌘K or the ✦ AI menu. The AI redraws it as an ordinary diagram, with the same curves, labels,
  points and shading, and you see the picture and the new diagram side by side before anything
  changes. The labels on the picture are checked against the diagram, and anything missing or added
  is pointed out. **Replace the picture** puts the diagram in its place at the same width;
  **Restore picture** on the diagram puts the picture back. A photograph, a table, a blank box or
  a kind of diagram the app can't draw yet stays a picture, and the AI says what it is.
  <!-- zh: **✦ 把匯入的圖片轉為可編輯的圖表。** 在頁面上選取一張圖片（例如從 PDF 匯入的圖表），在其工具列選「✦ 重繪為圖表」，或在 ⌘K 或 ✦ AI 選單中找到此功能。AI 會把圖片重繪為一般圖表，曲線、標示、點及陰影都一樣；改動前你會看到圖片與新圖表並排對照。程式會核對圖片上的標示是否都在圖表上，並指出欠缺或多出的部分。「取代圖片」會把圖表放在圖片的位置，闊度相同；在圖表上按「還原圖片」即可放回圖片。照片、表格、空白方框或本程式暫時未能繪製的圖表會保留為圖片，AI 會說明那是甚麼。 -->
- **✦ Recreate as diagram now checks the lines too, and sees the whole page.** For a picture from
  a PDF, the app now keeps the lines the PDF drew in it, and checks that the diagram has each one
  in the same direction, including a line from the origin. A line the diagram leaves out is shown
  in red, and the AI gets one more try. The whole page the picture came from also goes to the AI,
  so it can read a label the crop cut off and the question's options. A scanned page has no lines
  to check, and the dialog says so.
  <!-- zh: **✦「重繪為圖表」現在也會核對線條，並參考整頁內容。** 對於從 PDF 匯入的圖片，本程式現在會保留 PDF 在圖中畫出的線條，並核對圖表是否以相同方向畫出每一條，包括由原點出發的線。圖表欠缺的線會以紅色顯示，AI 會再嘗試一次。圖片所在的整頁亦會一併傳送給 AI，讓它讀到裁切時被切去的標示及題目的選項。掃描頁沒有線條可核對，對話框會說明。 -->
- **✦ Recreate as diagram is stricter, and works on scanned papers too.** A tiny mark, an empty
  box or a "Go on to the next page" arrow is recognised before anything is sent and no credits
  are used; **Try anyway** sends it all the same. Labels are now checked as printed, so point a
  and area A are not the same, and words in the 中文 copy are checked too. When something is left
  to check, the diagram can only be placed with the editor open (**Replace and edit**). On a
  scanned paper the labels are checked against the words the scan was read as, and the dialog
  says plainly when there was nothing in the file to check against. Small figures from a PDF are
  kept sharper.
  <!-- zh: **✦「重繪為圖表」更嚴謹，亦適用於掃描試卷。** 細小的標記、空白方框或「轉下頁」箭頭會在傳送前被辨認出來，不會使用點數；按「仍要嘗試」仍可傳送。標示現在按印刷時的大小寫核對，點 a 與區域 A 不再視為相同；中文圖表的文字亦會核對。如仍有需要檢查的地方，只可在開啟編輯器時放入圖表（「取代並編輯」）。對於掃描試卷，標示會按掃描辨識出的文字核對；如檔案中沒有可核對的內容，對話框會清楚說明。從 PDF 匯入的細小圖表亦會保存得更清晰。 -->
- **✦ Recreate as diagram copies more pictures, with fewer needless warnings.** When a small
  picture's labels would run into each other, its diagram is drawn a little wider, and the dialog
  says so. The diagram prints only what the picture prints, with the picture's own axis titles
  (such as "$" and "Q"), and a key such as "MR: marginal revenue" no longer counts as missing
  labels. It can now draw two MC curves meeting MR at one point, a price line drawn dashed across
  the graph ("Controlled rent"), and two straight lines from the origin with different slopes (a
  regressive and a proportional tax). Trade diagrams keep the letters at a CPF's ends. In a figure
  imported from a PDF, a small subscript stays with its label (SRAS₀, not SRAS), and two labels
  set one above the other are no longer read as one; on a scanned paper, a label read without its
  subscript counts as the one printed with it. The check now also notices a number the picture
  prints on its axes that the diagram leaves out, and a line the diagram draws that the picture
  does not; a word the PDF printed in pieces counts as printed.
  <!-- zh: **✦「重繪為圖表」能重繪更多圖片，不必要的提示亦較少。** 細小圖片的標示如會互相重疊，圖表會畫得稍闊一點，對話框會說明。圖表只印出圖片上有的內容，並使用圖片本身的坐標軸標題（例如「$」及「Q」）；「MR: marginal revenue」之類的圖例不再被視為欠缺的標示。現在可以畫出兩條與 MR 相交於同一點的 MC 曲線、橫跨圖表的虛線價格線（「Controlled rent」），以及兩條斜率不同、由原點出發的直線（累退稅與比例稅）。貿易圖表會保留 CPF 兩端的字母。從 PDF 匯入的圖中，細小的下標會與標示保持在一起（SRAS₀ 而非 SRAS），上下排列的兩個標示亦不再被讀成一個；在掃描試卷上，辨識時缺了下標的標示會視為印有下標的那個。現在亦會指出圖片坐標軸上有、但圖表欠缺的數字，以及圖表有、但圖片沒有的線條；PDF 分開幾段印出的字亦會視為已印出。 -->
- **The Question studio draws a supply curve from the origin, and checks what the explanation says
  an area is.** A question that names "area 0abc", as HKDSE 2025 Paper 1 Q22 does, now gets its
  figure: S₀ from 0, the shifted supply starting at a on the quantity axis (or the price axis), and
  every letter printed. When the explanation or a statement calls an area the increase in producer
  surplus, the deadweight loss, the tax revenue or the subsidy spending, the studio works that area
  out from the market on the figure; a draft that gets it wrong is written again once, and if it is
  still wrong it is marked to check, never shown as passing.
  <!-- zh: **擬題工作室能畫由原點開始的供應曲線，並核對解說所指的面積。** 題目若像 HKDSE 2025 年 Paper 1 第 22 題般提及「面積 0abc」，現在可畫出相應圖表：S₀ 由 0 開始，移動後的供應曲線由數量軸（或價格軸）上的 a 開始，所有字母均會印出。若解說或陳述指某面積是生產者盈餘的增加、效率損失、稅收或津貼開支，工作室會按圖中市場計出該面積；說錯的草稿會重寫一次，若仍然錯誤，會標示為需要檢查，絕不會顯示為通過。 -->
- **The Question studio draws area questions that no ready figure covers, and still checks the key.**
  For two policies at once (a unit tax and a minimum price, a maximum price and then a tax) or one
  policy replaced by another, it draws the curves, letters the areas or their corners, and works the
  deadweight loss, the surpluses, the tax revenue or the tax burdens out from the market itself. A
  figure whose keyed area is not that area is refused and shown as a warning, never as right.
  <!-- zh: **擬題工作室能繪畫沒有現成圖形的面積題，並仍會核對答案。** 若題目同時有兩項政策（如從量稅加最低價格、先設最高價格再徵稅），或由一項政策改為另一項，它會畫出曲線、以字母標出面積或其頂點，並按市場本身計出效率損失、消費者剩餘與生產者剩餘、稅收或稅負。若答案所指的面積不是該面積，該圖會被拒絕並以警告顯示，絕不會當作正確。 -->
- **The Question studio draws import quotas with the question's own labels.** Demand, domestic
  supply, the world price and the supply with the quota (kinked at the world price, flat for the
  quota, and it keeps that shape when you drag supply or the world price), the price with the
  quota, the four quantities, the "Import quota" brace and the quota rent, as in HKDSE 2016–2022
  Paper 1. It also draws the brace alone between supply and demand (2016, 2019), a quota raised or
  cut with two kinked supplies (2017), and demand rising under the quota (2021 Paper 2). For a
  question of statements ("domestic output will fall") it works out both states, reading the change
  from the question ("doubles the import quota", "abolishes the quota"), and refuses a key that
  depends on how steep the curves are.
  <!-- zh: **擬題工作室能以題目自己的標示繪畫進口配額圖。** 需求、本地供應、國際價格及有配額的供應（在國際價格處屈折，配額部分為水平，拖動供應或國際價格時仍保持此形狀），配額下的價格、四個數量、「進口配額」括號及配額租金，如 HKDSE 2016 至 2022 年 Paper 1。它亦能只畫供應與需求之間的配額括號（2016、2019 年）、以兩條屈折供應曲線表示配額增加或削減（2017 年），以及配額不變下需求上升（2021 年 Paper 2）。若題目是一組陳述（如「本地產量將會下降」），它會按題目所述的改變（如「把進口配額增加一倍」、「取消配額」）計出前後兩個狀態，並拒絕取決於曲線斜率的答案。 -->
- **A trade figure that asks what trade will do now shows the world price line.** When the question
  names a world price line (such as TT′) but the figure must not show the answer, the line is drawn
  beside the frontier at the world price's slope, without the consumption possibility frontier.
  <!-- zh: **詢問貿易後會怎樣的貿易圖現在會畫出國際價格線。** 若題目提及國際價格線（如 TT′）但圖不可顯示答案，該線會以國際價格的斜率畫在生產可能曲線旁，而不畫出消費可能曲線。 -->
- **The Question studio draws trade with production possibility frontiers, from the question's own
  numbers.** One or two countries' frontiers, straight or bowed out, with the numbers on the axes;
  the world price, the production point with trade (complete specialisation on a straight frontier,
  where a bowed one is as steep as the world price), the consumption possibility frontier, the
  consumption point, and brackets for exports and imports, as in HKDSE 2013–2025 Paper 2. It works
  out which good each country exports and every number that follows from the question's, so a
  frontier never has the wrong slope. A figure the student completes prints only what the question
  gives, with the model answer in red for the marking scheme.
  <!-- zh: **擬題工作室能按題目自己的數字繪畫生產可能曲線與貿易。** 一個或兩個國家的生產可能曲線（直線或向外凸），軸上標出數字；國際價格、貿易後的生產點（直線曲線完全專門化，向外凸的曲線在斜率等於國際價格之處）、消費可能曲線、消費點，以及出口量和進口量的括號，如 HKDSE 2013 至 2025 年 Paper 2。它會計出每個國家出口哪種物品及由題目數字推出的每個數值，曲線斜率不會出錯。若學生要在圖上作答，題目只印出題目提供的部分，模範答案則以紅色畫在同一圖上，供評卷參考使用。 -->
- **The Question studio draws the monopoly firm with the question's own labels.** Demand, marginal
  revenue worked out from demand (same starting point, twice as steep, and it stays that way when
  you drag demand), and a marginal cost that is constant, rising, zero or U-shaped, with the
  profit-maximising output and price, the efficient output and the deadweight loss. It also draws a
  change in marginal cost (the old and new output, price and deadweight loss, as in HKDSE 2018,
  2019 and 2025 Paper 2), a cost fall where the firm keeps its price and output (2016), and a
  lump-sum tax that changes nothing (2015, 2020). A figure the student completes prints only what
  the question gives; the model answer is drawn on it in red for the marking scheme.
  <!-- zh: **擬題工作室能以題目自己的標示繪畫壟斷廠商圖。** 需求、由需求計出的邊際收入（起點相同、斜率為兩倍，拖動需求時仍保持），以及固定、上升、為零或 U 形的邊際成本，並標出謀取最大利潤的產量和價格、有效率產量及效率損失。它亦能繪畫邊際成本的改變（新舊產量、價格及效率損失，如 HKDSE 2018、2019 及 2025 年 Paper 2）、成本下降但廠商維持價格及產量（2016 年），以及不改變任何曲線的定額稅（2015、2020 年）。若學生要在圖上作答，題目只印出題目提供的部分，模範答案則以紅色畫在同一圖上，供評卷參考使用。 -->
- **The Question studio draws price controls in two states.** A price ceiling or floor lowered or
  raised (two price lines, on either side of equilibrium), a quota enlarged or cut, and demand or
  supply shifting while a ceiling, floor or quota stays, as in HKDSE 2021 Q17, 2020 Q20, 2026 Q16
  and the Paper 2 quota questions. It works out where each line goes from whether the control is
  effective before and after, shades or letters the deadweight loss added or removed, and draws the
  old and the new shortage. For a question of statements ("the producer surplus will decrease") it
  checks the key against both states, and refuses a key that depends on how steep the curves are.
  <!-- zh: **擬題工作室能繪畫兩個狀態的價格管制。** 調低或調高價格上限或下限（兩條價格線，可在均衡價格之上或之下）、增加或削減配額，以及在價格上限、下限或配額不變下需求或供應的轉變，如 HKDSE 2021 年第 17 題、2020 年第 20 題、2026 年第 16 題及 Paper 2 的配額題。它會按管制在前後是否有效決定每條線的位置，為增加或減少的效率損失加上陰影或字母，並標出原先及新的短缺。若題目是一組陳述（如「生產者盈餘將會減少」），它會以前後兩個狀態核對答案，並拒絕取決於曲線斜率的答案。 -->
- **The Question studio draws more HKDSE figures, and no longer passes a figure that hides what the
  question asks.** It now draws the money market with the question's own labels (Ms and Md lines
  with lettered crossings, or one money-demand curve shifting with no supply line), two lettered
  points on one curve, an import quota marked as a bracket at the world price, AD–AS figures where
  SRAS shifts until the economy is back on the LRAS, an output-gap bracket between Y and Yf, old and
  new tax schedules whose allowance and cap change separately, pie charts, and a per-unit subsidy
  raised from one amount to another with corner letters. A figure that draws two things on the
  same spot (two brackets, two points, two lines that look like one) or a stock example in place
  of the question's own data is fixed before you see it.
  <!-- zh: **擬題工作室能繪畫更多 HKDSE 圖表，亦不會再讓蓋住題目重點的圖表通過檢查。** 現在可按題目自己的標示繪畫貨幣市場（貨幣供應及貨幣需求線，交點以字母標示；或只有一條移動的貨幣需求曲線、沒有供應線）、同一曲線的兩個以字母標示的點、在世界價格以括號標示的進口配額、SRAS 移動至經濟回到 LRAS 的 AD–AS 圖、Y 與 Yf 之間的產出缺口括號、免稅額與上限各自改變的新舊稅制圖、圓形圖，以及每單位津貼由一個金額提高至另一金額並以角位字母標示的圖。若圖中兩樣東西畫在同一位置（兩個括號、兩個點、兩條看似一條的線），或以範例圖代替題目自己的數據，擬題工作室會在你看到前修正。 -->
- **The Question studio draws flow charts.** Questions on value added and GDP get the chain of
  firms with the amounts on the arrows (HKDSE 2021 Paper 1 Q23), and questions on the circular
  flow or the production stages get those charts, as ordinary flow charts you can edit. The
  studio checks that every flow the question names (Flow X, E and F) is labelled on the chart.
  <!-- zh: **擬題工作室能繪畫流程圖。** 關於增加價值及本地生產總值的題目會得到各廠商之間的生產鏈，箭嘴上標示金額（HKDSE 2021 年 Paper 1 第 23 題）；關於收入循環流程或生產層次的題目會得到相應的流程圖，全部都是可編輯的一般流程圖。擬題工作室會檢查題目提及的每個流量（流量 X、E 和 F）都已標示在圖上。 -->
- **The Question studio draws Lorenz curves the way HKDSE prints them.** A question comparing two
  economies gets one square box per economy, titled as the stem names them; a question about a
  change gets both curves in one box, lettered by the curves, with the key beside the box. The
  curves are smooth, run from corner to corner under the line of equality and never cross; the
  line of equality and a 20% grid with 0–100 are drawn when the question wants them. The studio
  checks that every economy and curve the question names is on the figure and that the answer
  agrees with the drawing, and fixes the figure before you see it.
  <!-- zh: **擬題工作室能按 HKDSE 的方式繪畫洛倫茲曲線。** 比較兩個經濟體的題目，每個經濟體各有一個正方形圖框，標題與題幹所用名稱一致；關於變化的題目，兩條曲線畫在同一圖框內，字母標在曲線旁，圖例放在圖框旁邊。曲線平滑，由一角伸延至另一角，位於絕對平等線之下，且互不相交；題目需要時會畫出絕對平等線及以 20% 為一格、標示 0–100 的方格。擬題工作室會檢查題目提到的每個經濟體及曲線都在圖上，以及答案與圖表相符，並在你看到前修正圖表。 -->
- **My questions in the Question studio's reference picker lists your questions by MCQ topic.**
  As in the Past paper bank, the sections A–J open onto their MCQ topics (Elasticity, Price
  Ceiling…), each with how many of your multiple-choice questions it holds; questions filed under a
  section alone show as General, untagged ones as No topic. Find a topic by name, pick All topics to
  see everything, and search and Last used or made still narrow the list.
  <!-- zh: **擬題工作室參考題選擇器的「我的題目」按 MCQ 課題列出你的題目。** 與歷屆試題庫一樣，A 至 J 部分可展開至各 MCQ 課題（彈性、價格上限……），並顯示每個課題有多少條你的多項選擇題；只標示部分的題目列為「一般」，未有課題的列為「未有課題」。可按名稱搜尋課題，選「所有課題」查看全部，搜尋及「最近使用或製作」仍可收窄清單。 -->
- **The Question studio draws topic E diagrams right.** Questions on consumer and producer
  surplus, a per-unit tax or subsidy, a price ceiling, a price floor or minimum wage, a quota, an
  external cost or benefit, a rise in cost, or a tariff now get the HKDSE diagram the question
  needs: supply moves the right way, the price line sits on the right side, the areas are lettered
  A, B, C … the way the options name them, and nothing on the figure gives the answer away. The
  studio works the answer out from the letters on the diagram and fixes the drawing when it does
  not match the key. Every diagram is an ordinary editable diagram, in English and 中文.
  <!-- zh: **擬題工作室能正確繪畫 E 部分（效率）的圖表。** 關於消費者及生產者盈餘、從量稅或從量津貼、價格上限、價格下限或最低工資、配額、界外成本或界外利益、成本上升或關稅的題目，現在會得到題目所需的 HKDSE 圖表：供應曲線向正確方向移動，價格線在正確的一方，面積按選項所用的 A、B、C……標示，圖上不會透露答案。擬題工作室會從圖上的字母推算答案，與答案不符時會修正圖表。每幅圖都是可編輯的一般圖表，有英文及中文版本。 -->
- **The Question studio answers change requests faster on DSEcon Mentor credits.** Once drafts
  are on the page, a message that changes a draft ("Q2 太易", "the options are too long"), asks for
  one more like a draft, or doesn't say which draft is read first by Jev, a fast model made for
  choosing from a list. The change starts straight away, or the studio asks "Which draft do you
  mean?", without the main model's slower read: about 7 credits and a few seconds less for
  each such message. New questions and questions about a draft are read as before, and so is
  anything Jev isn't sure of. With your own key nothing changes.
  <!-- zh: **使用 DSEcon Mentor 點數時，擬題工作室處理修改要求更快。** 頁面上已有草稿時，修改草稿的訊息（如「Q2 太易」、「選項太長」）、要求多出一題類似某份草稿的題目，或未說明是哪份草稿的訊息，會先由專為從清單中作選擇而設的快速模型 Jev 理解。修改會立即開始，或工作室會即時問「你指哪一份草稿？」，不用再等主要模型較慢的理解：每則這類訊息約省 7 點及數秒。要求新題目及詢問草稿的問題會照舊處理，Jev 未能確定的訊息亦然。使用自己的金鑰時一切不變。 -->
- **AI can suggest topics for your untagged questions.** In the Question bank, ✦ AI → **Tag
  topics** suggests a syllabus part and topic for each untagged question (one question, your
  ticked list, every question shown, or "All untagged"), from your MCQ topics, plus one of your own 題型 when one
  fits, with a short reason and how sure it is. Nothing is saved until you accept: accept each,
  change it with the usual topic picker, skip it, or Accept all; Undo takes an accept back.
  Questions that already have topics are left alone; for one that has, "Suggest topics again"
  replaces its topics only when you accept. Topics always come from the bank's own list (your
  72 MCQ topics, and the electives). It uses your AI as the other AI tools do (DSEcon Mentor credits, with an estimate first,
  or your own key), sends several questions per request, shows progress and can be stopped.
  With DSEcon Mentor credits it runs on Jev, a fast model made for choosing from a list: tagging
  100 questions uses about 12 credits and takes seconds, and under each suggestion you see the
  topic's syllabus points in place of the AI's reason. With your own key it runs on your chosen
  model (with your own Gemini key, the Flash-Lite switch covers it too).
  A question with parts gets a suggestion for each part, (a), (b), (b)(i) and so on, and you
  accept, change, skip or undo each part on its own, or accept all its parts at once; each part
  keeps its own topics.
  <!-- zh: **AI 可為未標記的題目建議課題。** 在題庫按 ✦ AI →「標記課題」，AI 會為每條未標記的題目（這條題目、已剔選的題目、所有顯示的題目或「所有未標記」）從你的 MCQ 課題中建議課題，如有合適的會一併建議你自己的題型，並附簡短原因及把握程度。接受前不會儲存任何內容：可逐條接受、用課題選擇器更改、略過，或全部接受；「復原」可取消已接受的建議。已有課題的題目不會更改；如對已有課題的題目使用「重新建議課題」，只有在你接受後才會取代原有課題。課題一律來自題庫自己的清單（你的 72 個 MCQ 課題及選修單元）。與其他 AI 工具一樣使用你的 AI（DSEcon Mentor 點數，事先顯示估算；或你自己的金鑰），每次傳送多條題目，顯示進度，可隨時停止。使用 DSEcon Mentor 點數時會用專為從清單中作選擇而設的快速模型 Jev：標記 100 條題目約用 12 點，數秒完成，每項建議下會顯示該課題的課程綱要要點，取代 AI 的原因說明。使用自己的金鑰時會用你所選的模型（使用自己的 Gemini key 時，Flash-Lite 開關亦包括此工作）。有分題的題目會按每個分題（(a)、(b)、(b)(i) 等）建議課題，你可逐個分題接受、更改、略過或復原，亦可一次接受所有分題；每個分題會保留各自的課題。 -->
- **Your own Gemini key can use the cheaper Flash-Lite for simple jobs.** In Settings → AI,
  with your own Google Gemini key, a new switch "Use the cheaper Gemini Flash-Lite for simple
  jobs" runs translation (also the question bank's "fill missing 中文"), AI topic tagging and Test
  connection on Gemini 3.5 Flash-Lite, the same split DSEcon Mentor uses. Every other AI job keeps the model
  you chose. It is off unless you turn it on, it uses your own Google quota, and answers may
  differ slightly. If your key can't use Flash-Lite, the job runs on your chosen model and a
  small notice says so once.
  <!-- zh: **使用自己的 Gemini API key 時，簡單工作可改用較便宜的 Flash-Lite。** 在「設定 → AI」使用自己的 Google Gemini key 時，新增開關「簡單工作（翻譯、標記課題、測試連線）改用較便宜的 Gemini Flash-Lite」，翻譯（包括題庫的「補上缺少的中文」）、AI 標記課題和測試連線會改用 Gemini 3.5 Flash-Lite，與 DSEcon Mentor 的分工相同。其他 AI 工作仍用你所選的模型。此開關預設關閉；會用你自己的 Google 配額，答案可能略有不同。如果你的 key 未能使用 Flash-Lite，該工作會改用你所選的模型，並顯示一次簡短提示。 -->
- **The Question studio writes questions with several diagrams.** Like HKDSE 2023 Paper 1 Q36,
  it can now write "Which of the following diagrams …" with four small graphs (1)–(4) in the
  question (tax payment or tax rate against income, and other plain graphs), or a diagram under
  every option A–D, as in 2024 Q11. All the diagrams are drawn in one go. The answer check reads
  every diagram, and for a grid of tax graphs it works the answer out from the drawings. Each
  diagram can be edited by hand. Such a question may use about a third more AI credits than one
  with a single diagram.
  <!-- zh: **擬題工作室可擬寫有多幅圖表的題目。** 如 HKDSE 2023 Paper 1 第 36 題，現在可擬寫「下列哪些圖……」，題目內有四幅小圖 (1)–(4)（例如稅款或稅率與收入的關係圖及其他簡單圖表），或如 2024 年第 11 題般每個選項 A–D 各有一幅圖。所有圖表一次過繪畫。答案檢查會閱讀每一幅圖；若是一組稅項圖，更會從圖中推算答案。每幅圖都可以自行修改。這類題目所用的 AI 點數可能比只有一幅圖的題目多約三分之一。 -->
- **Improve the wording of your own MC questions.** ✦ AI → Improve wording (HKDSE style), next
  to Check terms, sends the MC questions you pick to the AI with the HKDSE Paper 1 house style
  and suggests better wording, grammar and structure, in English and 中文 as the question has
  them. Nothing changes until you say so: a card beside each changed text shows the words taken
  out and put in and why; Accept one, or Accept all (one Undo), or Discard. A suggestion that
  would change a number, the order of the options or the answer is shown but never applied.
  <!-- zh: **改善你自己 MC 題目的字眼。** ✦ AI → 改善題目字眼（HKDSE 風格）（在「按 EDB 詞彙表檢查用詞」旁）會把所選的 MC 題目連同 HKDSE Paper 1 的出題風格交給 AI，建議更好的字眼、文法和句子結構，按題目原有的英文或中文修改。你確認前不會更改任何內容：每段改動的文字旁有卡片，顯示刪去和加入的字眼及原因；可逐項接受、全部接受（一次復原），或捨棄。會改動數字、選項次序或答案的建議只會顯示，絕不套用。 -->
- **The Question studio writes like an HKDSE paper.** The AI now follows the house style of
  HKDSE Economics Paper 1, measured on all 725 HKDSE questions in the past-paper bank: how the
  question line is asked ("Which of the following …?", blanks, 「下列哪項／哪些」), short
  sentences, "Suppose …" for a change, bold capitals for **NOT**, combination options exactly
  like the papers' ("(1) and (2) only", 「只有 (1)、(2)」), numbers in ascending order and
  "10 000" with a space, full-width 中文 punctuation. A new **HKDSE style** line on every draft
  says what does not follow it (a note to read, never a block).
  <!-- zh: **擬題工作室所擬的題目更像 HKDSE 試卷。** AI 現依照 HKDSE 經濟科 Paper 1 的出題風格擬題，風格取自歷屆試題庫中全部 725 道 HKDSE 題目：題目的問法（"Which of the following …?"、填充、「下列哪項／哪些」）、簡短句子、以「假設……」帶出變化、以粗體大寫標示 **NOT**、組合選項與試卷寫法一致（"(1) and (2) only"、「只有 (1)、(2)」）、數字由小至大排列並寫成「10 000」、中文使用全形標點。每份草稿新增 **HKDSE 風格** 一行，列出不符合之處（僅供參考，不會阻擋）。 -->
- **Studio cards say whether the answer matches the diagram.** When the AI draws a diagram for a
  question, each draft card (and its row in the ✦ Write panel and the Version list) now shows the
  result of working the answer out again from the drawing: a quiet ✓ when it matches, a red
  warning when the drawing gives another option, and "Check the key again" after you changed the
  diagram by hand.
  <!-- zh: **擬題工作室的草稿會標明答案是否與圖表相符。** AI 為題目繪圖後，每張草稿卡（以及 ✦ 擬題面板和版本清單中的該行）會顯示由圖表重新推算答案的結果：相符時顯示低調的 ✓；圖表得出另一個選項時顯示紅色警告；你手動修改圖表後則提示「請再核對答案」。 -->
- **Edit the studio's questions yourself.** Every question the AI writes in the Question studio
  now has an **Edit** button: change the question, the options, the correct answer and the
  explanation in the same fields as the editor (bold, subscripts and fractions included), and
  open its diagram in the diagram editor you use in a worksheet. Your edits cost no AI credits.
  Saving keeps your version beside the AI's: a **Version** list on the card shows every version,
  newest first, who made it (the AI, or you) and when, and you can go back to any of them, or
  press **Undo edit**. The checks that run on your computer run again; the answer check that
  needs the AI says "check again" until the AI changes the question. Add, and the AI's next
  change, use the version you are looking at.
  <!-- zh: **自己修改擬題工作室的題目。** AI 在擬題工作室寫出的每條題目現在都有「修改」按鈕：可在與編輯器相同的欄位中修改題幹、選項、正確答案及解釋（包括粗體、下標及分數），並在工作紙所用的圖表編輯器中開啟其圖表。你的修改不會扣 AI 點數。儲存後，你的版本會與 AI 的版本並存：卡片上的「版本」清單顯示每個版本（最新的在最上）、由誰（AI 或你）及何時製作，你可以返回任何一個版本，或按「復原修改」。在你電腦上進行的檢查會再次進行；需要 AI 的答案檢查會顯示「請再檢查」，直至 AI 修改該題。「加入」及 AI 的下一次修改都會使用你正在查看的版本。 -->
- **The Question studio chat understands which draft you mean.** Once drafts are on the page, you can ask for a change in your own words, in English, Chinese or both: "the second one is too wordy", "the one with the table", "make the last question harder", "上面嗰題難啲", "改返啲選項", "Q2 太易". The draft you are editing gets a new version (the old one is one click away), and no new draft is started. Click a draft card (or **Ask about this**) and the message box shows **Editing Draft 2 ×**. When your words clearly name a draft, the same chip appears as you type, so you can remove it before anything is sent. If the AI cannot tell which draft you mean, it asks, with a button for each draft. Ask a question about a draft ("why is B wrong?", 「點解答案係 C？」) and it answers in the chat without rewriting the draft. Reading your message adds no extra AI request: the request that picks the key point does it, and clear wording is read on your computer for free.
  <!-- zh: **擬題工作室的對話明白你指哪一題。** 草稿出現後，你可以用自己的字眼（英文、中文或中英夾雜）要求修改：「the second one is too wordy」、「有表格嗰題」、「最後一題難啲」、「上面嗰題難啲」、「改返啲選項」、「Q2 太易」。被修改的草稿會產生新版本（舊版本一按即可取回），不會另外開始擬新題目。按一下草稿卡（或「就這題提問」），訊息框會顯示「修改第 2 題 ×」；如你的字眼清楚指明某一題，輸入時已會顯示同一標籤，傳送前可以移除。如 AI 未能確定你指哪一題，會先問你，並為每一題提供按鈕。就某一題提問（「why is B wrong?」、「點解答案係 C？」），AI 會在對話中回答，不會改寫草稿。理解你的訊息不會多用一次 AI 請求：由選取學習要點的同一請求處理，字眼清楚的訊息更會在你的電腦上直接判斷，不收費。 -->
- **Choose between your DSEcon Mentor credits and your own API key.** If you are signed in with DSEcon Mentor and also have your own API key saved, Settings → AI now asks **Use for AI: DSEcon Mentor credits / My own key (Gemini)**, and remembers your choice. The AI chip in the Question studio and the import's AI check says which one is in use; click it to switch in one click. Signing out of DSEcon Mentor or forgetting your key switches to the other one by itself, and **Use my own key** after "Not enough AI credits" switches to your key and runs the job again. Nothing is ever charged to the one you didn't choose.
  <!-- zh: **可選擇使用 DSEcon Mentor 點數或你自己的 API key。** 如你已以 DSEcon Mentor 登入，同時亦儲存了自己的 API key，「設定 → AI」會讓你選擇「AI 使用：DSEcon Mentor 點數／我自己的 API key（Gemini）」，並記住你的選擇。擬題工作室及匯入 AI 檢查的 AI 標籤會顯示正在使用哪一個，按一下即可切換。登出 DSEcon Mentor 或移除你的 API key 後，會自動改用另一個；出現「AI 點數不足」時按「改用自己的 API key」，會改用你的 API key 並重新執行。沒有選用的一方絕不會被收費。 -->
- **See your AI credits.** A small chip shows what AI you are using: **AI credits 9,003** when you are signed in with DSEcon Mentor, **AI: own key (Gemini)** with your own API key, or **Set up AI**. Click it to open Settings → AI. It turns amber when you have less than about one Question studio run left, and red with a **Buy credits** button at 0. The number updates by itself: after every AI job, when you come back to the window, and every few seconds after you press Buy credits until your new credits arrive, so you never need to reload. It is in the Question studio's header and beside the cost of the next request, and in the import's AI check beside its cost. **Sign out** in Settings → AI is now a red button, so it is clear you can press it.
  <!-- zh: **看到 AI 點數。** 小標籤顯示你正使用的 AI：以 DSEcon Mentor 登入時顯示「AI 點數 9,003」，用自己的 API key 時顯示「AI：自己的 API key（Gemini）」，未設定則顯示「設定 AI」。按一下即開啟「設定 → AI」。點數少於大約擬題工作室一次的用量時會變成琥珀色，用完時變成紅色並附「購買點數」按鈕。數字會自動更新：每次 AI 工作完成後、回到視窗時，以及按「購買點數」後每隔數秒，直至新點數到帳，毋須重新載入。標籤位於擬題工作室的頁首及下一個請求的用量旁，匯入的 AI 檢查亦在用量旁顯示。「設定 → AI」的「登出」現為紅色按鈕，一看便知可以按。 -->
- **Use AI without an API key: sign in with DSEcon Mentor.** Settings → AI (and the AI setup card) now offer **Sign in with DSEcon Mentor**. Your browser opens, you check a short code and press Allow, and every AI feature (translate, the import check, answer drafts, the question studio…) works straight away, in Hong Kong without a VPN. You pay only for what you use, with credits you buy on DSEcon Mentor, and new accounts get free trial credits. Settings shows the credits left and lets you buy credits for any whole amount from HK$50 to HK$1,000 (quick picks for HK$50, 100 and 200), with about how many credits and studio questions that amount gives, and before a run the ✦ AI menu and the import check show about how many credits it will use. Your text goes through DSEcon Mentor's server to Google Gemini (Gemini 4 Hydrogen); DSEcon Mentor keeps only a usage record (when, which feature, cost), never your text. Your own API key still works: it is under Settings → AI → Advanced once you sign in. Sign out always signs you out on this computer, and says so if DSEcon Mentor couldn't be told, with a link to end the sign-in there. In a browser, the sign-in ends after 14 days of no use, and on a shared computer you can keep it to one tab. A request that has to be sent again after a dropped connection is never charged twice, and a job that runs too long is stopped with a note of the credits it used.
  <!-- zh: **毋須 API key 也可使用 AI：以 DSEcon Mentor 登入。** 「設定 → AI」（及 AI 設定卡）新增「以 DSEcon Mentor 登入」。瀏覽器會開啟，確認簡短代碼後按「允許」，所有 AI 功能（翻譯、匯入檢查、答案初稿、出題工作室等）即可使用，在香港毋須 VPN。按用量付費：在 DSEcon Mentor 購買點數，新帳戶可獲免費試用點數。設定會顯示尚餘點數，並可購買 HK$50 至 HK$1,000 之間任何整數金額的點數（HK$50、100、200 可一按選取），同時顯示該金額大約可得多少點數及可擬多少條題目；執行前，✦ AI 選單及匯入檢查會顯示大約會用多少點數。你的文字會經 DSEcon Mentor 的伺服器傳送到 Google Gemini（Gemini 4 Hydrogen）；DSEcon Mentor 只保留使用紀錄（時間、功能、費用），不會保留你的文字。你自己的 API key 照常可用：登入後在「設定 → AI → 進階」。按「登出」一定會在這部電腦登出；如未能通知 DSEcon Mentor，會說明並提供連結到 Mentor 結束登入。在瀏覽器中，14 天沒有使用便會自動登出；在共用電腦上可選擇只在一個分頁登入。連線中斷後需要重新傳送的請求不會重複收費；用時太長的工作會被停止，並註明用了多少點數。 -->
- **Gemini 4 Hydrogen to choose from.** In Settings → AI, Google Gemini and OpenRouter now offer Gemini 4 Hydrogen, Google's fast, low-cost Gemini 4 model. The default is unchanged. It has not been tried with a real key yet.
  <!-- zh: **新增 Gemini 4 Hydrogen 模型選擇。** 在「設定 → AI」，Google Gemini 和 OpenRouter 新增 Gemini 4 Hydrogen（Google 速度快、成本低的 Gemini 4 模型）。預設模型不變。尚未以真實金鑰試用。 -->
- **Newer AI models to choose from.** In Settings → AI, Qwen now offers Qwen 3.7 Plus and Qwen 4 Max
  (replacing Qwen 3.8 Max), OpenAI offers GPT-6.1 Terra and GPT-6.2 Sol (replacing GPT-6 Sol), Anthropic offers
  Claude Sonnet 5.5 and Claude Haiku 5.5, and OpenRouter adds Gemini 3.8 Flash, DeepSeek V4.1 Flash,
  Claude Haiku 5.5 and GPT-6 Luna. Defaults are unchanged, and a model you already chose keeps working.
  <!-- zh: **新增較新的 AI 模型選擇。** 在「設定 → AI」，Qwen 新增 Qwen 3.7 Plus 和 Qwen 4 Max（取代 Qwen 3.8 Max），OpenAI 新增 GPT-6.1 Terra 和 GPT-6.2 Sol（取代 GPT-6 Sol），Anthropic 新增 Claude Sonnet 5.5 和 Claude Haiku 5.5，OpenRouter 新增 Gemini 3.8 Flash、DeepSeek V4.1 Flash、Claude Haiku 5.5 和 GPT-6 Luna。預設模型不變，你已選的模型照常使用。 -->
- **See how much of the syllabus a paper covers.** ✦ AI → Check syllabus coverage sends the
  paper's questions (or the ones you selected) to the AI provider you chose in Settings → AI, the
  same one Chinese translation uses, and shows a report: how many of the 2025 guide's key points
  the paper tests, by count and by suggested lesson hours, then each topic and key point with its
  marks split into Know, Apply / analyse and Evaluate, its share of the paper and of lesson time,
  the questions that test it, and the key points nothing tests. The Elective Part counts when the
  paper has its questions. Open By question to see what the AI said each part tests. These are AI
  estimates: the questions are never changed, and the working files are deleted when the report
  is ready.
  <!-- zh: **查看試卷覆蓋多少課程。** ✦ AI →「檢查課程覆蓋」會把試卷的題目（或你選取的題目）傳送到你在「設定 → AI」選擇的 AI 服務（與中文翻譯相同），然後顯示報告：試卷考核了 2025 年指引中多少個學習要點，按數目及按建議課時計算；再列出每個課題及學習要點的分數（分為知識、應用及分析、評鑑）、佔試卷及課時的比例、考核它的題目，以及沒有題目考核的學習要點。試卷有選修部分的題目時會一併計算。打開「按題目」可看到 AI 認為每部分考核甚麼。這些是 AI 的估算：題目不會被更改，報告完成後暫存檔案會被刪除。 -->
- **The syllabus coverage report speaks the paper's language, downloads as a PDF, and can
  cover a whole mock set.** Topic and key point names, and the AI's notes on each question, are
  now in the paper's language (a 中文 paper reads 中文 even when the app is in English); buttons
  stay in the app's language. Download report (PDF) saves a printable report with the paper's
  title, date, scope, coverage figures, every topic and key point, the questions that test each,
  and the gaps. In a paper set, ✦ AI → Check coverage for the whole set checks Paper 1 and Paper
  2 together: one report for the set, each paper's figures beside it, and the same PDF.
  <!-- zh: **課程覆蓋報告使用試卷的語言、可下載為 PDF，並可檢查整套模擬試卷。** 課題及學習要點名稱，以及 AI 對每條題目的說明，現在使用試卷的語言（即使程式介面是英文，中文試卷的報告也是中文）；按鈕仍使用程式介面的語言。「下載報告（PDF）」會儲存一份可列印的報告，包括試卷名稱、日期、範圍、覆蓋數字、每個課題及學習要點、考核它們的題目，以及缺口。在套卷中，✦ AI →「檢查整套試卷的課程覆蓋」會一併檢查 Paper 1 及 Paper 2：整套試卷一份報告，旁邊列出每份試卷的數字，同樣可下載 PDF。 -->
- **Coverage reports are kept with the paper, and the PDF is easier to read.** Every syllabus
  coverage check, for one paper or a whole set, is now saved with the paper by itself, so closing
  the report without downloading loses nothing. ✦ AI → Last coverage report opens it again; the paper
  keeps its latest check (a new check replaces it), and you can download its PDF again or delete
  it. If the paper has changed since the check, the report says so and still shows the paper as it was
  checked. The reports travel with the paper (sync, copies of the file) and older versions of the
  app open these papers as before. The PDF is redesigned: a summary page with the key figures, a
  few plain sentences, the skills the marks go to and every section as a bar; then the gaps with
  the largest ones to cover next; each topic's key points in a roomy table; and every question's
  mapping as an appendix, with page headers and numbers, in 中文 or English.
  <!-- zh: **課程覆蓋報告會與試卷一併保存，PDF 亦更易閱讀。** 每次檢查課程覆蓋（單份試卷或整套試卷）都會自動與試卷一併儲存，即使關閉報告時沒有下載也不會遺失。✦ AI →「上次的課程覆蓋報告」會再次打開它；試卷會保留最近一次檢查（新的檢查會取代它），可再次下載 PDF 或刪除。若試卷在檢查後有改動，報告會註明，並仍顯示檢查時的試卷。報告會隨試卷一併同步及複製，舊版程式仍可如常開啟這些試卷。PDF 重新設計：首頁是重要數據、幾句總覽、各能力所佔分數及每個課題的覆蓋橫條；然後是缺口及最值得補上的部分、每個課題的學習要點表，以及作為附錄的逐題分析，附頁首及頁碼，以中文或英文顯示。 -->
- **Choose the language of a coverage report's PDF.** Beside Download report (PDF), Report in
  English / 中文 sets the language of the report's headings, figures, summary, notes, dates and
  page numbers. Topic and key point names stay in the paper's language. A report starts in the
  paper's language; after that, the app remembers the language you chose last on that device.
  <!-- zh: **可選擇課程覆蓋報告 PDF 的語言。** 「下載報告（PDF）」旁的「報告語言」English／中文，決定報告的標題、數據、總覽、備註、日期及頁碼使用的語言；課題及學習要點名稱仍按試卷的語言。報告最初按試卷的語言，之後會在該部裝置記住你上次的選擇。 -->
- **✦ AI check an import against its file.** ✦ AI check, always on the import review bar, sends
  each question with its part of the file to the AI provider in Settings → AI for what Check
  import's rules cannot see. It shows how far it has got and roughly how long is left, then
  always says what came of it: no problems found, or what it found, with a few lines on what it
  checked; when it cannot run (no key, Gemini without a VPN, no answer) it says why. It can only
  suggest the file's own words or marks, and nothing changes until you apply it.
  On a paper you have already imported, ✦ AI → Check import does the same (it asks for the file
  when the paper was imported before you opened the app), each fix one step of Undo.
  <!-- zh: **以 ✦ AI 把匯入的試卷與原檔案比較。** 匯入檢查步驟頂部一直顯示的「✦ AI 檢查」會把每條題目及檔案中相應的部分傳送到「設定 → AI」中的 AI 服務，找出「檢查匯入」的規則看不到的問題。檢查時會顯示進度及大約尚餘的時間，完成後一定會交代結果：沒有發現問題，或發現了甚麼，並以數行說明檢查了甚麼；無法執行時（沒有 API key、未開 VPN 使用 Gemini、沒有回應）會說明原因。AI 只能建議檔案本身的文字或分數，你按「套用」前不會有任何改動。已匯入的試卷可用 ✦ AI →「檢查匯入」做同樣的檢查（如試卷在開啟程式前已匯入，會要求選擇檔案），每項修正都可逐步復原。 -->
- **Claude keys pay less for repeated instructions, and AI costs are recorded per task.** With your own Anthropic (Claude) key, the fixed instructions each AI task sends (diagram rules, translation rules, the question writer's rules) are now marked for Anthropic's prompt cache, so a second request within five minutes reads them at a tenth of the price. Every AI request now says which task it is for (picking the key point, writing, checking answers, diagrams, translating, …), so DSEcon Mentor credits are recorded by task instead of "other", and the editor keeps a small log of the tokens and credits each task used (token counts only, never your paper).
  <!-- zh: **使用 Claude API key 時重複的指示更便宜，AI 用量按工作記錄。** 使用你自己的 Anthropic（Claude）API key 時，每項 AI 工作重複送出的固定指示（圖表規則、翻譯規則、擬題規則）現在會使用 Anthropic 的提示快取，五分鐘內再次送出時只收十分之一的價錢。每個 AI 請求現在都會註明用途（選擇課題重點、擬題、核對答案、圖表、翻譯等），DSEcon Mentor 點數會按工作記錄，不再歸入「其他」；編輯器亦會保存一份簡短紀錄，列出每項工作用了多少 tokens 及點數（只記數字，絕不記錄你的試卷內容）。 -->

### Changed
- **A diagram prints only the paper's language.** A 中文 paper now shows only the 中文 words of a diagram, and an
  English paper only the English ones, on the page, in the PDF, in Word and when copied. Letters and symbols such as D, X
  and E₀ still print on both. **Older diagrams typed only in English now show blank labels on a 中文 paper**: while you edit,
  each blank shows a faint 加入中文 (double-click the diagram to type them), or select the diagram and press **✦ Make a 中文 version** to translate them
  all at once. Deleting a label in one language now leaves the other language's label alone.
  <!-- zh: **圖表只印出試卷所用語言的文字。** 中文試卷的圖表現在只顯示中文字詞，英文試卷只顯示英文字詞；頁面、PDF、Word 及複製的內容都一樣。D、X、E₀ 等字母及符號仍會在兩種語言中印出。**以往只輸入了英文的圖表，在中文試卷上的標籤現在會留空**：編輯時每個空白處會顯示淡色的「加入中文」（按兩下圖表即可輸入）；或選取圖表後按 **✦ 製作中文版**，一次過翻譯全部標籤。在一種語言中刪除標籤，不再影響另一語言的標籤。 -->
- **✦ "Not yet" counts MC and LQ separately.** In the question picker, a topic is marked **Not yet**
  for the kind of question you are looking at: on **MC**, when no MC question in your paper covers
  it; on **LQ**, when no long question does (a long question's parts count). So a topic you have
  tested only in MC still shows Not yet on the LQ side, and the other way round. Works for Past
  papers and My questions.
  <!-- zh: **✦「未有」分開計算 MC 及 LQ。** 在選擇參考題目時，課題旁的「未有」只按你正在看的題型計算：在 **MC**，表示試卷仍未有 MC 題涵蓋這個課題；在 **LQ**，表示仍未有長題目涵蓋（長題目的分題亦計算在內）。因此只出過 MC 的課題，在 LQ 一邊仍會標示「未有」，反之亦然。「歷屆試題」及「我的題目」均適用。 -->
- **Long questions have their own spacing, one line by default.** Setup → Page now has two settings: **Between MC
  questions** and **Between long questions**. A long question starts one line under the answer lines of the question
  before it, however far apart you space your MC questions, and you can still choose more room for long questions
  on their own. Changing one never moves the other. A paper you already saved with a number of lines keeps its
  long questions where they were; pick **Default: 1 line** under Between long questions to bring them closer.
  <!-- zh: **長題目有獨立的間距，預設一行。** 「頁面設定」→「頁面」現在有兩項設定：**MC 題目之間**及**長題目之間**。無論 MC 題目之間留多少空位，長題目都會在上一題的答題線下一行開始；你仍可只為長題目加大空位。更改其中一項不會影響另一項。已儲存並設定了行數的試卷，長題目維持原位；如想拉近，可在「長題目之間」選擇**預設：1 行**。 -->
- **New page is now called Page break.** Insert → **Page break** (it was **New page**), and the sidebar, the Content
  list and the notes in Setup and a question's panel use the same name as the label on the page. It does the same
  thing as before, and pages you already made stay where they are.
  <!-- zh: **「新頁」改稱「分頁」。** 插入 → **分頁**（以往稱為「新頁」），側欄、「內容」列表，以及「頁面設定」和題目面板的說明，都改用與頁面上標示相同的名稱。功能與以往完全一樣，你已加入的分頁維持原位。 -->
- **Watermarks show through diagrams.** A diagram no longer sits in a white box that hides your watermark: the
  watermark now shows behind its lines and words, as it does behind the text, on the page, in print and PDF, and in
  the Word file of a paper that has a watermark. Flow-chart boxes and a pie chart's white and patterned slices let it
  through too; shaded slices, speech bubbles and stakeholder boxes stay solid. Pictures you upload or paste are not
  changed: a picture with its own white background still covers the watermark.
  <!-- zh: **浮水印會透過圖表顯示。** 圖表不再放在一個遮住浮水印的白色方框內：浮水印現在會像在文字後面一樣，出現在圖表的線條和文字後面，在頁面上、列印和 PDF 中，以及有浮水印的試卷所匯出的 Word 檔都是如此。流程圖的方框，以及圓形圖中白色和有圖案的部分也會透出浮水印；灰色部分、對話框和持份者方框則保持實心。你上載或貼上的圖片不受影響：本身有白色背景的圖片仍會蓋住浮水印。 -->
- **Long requests in the Question studio chat.** The chat box no longer stops at 600 characters: paste or type a
  whole brief (a scenario, a data passage, a list of what you want) and every word reaches the AI, including when you
  ask for a change to a draft. Earlier, anything past 400 characters was quietly left out. The box grows as you type,
  then scrolls, and stays usable on an iPhone with the keyboard up. A message can hold up to 20,000 characters; only
  if you reach that does the box say so.
  <!-- zh: **擬題工作室對話可輸入較長的要求。** 對話框不再限制在 600 字以內：可貼上或輸入完整的要求（情境、資料段落、各項要求），每一個字都會送到 AI，要求修改草稿時亦然。以往超過 400 字的部分會被略去而沒有提示。輸入框會隨文字加高，之後可捲動；在 iPhone 開啟鍵盤時亦可正常使用。每則訊息最多可容納 20,000 字，只有達到上限時才會顯示提示。 -->
- **The desktop app runs only its own code.** It now refuses any script that isn't part of the app, so text or
  pictures in a paper you open, paste or import can't run as a program, even a booby-trapped file. Everything
  else works as before: the past-paper bank, import, export and updates.
  <!-- zh: **桌面版只會執行自己的程式。** 桌面版現會拒絕執行任何不屬於本程式的程式碼，所以你開啟、貼上或匯入的試卷中的文字或圖片，即使是刻意設計的惡意檔案，也無法當作程式執行。其他功能照常運作：歷屆試題庫、匯入、匯出及更新。 -->
- **Clearer translation setting.** Settings → AI now reads **Include answers, explanations and mark schemes when
  translating**: the switch has always covered MC explanations too, and the label now says so.
  <!-- zh: **翻譯設定更清楚。** 「設定 → AI」現顯示 **翻譯時包括答案、解說和評卷參考**：此開關一向亦包括 MC 解說，現在標籤亦清楚說明。 -->
- **Settings are easier to find your way around.** Eight tabs are now six: **AI**
  (DSEcon Mentor credits, your own API key and, in the desktop app, Your AI app, all in one
  place), **Language & terms** (the interface and new-paper languages, then your 中文
  wording for EDB terms), Watermarks, Past paper bank, Appearance and **Sync folder** (was
  Storage location). Every tab says in one line what it is for, the AI tab has "On this
  page" links, and Your AI app is a switch that shows its state beside it. Clearer
  wording throughout, in English and 中文. Nothing you set before changes or is lost.
  <!-- zh: **設定更易找。** 八個分頁合併為六個：**AI**（DSEcon Mentor 點數、自己的 API key，以及桌面版的「你的 AI 應用程式」，集中一處）、**語言及用詞**（介面語言及新試卷的語言，之下是你為教育局詞彙選用的中文用詞）、浮水印、歷屆試題庫、外觀及**同步資料夾**（原稱「儲存位置」）。每個分頁都有一行說明用途；AI 分頁設有「在此頁」連結；「你的 AI 應用程式」改為開關，狀態就顯示在旁邊。中英文字眼全面改得更清楚。你之前的設定一律保留，不會改變。 -->
- **Picking one topic is quick: Clear all and Only.** In the Topics picker (Document setup →
  Paper plan, New worksheet, Set details), **Clear all** unticks every topic so you can tick
  back just the ones you want, and each topic row has **Only** (shown when you point at the
  row; always there on iPad and iPhone) to keep that topic alone. Nothing ticked no longer
  counts as all topics: the picker says "Pick at least one topic", Done waits, the paper keeps
  its topics until you pick one, and Create or Apply waits too. **All topics** still ticks
  everything.
  <!-- zh: **只選一個課題更方便：全部取消及只選。** 課題範圍選擇器（「頁面設定」→「試卷規劃」、「新增工作紙」、「試卷組資料」）新增**全部取消**，可先取消所有課題，再剔選需要的課題；每個課題旁亦有**只選**（滑鼠指向該行時顯示，iPad 及 iPhone 上一直顯示），只保留該課題。沒有剔選任何課題不再當作全部課題：選擇器會提示「請至少選擇一個課題」，「完成」要待選了課題才可按，試卷在此之前保留原有課題範圍，「建立」及「套用」亦會等待。**全部課題**仍會剔選所有課題。 -->
- **✦ The question picker shows your paper's topics first.** When you choose a question to write
  like from the ✦ Write tab, the topics you picked for the paper in Paper plan come first under
  **In this paper's topics**, so you can tap one straight away; every other topic is still there
  under **Other topics**. A topic your paper has no question on yet is marked **Not yet**. This
  works for both Past papers and My questions. A paper on all topics shows the list as before.
  <!-- zh: **✦ 選擇參考題目時，先列出試卷的課題。** 在「✦ 擬題」分頁選擇參考題目時，你在「試卷規劃」為試卷選定的課題會列在最前的「本試卷課題」之下，一按即可選題；其他課題仍在下面的「其他課題」中。試卷仍未有題目的課題會標示「未有」。「歷屆試題」及「我的題目」均適用。課題範圍為所有課題的試卷，清單維持原樣。 -->
- **New headings start at the sizes you use.** A new "Section A: Multiple Choice" line is now
  12 pt instead of 14 pt, and a centred line you add to the first-page header (school, paper,
  subject), or take from the header presets, is now bold 14 pt. New section headings also show
  their marks, "Section A: Multiple Choice (22 marks)", and one mark now reads "(1 mark)". Worksheets
  you already saved keep their sizes and headings, and you can still change any line.
  <!-- zh: **新增標題的預設大小改為你慣用的大小。** 新的「Section A: Multiple Choice」等部分標題由 12 pt 起（原為 14 pt）；首頁頁首新增的置中文字行（學校、試卷、科目）及頁首範本內的置中標題行改為粗體 14 pt。已儲存的工作紙維持原有大小，任何一行的大小仍可自行更改。新的部分標題亦預設顯示分數，例如「Section A: Multiple Choice（22分）」，一分的英文改為「(1 mark)」。已儲存的工作紙維持原有標題。 -->
- **Topics, Target and Classes have their own tab in Document setup: Paper plan.** What a
  paper is meant to cover, what it aims for (MCQ, LQ, marks, time) and which classes sat it
  moved from the Worksheet tab to a new **Paper plan** tab, so the Worksheet tab is only about
  how the paper looks. Nothing else changes: ⌘K → Topics, Target or Classes and the summary in
  the toolbar open the new tab, and your saved papers keep everything.
  <!-- zh: **課題範圍、目標及班別移到「頁面設定」的新分頁：試卷規劃。** 試卷打算考核的課題、目標（MCQ、LQ、總分、時間）及考過的班別，由「工作紙」分頁移到新的**試卷規劃**分頁，「工作紙」分頁只管試卷的外觀。其他一切不變：⌘K → 課題範圍、目標或班別，以及工具列的摘要都會開啟新分頁，已儲存的試卷內容全部保留。 -->
- **✦ Every AI tool is in the one ✦ AI menu.** The ✦ AI button on the toolbar (⌘J) lists every
  AI tool for what you have selected, under Translate, Check, Write and Create, now including
  **Write new questions…** (opens the ✦ Write tab) and **Rewrite selected questions…**. A selected
  question has its own ✦ AI button, at its corner on the page and in its panel, which opens the
  same menu for that question. A tool that needs a question selected says so on its row, so it
  is clear on an iPad too, where there are no tooltips. Recreate as diagram now has the same
  name everywhere.
  <!-- zh: **✦ 所有 AI 工具都在同一個 ✦ AI 選單。** 工具列上的「✦ AI」按鈕（⌘J）按你選取的內容列出所有 AI 工具，分為翻譯、檢查、撰寫及建立，現在亦包括「擬寫新題目…」（開啟「✦ 擬題」分頁）及「改寫所選題目…」。選取的題目有自己的「✦ AI」按鈕，位於頁面上題目的角落及其面板中，會開啟同一個選單，只處理該題目。需要先選取題目的工具會在該行註明，在沒有提示文字的 iPad 上亦一目了然。「重繪為圖表」現在各處名稱一致。 -->
- **AI questions follow the grammar of HKDSE papers.** From all 725 Paper 1 questions, the
  Question studio and Improve wording now follow the papers' grammar: active voice, "will" and
  中文 「會」, conditions with "Suppose" / "If" and 「假設」 / 「若」, and cause and effect with "lead to",
  "because" and 「令」 / 「導致」. The HKDSE style row notes words the papers do not use (for example
  "Which one of the following", 「如果」, 「將會」) and shows the form they do use.
  <!-- zh: **AI 擬題依從 HKDSE 試卷的文法。** 根據全部 725 條 Paper 1 試題，擬題工作室及「改善題目字眼」現在依從試卷的寫法：主動語態、"will" 及中文「會」、以 "Suppose"／"If" 及「假設」／「若」表達條件，以 "lead to"、"because" 及「令」／「導致」表達因果。「HKDSE 風格」一欄會提示試卷不用的字眼（例如 "Which one of the following"、「如果」、「將會」），並列出試卷的寫法。 -->
- **AI questions may be set in an everyday Hong Kong scene.** Where it helps students see the
  change, the Question studio may now set a question in a short local scene of its own (a noodle
  shop, a family's choice, a public fee), as about four in ten HKDSE Paper 1 questions do. It
  keeps Good X and Country A for abstract or number-heavy questions, and never uses real
  companies, real statistics or past-paper scenarios.
  <!-- zh: **AI 擬題可採用日常香港情境。** 若有助學生理解變化，擬題工作室現在可把題目設於自擬的簡短本地情境（例如一間麵店、一個家庭的選擇、一項公共服務收費），與約四成 HKDSE Paper 1 題目的做法一致。抽象或以數字為主的題目仍使用物品 X、甲國等名稱；不會使用真實公司、真實統計數字或歷屆試題的情境。 -->
- **HKDSE style notes match the papers more closely.** In the Question studio and Improve
  wording, a combination option in 中文 that joins two statements with 及 (只有(1)及(2)) now gets
  the papers' form 只有 (1)、(2), and a 中文 amount written as $1 500 百萬元 is noted: the papers
  write 1 500 百萬元. The AI is told the same, so new questions follow it.
  <!-- zh: **HKDSE 風格提示更貼近試卷寫法。** 在擬題工作室及「改善題目字眼」中，中文組合選項若以「及」連接兩項陳述（只有(1)及(2)），會提示改用試卷的寫法「只有 (1)、(2)」；中文金額寫成「$1 500 百萬元」亦會提示，試卷寫作「1 500 百萬元」。AI 亦會按此擬題。 -->
- **The Question studio's drafts are as wide as the worksheet page, and the chat takes the
  rest.** A draft card used to be wider than the question inside it, leaving an empty band on
  the right. Now the whole card (question, explanation, checks and buttons) is the width of the
  page's text, so every line breaks exactly where it will in your worksheet, and the chat
  beside it widens to use the space (up to a comfortable reading width). Side by side with the
  reference makes room for two page-wide cards. In a narrow window the cards shrink as before.
  <!-- zh: **擬題工作室的草稿與工作紙頁面同寬，餘下空間留給對話。** 以往草稿卡比卡內題目闊，右邊留下一大片空白。現在整張卡（題目、解釋、檢查及按鈕）與頁面文字同寬，每行在同一位置換行，與工作紙上一樣；旁邊的對話欄則加闊，用盡餘下空間（以舒適閱讀的闊度為限）。「與參考題並排」會留出兩張頁面闊的卡的位置。視窗較窄時，草稿卡會如常縮小。 -->
- **A set of diagrams goes to the AI the way it is printed.** When a past-paper question you
  base a question on has a grid of diagrams labelled (1) to (4), or a diagram for every option,
  the Question studio sends them as one picture laid out as on the paper, each under its label.
  The AI sees them as your students do, and it costs fewer credits than four separate pictures.
  When the AI draws a diagram for the new question, it now works from the question's main
  diagram, not from option A's.
  <!-- zh: **一組圖表會按試卷的排版送給 AI。** 若你所參考的歷屆試題有一組標示 (1) 至 (4) 的方格圖表，或每個選項各有一幅圖，擬題工作室會把它們合成一張圖、按試卷的排版送出，每幅圖都附上標示。AI 看到的與學生看到的一樣，而且比分開送出四張圖用較少點數。AI 為新題目繪圖時，現在會以題目的主圖為參考，而不是選項 A 的圖。 -->
- **The Question studio now writes 1 question by default, not 3.** The count picker is still there
  (1, 3 or 5), and a number you type in your request ("3 questions…") still wins. The credit
  estimate follows the count.
  <!-- zh: **擬題工作室預設一次擬 1 條題目，不再是 3 條。**數量選擇仍在（1、3 或 5），你在要求中寫明的數量（例如「3 條…」）仍然優先；所需點數的估算會跟隨數量。 -->
- **Translating with DSEcon Mentor credits costs less, and the estimate says so.** DSEcon Mentor
  now runs translation (in a worksheet and the question bank's Fill missing 中文) on a lighter,
  cheaper AI model, so "Uses about N credits" before a translation is about a third of what it
  was. The Question studio and the import check stay on the main model, and their estimates do
  not change.
  <!-- zh: **使用 DSEcon Mentor 點數翻譯更便宜，預計點數亦會反映。** DSEcon Mentor 現以較輕巧、較便宜的 AI 模型進行翻譯（包括工作紙及題庫的「補上缺少的中文」），因此翻譯前顯示的「約用 N 點」約為以往的三分之一。擬題工作室及匯入檢查仍使用主要模型，其預計點數不變。 -->
- **The question studio draws diagrams the way HKDSE papers do, and you can change them by
  asking.** A question with a diagram now just says "Refer to the following diagram" instead of
  describing it in words; every label its options name (Q1 to Q4, P1, area A) is on the diagram,
  numbered in order, with the dashed lines from the right points; and the answer is worked out
  again from the drawing itself, so the key always matches what you see. Price ceilings and
  floors, taxes, subsidies, quotas and the PPC are covered. Ask for a change ("label Q1 and Q3",
  "move P1 up") and the diagram changes, with the question's words left as they were (if the
  change moves the answer, the key and explanation follow). Questions that need no diagram no
  longer use AI credits on one.
  <!-- zh: **擬題工作室會以 HKDSE 試卷的方式繪畫圖表，你亦可直接要求修改。** 附圖的題目現在只寫「參看下圖」，不再用文字描述圖表；選項提及的每個標示（Q1 至 Q4、P1、面積 A）都會畫在圖上，按次序編號，虛線由正確的點引出；答案會根據圖表本身重新推算，確保答案與圖表一致。涵蓋最高價格、最低價格、稅項、津貼、配額及生產可能曲線。要求修改（例如「標示 Q1 及 Q3」、「把 P1 移高」）時，圖表會跟著改，題目文字保持不變（若修改令答案改變，答案及解釋亦會隨之更新）。不需要圖表的題目不會再為圖表耗用 AI 點數。 -->
- **The Question studio's key-point list names topics in your paper's language.** An English
  paper shows English syllabus names, a Chinese one 中文 names; buttons stay in the app's language.
  <!-- zh: **擬題工作室的學習要點清單以試卷語言顯示課題名稱。** 英文試卷顯示英文課題名稱，中文試卷顯示中文名稱；按鈕仍使用程式介面語言。 -->

### Fixed
- **"Something for my weaker students, like Q2" now writes an easier question.** The ✦ chat reads who the questions are
  for ("weaker students", "my top class", 能力較弱, 尖子班) and "easier", "harder", 淺一點 or 難少少 as the level of new MC,
  and the plan says so ("Write 1 easier MC like Q2"); ⚙'s level is left as you set it. After Go, the "like Q2" reference
  the chat added leaves the message box with your message; a reference you picked yourself stays.
  <!-- zh: **「幫能力較弱的學生出一題似第 2 題」現在會擬寫較易的題目。** ✦ 對話會把題目的對象（例如「能力較弱的學生」、「尖子班」）及「易啲」、「難啲」、「淺一點」、「難少少」等字眼讀作新 MC 的程度，計劃亦會註明（例如「仿照第 2 題擬寫 1 條較易的新 MC」）；⚙ 的程度設定維持不變。按「開始」後，對話為「似第 2 題」加入的參考題會連同你的訊息一起從訊息框清除；你自己加入的參考題則會保留。 -->
- **A PDF now looks exactly like Preview.** Export → PDF used to print the page you were editing, so a question the
  pointer happened to rest on (or had selected) could come out inside a grey box. The PDF is now made from the paper as
  Preview shows it, with nothing from editing on it. Exam papers' options and statements also print at the same indent
  as on screen when you export a whole set.
  <!-- zh: **PDF 現在與「預覽」完全一樣。** 以往「匯出 → PDF」列印的是正在編輯的頁面，滑鼠剛好停留（或已選取）的題目可能會帶着灰色方框印出。現在 PDF 按「預覽」所見的試卷製作，不會帶有任何編輯狀態。匯出整套試卷時，試卷的選項和陳述亦會以與屏幕上相同的縮排列印。 -->
- **The watermark now shows on the paper's picture on the home screen.** A paper with a watermark used to look
  plain on the start screen's cards even though the editor, print, PDF and Word all carried it. The card now draws
  it the same way, faint behind the first page; papers without one, or with it turned off, look as before.
  <!-- zh: **首頁試卷縮圖現在也會顯示浮水印。** 設有浮水印的試卷，以往在首頁卡片上看起來沒有浮水印，但編輯器、列印、PDF 和 Word 都有。現在卡片會以相同方式在第一頁後方淡淡地顯示；沒有浮水印或已關閉的試卷則維持原樣。 -->
- **A blank paper now shows "Not yet" in the reference picker.** When you pick a reference question from the Past
  paper bank or My questions, the topic badge says **Not yet** for topics your paper hasn't covered. On a paper with
  no questions yet it showed nothing; now every topic in the paper's scope is marked.
  <!-- zh: **空白試卷在參考題目選擇器中也會顯示「未有」。** 從歷屆試題或「我的題目」揀參考題目時，課題標籤會為試卷尚未涵蓋的課題顯示「未有」。試卷還沒有任何題目時，以往完全不顯示；現在試卷範圍內的每個課題都會標示。 -->
- **Translating into 中文 writes money as HKDSE papers do.** An amount written as a number keeps "$" ($5 stays $5,
  $3 000 000 stays $3 000 000) instead of becoming 元, and an amount in millions or billions becomes 百萬元 or 億元
  with no "$" and a space before it, as the papers print it ($3 billion → 30 億元). If the AI gets it wrong, it is
  asked once more, and a line still wrong is marked to check.
  <!-- zh: **翻譯成中文時，金額寫法與 HKDSE 試卷一致。** 以數字寫出的金額保留「$」（$5 仍是 $5，$3 000 000 仍是 $3 000 000），不再變成「元」；以百萬或十億為單位的金額則寫成百萬元或億元，前面不加「$」，數字後留一個空格，與試卷一致（$3 billion → 30 億元）。若 AI 寫錯，會再要求它修正一次，仍然錯誤的句子會標示為需要檢查。 -->
- **Numbers and symbols are copied when you translate.** **Translate paper** and **Translate this question** now copy
  lines with no words to translate (a table cell of numbers, an option such as $5 or 12.5%) into the other language
  as they are, so the 中文 or English edition no longer has blank cells to fill in by hand. Empty lines stay empty,
  text you already wrote is kept, and the bilingual edition is unchanged so nothing prints twice.
  <!-- zh: **翻譯時會複製數字和符號。** **翻譯整份試卷** 及 **翻譯此題** 現在會把沒有文字要翻譯的內容（只有數字的表格儲存格、$5 或 12.5% 之類的選項）照樣複製到另一語言，中文版或英文版不再留下要你逐格填回的空格。空白的仍保持空白，你已寫好的文字不會被改動；雙語版維持不變，不會重複印出。 -->
- **A diagram label you delete is gone.** Deleting a label's words on an English-only (or Chinese-only) paper
  left the other language's copy, which the page then drew in its place, so the label never went away (an AI
  diagram writes a letter like "X" in both languages). Emptying a label now removes it in both languages, and a
  label showing the other language's words opens on those words, so you can delete it. In a diagram the AI
  draws, a letter on one of two arrows running side by side now sits beside its own arrow, not the other one.
  <!-- zh: **刪除的圖表標示會真正消失。** 在只有英文（或只有中文）的試卷上刪除標示的文字時，另一語言的副本會保留，頁面隨即改為顯示它，令標示無法刪除（AI 繪製的圖表會把「X」之類的字母同時寫入兩種語言）。現在清空標示會把兩種語言一併移除；若標示正顯示另一語言的文字，開啟編輯時亦會顯示這些文字，讓你可以刪除。在 AI 繪製的圖表中，兩條並排箭咀其中一條的字母，現在會放在它自己的箭咀旁，而不是另一條旁邊。 -->
- **A table in an AI-written MC keeps its headings over the right columns.** When the table's top-left corner was
  empty, the headings could move one column to the left; now the corner stays empty. If a table still comes back
  with rows of different lengths, the draft's checks show it as a problem instead of "No problems found".
  <!-- zh: **AI 擬寫的 MC 表格，標題對準正確的欄。** 表格左上角留空時，標題曾會向左移一欄；現在左上角保持空白。若表格各行的格數仍然不同，初稿的檢查會把它列為問題，不再顯示「沒有發現問題」。 -->
- **A blank the AI writes stays on the paper.** **Rewrite** and **Improve wording** could turn a blank to fill in
  ("The demand for the product is ______.") into spaces, so the paper printed "is ."; now it stays a blank line.
  <!-- zh: **AI 寫的填充空位會保留在試卷上。** **改寫** 及 **改善字眼** 曾把填充空位（「該產品的需求是______。」）變成空格，令試卷印出「是。」；現在會保留為填充橫線。 -->
- **An LQ draft no longer calls your own questions "real LQ".** Its card now lists the Past paper bank's real
  questions apart from your own questions and MC references it followed.
  <!-- zh: **LQ 初稿不再把你自己的題目稱為「真實 LQ」。** 卡片會把歷屆試題庫的真實題目，與它參考的你自己的題目及 MC 參考題分開列出。 -->
- **A drafted LQ is the size you want, not always three parts and 8 to 10 marks.** With **Marks** on **Any**, an LQ
  drafted in the **✦ Write** chat now follows the size of the LQs you picked as references: short 2- or 3-mark
  questions with no parts give a short question with no parts. With no references, the AI picks a size that fits
  what you asked. ⚙ now offers totals of **2**, **3** and **4** marks and a **Parts** choice (**Any**, **1** to **4**;
  one part is written under the question with no (a)), and typing "one part, 3 marks" works too. A draft of another
  size than you asked for says so on its card.
  <!-- zh: **擬寫的 LQ 符合你要的長短，不再總是三個分題、8 至 10 分。** 把 **總分** 設為 **不限** 時，在 **✦ 擬題** 對話中擬寫的 LQ 現在會跟隨你選作參考的 LQ 的長短：參考題是沒有分題的 2 或 3 分短題，擬出的也會是沒有分題的短題。沒有參考題時，AI 會按你的要求決定長短。⚙ 現在可選 **2**、**3** 及 **4** 分，並新增 **分題** 選項（**不限**、**1** 至 **4**；選 1 時題目直接寫在題幹下，沒有 (a)），亦可直接輸入「一個分題，3 分」。擬出的題目如與你要求的長短不同，卡片上會註明。 -->
- **The page thumbnails on the left keep up with every change.** A page's small picture in the page list could
  stay one change behind: set **Between MC questions** to 2 lines, then to 3, and the thumbnails still showed 2
  until something moved to another page. They now redraw after any change to how a page looks.
  <!-- zh: **左邊的頁面縮圖會跟上每次修改。** 頁面列內的縮圖以前可能落後一步：把 **MC 題目之間** 設為 2 行再改為 3 行，縮圖仍顯示 2 行，直至有內容移到另一頁為止。現在頁面外觀有任何改動，縮圖都會重新顯示。 -->
- **Every mark total in the answer key is now plain type.** A question's "(3 marks)" used to print bold when
  the question had no parts but plain on its parts and sub-parts; all of them, and the "Total: n marks"
  lines, are now normal weight on the page, in print and PDF, and in Copy for Word, in English and 中文.
  <!-- zh: **評卷參考內所有分數總計現在一律以普通字體顯示。** 沒有分題的題目，其「(3 marks)」原本是粗體，分題和小分題卻是普通字體；現在連同「Total: n marks」一行，在頁面、列印／PDF 及複製到 Word 時，中英文都以普通字體顯示。 -->
- **The "AI-made" label and "✦ diagrams to review" no longer cover the first line of a question.** Both now
  sit just above the question's box, at its top right (the ✦ AI button stays outside the box's corner), so the
  words under them can always be read and clicked. Where there is little room above a question they get smaller
  rather than touch the line above. Clicking "AI-made" selects the question; nothing of them prints or goes into
  Word.
  <!-- zh: **「AI 擬題」標籤和「✦ 圖表待檢視」不再遮住題目的第一行。** 兩者現在位於題目框上方的右邊（✦ AI 按鈕仍在框角外），框內的文字一直看得到、點得到。題目上方空間不多時，它們會縮小，而不會碰到上一行。點「AI 擬題」會選取該題；兩者都不會列印，也不會進入 Word。 -->
- **Long questions in the reference picker now show one per row.** On a wide window the LQ tab packed two
  long questions side by side, which made them hard to read; each now takes the full width of the list. MC
  questions still sit in two columns.
  <!-- zh: **參考題目選擇器的 LQ 每行只顯示一條。** 在較闊的視窗，LQ 分頁原本並排顯示兩條題目，不易閱讀；現在每條佔滿整行。MC 仍然分兩欄。 -->
- **Closing without saving asks first, as in Word.** In the desktop app, closing the window or quitting (⌘Q)
  with changes not yet saved now asks **Save changes to "…" before closing?** with **Save**, **Don't Save** and
  **Cancel**; with everything saved it closes at once. In the browser, closing the tab with unsaved changes shows
  the browser's own "Leave site?" question (browsers don't let a page add a Save button). Either way, whenever the
  page is closed, hidden or switched away from (another tab, the iPad or iPhone home screen, the app switcher),
  unsaved changes are now saved at once, so a tab closed during a run of edits no longer loses them. In the desktop
  app, papers are also written in a way that a crash or quit partway through can't leave a damaged file that won't
  open.
  <!-- zh: **未儲存就關閉時會先詢問，就像 Word。** 在桌面版中，有未儲存的修改時關閉視窗或結束程式（⌘Q），會先詢問 **關閉前要儲存「…」的修改嗎？**，可選 **儲存**、**不儲存** 或 **取消**；所有修改已儲存時則會直接關閉。在瀏覽器中，有未儲存的修改時關閉分頁，會顯示瀏覽器本身的「要離開網站嗎？」提示（瀏覽器不容許網頁加入「儲存」按鈕）。此外，每當頁面被關閉、隱藏或切換（切換到另一分頁、iPad 或 iPhone 主畫面、App 切換器），未儲存的修改都會即時儲存，所以連續修改時關閉分頁也不會再遺失。在桌面版中，試卷的寫入方式亦已改善，即使中途當機或結束程式，也不會留下無法開啟的損壞檔案。 -->
- **The question's ✦ AI button no longer covers its words.** When you selected a question or typed in its
  question text, its ✦ AI button sat inside the question's box over the end of the first line, so you could neither
  see nor click the words under it. It now sits just outside the box, at its upper-right corner in the page margin,
  for MC and long questions alike, and on an iPad or iPhone it stays big enough to tap at any zoom.
  <!-- zh: **題目的 ✦ AI 按鈕不會再遮住文字。** 以往選取題目或在題目文字中輸入時，✦ AI 按鈕位於題目框內第一行末端，遮住下面的文字，既看不到也按不到。現在它移到題目框外的右上角、頁邊空白處，MC 及長題目都一樣；在 iPad 或 iPhone 上無論怎樣縮放，按鈕仍大得足以點按。 -->
- **The question picker fits iPad Split View.** When you choose a reference in the **✦ Write** tab, the search box
  and the close button used to run past the picker's right edge in Split View (and the title was squeezed out on an
  upright iPad). The search now has its own line under the switches, and the title and ✕ stay in view.
  <!-- zh: **選題視窗在 iPad 分割畫面中完整顯示。** 在 **✦ 擬題** 分頁選擇參考題時，以往在分割畫面中搜尋框及關閉按鈕會超出視窗右邊（直放 iPad 時標題亦會被擠走）。現在搜尋框移到切換按鈕下方自成一行，標題及 ✕ 都會顯示。 -->
- **The + beside a page number no longer hides it.** On a header or footer item at the right edge, such as "Page 6 of
  8", the + for adding words after it used to cover the last number while you pointed at it. It now appears in the
  margin beside the item, or, where there is no room, once you click the item. Selecting an item shows a + on each
  empty side in the line itself; click or tap one to add words there.
  <!-- zh: **頁碼旁的「+」不會再遮住頁碼。** 頁首或頁尾右邊的項目（例如「第 6 頁，共 8 頁」）旁用來在後面加字的「+」，以往在指標指向時會遮住最後一個數字。現在它會在項目旁的頁邊出現；若旁邊沒有位置，則在按一下項目後才出現。選取項目後，每個空白的一邊都會在行內顯示「+」，按一下或點一下即可在該處加字。 -->
- **The × on header and footer items can be clicked.** The × that removes an item from a header or footer (such as
  "Page 6 of 8") disappeared as soon as you moved the pointer towards it, so it could not be clicked. It now stays
  while you move to it, and stays shown while the item is selected. Click an item (or its page number) and press
  Delete to remove it. On an iPad or iPhone, tap the item and a large × appears above it. The × for a whole row, the
  cover's instruction lines, and the buttons on Content list rows, sidebar cards and page thumbnails now also show on
  a touch screen, where there is no hover.
  <!-- zh: **頁首及頁尾項目的 × 可以按到。** 以往把指標移向頁首或頁尾項目（例如「第 6 頁，共 8 頁」）旁用來移除的 ×，它就會消失，因此按不到。現在移向它時 × 會一直顯示，選取項目後亦會保持顯示。按一下項目（或其頁碼）再按 Delete 鍵即可移除。在 iPad 或 iPhone 上，點一下項目，上方便會出現一個較大的 ×。整行的 ×、封面指示行，以及「內容」列表、側欄卡片和頁面縮圖上的按鈕，現在在 iPad 及 iPhone 等沒有懸停的觸控裝置上亦會顯示。 -->
- **The page fits narrow windows (iPad Split View, iPhone).** In Split View the page used to shrink to a sliver, and on
  an iPhone it ran under the sidebar. Now the page always fits the space it has. When the window is too narrow for the
  sidebar and the page rail beside the page, they fold to a thin strip; tap its arrow to open them over the page, and
  the page stays the same size. On a wide screen nothing moves, and the new arrow at the end of the sidebar's tabs hides
  it when you want more room for the page.
  <!-- zh: **頁面在窄視窗也能放得下（iPad 分割畫面、iPhone）。** 以往在分割畫面中，頁面會縮成一條細線；在 iPhone 上則會被側欄遮住。現在頁面一定會按可用空間顯示。視窗太窄、放不下頁面旁的側欄和頁面列時，它們會收成一條窄邊；按上面的箭頭即可在頁面上方打開，頁面大小不變。在闊屏幕上一切照舊，側欄分頁旁新增的箭頭可把側欄收起，讓頁面有更多空間。 -->
- **The window no longer scrolls past the end of the app.** After a long chat in the ✦ Write tab, the whole window
  could be scrolled down until the editor, the page thumbnails and the sidebar stopped short, leaving an empty strip
  with only the zoom control. The app now fills the window exactly: only the paper and the sidebar scroll. In
  Safari on an iPhone the app also fits the screen with the toolbar showing.
  <!-- zh: **視窗不會再捲動至程式以外的空白位置。** 在 ✦ 擬題分頁長時間對話後，整個視窗可向下捲動，令編輯區、頁面縮圖及側欄提早結束，下方只剩縮放控制的一片空白。現時程式剛好填滿視窗：只有試卷及側欄會各自捲動。在 iPhone 的 Safari 中，即使顯示工具列，程式亦剛好填滿畫面。 -->
- **A Draft or Modify proposal that no longer fits says so.** If the question changes while a proposal waits (you
  edit it, or another AI tool rewrites it), its card now says the question changed and offers **Re-run on current
  question** or **Discard**, instead of an Accept that was then refused. A new message also starts from the question
  as it is now.
  <!-- zh: **擬寫或修改題目的建議不再適用時會清楚說明。** 如建議等待期間題目有改動（你自行修改，或其他 AI 工具改寫了題目），建議卡會說明題目已改動，並提供 **按現時題目重新執行** 或 **捨棄**，不再顯示按下後才被拒絕的「接受」。新傳送的訊息亦會按現時的題目處理。 -->
- **An AI suggestion's highlight no longer sticks to the question.** After you accepted every suggestion from
  Improve wording or Regenerate explanation, the bar's last button still said Discard, and the blue highlight on the
  changed text stayed until you pressed it, even after another AI tool had rewritten the question. Now the bar ends
  on Done once nothing is left, and an accepted card's Done closes it. Undo of an accepted suggestion brings the
  suggestion back to accept again, and a highlight goes as soon as something else changes that question. Opening
  Draft this question, Modify this question, Rewrite question or Draft an LQ from anywhere (⌘K too) closes the
  earlier review first, so a question never carries two AI reviews at once. Nothing of this was ever saved in your
  file: reopening it shows no highlight.
  <!-- zh: **AI 建議的標示不會再卡在題目上。** 以往在「改善題目字眼（HKDSE 風格）」或「重寫解釋」接受所有建議後，工具列最後的按鈕仍寫着「捨棄」，改動文字上的藍色標示要按了它才消失，即使題目已被另一個 AI 工具重寫亦然。現在沒有待處理的建議時，工具列會顯示「完成」，已接受的建議卡上按「完成」即可關閉。復原已接受的建議會把該建議放回，可再次接受；題目一旦被其他改動，標示便會消失。從任何地方（包括 ⌘K）開啟「擬寫這條題目」、「修改這條題目」、「改寫題目」或「草擬 LQ」時，會先關閉之前的檢視，同一條題目不會同時有兩個 AI 檢視。這些標示從不儲存在檔案中：重新開啟不會見到任何標示。 -->
- **The AI bar fits an iPhone screen.** After an AI action or Check terms on an iPhone, the bar at the bottom
  with the summary, Accept all and Done was squeezed into a thin strip; it now spans the screen.
  <!-- zh: **AI 工具列在 iPhone 上完整顯示。** 在 iPhone 上執行 AI 工具或檢查用詞後，底部顯示摘要、全部接受及完成的工具列以往被擠成窄條，現在會橫跨整個畫面。 -->
- **Picking a question to write like works on an iPhone.** In the ✦ Write tab, the window for
  choosing a past-paper question or one of your own now fits a phone screen: the topics fold
  into one bar above the questions, the questions show full width and scroll, and every
  button is easy to tap. MacBook and iPad look the same as before.
  <!-- zh: **在 iPhone 上也能揀題目作參考。** 「✦ 擬題」分頁中，揀選歷屆試題或自己題目的視窗現在可完整顯示於手機屏幕：課題收合成題目上方的一列，題目以全寬顯示並可捲動，每個按鈕都容易按。MacBook 及 iPad 的樣子不變。 -->
- **You can tell which paper is open, even when a school's papers all start alike.** The
  name at the top of the editor gets more of the bar on a MacBook and iPad, and when it is
  still too long it is shortened in the middle, not at the end: "DBS … 2024 Mock Paper 1"
  rather than "DBS…". Where your other papers share a longer start, the words that differ
  stay in view. Point at it for the full name; click or tap it to see the whole name,
  wrapped, and rename it there. Cards and rows on the start screen shorten names the same
  way (rows now take two lines first), so Paper 1 and Paper 2 no longer look identical.
  Rest the pointer on a paper's cover or name to see its whole name; on an iPad or iPhone,
  press and hold it, or open its ⋯ menu, which now starts with the whole name.
  <!-- zh: **即使同一學校的試卷名稱開頭都一樣，也能分辨正在開啟哪一份。** 在 MacBook 和 iPad 上，編輯器頂部的名稱會佔用更多空間；如果仍然太長，會從中間而不是尾段省略：顯示「DBS … 2024 Mock Paper 1」，而不是「DBS…」。如果你其他試卷的開頭相同部分更長，不同的字眼會保留顯示。把指標移到名稱上可看到全名；按一下或輕按名稱，會換行顯示完整名稱，並可直接重新命名。開始畫面的卡片和清單也以同樣方式縮短名稱（清單現在會先用兩行顯示），Paper 1 和 Paper 2 不會再看起來一模一樣。把指標停在試卷封面或名稱上，即可看到完整名稱；在 iPad 或 iPhone 上，可按住試卷，或打開它的 ⋯ 選單，選單頂部現在會顯示完整名稱。 -->
- **Improve wording can now tidy combination options.** When it put an option like "(1) & (2)" in
  the usual form, "(1) and (2) only", it wrongly reported that the options had changed order and
  would not let you accept the change. Now it checks the statement numbers each option names: the
  change can be accepted, and an option that really names other statements is still refused.
  <!-- zh: **「改善題目字眼」現在可以整理組合選項。** 以往把「(1) & (2)」這類選項改成常用寫法「(1) and (2) only」時，會誤報選項次序有變，不讓你接受修改。現在會核對每個選項所列的敘述編號：這類修改可以接受，真正改了敘述編號的選項仍會被拒。 -->
- **A studio diagram that leaves out the letters its question uses no longer passes.** A question
  naming an area by its corners, the origin included ("area 0abc"), in its options or in its
  statements (1)–(3), now fails the diagram check when the figure does not print those letters,
  instead of showing a figure with none and "Diagram: ok". Asked about a draft's diagram, the chat
  now answers from what the figure really shows. With only one draft it no longer asks which draft
  you mean, and when it cannot redraw a diagram as asked it says so plainly.
  <!-- zh: **擬題工作室的圖表若缺少題目所用的字母，不會再通過檢查。** 若題目的選項或陳述 (1)–(3) 以頂點字母（包括原點，如「面積 0abc」）指稱面積，而圖表沒有印出這些字母，圖表檢查會不合格，不會再顯示一幅沒有字母的圖並標示「圖表：正常」。問及草稿的圖表時，對話會按圖表實際顯示的內容回答。只有一份草稿時不會再問你指哪一份；未能按要求重畫圖表時，會清楚說明。 -->
- **The Question studio draws a price ceiling that binds when demand rises.** A question like
  HKDSE 2023 Paper 1 Q21 (a ceiling at P1, demand rises from D1 to D2, “under-production … area
  abc”) now gets the paper's diagram on the first draft: D1, D2 and S, the ceiling as a dashed line
  through the old equilibrium, a dashed line from b down to a, and the letters a, b, c and f on the
  right points, each above its point as the paper prints them. Two options that name the same area
  but differ in their words are no longer taken as two answers. A price-ceiling question whose
  options name a fourth quantity (Q4) now gets it on the diagram, and a diagram missing a corner
  letter the question uses is fixed before you see it.
  <!-- zh: **擬題工作室能畫出需求上升後才生效的價格上限。** 類似 HKDSE 2023 Paper 1 第 21 題的題目（價格上限設於 P1，需求由 D1 增至 D2，「生產不足……面積 abc」）現在第一稿便得到與試卷相同的圖表：D1、D2 及 S，價格上限是穿過原均衡點的虛線，由 b 至 a 有一條虛線，字母 a、b、c、f 在正確的點上，並如試卷般標在點的上方。兩個選項指同一面積但文字不同時，不再被當作兩個答案。選項提到第四個數量（Q4）的價格上限題目，圖上現在會畫出 Q4；圖表缺少題目用到的角點字母時，會在你看到前修正。 -->
- **The Question studio letters the corners of an area where the answer needs them.** A question
  that names areas by their corners (“the deadweight loss increases by area fgmj”, as HKDSE 2018
  Paper 1 Q22 does) now gets every letter its options and explanation use, each on the right point:
  where two curves meet, or on a curve at a dashed line, and no other letters. A tax raised from t1
  to t2 is drawn with its three supply curves. Each letter sits beside its own point, clear of the
  lines and arrows. The studio checks that every side of each named area runs along a line of the
  diagram and that the keyed area is the one asked, and fixes the drawing before you see it.
  <!-- zh: **擬題工作室會把面積各角的字母標在答案需要的位置。** 以角點命名面積的題目（例如「效率損失增加面積 fgmj」，如 HKDSE 2018 Paper 1 第 22 題）現在會標出選項及解釋用到的每個字母，各在正確的點上：兩條曲線的交點，或曲線與虛線的交點，且不多標其他字母。稅款由 t1 提高至 t2 會畫出三條供應曲線。每個字母都放在其點旁，不會壓在線或箭咀上。工作室會檢查每個面積的每條邊都沿着圖中的線，以及答案的面積正是題目所問的，並在你看到前修正圖表。 -->
- **AI questions no longer print “[picture]”.** A question written close to a past paper copied
  the marker that stands for the paper's figure; it is now removed, from saved drafts too.
  <!-- zh: **AI 擬題不再印出「[picture]」。** 仿照歷屆試題擬寫的題目曾抄入代表原題圖表的標記；現已刪除，已儲存的草稿亦然。 -->
- **The studio warns when a diagram's label would be cut off.** A label that would run off a
  narrow diagram, or sits away from its curve, is now flagged instead of the draft saying no
  problems were found.
  <!-- zh: **圖表標籤會被截斷時，工作室會提示。** 若圖表標籤會超出較窄的圖表或離開其曲線，現在會被標示，而非顯示「未發現問題」。 -->
- **Codes and keys show in a fixed-width font.** Your DSEcon Mentor sign-in code, API key
  fields and other codes in Settings were meant to use a fixed-width font but fell back to the
  ordinary one; they now line up character by character, so a key is easier to check.
  <!-- zh: **代碼和金鑰改用等寬字體顯示。** 設定中的 DSEcon Mentor 登入代碼、API key 欄位及其他代碼本應使用等寬字體，卻一直顯示為一般字體；現在每個字元對齊，較易核對金鑰。 -->
- **AI labels and buttons on the page use the app's own font.** An AI draft waiting on your
  paper (✦ AI draft · would be Q3, No problems found, Ask, Reject, Accept) and the AI-made tag
  on a question were drawn in the paper's serif font, so in 中文 they looked like 明體; they now
  match the rest of the app. Your questions still print in the paper's fonts.
  <!-- zh: **頁面上的 AI 標籤和按鈕改用程式本身的字體。** 試卷上等待處理的 AI 草稿（✦ AI 草稿 · 將成為第 3 題、未發現問題、提問、不要、接受）和題目上的「AI 擬題」標籤，以前用了試卷的襯線字體，中文看起來像明體；現在與程式其他地方的字體一致。題目本身仍以試卷的字體列印。 -->
- **A deleted Question studio chat stays deleted.** Deleting your last saved chat brought it
  back the next time you opened the app; now it stays gone, and deleting one chat keeps all the
  others. Chats saved by a newer version of the app on the same computer are never removed.
  <!-- zh: **已刪除的擬題工作室對話不會再出現。** 以前刪除最後一個已儲存的對話後，下次開啟程式時它會重新出現；現在會保持刪除，而刪除一個對話亦不會影響其他對話。同一部電腦上由較新版本程式儲存的對話一律不會被移除。 -->
- **Saved Question studio chats no longer fill this computer's storage.** A chat kept its
  reference questions' diagrams inside the browser's small storage, which your worksheets
  also use, so after a few chats with diagrams new chats quietly stopped being saved. The
  diagrams are now kept separately, once each however many chats use them, and chats you
  saved before move over by themselves the first time you open the app, with nothing lost.
  If a chat still cannot be saved (storage full, or any other problem), a notice now tells
  you, in English or 中文, instead of failing silently. Diagrams no chat uses any more are
  cleared away.
  <!-- zh: **擬題工作室儲存的對話不再佔滿這部電腦的儲存空間。** 以往對話會把參考題的圖表存進瀏覽器細小的儲存空間（你的工作紙亦存放在那裏），存了幾個附圖的對話後，新的對話便會靜靜地無法儲存。現在圖表另行儲存，多少個對話用到同一張圖也只存一次；你以前儲存的對話會在你首次開啟程式時自動轉移，不會遺失任何內容。若對話仍未能儲存（儲存空間已滿或其他問題），程式會以英文或中文通知你，不再無聲失敗。不再有對話使用的圖表會被清除。 -->
- **A question written from your reference now stays on its concept.** Picking a past paper
  question about tax structure (HKCEE 1990 Paper 2 Q47) could give a draft about AD-AS, because
  the AI only kept to the broad syllabus key point (fiscal policy). The AI now reads the exact
  idea your reference tests and every draft must test that idea, unless you ask for something
  else. A new **Concept** check reads each draft again and flags in red one that drifted off it
  (it is rewritten once first), so such a draft never shows "No problems found".
  <!-- zh: **按參考題目擬寫的題目會緊貼它的概念。** 以往選了一條關於稅制結構的歷屆試題（HKCEE 1990 Paper 2 Q47），草稿卻可能變成 AD-AS 的題目，因為 AI 只守住較廣的課程要點（財政政策）。現在 AI 會先讀出參考題目所考的確切概念，每份草稿都必須考這個概念，除非你另有要求。新增的「概念」檢查會重新閱讀每份草稿，偏離概念的會先重寫一次，仍偏離便以紅色標示，不會再顯示「未發現問題」。 -->
- **Tax graphs with an allowance or a cap are drawn as asked.** A graph that stays at zero up to
  a tax-free allowance, or levels off at a standard rate, was drawn as a plain horizontal line,
  so four different options could come out identical. These broken lines are drawn now, and
  option diagrams drawn alike are redrawn, or flagged in red.
  <!-- zh: **有免稅額或上限的稅務圖會按要求繪畫。** 以往在免稅額以下保持為零、或在標準稅率處變為水平的線，會被畫成一條水平線，四個選項的圖可能一模一樣。現在會畫出這些轉折線；選項的圖若畫得一樣，會重新繪畫，否則以紅色標示。 -->
- **The Question studio says when it can't make a question in the same form.** If the
  past-paper question you base a question on has several diagrams (like the numbered grid of
  HKDSE 2023 Paper 1 Q36), a diagram for every option or a table for every option, the studio
  now tells you in the chat that it can draw only one diagram per question for now. Each draft's
  Format check asks you to read it, instead of quietly handing back a different kind of question.
  <!-- zh: **擬題工作室無法擬出相同形式的題目時會告訴你。** 若你所參考的歷屆試題有多幅圖（例如 HKDSE 2023 Paper 1 Q36 的編號方格圖）、每個選項各有一幅圖，或每個選項各有一個表，擬題工作室現在會在對話中說明它目前每題只能繪畫一幅圖；每份草稿的「格式」檢查亦會請你細閱，而不是默默交出另一種題目。 -->
- **The Question studio now sees every diagram of a past-paper question you base a question on.**
  A question whose diagrams sit in a numbered grid, like HKDSE 2023 Paper 1 Q36 with its four
  graphs labelled (1) to (4), used to reach the AI as words only, so it could not make one of the
  same kind. Now every diagram goes with it and the AI is told where each one is printed (which
  number, which option). That includes option D's diagram when every option is a diagram, tables
  printed under the options, tables with merged headings, and the Chinese diagrams on a
  Chinese paper.
  <!-- zh: **擬題工作室現在會看到你所參考的歷屆試題中的每一幅圖。** 以往若題目的圖表排成編號方格（例如 HKDSE 2023 Paper 1 Q36，四幅圖分別標示 (1) 至 (4)），AI 只會收到文字，因此無法擬出同類題目。現在每幅圖都會一併送出，並告訴 AI 每幅圖印在哪裏（哪一個編號、哪一個選項）。這包括每個選項都是圖表時選項 D 的圖、印在選項下的表格、有合併標題的表格，以及中文試卷所用的中文版圖表。 -->
- **The studio no longer loses a draft's reference question.** "Side by side with reference"
  stays on for as long as the chat has drafts written from one, even after you remove the
  reference from the message box, after a later request found no reference, or after the app
  was closed and opened again. The reference is drawn as it prints, with its diagram or table,
  read again from the Past paper bank (or from your own worksheet). The references the AI chose
  are now clickable in the chat too. When the printed page really cannot be found, the studio
  says why (bank off, offline, no longer in the bank, worksheet deleted); a chat with no
  reference at all says so instead of showing a greyed-out button.
  <!-- zh: **擬題工作室不再遺失草稿的參考題。** 只要對話中有按參考題擬出的草稿，「與參考題並排」都可使用，即使你已從訊息框移除該參考題、之後的要求找不到參考題，或關閉 app 再開啟亦然。參考題會按印刷版面顯示（連圖表或表格），從歷屆試題庫（或你自己的工作紙）重新讀取。對話中 AI 挑選的參考題現在亦可點擊查看。若真的找不到印刷版面，工作室會說明原因（試題庫已關閉、離線、試題庫已沒有這題、工作紙已刪除）；完全沒有參考題的對話會直接說明，而不是顯示灰色按鈕。 -->
- **The AI menu is no longer cut off in the Question studio.** Clicking the AI credits button
  under the studio's message box opened its menu (DSEcon Mentor credits / your own key) half
  off the left side of the window. It now opens fully on screen, above or below the button,
  wherever the button is.
  <!-- zh: **擬題工作室的 AI 選單不再被遮去。** 在擬題工作室訊息框下方按 AI 點數按鈕時，選單（DSEcon Mentor 點數／你自己的 API key）有一半超出視窗左邊。現在無論按鈕在哪裏，選單都會完整顯示在按鈕的上方或下方。 -->
- **Every question the studio writes is shown to you.** A draft that failed a check (too close
  to a past paper or another question, or a format problem) used to be set apart as "Left out";
  it is now a normal card you can read in full, accept, change or reject, with a red warning
  that says why in plain words. A near-copy warning still says not to use it as it is. Chats
  you saved before show those drafts the same way. Drafts with a table were often wrongly
  marked as copies, only because tables share their numbers' layout; that is fixed, and a table
  the AI writes now prints as a real table instead of lines with "|".
  <!-- zh: **擬題工作室寫出的每條題目都會顯示給你。** 未通過檢查的草稿（與歷屆試題或其他題目太相似，或格式有問題）以往會被列為「已剔除」；現在會以一般卡片顯示，你可以完整閱讀、接受、修改或不要，卡片上以紅色警告清楚說明原因。近似抄襲的警告仍會提醒你不要直接使用。以往儲存的對話也會以同樣方式顯示這些草稿。附有表格的草稿以往常因表格數字排列相似而被誤判為抄襲，現已修正；AI 寫的表格現在會印成真正的表格，不再是帶「|」的文字。 -->
- **The question studio's menus close when you click away.** The ⚙ options (how many, level,
  language), the Chats list and Change key point now close when you click anywhere else or press
  Esc; picking an option keeps the ⚙ panel open so you can set several. Picking a past-paper
  question no longer types "Write 3 like this." into the message box: the box stays empty, and
  pressing Send writes that many like it with your chosen options. Ask about this has a plain
  icon instead of an emoji.
  <!-- zh: **擬題工作室的選單按旁邊即會關閉。** ⚙ 選項（數量、程度、語言）、「對話」清單及「更改學習要點」，現在按畫面其他地方或按 Esc 即會關閉；在 ⚙ 選擇一項後面板仍保持開啟，方便連續設定。揀選歷屆試題後，訊息欄不再自動填上「仿照這題擬 3 題。」：訊息欄保持空白，直接按「傳送」即按你的選項仿照該題擬題。「就這題提問」改用簡潔圖示，不再用表情符號。 -->
- **Coverage report downloads without a warning.** Downloading the syllabus coverage report as a
  PDF no longer shows an error message in the app's developer console about repeated table
  headings; every page of the report, in English or 中文, has each heading and row once.
  <!-- zh: **下載課程覆蓋報告不再出現警告。** 將課程覆蓋報告下載為 PDF 時，程式的開發者主控台不再顯示表格標題重複的錯誤訊息；無論以英文或中文製作，報告每一頁的標題和每一行都只出現一次。 -->

## 0.11.2 — 2026-12-03

### Added
- **Check an import against its file, and fix what it got wrong.** In the import review, Check
  import compares the questions with the Word or PDF file and lists what went wrong, question by
  question: words missing or garbled, symbols from a symbol font, page numbers, "Turn over" and
  picture credits left in the text, marks still in the words or missing, options read as one,
  tables read as text, pictures missing or in the wrong question, Chinese on the English side, and
  diagrams drawn with Word shapes that could not come in. Each one shows the words as they are and
  as they will be, with Apply and Skip; Apply all safe fixes does the ones that need no judgement.
  Fixes change the import before you save, and ⌘Z takes them back. It runs on your computer and
  sends nothing anywhere.
  <!-- zh: **把匯入的試卷與原檔案比較，修正出錯的地方。** 在匯入的檢查步驟中，按「檢查匯入」會把題目與 Word 或 PDF 檔案比較，逐題列出出錯的地方：缺少或亂碼的文字、符號字型的符號、殘留在文字中的頁碼、「請翻頁」和圖片來源說明、仍在文字中或缺少的分數、被讀成一個的選項、被讀成文字的表格、缺少或放錯題目的圖片、放在英文一邊的中文，以及無法匯入、用 Word 圖形繪畫的圖。每項都會顯示文字現在和修正後的樣子，並有「套用」及「略過」；「套用全部安全修正」會處理不需判斷的項目。修正會在儲存前改動匯入內容，⌘Z 可取消。檢查在你的電腦上進行，不會傳送任何內容。 -->

### Fixed
- **The EDB term check is back.** Press **Check** in the toolbar (or ⌘J, Ctrl+J on Windows, or
  ⌘K → Checks: EDB terms) to check your paper's English and 中文 terms against the EDB glossary,
  as before. It runs on your computer and sends nothing anywhere.
  <!-- zh: **EDB 用詞檢查回來了。** 按工具列的「檢查」（或 ⌘J、Windows 上的 Ctrl+J，或 ⌘K →「檢查：EDB 用詞」），即可像以前一樣按 EDB 詞彙表檢查試卷的英文及中文用詞。檢查在你的電腦上進行，不會傳送任何內容。 -->

## 0.11.1 — 2026-12-03

### Added
- **A PDF holding Paper 1 and Paper 2 comes in as two papers.** Some schools print their whole
  mock in one file. Import now finds where Paper 2 begins, from its cover or title, and offers
  the file as two papers, each with its own answers. One answers file for both papers links to
  each of them. **Keep as one paper** takes it back. Saved as a Paper 1 and a Paper 2, the two
  are put in one set.
  <!-- zh: **同時包含 Paper 1 及 Paper 2 的 PDF 會匯入為兩份試卷。** 有些學校把整份模擬試卷印在同一個檔案。匯入時會從封面或標題找出 Paper 2 由哪裏開始，並把檔案分為兩份試卷，各自附上其答案。同時載有兩卷答案的答案檔會連結到兩份試卷。按「保留為一份試卷」可還原。若分別儲存為 Paper 1 及 Paper 2，兩份試卷會放進同一套卷。 -->
- **Each 題型 is for MCQ or for LQ.** When you make your first 題型, choose **For MCQ / LQ** and
  only questions of that kind are offered; "+ New 題型 here" asks the same. On the sort board a
  題型 only takes questions of its kind: the other kind's 題型 are greyed while you select, and
  clicking a question of the other kind starts a new selection. The 題型 map lists each sub-topic's
  MCQ 題型 and LQ 題型 apart and can show one kind only; a 題型 with no questions yet can switch
  kind from its ⋯ menu. In the question list and the editor's 題庫 tab, picking a 題型 also picks
  its kind, and the 題型 list is grouped into MCQ and LQ. Your 題型 and questions stay as they were:
  a name you used for both MCQs and LQs simply shows as two 題型, one of each kind.
  <!-- zh: **每個題型只適用於 MCQ 或 LQ。** 建立第一個題型時可選「適用於 MCQ／LQ」，只會列出該類題目；「+ 在此新增題型」亦會問同樣問題。在分類板上，題型只收同類題目：選取題目時，另一類的題型會變淡；按另一類的題目則會重新開始選取。題型一覽把每個子課題的 MCQ 題型與 LQ 題型分開列出，並可只顯示其中一類；未有題目的題型可在「⋯」選單改為另一類。在題目清單及編輯器的「題庫」分頁，選擇題型時會一併選擇其類型，題型列表亦按 MCQ 與 LQ 分組。你的題型和題目維持不變：同一名稱若同時用於 MCQ 及 LQ，現會顯示為兩個題型，各屬一類。 -->
- **Write answers your own way, and choose their colour.** In the right panel a part's answer is
  one free list, like the question: its text first, then any text, tables, pictures and diagrams,
  with one Add row. Marking points (a mark per point, Any N, levels, effective communication) are
  now optional, folded under "Marking points (optional)" with the same Start from shapes; answers
  that already have them keep them. Setup → Answer colour sets the colour answers and marking
  schemes print in, on the teacher version, in the marking scheme, in Word, in the PDF and in Copy
  for Word; the standard blue stays unless you change it, and Word now prints the same blue as the
  screen. Text you coloured yourself keeps its colour.
  <!-- zh: **以你的方式編寫答案，並選擇答案顏色。** 在右側面板，分題的答案像題目一樣是一個自由列表：答案文字在先，之後可加入文字、表格、圖片及圖表，只有一個加入列。評分要點（每點給分、任取 N 項、表現等級、有效溝通）現為可選，收在「評分要點（可選）」之下，仍有相同的「由此開始」範本；已有評分要點的答案維持不變。「設定」→「答案顏色」可設定參考答案及評分準則在教師版、評卷參考、Word、PDF 及「複製到 Word」中的顏色；不作更改則維持標準藍色，Word 檔現在亦會印出與屏幕相同的藍色。你自行設定顏色的文字維持原色。 -->
- **Edit answers on the page, exactly as you edit the question.** Click an answer's text, table,
  picture or diagram on the Teacher page or in the Marking scheme view and work on it right there,
  with the same format bar, table tools (rows, columns, merge, lines, width) and picture handles
  (resize, Draw) the question has. A part with no answer yet shows a line to type it on. In the right
  panel the answer reads like the question's content: each line of text is a row that takes you to it
  on the page, switching from the Student view if needed. Tables in an answer now print in the answer
  colour, words and lines. A marking scheme's shape (Points, Any N reasons, Explain + diagram…) can
  be changed later from its menu, keeping every point you typed.
  <!-- zh: **在頁面上編輯答案，與編輯題目完全一樣。** 在教師版或評卷參考按一下答案的文字、表格、圖片或圖表，即可直接在頁面上編輯，使用與題目相同的格式列、表格工具（列、欄、合併、線條、闊度）及圖片控點（調整大小、繪圖）。未有答案的分題會顯示一行，讓你直接輸入。右側面板中的答案與題目內容一樣：每行文字是一個項目，按一下即跳到頁面上的位置，必要時由學生版切換過去。答案內的表格現在以答案顏色印出文字和線條。評分方案的版式（逐點給分、任取 N 項理由、文字說明 + 圖……）之後亦可在其選單中更改，所有已輸入的要點都會保留。 -->
- **A marking point can hold its own diagram or table.** In a point's ⋯ menu, Add diagram or table
  puts a diagram, table or picture under that point's line, so "(1) Correct diagram: D shifts
  right…" carries the diagram with its mark. It moves, splits, joins and is deleted with the point,
  prints under it in the teacher version, every Marking scheme style and Word, and never on the
  student copy. A diagram or table you already added to the answer can be moved into a point from
  the same menu. A paper using this opens read-only in versions before it.
  <!-- zh: **評分要點可包含自己的圖表或表格。** 在要點的 ⋯ 選單選「加入圖表或表格」，即可在該要點下加入圖表、表格或圖片，令「(1) 正確圖表：D 右移……」連同圖表一起計分。圖表會隨要點移動、分拆、合併及刪除，印在教師版、所有評卷參考樣式及 Word 中該要點之下，學生版不會出現。已加入答案的圖表或表格，亦可在同一選單移入要點。使用此功能的試卷在較舊版本只能以唯讀方式開啟。 -->
- **Draw the circular flow and the production-stage charts in the flow chart editor.** Arrows
  can be dashed (money flows) and can loop over the top or underneath two boxes, the way HKDSE
  2026 Paper 1 Q5 draws households and firms; a key explains the dashed and solid lines. A new
  Grid layout lines rows up across columns, so primary production can sit above secondary and
  tertiary production in a triangle (HKDSE 2014 Paper 1 Q10), and two arrows between the same
  two boxes now run side by side instead of on top of each other. Insert → Diagram → Data figures
  has both as ready-made charts: Circular flow and Production stages. A worksheet using them opens
  read-only in older versions of Econ Studio, with a note to update.
  <!-- zh: **在流程圖編輯器繪畫經濟活動的循環流程及生產層次圖。** 箭嘴可以是虛線（貨幣流程），亦可從兩個方框的上方或下方繞過，與 HKDSE 2026 年 Paper 1 第 5 題繪畫住戶與廠商的方式相同；圖例說明虛線及實線的意思。新的「格網」排列使各直欄的橫行對齊，一級生產可放在第二級及三級生產上方，排成三角形（HKDSE 2014 年 Paper 1 第 10 題）；同一對方框之間的兩個箭嘴現在並排顯示，不再重疊。插入 → 圖表 → 數據圖表提供兩款現成圖表：經濟活動的循環流程及生產層次。使用這些功能的工作紙在舊版 Econ Studio 中會以唯讀方式開啟，並提示更新。 -->
- **Model answers can hold tables, pictures, diagrams and more text.** In the right panel, a
  part's answer is one list under "Answer", its text first, with the same Add row as the question: Text, Table, Image
  and Diagram, in any order, each moved with ↑ ↓ or removed with ✕. Like the answer itself, they
  print only on the teacher version and in the marking scheme (every layout), in Word, in the PDF
  and in Copy for Word, and never on the student copy. An answer's existing model diagram becomes
  its first block, in the same place on the page. A paper whose answers use these opens read-only
  in older versions of Econ Studio, with the answers' text still showing.
  <!-- zh: **參考答案現可加入表格、圖片、圖表及更多文字。** 在右側面板，分題的答案在「答案」下是一個列表，答案文字在先，有與題目相同的加入列：文字、表格、圖片及圖表，次序不限，可用 ↑ ↓ 移動或用 ✕ 移除。與答案一樣，這些內容只在教師版及評卷參考（所有版面）、Word、PDF 及「複製到 Word」中出現，學生版不會顯示。答案原有的參考圖表會成為第一項，在頁面上的位置不變。使用了這些內容的試卷在舊版 Econ Studio 中只能唯讀開啟，但仍會顯示答案文字。 -->
- **Past paper questions stay out of your question bank until you change them.** A question you
  add from the past paper bank to a worksheet is the exam's question, so your question bank no
  longer lists it as one of yours. Edit what it says (the question, an option, the answer, a
  picture or a table) and it joins your question bank as your own, keeping its source.
  Renumbering it, moving it or showing its source does not count as a change. Questions you
  copy to your bank on purpose (Copy to my question bank) are there as before. A changed one
  says **Adapted from DSE2024/P1/Q38** (its source) in your question bank, and only there: it
  never prints on a worksheet, in Word or in a PDF. Change it back to the exact past paper words
  (or undo) and it leaves your question bank again. Past paper questions already in your
  question bank from before this update stay as they are.
  <!-- zh: **歷屆試題在你修改之前不會進入你的題庫。** 從歷屆試題庫加入工作紙的題目是考試的題目，你的題庫不再把它當作你自己的題目列出。修改它的內容（題目、選項、答案、圖片或表格）後，它便會作為你自己的題目加入題庫，並保留其出處。重新編號、移動位置或顯示出處都不算修改。你特意複製到題庫的題目（複製到我的題庫）會照舊保留。修改過的題目在題庫中會顯示 **改編自 DSE2024/P1/Q38**（其出處），只在題庫顯示，不會印在工作紙、Word 或 PDF 上。改回與歷屆試題完全相同的文字（或復原）後，它便會再次離開你的題庫。此更新之前已在你題庫中的歷屆試題保持不變。 -->
- **Diagrams (1)–(4) in an MC question.** A question can now hold a grid of small diagrams
  labelled (1), (2), (3), (4), as in "Which of the following diagrams …", two to a row (or one
  to four, from the question's panel). Each one is an ordinary diagram: click it to edit it.
  It prints in the paper, the Word file and the PDF. Papers holding one open read-only in
  Econ Studio 0.10 and older, which show a note to update in its place.
  <!-- zh: **MC 題可加入圖表 (1)–(4)。** 題目可包含一組標示為 (1)、(2)、(3)、(4) 的小圖表，例如「以下哪些圖表……」，每行兩個（亦可在題目面板改為每行一至四個）。每個都是一般圖表，按一下即可編輯，並會印在試卷、Word 檔及 PDF 中。載有這類圖表的試卷在 Econ Studio 0.10 或更早版本中只能以唯讀方式開啟，並在該處顯示更新提示。 -->
- **Diagrams and charts drawn in Word come in as pictures.** A graph you drew in Word with
  lines, arrows, boxes, dots and text boxes for its labels (S₀, D₁, Price, Quantity…) now imports
  as a picture where it stood, drawn by the app itself on your computer, nothing sent anywhere. A
  pie, bar or line chart made in Word comes in the same way. Four graphs lettered A to D in one
  drawing are offered as an MC question with blank options. Anything it cannot draw faithfully
  still leaves an empty picture box for you to paste that one in by hand.
  <!-- zh: **在 Word 繪畫的圖和圖表會以圖片匯入。** 你在 Word 用直線、箭咀、方框、圓點及文字方塊標籤（S₀、D₁、Price、Quantity 等）畫的圖，現在會在原來位置匯入為圖片，由程式在你的電腦上自行繪畫，不會傳送到任何地方。Word 製作的圓形圖、棒形圖或折線圖也一樣。同一幅圖內標有 A 至 D 的四幅圖，會建議改為選項留空的 MC 題。程式無法如實繪畫的圖仍會留下空白圖片框，讓你手動貼上。 -->
- **Your exported files quietly say they came from Econ Studio.** Every Word and Excel file
  you export, and every PDF the desktop app saves, now carries a few hidden details in the
  file's own properties: the app's name and version, when it was exported, and a random code for the
  worksheet, the same in every file you export from that worksheet. Nothing is added to the
  page, so nothing shows when you print, copy text or use a screen reader, and nothing about
  you or your computer is included. A PDF made through the print dialog (the web version, or
  when saving a PDF directly fails) cannot carry these details.
  <!-- zh: **匯出的檔案會靜靜註明來自 Econ Studio。** 你匯出的每個 Word 和 Excel 檔案，以及桌面版儲存的每個 PDF，現在都會在檔案本身的內容資訊中附上幾項隱藏資料：程式名稱和版本、匯出時間，以及一個代表該工作紙的隨機編號（同一份工作紙匯出的每個檔案編號都相同）。頁面上不會加入任何內容，所以列印、複製文字或使用屏幕閱讀器時都不會看到，亦不包含任何關於你或你電腦的資料。經列印對話框製作的 PDF（網頁版，或直接儲存 PDF 失敗時）無法附上這些資料。 -->

### Changed
- **Empty table cells are blank.** The small "·" that marked an empty cell is gone; an empty cell now looks the way it prints, and still takes a click to type in.
  <!-- zh: **空白的表格儲存格不再顯示「·」。** 外觀與列印出來一致，仍可直接點擊輸入。 -->
- **Diagrams in an answer print in the answer colour.** A diagram you put in a model answer or a
  marking point now takes the answer colour, as the answer's words and tables do: its lines,
  curves and letters, on the Teacher page, in the Marking scheme, in Word, in the PDF and in Copy
  for Word. Shading, coloured areas and an answer drawn in red on a diagram keep their colours, and
  photos and scans are never recoloured. The diagram on the question itself stays black, and so
  does every diagram in the Suggested answers handout for students. To print answer diagrams black,
  choose Black in Setup → Answer colour.
  <!-- zh: **答案中的圖表以答案顏色列印。** 你在參考答案或評分要點中加入的圖表，現在會像答案文字和表格一樣使用答案顏色：線條、曲線和字母都會以答案顏色顯示於教師版、評卷參考、Word、PDF 及「複製到 Word」。陰影、有顏色的區域及以紅色畫在圖表上的答案維持原色，相片和掃描圖像亦不會改變顏色。題目本身的圖表維持黑色，派發給學生的「參考答案」中所有圖表亦維持黑色。如要答案圖表以黑色列印，可在「頁面設定」→「答案顏色」選擇「黑色」。 -->
- **MC answers are easier to find in the answer key.** The Grid layout now puts each question
  number and its answer together in one box, "12. **C**", ten to a row running across (1–10 on the
  first row, 11–20 on the next), so question 23 is the third box of the third row. It is the same
  on screen, in Word, in the PDF and in Copy for Word; with "% correct" shown it is five to a row.
  Existing worksheets show the new grid without any change to the file.
  <!-- zh: **評卷參考中的 MC 答案更易查找。** 「方格」版面現在把每題的題號和答案放在同一格內，例如「12. **C**」，每行十題，由左至右排列（第一行 1–10，下一行 11–20），第 23 題就是第三行的第三格。屏幕、Word、PDF 及「複製到 Word」都一樣；顯示「答對百分比」時每行五題。現有工作紙會直接以新方格顯示，檔案不會改動。 -->
- **The answer letters in the MC Grid line up.** In each box the question number now sits
  right-aligned before the answer, so "1. **C**", "12. **C**" and "100. **C**" put their letters
  at the same place and every column of answers reads straight down. The same with "% correct"
  shown, on screen, in Word and in the PDF, in English, 中文 and both.
  <!-- zh: **MC「方格」中的答案字母對齊。** 每格的題號現在靠右排在答案之前，所以「1. **C**」、「12. **C**」和「100. **C**」的字母都在同一位置，每一行的答案上下對齊。顯示「答對百分比」時亦一樣；屏幕、Word 及 PDF 都一樣，英文、中文及中英對照皆適用。 -->
- **A picture or graph inside a question's text has a blank line above and below it.** When a
  diagram sits between two parts of a question (DSE 2021 Paper 1 Q23's production chain, a graph
  between a part's lines), the page, Word, PDF, the copied question and the bank cards now leave
  one empty line before and after it, as on the DSEcon Mentor site. Nothing is added above a
  picture that opens the question, below one that ends it, between the letter and the picture of
  a picture-only option, or where you already left a blank line; two pictures in a row get one
  line between them. Your saved papers are not changed, but a paper with such pictures can run
  a page longer.
  <!-- zh: **題目文字之間的圖片或圖表上下各留一行空行。** 當圖表位於題目兩段文字之間（例如 DSE 2021 Paper 1 第 23 題的生產鏈、分題文字之間的圖表），頁面、Word、PDF、複製的題目及題庫卡片現在都會在圖片前後各留一行空行，與 DSEcon Mentor 網站一致。題目開首的圖片上方、題目結尾的圖片下方、只有圖片的選項的字母與圖片之間，以及你已留空行的地方，都不會再加空行；兩幅相連的圖片之間只留一行。已儲存的試卷內容不會改變，但有這類圖片的試卷可能會多出一頁。 -->
- **A watermark starts as large as the page allows.** When you put a watermark on a paper, or
  pick another one, it now fills the space inside the margins (keeping its shape) and sits in
  the middle of that space, on screen, in print, PDF and Word. You can still make it smaller
  or larger and move it with Move or resize or the Size slider, and it stays the way you leave
  it. **Auto** (in Page setup → Page, and beside Done while moving it) puts it back.
  Papers you have already made keep their watermark exactly as it was.
  <!-- zh: **浮水印一開始便以頁面所容許的最大尺寸顯示。** 為試卷加上或改選浮水印時，浮水印會在邊界內放到最大（保持原來比例），並置於該範圍正中央；屏幕、列印、PDF 及 Word 都一樣。你仍可用「移動或調整大小」或「大小」滑桿放大、縮小及移動，設定會保留。按「自動」（在「頁面設定 → 頁面」，或移動時在「完成」旁）即可回復。已製作的試卷，浮水印維持原樣。 -->
- **Topic names follow your paper's language everywhere.** The 題型 map and its sort board now
  name syllabus topics in the language of the questions you are looking at (an English paper or
  view shows English names, a Chinese one 中文 names), as the rest of the editor already did.
  Buttons and headings stay in the app's language.
  <!-- zh: **課題名稱一律跟隨試卷語言。** 題型總覽及題型分類板現在會以你正在查看的題目語言顯示課程課題名稱（英文試卷或檢視顯示英文名稱，中文則顯示中文名稱），與編輯器其他地方一致。按鈕及標題仍使用程式介面語言。 -->

### Fixed
- **A picture in a bordered table comes in as the picture alone.** Some papers set each question
  in a table, with the graph in one cell and the options in rows below. Import used to take the
  whole table as the picture, options and all, so the options were lost as text. Now the picture
  is cut back to its own drawing and axes, and the options and other text come in as text.
  <!-- zh: **放在有框表格內的圖片，匯入後只保留圖片本身。** 有些試卷把每題放在表格內，圖表在其中一格，選項在下面幾行。以往匯入時會把整個表格連同選項當成一張圖片，選項因而不能匯入為文字。現在圖片只保留圖表本身及坐標軸，選項及其他文字會匯入為文字。 -->
- **A watermark or white text boxes no longer hide a PDF's questions.** Some papers print a faint
  logo across every page, or set each paragraph on a white box. Import used to take these for
  pictures: an MC question's options went into a picture, and real diagrams under the watermark
  were lost. Now they are looked through, so the options come in as text and each diagram is
  kept as the question's picture.
  <!-- zh: **浮水印或白色文字框不再遮蓋 PDF 的題目。** 有些試卷在每頁印上淡色標誌，或把每段文字放在白色框上。以往匯入時會把它們當成圖片：MC 題的選項被收進圖片，浮水印下真正的圖表亦會遺失。現在匯入會略過它們，選項會匯入為文字，每個圖表都會保留為該題的圖片。 -->
- **An MC question whose options are drawn in its picture comes in as MC.** When a question asks
  "Which of the following…" and its four diagrams carry the letters A–D inside the picture, with
  no option text, import used to make it a written question. It now comes in as an MC with four
  empty options and the picture in the question, so the answer key gives it its answer. The review
  step marks it to check.
  <!-- zh: **選項畫在圖片內的 MC 題會匯入為 MC 題。** 題目問「以下哪一項……」而四個圖表的 A–D 字母印在圖片內、沒有選項文字時，以往會匯入成文字題。現在會匯入為有四個空白選項的 MC 題，圖片留在題目內，答案表亦會為它填上答案。檢查步驟會標示此題以供核對。 -->
- **The 題庫 tab's 題型 menu is there from the start.** It used to appear only after you clicked
  a question's 題型 name. Now it is always under the filters, with or without a topic chosen,
  grouped into MCQ and LQ, and picking one shows only questions of that kind.
  <!-- zh: **「題庫」分頁的題型選單一開始就會顯示。** 以往要先按某題目的題型名稱才會出現。現在不論有否選擇課題，它都會顯示在篩選器下方，並分為 MCQ 與 LQ；選擇其一只會顯示該類題目。 -->
- **Tables in an imported PDF come in whole.** A table drawn with borders is now read by its lines:
  a heading that wraps onto two or three lines stays one row, a heading over two columns comes in
  merged, an empty corner cell stays empty, "and" or "OR" between two figures gets its own column,
  and rows with no line between them are still separate rows. The question's words before and after
  the table, its options and the next question stay where they were. A borderless table, also in a
  scanned paper read by the desktop app, now keeps its column headings and a "(units)" line under a
  heading inside the table. A balance sheet keeps each side's lines, and a bulleted box ("•") is no
  longer read as a table. Marking schemes set out in a table are read as before.
  <!-- zh: **匯入 PDF 時，表格會完整保留。** 有框線的表格現會按框線讀取：換成兩三行的標題仍屬同一列，跨兩欄的標題會合併，空白的左上角儲存格保持空白，兩個數字之間的「and」或「OR」自成一欄，沒有分隔線的各列亦會分開。表格前後的題目文字、選項及下一題都會留在原位。沒有框線的表格（包括桌面版讀取的掃描試卷）現會保留欄標題，而標題下的「(units)」一行亦會留在表格內。資產負債表兩邊的各行會保留，加上「•」的列點方框不會再被當作表格。以表格排列的評分準則照舊讀取。 -->
- **Importing a PDF reads many more school papers correctly.** Tested on over 260 school mock
  papers: options typed with no space after the letter ("A.The…", "B.(1) and (2) only") or set a
  hair apart from it now come in as options, and so do question numbers typed the same way
  ("5.Under…", "9.a.") or with no dot at all between two numbered questions; on the desktop app,
  faint scanned papers whose dots the scan lost now keep their options and question numbers too.
  A numbered instruction list on the cover no longer becomes the first
  questions; an answer book's "11. continue…" page head no longer starts a new question; the last
  option of a left-hand column no longer jumps to the end of the page. In answer files, keys drawn
  as a ruled table, keys with a cancelled question, lower-case letters, answers glued to their
  number ("27C Option A…"), and a ticked option ("B √") are all read, and an explanation that repeats
  an answer ("1. B because…") is kept with that answer instead of being read as a second key.
  Answers printed after a paper are also found under longer titles such as "Mock Examination
  Economics 2 Answers".
  <!-- zh: **匯入 PDF 時能正確讀取更多學校試卷。** 已用超過 260 份學校模擬試卷測試：字母後沒有空格（「A.The…」、「B.(1) and (2) only」）或與字母貼得太近的選項，現在都會讀成選項；以同樣方式打出的題號（「5.Under…」、「9.a.」），或夾在兩條有編號題目之間而完全沒有句點的題號亦然；在桌面版中，掃描時失去句點的淡色掃描試卷，現在亦能保留選項及題號。封面上有編號的考生須知不再被當成首幾題；答題簿「11. continue…」的頁首不再開出新題目；左欄最後一個選項不再跳到頁末。在答案檔中，以表格框線繪製的答案、有題目取消的答案表、小楷字母、與題號連在一起的答案（「27C Option A…」）及打了剔號的選項（「B √」）都能讀取；重複答案的解說（「1. B because…」）會歸入該題答案，不再被當作第二份答案。試卷後附的答案，即使標題較長（例如「Mock Examination Economics 2 Answers」），亦能找到。 -->
- **An empty answer or marking point no longer takes room on the page.** On the Teacher and Marking
  scheme pages, an answer or marking point with no words showed an "Add English" line that never
  printed, so the page was taller than the Preview and the printed copy. It now shows exactly what
  prints. The line and its prompt appear only while you work in that answer or point: when you click
  its row in the right panel, or press Enter after a marking point to start the next one.
  <!-- zh: **空白的答案或評分要點不再在頁面上佔位。** 以往在教師版及評卷參考頁面上，沒有文字的答案或評分要點會顯示一行「加入英文」，但這行不會印出，令頁面比預覽及列印本更長。現在頁面與列印完全相同。只有在你編輯該答案或要點時（在右側面板按其列，或在評分要點後按 Enter 開始下一點），該行及提示才會出現。 -->
- **A marking point's table no longer starts a page without its point.** When a point held a table,
  the page could break between the point's line and the table, leaving "(1)" at the foot of one page
  and its table on the next. The line and its table now move together, in the marking scheme and the
  teacher's copy, on screen, in the PDF and in Word.
  <!-- zh: **評分要點的表格不會再與要點分開，獨自排到下一頁。** 以往評分要點附有表格時，分頁可能落在要點與表格之間，令「(1)」留在一頁底部，表格卻在下一頁。現在要點與其表格會一同移動，評分參考及教師版本、屏幕、PDF 及 Word 均如此。 -->
- **A section heading's marks now follow its text size.** Select a heading's words and change
  the size, and the "(22 marks)" after it — or "(19 marks)" after a part header — changes with it
  on the page, in Word and in the PDF, instead of staying at 14pt (10pt in a mock exam booklet).
  It also takes the heading's bold, italic and colour. Typing in a heading that shows its marks
  no longer copies the total into the heading's own text, where it printed twice and went out of
  date when the marks changed.
  <!-- zh: **部分標題後的分數現在跟隨標題的字型大小。** 選取標題文字並更改大小，標題後的「（22分）」或分部標題後的「（19分）」會在頁面、Word 及 PDF 中一併改變，不再停留在 14pt（模擬試卷中為 10pt），亦會跟隨標題的粗體、斜體及顏色。在顯示分數的標題中輸入文字時，總分不會再被抄進標題本身，以致印出兩次並在分數更改後過時。 -->
- **Long axis titles are no longer cut off, and curve names stay beside their curves.** On a
  narrow diagram (under an option, in a grid) a long x-axis title such as “Aggregate output” is set
  under the axis at its end, as HKDSE prints it, instead of running off the edge. A curve's name that
  has to move to clear another stays above the x-axis next to its curve.
  <!-- zh: **長的座標軸標題不再被截斷，曲線名稱留在曲線旁。** 在較窄的圖表（選項下方或圖組內），「Aggregate output」等較長的橫軸標題會像 HKDSE 一樣置於軸下、靠軸的末端，而不會超出邊界。須移開以免重疊的曲線名稱會留在橫軸之上、曲線旁邊。 -->
- **Diagram numbers (1)–(4) sit at the top-left corner of each diagram, as on the HKDSE
  papers.** Questions with four numbered diagrams, such as HKDSE 2024 Paper 1 Q38 from the Past
  paper bank, used to print each number centred above its diagram, or well to the left of it.
  Each number now starts at its diagram's left edge, on screen, in print and PDF and in Word, in
  English and 中文. The diagrams themselves do not move, and papers you saved before open as they were.
  <!-- zh: **圖表編號 (1)–(4) 現在位於每幅圖表的左上角，與 HKDSE 試卷相同。** 有四幅編號圖表的題目（例如歷屆試題庫的 HKDSE 2024 Paper 1 第 38 題），以往每個編號都置中於圖表上方，或離圖表左邊太遠。現在每個編號都由圖表的左邊開始，在畫面、列印及 PDF、Word 檔案中，英文及中文版本都一樣。圖表本身位置不變，以前儲存的試卷照樣開啟。 -->
- **Curve names and axis labels no longer sit on each other in small diagrams.** In a grid of
  four diagrams (AD₁/AD₂, SRAS₁/SRAS₂, P₁/P₂, Y₁/Y₂) close labels are now spread apart, on the
  page, in print and in Word.
  <!-- zh: **細小圖表中的曲線名稱和軸上標示不再重疊。** 在四幅圖的組合中（AD₁/AD₂、SRAS₁/SRAS₂、P₁/P₂、Y₁/Y₂），太接近的標示現在會分開，畫面、列印和 Word 均如此。 -->
- **Tables in imported Word papers come in whole.** A heading row with one filled cell (such
  as "$ billion") stays in its table instead of falling out above it; a fill-in sentence typed
  after a table, a dialogue laid out with tabs and sentences side by side stay text instead of
  becoming table rows; a heading merged across columns or down rows stays merged; a cell of
  several lines keeps its line breaks; cell alignment, column widths and a narrow table's width
  and centring carry over; a picture in a ruled table stays in its cell beside its text; one
  table Word split in two comes in as one; a borderless table that only lays out text reads as
  text; a bank's balance sheet typed as two columns comes in as the T-account; and "Table 1: …"
  next to a table becomes its caption.
  <!-- zh: **匯入 Word 試卷時，表格完整保留。** 只有一格有文字的標題列（例如「$ billion」）會留在表格內，不再跑到表格上方；表格後以 Tab 排版的填充句、對話及並排的句子會保留為文字，不再變成表格的一列；跨欄或跨列合併的標題保持合併；一格內的多行文字保留換行；儲存格對齊、欄寬，以及較窄表格的寬度和置中會一併保留；有格線表格內的圖片會留在儲存格內、文字旁邊；Word 分成兩段的同一個表格會匯入為一個表格；沒有格線、只用來排版文字的表格會讀作文字；以兩欄輸入的銀行資產負債表會匯入為 T 型帳戶；表格旁的「Table 1：…」或「表二」會成為表格標題。 -->
- **Answer lines drawn as lines in Word now come in as answer lines.** A question-answer book
  whose writing lines are drawn with Word's line tool used to import with no answer space and a
  "picture missing" box; each part now gets its lines, as in the file.
  <!-- zh: **在 Word 中用線條繪畫的作答橫線，現在會匯入為作答橫線。** 以前，用 Word 線條工具繪畫作答橫線的題目答題簿，匯入後沒有作答空間，還會出現「缺少圖片」方框；現在每部分都會有與檔案相同的作答橫線。 -->

## 0.10.1 — 2026-11-27

### Added
- **Browse the past paper bank by year.** A By topic / By year switch at the top of the Past paper
  bank (and of Past papers in the editor's 題庫 tab) lists every exam year: HKDSE 2026 back to
  2012 and the Practice and Sample papers, then HKCEE and HKALE. Open a year to see its questions
  in question order, ready to pick or insert as before; a year with two papers lists both. Search,
  the exam and year filters and show answers still work, and ↑ ↓ move from year to year. The bank
  remembers the view you chose last.
  <!-- zh: **按年份瀏覽歷屆試題庫。** 歷屆試題庫頂部（及編輯器「題庫」分頁的「歷屆試題」）新增「按課題／按年份」切換，列出每個考試年份：HKDSE 2026 至 2012 年及練習卷、樣本試卷，然後是 HKCEE 及 HKALE。開啟某一年份即可按題號順序查看題目，並如常選取或插入；有兩份試卷的年份會同時列出。搜尋、考試及年份篩選與顯示答案照常可用，按 ↑ ↓ 可逐年移動。題庫會記住你上次選擇的排列方式。 -->
- **Arrange the past paper bank your own way, and make worksheets from it in one go.** The
  Past paper bank has a third view beside By topic and By year: **Arrange**. It lists every
  question of the bank on one page, under its syllabus part and topic, each with its source in
  the short form (for example DSE2024/P1/Q38). Drag a question to put it in your own order, or onto
  another topic to move it there (or tick some and use Move to…; on the keyboard, Alt + ↑ ↓).
  One tick on a part or a topic ticks every question under it, and you can untick single ones.
  "New worksheet" on a part or topic, or Add for the ticked questions, puts them into a
  worksheet in your order. A worksheet that takes questions from several topics (a whole part,
  or a ticked set) gets a heading for each topic, in English and 中文. Tick "Show source" in
  the bar at the bottom of Arrange, beside Add (off unless you tick it), to print each
  question's short source on the page, in the PDF and in Word; it is there even with nothing
  ticked, for a part's or topic's own button. Setup → Page can change it later. "Show all" shows every question as it
  prints in one tap ("Hide all" hides them again); each question still has its own Show. Arrange is also in the editor's 題庫 tab → Past
  papers, with the same order and ticks: Add puts questions into the paper you are working on,
  New worksheet opens a new one. Your order is kept on this computer and
  never changes the bank; Reset puts a topic, or everything, back in the bank's order.
  <!-- zh: **按你自己的方式編排歷屆試題庫，並一次過做成工作紙。** 歷屆試題庫在「按課題」和「按年份」旁新增第三種檢視：**編排**。它在同一頁列出題庫的所有題目，按課程範疇和課題分組，每題都以簡短格式註明出處（例如 DSE2024/P1/Q38）。拖動題目可按你的次序排列，拖到另一課題即移到該課題（或勾選後用「移到…」；鍵盤可用 Alt + ↑ ↓）。在範疇或課題勾選一次，即勾選其下所有題目，亦可逐題取消。範疇或課題上的「開新工作紙」，或為已勾選題目按「加入」，會把題目按你的次序放進工作紙；來自多個課題的工作紙（整個範疇或勾選的題目）會為每個課題加上標題（英文及中文）。在「編排」底部的列（「加入」旁邊）勾選「顯示出處」（預設不勾選），每題的簡短出處便會印在頁面、PDF 和 Word 中；未勾選任何題目時這個勾選框亦在底部，供範疇或課題本身的按鈕使用。之後可在「頁面設定 → 頁面」更改。「全部顯示」一按即把每題按列印樣式顯示（「全部隱藏」可全部隱藏），每題亦可逐一顯示或隱藏。編輯器的「題庫 → 歷屆試題」亦有「編排」，次序及勾選與題庫畫面相同：「加入」把題目放進正在編輯的試卷，「開新工作紙」則開一份新的。你的排列只保存在這部電腦上，不會改動題庫；「還原」可把一個課題或全部還原為題庫原本的次序。 -->
- **The Question bank sorts your questions by your MCQ topics.** By topic now follows the 72
  topics of DSEcon Mentor's MCQ section (Price Ceiling, Per-unit Tax, Monetary Base…) in the site's
  sections A–J, instead of the EDB syllabus points: the topic cards, the list, the filter, the tag
  line and the topic pickers all use them, in the 題庫 tab and in a question's Topics row too.
  Nothing in your saved papers changes: a question's existing topics are read as the matching MCQ
  topic. Where one syllabus point covers several MCQ topics (Market intervention: ceiling, floor,
  quota, tax, subsidy), the topics page offers **Pick the MCQ topic**, one question at a time with
  the choices as numbered keys.
  <!-- zh: **題庫按你的 MCQ 課題排列題目。** 「按課題」現在跟從 DSEcon Mentor MCQ 部分的 72 個課題（價格上限、從量稅、貨幣基礎……），按網站的 A 至 J 部分排列，不再按 EDB 課程要點：課題卡、清單、篩選、標籤行及課題選擇器都使用這些課題，題庫分頁及題目的「課題」一欄亦然。已儲存的試卷不會改變：題目現有的課題會讀作相應的 MCQ 課題。若一個課程要點涵蓋多個 MCQ 課題（政府干預：價格上限、價格下限、配額、從量稅、從量津貼），課題頁會提供「選定 MCQ 課題」，逐題顯示，選項以數字鍵選擇。 -->

### Changed
- **The Past paper bank lists its topics like your Question bank.** Its topics sit in the same
  sections A–J as your MCQ topics on DSEcon Mentor (Circular Flow under F) with the same names, and a
  question you copy out is filed under its exact MCQ topic.
  <!-- zh: **歷屆試題庫的課題排列與你的題庫一致。** 課題按 DSEcon Mentor 上你的 MCQ 課題，放在相同的 A 至 J 部分（經濟活動的循環流程屬 F），名稱亦相同；複製出來的題目會歸入其確切的 MCQ 課題。 -->
- **Show source prints above the question.** A question's source, for example (DSESP/P1/Q3), now
  sits on its own line just above the question, starting where the question number starts,
  instead of at the right of its first line. The same on screen, in print, PDF, Word and copied
  text, in English, 中文 and bilingual papers, in every source format; a page never ends on a
  source without its question.
  <!-- zh: **「顯示出處」改印在題目上方。** 每題的出處（例如 (DSESP/P1/Q3)）現在獨佔一行，印在題目正上方，與題號左邊對齊，不再放在首行右方。畫面、列印、PDF、Word 及複製的文字皆同，英文、中文及雙語試卷和各種出處格式都適用；出處不會單獨留在頁底而與題目分開。 -->
- **On a bilingual paper, a question's source prints once, short.** With Show source on, an
  English + 中文 paper now prints each source as the short tag alone, such as DSE2024/P1/Q38,
  even when the source format is Full, instead of the English and Chinese full names side by
  side. English-only and 中文-only papers keep the format you chose. The same on screen, in
  print, PDF and Word.
  <!-- zh: **中英對照試卷的出處只印一次簡寫。** 開啟「顯示出處」後，中英對照試卷的每題出處現在只印簡寫，例如 DSE2024/P1/Q38，即使出處格式設為「完整」亦然，不再並列中英文全稱。純英文或純中文試卷照用你所選的格式。畫面、列印、PDF 及 Word 皆同。 -->

### Fixed
- **The Past paper bank's filter bar stays on one row.** With a long topic name, "Show answers"
  could drop to a second row on its own. Now the topic name shortens (the full name shows when
  you point at it) and the Paper list narrows instead, in every view and both languages. In a
  narrow window "Show answers" moves to the front of the row, so it is always in sight.
  <!-- zh: **歷屆試題庫的篩選列保持在同一行。** 課題名稱較長時，「顯示答案」有時會獨自跌到第二行。現在課題名稱會縮短（指向它即顯示全名），「試卷」選單亦會收窄，所有檢視及兩種語言皆然。視窗較窄時，「顯示答案」會移到該行前面，時刻可見。 -->

## 0.10.0 — 2026-11-20

### Added
- **Importing a Word or PDF paper brings its data-response question in as a DRQ.** Sources
  A, B, C… come in as lettered sources holding their tables, text and pictures; each part keeps
  its "Refer to Source …"; (i) and (ii) sharing one mark keep it on the part, printed once after
  (ii); the "For part (d), candidates are required to present their answers in an essay form…"
  note sits before the essay part; and its Strategy X / Strategy Y (or Scheme A / B) rows become
  the same strategy table Start a DRQ makes. This works for scanned papers too.
  <!-- zh: **匯入 Word 或 PDF 試卷時，資料回應題會以資料回應題的形式匯入。** 資料A、B、C… 會成為附字母的資料，保留其中的表格、文字及圖片；每個分題保留「參閱資料…」；共用一個分數的 (i) 及 (ii) 會把分數放在分題上，只在 (ii) 之後印一次；「(d)部須以短文形式作答…」說明放在短文題之前；策略X／策略Y（或方案A／B）各行會變成與「建立資料回應題」相同的策略表格。掃描試卷同樣適用。 -->
- **Importing a marking scheme keeps HKEAA's layout.** From an answer file, in English or 中文:
  the underlined headings ("Possible reasons:", 可能因素：), 2@ and max: 4 (最高：4), [Mark the
  FIRST TWO points only.] ([只批閱首兩項。]), the effective communication table with its 2 / 1 / 0
  rows, "The maximum mark for content is 12 marks." (內容最高12分), level descriptors (L1, L2…),
  and an answer written as one paragraph with its total beside it. Each comes in as the marking
  scheme tools in the side panel make it, so you can edit it there.
  <!-- zh: **匯入評卷參考時保留考評局的格式。** 從答案檔（英文或中文）匯入：有底線的標題（Possible reasons:、可能因素：）、2@ 及最高：4、[只批閱首兩項。]、有效傳意評分表及其 2／1／0 分各行、「內容最高12分」、等級描述（L1、L2…），以及以一段文字寫成並在旁列出總分的答案。每項都會以側欄評卷參考工具的格式匯入，可直接在側欄修改。 -->
- **Importing an examination report fills in Exam results.** When the answer file prints each MC
  answer with the % of candidates who got it right ("D (69)"), the % goes into Exam results and
  prints in the answer key as "D (69%)". Its comments on candidates' performance go in too: for an
  MC paper, the general comments and, for each question discussed, what candidates did ("Q8: …");
  for Paper 2, the comment on each part. One undo takes back the import and the results together.
  <!-- zh: **匯入考試報告時會填寫「考試結果」。** 若答案檔在每題 MC 答案旁列出答對百分率（例如「D (69)」），百分率會填入「考試結果」，答案中印為「D (69%)」。考生表現評論亦會一併匯入：MC 試卷包括整體評論及每條被討論題目的考生表現（「Q8：…」）；Paper 2 則包括每個分題的評論。按一次「復原」即可同時取消匯入及考試結果。 -->
- **Imported papers keep subscripts, fractions and bold as the editor's own.** Q₁ and P₂ from Word
  or a PDF come in as subscripts, 10³ as a superscript, and a fraction in a Word equation, such as
  (Q₂ − Q₁) over Q₁, comes in stacked, as the Fraction button makes it. Bold comes in as ordinary
  bold that ⌘B / Ctrl+B or the B button can take off.
  <!-- zh: **匯入的試卷保留下標、分數及粗體，並與編輯器自己的格式相同。** Word 或 PDF 中的 Q₁、P₂ 會匯入為下標，10³ 為上標；Word 方程式中的分數（例如 (Q₂ − Q₁) 除以 Q₁）會以上下排列匯入，與「分數」按鈕的效果相同。粗體會匯入為一般粗體，可用 ⌘B／Ctrl+B 或 B 按鈕取消。 -->
- **Fractions in question text and MC options.** Fraction (a⁄b) on the format bar opens a small
  box: type the top and the bottom, and it prints stacked, with a line between, as in an
  elasticity formula. Subscripts work inside it too, so (Q₂ − Q₁) over Q₁ is easy. Tap a fraction
  while typing to change it. It prints the same in the PDF, and in Word as a real equation, in the
  marking scheme too. A paper with a fraction still opens in older versions, which show it on one
  line as Q₂ − Q₁⁄Q₁.
  <!-- zh: **題幹及 MC 選項可輸入分數。** 格式列上的「分數」(a⁄b) 會打開小視窗：輸入分子和分母，就會上下排列、中間有分數線，例如彈性公式。分數內也可用下標，輕鬆打出 (Q₂ − Q₁) 除以 Q₁。輸入時按一下分數即可修改。PDF 列印效果相同，Word 中則是真正的方程式，評卷參考亦然。含分數的試卷在舊版本仍可開啟，只會以單行顯示，例如 Q₂ − Q₁⁄Q₁。 -->
- **Build a whole data-response question from the side panel.** A new, still-blank structured
  question offers **Start a DRQ**: one click gives Sources A–D (a table, a bar chart, a news
  extract and a people's views table) and parts (a)–(e) shaped like a DSE Paper 2 DRQ. Each part
  opens "Refer to Source …", (c) has two sub-parts sharing one mark, and (e) is the 14-mark essay
  part with the "For part (e), candidates are required to present their answers in an essay form…"
  note before it. Type over everything on the page. It is also under Question → Data-response
  (DRQ) on the left.
  <!-- zh: **在側欄一鍵建立整題資料回應題。** 新增而仍空白的結構性問題會提供「建立資料回應題」：一按即加入資料A至D（表格、棒形圖、新聞節錄、各方意見表）及分題 (a) 至 (e)，格式與 DSE Paper 2 資料回應題相同：每個分題以「參閱資料…」開首，(c) 有兩個共用分數的小分題，(e) 為 14 分的短文題，題前附「(e)部須以短文形式作答…」說明。所有內容可直接在頁面上改寫。亦可在左側「題目 → 資料回應題」加入。 -->
- **Bar charts and line graphs for data-response sources.** Type the figures into a small table in
  the side panel and the chart is drawn for you, in the black-and-white style of the exam paper.
  Bars can be grouped, a negative figure's bar goes down, there can be up to 4 series (with a
  legend), and the unit goes above the axis. An empty figure leaves a gap. It is under Diagram ▾
  → Data figures and Add → Source, and prints the same in Word and PDF. A paper with a chart opens
  read-only in Econ Studio 0.9.1 and older.
  <!-- zh: **資料回應題可加入棒形圖及折線圖。** 在側欄的小表格輸入數據，即自動繪製考試卷風格的黑白圖表：可分組棒形、負數棒形向下、最多 4 個數列（附圖例）、單位標於軸上；留空的數據會留下空位。可在「圖表 ▾ → 數據圖表」及「加入 → 資料」加入，在 Word 及 PDF 中列印效果相同。含圖表的試卷在 Econ Studio 0.9.1 或更舊版本只能以唯讀方式開啟。 -->
- **Add → Source in the side panel lets you pick what the source holds.** The choices are a table,
  bar chart, line graph, news extract, people's views (who says it | what they say), forum,
  stakeholder diagram, picture, or an empty frame. The new source gets the next letter and opens
  ready to edit. Insert → Source… on the left offers the same list.
  <!-- zh: **側欄「加入 → 資料」可先選擇資料內容：** 表格、棒形圖、折線圖、新聞節錄、各方意見（發言者｜意見）、論壇對話、持份者圖示、圖片或空白框。新資料會自動編上下一個字母，並即時打開供編輯。左側「插入 → 資料…」提供相同選項。 -->
- **"Refer to Source A." in one click.** An open part shows **Refer to: A B C D**, one button per
  source in the question. Tap the letters and the part's opening sentence is written for you in
  English and 中文 ("Refer to Sources C and D." / "參閱資料C及D。"). A part's ⋯ menu can also add the
  essay-form note before it, with that part's letter.
  <!-- zh: **一按加入「參閱資料A。」** 打開的分題會顯示「參閱：A B C D」，每份資料一個按鈕；點選字母即自動寫好分題開首句（中英文同步，例如「參閱資料C及D。」）。分題的 ⋯ 選單亦可在題前加入短文作答說明，並附上該分題的字母。 -->
- **Build a data-response question's marking scheme quickly from the question panel.** Each part
  in Parts & marks now shows its scheme at a glance: "Scheme" when it has none, a tick and the
  total when it matches the part's marks, both totals when they differ. Click it to go straight
  to the scheme. An empty scheme offers five starting shapes, sized to the part's marks, as
  HKEAA's marking schemes use them: Points, Any N reasons ("2@ … [Mark the FIRST point only.]
  max"), Paragraph + total, Explain + diagram ("Verbal elaboration:" plus a mark per thing shown
  in the figure) and Essay + EC (the EC table, "The maximum mark for content is 12 marks" and
  indicative points with no marks). Groups can have an underlined heading such as "Possible
  reasons:", typed in the panel or on the page. Add an OR answer, an EC table, a content maximum
  or levels with one click. The standard EC table folds to one line.
  <!-- zh: **在題目側欄快速建立資料回應題的評分方案。** 「分題及分數」每個分題旁邊會顯示評分方案狀態：未有方案顯示「評分」，與分數相符顯示 ✓ 及總分，不相符則顯示兩個總分；按一下即可直達該分題的評分方案。空白方案提供五種按分題分數預設的考評局常用格式：逐點給分、任取 N 項理由（「2@……［只批閱首項。］最高」）、一段 + 總分、文字說明 + 圖（「文字說明：」及「在圖中顯示：」每項 1 分），以及論述 + 有效溝通（有效溝通表格、「內容最高12分」及不設分數的參考要點）。每組可加有底線的標題，例如「可能理由：」，可在側欄或頁面上輸入。OR 解法、有效溝通表格、內容最高分及等級均可一按加入；標準有效溝通表格會摺疊成一行。 -->
- **Stakeholder diagrams and data tables for data-response questions.** Insert → Source… now
  starts a Source panel with what goes in it: a table of data, a stakeholder diagram, or text. A
  stakeholder diagram puts the issue in a bold box in the middle and the stakeholders around it,
  each with an optional view, joined by arrows (issue → stakeholders, stakeholders → issue, or plain
  lines). Edit it in the side panel: type the issue, add up to eight stakeholders, reorder them,
  leave a view blank for students to fill in. It is also under Diagram ▾ → Stakeholders, and prints
  the same in Word and PDF. A paper with a stakeholder diagram opens read-only in Econ Studio 0.9.1
  and older.
  <!-- zh: **資料回應題可加入持份者圖示及數據表格。** 「插入 → 資料…」會直接建立附內容的資料框：數據表格、持份者圖示或文字。持份者圖示把議題放在中間的粗框內，四周是各持份者及其意見（可留空），以箭頭連接（議題 → 持份者、持份者 → 議題，或只用直線）。在側欄編輯：輸入議題，加入最多八個持份者，調整次序，意見可留空讓學生填寫。亦可在「圖表 ▾ → 持份者」加入，在 Word 及 PDF 中列印效果相同。含持份者圖示的試卷在 Econ Studio 0.9.1 或更舊版本只能以唯讀方式開啟。 -->
- **Put the exam results in the answer key.** After the exam, open Marking scheme → Layout →
  Exam results → Enter results… and type each MC question's % correct and your comments on how
  candidates did, for the MC and for the structured questions, in English, 中文 or both. The key
  then prints each answer as HKEAA's answer keys do, "B (65%)", in every style and MC layout, and
  ends with a Candidates' performance section like an HKEAA examination report. A box left empty
  prints nothing, two switches take either part off the key again, the paper itself never shows
  them, and a duplicate starts with no results.
  <!-- zh: **在評卷參考加入考試結果。** 考試後，打開「評卷參考 → 版面 → 考試結果 → 輸入考試結果…」，輸入每題 MC 的答對百分比，以及你對考生在 MC 和結構題表現的評語（英文、中文或兩者皆可）。評卷參考便會像 HKEAA 的答案一樣，把每題答案印成「B (65%)」，所有樣式及 MC 排列都適用；最後附上「考生表現」一節，與 HKEAA 考試報告相似。留空的格不會印出；兩個開關可再把任何一部分從評卷參考移除；試卷本身永遠不會顯示這些結果；建立副本時不會帶走考試結果。 -->
- **A marking scheme can show its answer as one paragraph, as HKEAA's do.** In a part's marking
  scheme, Show answer as has two choices. Points (the default, as before) prints each point on its
  own line with its mark. Paragraph + total runs the points together as one paragraph with only the
  part's total marks beside it. The group rules (n@, Any N, max) still count towards the total but
  do not print. Each part keeps its own choice. It applies to the Teacher version and to every
  answer key layout.
  <!-- zh: **評分方案可把答案顯示為一段，與考評局的評卷參考一樣。** 在分題的評分方案中，「答案顯示方式」有兩個選擇。「逐點」（預設，與以往相同）把每個要點印成一行，分數印在旁邊；「一段 + 總分」把各要點連成一段，旁邊只印該分題的總分。各組規則（n@、任何 N 項、最高分）仍會計入總分，但不會印出。每個分題各自選擇，教師版及所有評卷參考版面都適用。 -->
- **The effective communication (EC) table is the same every time, in HKEAA's words.** Add
  effective communication now fills in the EC statements from HKEAA's marking schemes: 2, 1 and 0
  marks, four statements each, in English and 中文. You can still edit every row. An EC table in
  other words gets a Use HKEAA standard button. In the Marking scheme, EC prints as HKEAA prints
  it, before the part's points: "Marks for effective communication (EC: max 2 marks)", a ruled
  Marks | Performance table, then "The maximum mark for content is … marks."
  <!-- zh: **有效溝通（EC）表格每次都一樣，採用考評局的字眼。** 「加入有效溝通」現在會填入考評局評卷參考的有效傳意描述：2、1、0 分，每級四項，中英對照，每行仍可修改。用了其他字眼的 EC 表格會有「使用考評局標準」按鈕。在評卷參考中，EC 會按考評局的格式印在分題要點之前：「有效傳意評分（EC：最高2分）」、有格線的「分數｜表現」表格，然後是「內容最高…分。」 -->
- **Link Paper 1 and Paper 2 of one exam as a set.** On the start screen, a mock paper's ⋯ menu
  has Make a set…: name the set (it suggests one from the paper's name) and tick the other papers
  that sit the same exam; the matching Paper 2 comes ticked. The papers then show together in one
  frame, Paper 1 before Paper 2, each still its own file in its own folder. Inside a paper, a
  thin bar under the toolbar names the set and opens the other paper in one click. The link is saved in each paper, so it travels with sync, backups and
  \`.json\` files. Add to set…, Remove from set, and the set's own ⋯ (Set details…, Add papers…,
  Ungroup) change it. A duplicated paper leaves the set, so a set never holds two Paper 1s.
  <!-- zh: **將同一次考試的 Paper 1 和 Paper 2 連成套卷。** 在開始畫面，Mock 試卷的 ⋯ 選單有「建立套卷…」：為套卷命名（會按試卷名稱建議），再剔選同一考試的其他試卷，相配的 Paper 2 已預先剔選。之後兩份試卷會放在同一個框內，Paper 1 在前、Paper 2 在後，每份仍是獨立檔案，資料夾不變。打開試卷時，工具列下方的細列會顯示套卷名稱，按一下即可開啟另一份試卷。連結儲存在每份試卷內，同步、備份和 .json 檔案都會保留。可用「加入套卷…」、「移出套卷」及套卷本身的 ⋯（重新命名套卷…、加入試卷…、解散套卷）更改。建立副本的試卷會移出套卷，套卷內不會有兩份 Paper 1。 -->
- **Start a whole mock in one go.** In New worksheet, after you pick Paper 1 or Paper 2, choose
  Mock set (Paper 1 + Paper 2) instead of Just this paper: the paper you picked opens, and a blank
  other paper is made beside it with the same school and examination, already linked as a set.
  It says "Blank, not started" on the start screen and "blank" in the bar above the paper until
  you add a question. Just this paper stays the default.
  <!-- zh: **一次過開始整套 Mock 試卷。** 在「新增工作紙」選了 Paper 1 或 Paper 2 後，可選「Mock 套卷（Paper 1 + Paper 2）」而不是「只建立這份試卷」：你選的試卷會開啟，旁邊同時建立一份空白的另一份試卷，學校和考試名稱相同，並已連成套卷。在加入題目前，開始畫面會顯示「空白，未開始」，試卷上方的細列會顯示「空白」。預設仍是「只建立這份試卷」。 -->
- **Keep a set's school, examination, date and classes the same on every paper.** A set's ⋯ on
  the start screen, or Set details… in the bar above an open paper, shows the set's name, the
  school and the examination line as the covers print them (English and 中文), the date sat and
  the classes. Apply to every paper writes what you changed to each paper's cover and setup; times
  and each paper's own name are left alone. When the papers disagree (Paper 2 still says SCHOOL
  NAME, say) it lists what each paper says and offers Use "…" on every paper, and the bar above
  the paper says Details differ until they match. Rename set… is now part of Set details….
  <!-- zh: **令套卷內每份試卷的學校、考試、日期和班別保持一致。** 在開始畫面套卷的 ⋯，或已開啟試卷上方細列的「套卷資料…」，會顯示套卷名稱、封面上的學校及考試一行（英文及中文）、考試日期和班別。「套用至每份試卷」會把你更改的內容寫入每份試卷的封面和設定；考試時間及各試卷自己的名稱則不變。各試卷資料不一致時（例如 Paper 2 仍顯示 SCHOOL NAME），會列出每份試卷的內容，並提供「每份試卷都用『…』」，細列也會顯示「資料不一致」直至一致為止。「重新命名套卷…」已併入「套卷資料…」。 -->
- **Export, view and copy a whole set.** Export → What → Whole set writes every paper of the set
  and one marking scheme for the whole set (Paper 1's key, then Paper 2's, numbered on). As
  Word it is one .zip in a browser, or the files in a folder you choose in the desktop app. As
  PDF the desktop app saves every PDF straight into one folder; a browser can only print one
  document at a time, so the dialog lists each paper and the marking scheme with its own Print
  button. In the Marking scheme view, This paper / Whole set shows the set's marking scheme on
  screen. A set's ⋯ on the start screen has Duplicate set…: it copies every paper into a new set
  for next year and offers to change the year (2026-27 → 2027-28) in the names, titles and
  covers, leaving the questions alone. Answer key's Also include list is now folded behind "Add
  other documents' answer keys to this file…", for putting the keys of papers that aren't in a
  set into one file; nothing comes ticked.
  <!-- zh: **匯出、檢視和複製整套試卷。** 匯出 → 內容 → 整套試卷會匯出套卷內每份試卷，以及整套試卷的一份評卷參考（先 Paper 1，後 Paper 2，頁碼連續）。以 Word 匯出時，瀏覽器會得到一個 .zip，桌面版則把檔案存入你選擇的資料夾。以 PDF 匯出時，桌面版會把所有 PDF 直接存入同一資料夾；瀏覽器每次只能列印一份文件，所以視窗會逐一列出每份試卷和評卷參考，各有「列印」按鈕。在評卷參考檢視中，可用「這份試卷／整套試卷」在畫面上查看整套評卷參考。開始畫面套卷的 ⋯ 有「複製套卷…」：把所有試卷複製到新套卷供下一年使用，並可把名稱、標題和封面上的年份改為下一年（2026-27 → 2027-28），題目內容不變。評卷參考的「一併包含」清單已收起在「在此檔案加入其他文件的評卷參考…」之下，用來把不屬於套卷的文件的評卷參考放在同一檔案；不會再預先剔選。 -->

- **Line spacing.** Document setup → Worksheet → Line spacing sets how far apart the lines of
  the questions, options, answers and marking points are: Single (as before), 1.15, 1.5 or Double,
  as in Word. The page, the printed PDF, the Word file and Copy for Word all follow it, and so does
  the Marking scheme (answer key): on screen, in print and in its Word file. Gaps between questions,
  tables (the MC answer grid and the EC table too), answer lines, the title and the cover keep their
  size. Existing papers stay on Single.
  <!-- zh: **行距。** 「頁面設定 → 工作紙 → 行距」可設定題目、選項、答案及評分要點每行之間的距離：單倍（與以往相同）、1.15、1.5 或雙倍，與 Word 相同。頁面、列印的 PDF、Word 檔案及「複製到 Word」都會跟從，評卷參考（畫面、列印及其 Word 檔案）亦然。題目之間的空位、表格（包括 MC 答案表及 EC 表）、答題線、標題及封面維持原有大小。現有試卷維持單倍。 -->

### Fixed
- **The format bar stays while you work in a text box.** Clicking a second time inside the box
  you are typing in, to put the cursor on a word, double-click a word, drag across some words or
  tap on an iPad, used to hide the bar at the top. Now it stays as long as the cursor or a
  selection is in the box, and goes only when you click outside the text, press Esc or click
  something that is not text.
  <!-- zh: **在文字方格內編輯時，格式工具列會一直顯示。** 以前在正在輸入的方格內再按一下，例如把游標移到某個字、按兩下選字、拖曳選取文字或在 iPad 上點按，頂部的工具列便會消失。現在只要游標或選取範圍仍在方格內，工具列就會保留，直至按方格以外的地方、按 Esc 或按非文字的項目才會隱藏。 -->
- **Enter in the side panel's marking-point box starts a new point, as on the page.** It used to
  put a line break inside the same point, which is how blank lines got into a scheme. Now Enter
  splits the point where the cursor is (the new point gets the same mark), Enter on an empty point
  removes it, and Shift+Enter still starts a new line. Confirming Chinese input with Enter never
  splits. The answer box keeps Enter as a new line, as on the page.
  <!-- zh: **側欄評分要點方格按 Enter 會開新要點，與頁面相同。** 以前按 Enter 會在同一要點內換行，評分方案因此出現空行。現在按 Enter 會在游標位置把要點一分為二（新要點分數相同），在空白要點按 Enter 會刪除該要點，按 Shift+Enter 仍然是換行。用 Enter 確認中文輸入時不會分拆要點。答案方格按 Enter 仍是換行，與頁面相同。 -->
- **Scanned answer keys and marking schemes read more of their answers.** A key's letters printed
  in a column, which the text reader joined into one ("A B D" read as "ABD"), are read one per
  row again; the first rows of a key are no longer taken for the paper's heading; a row whose
  letter could not be read no longer stops the rest of the key; and two lines of a marking scheme
  beside a "2@" in the marks column no longer run into each other.
  <!-- zh: **掃描的答案及評卷參考可讀出更多答案。** 答案欄中上下排列的字母（文字辨識把「A B D」讀成「ABD」）會重新逐行讀出；答案表的首幾行不再被當作試卷標題；有一行字母無法辨認時，不再令其餘答案無法讀出；評卷參考中分數欄有「2@」時，旁邊的兩行文字不再混在一起。 -->
- **Imported answers and mark points never end in a blank line.** A blank line at the start or end
  of an imported answer, mark point or comment is left out, so there is no empty line to delete.
  <!-- zh: **匯入的答案及評分要點不會在結尾多出空行。** 匯入的答案、評分要點或評論開首或結尾的空行會被略去，不會出現需要刪除的空行。 -->
- **The side panel answers the first click.** After clicking text on the page, the first click on
  a button in the side panel (Source ▾, Diagram ▾, Add text, the marking-scheme patterns…) often
  did nothing and only a second click worked, with a mouse or a finger. Now one click is enough.
  The "You are editing" line at the top of the panel no longer disappears and makes the panel jump.
  <!-- zh: **側欄第一下就有反應。** 之前在頁面上按文字後，第一下按側欄的按鈕（資料 ▾、圖表 ▾、加入文字、評分方案範本等）往往沒有反應，要按第二下才有效，滑鼠或手指都一樣。現在按一下就可以。側欄頂部的「正在編輯」一行亦不會再消失而令側欄跳動。 -->
- **Subscripts and superscripts in MC options, and from the keyboard.** Select the 1 of Q1 in an
  option and the format bar now offers X₂ and X² (and B, I, U), as it does in question text.
  Anywhere you type, Ctrl+= (⌘= on a Mac) makes a subscript and Ctrl+Shift+= (⌘⇧=) a superscript,
  as in Word; press it before typing to type straight into it.
  <!-- zh: **MC 選項可用下標及上標，亦可用鍵盤。** 在選項中選取 Q1 的 1，格式列現在會提供 X₂ 和 X²（以及 B、I、U），與題幹相同。任何輸入位置按 Ctrl+=（Mac 為 ⌘=）即變下標，Ctrl+Shift+=（⌘⇧=）即變上標，與 Word 相同；先按再輸入，就會直接打出下標或上標。 -->
- **Bold that came with a paste can be taken off.** Text pasted in bold from Word or a web page
  stayed bold: Ctrl+B (⌘B) and the B button did nothing to it. Both now unbold it, whether you
  select the words or, with B, just click into the text.
  <!-- zh: **貼上時帶來的粗體可以取消。** 從 Word 或網頁貼上的粗體文字之前無法取消：按 Ctrl+B（⌘B）或 B 按鈕都沒有作用。現在兩者都可取消粗體，無論是選取文字，或（用 B 按鈕時）只是在文字中按一下。 -->
- **A sub-part's empty marks box reads "shared" / 「共用」 in full** in the side panel, instead of
  being cut off.
  <!-- zh: **側欄中小分題的空白分數格會完整顯示「共用」**，不再被截斷。 -->
- **No more blank line you cannot delete in an answer or a marking point.** Pressing Enter twice
  and taking it back, or deleting the last word of a line and typing it again, no longer leaves an
  empty line under the answer. A blank line already there can now be clicked, and Backspace
  deletes it.
  <!-- zh: **答案及評分要點不會再出現刪不走的空行。** 按兩次 Enter 再刪回，或刪掉一行最後的字再重新輸入，答案下面不會再多出一行空白。已經出現的空行現在可以按一下，再按 Backspace 刪除。 -->
- **A new exam paper starts with the school you typed last time**, so Paper 2's cover no longer
  says SCHOOL NAME after Paper 1 said your school.
  <!-- zh: **新試卷會沿用上次輸入的學校名稱**，Paper 2 的封面不會在 Paper 1 已填好學校後仍顯示 SCHOOL NAME。 -->
- **A duplicated document is named "（副本）" in the 中文 interface**, not "(copy)".
  <!-- zh: **在中文介面建立的副本會以「（副本）」命名**，而不是「(copy)」。 -->
- **Long folder names show in full in the folder list**, on two lines if needed, instead of
  being cut off (for example "中六 Mock 202…").
  <!-- zh: **資料夾清單會完整顯示較長的資料夾名稱**，需要時分兩行，不再被截斷（例如「中六 Mock 202…」）。 -->

### Changed
- **Papers with a data chart or a stakeholder diagram need this version.** Econ Studio 0.9.1 and
  older open them read-only, with a note to update. If you share papers with colleagues or work on
  more than one computer, update Econ Studio on each one. Other papers still open as before.
  <!-- zh: **含數據圖表或持份者圖示的試卷需要這個版本。** Econ Studio 0.9.1 或更舊版本只能以唯讀方式開啟，並提示更新。如與同事共用試卷，或在多於一部電腦上工作，請在每部電腦更新 Econ Studio。其他試卷照常開啟。 -->
- **The side panel tells the parts of a question apart by colour**, in every theme: the question
  text grey; each source green, labelled "Source A", "Source B"… with what it holds; each part blue,
  with its sub-parts lighter blue and nested inside it; the answer and marking amber, labelled
  Teacher only. Source cards fold to one line and open when you click that source on the page. A
  line at the top of the panel says where you are (for example "Question text › Source B" or
  "(c) › (ii)"). Each card is lightly tinted in its colour, with a border to match, and the part
  you are working in stands out with a stronger border and a ring in its colour. The field you
  are editing inside a card (a table, a text box, a picture…) is tinted and outlined all round,
  with no short bar down its left edge.
  <!-- zh: **側欄以顏色區分題目各部分：** 題幹為灰色；每份資料為綠色，標示「資料 A」、「資料 B」…及其內容；分題為藍色，小分題為淺藍色並縮排於分題內；答案及評分為琥珀色，標示「教師專用」。各主題均適用。資料卡可摺疊成一行，在頁面上點選該資料時會自動打開。側欄頂部會顯示正在編輯的位置（例如「題幹 › 資料 B」或「(c) › (ii)」）。每張卡片都以淺色填上其顏色，並配以同色邊框；你正在編輯的部分會以較深的邊框及同色外框突出顯示。卡片內正在編輯的欄位（表格、文字、圖片等）會以淺色填上並加上四邊外框，左邊不再有短直線。 -->
- **Marking schemes in Chinese use HKEAA's wording.** "Mark the first point only" now prints
  ［只批閱首項。］ (and ［只批閱首兩項。］…), and a group's maximum prints 最高：4, as the HKEAA
  Chinese marking schemes print them.
  <!-- zh: **中文評分方案改用考評局字眼。** 「只評閱第一點」改印［只批閱首項。］（及［只批閱首兩項。］等），組別最高分改印「最高：4」，與考評局中文評卷參考一致。 -->
- **Chinese wording follows the Education Bureau's 2025 supplement.** The inflationary and deflationary gap templates now say 差距 (通脹差距, 通縮差距), the labour curves say 勞力需求 and 勞力供應, the topic "Market intervention" is 政府干預, and the externality template says 界外效應. Nothing in your saved worksheets changes.
  <!-- zh: **中文用詞對齊教育局 2025 年補充文件。** 通脹和通縮缺口範本改稱「差距」（通脹差距、通縮差距），勞動市場曲線改稱「勞力需求」和「勞力供應」，課題「市場干預」改為「政府干預」，外部效應範本改稱「界外效應」。已儲存的工作紙不受影響。 -->
- **Translation and term checks accept 價格水平.** Check terms and the translator no longer
  mark 價格水平 as wrong: both 價格水平 and 物價水平 pass for "price level" (the Education Bureau
  writes both), and you can pick one as your wording in Settings. The translator now writes 甚麼
  and 著 (not 什麼 and 着), and 界外效益 passes for "external benefit" beside 界外利益.
  <!-- zh: **翻譯和用詞檢查接受「價格水平」。** 「檢查用詞」和翻譯不再把「價格水平」標為錯誤：「price level」寫成「價格水平」或「物價水平」都可以（教育局兩者都有用），你亦可在設定中選定其中一個。翻譯現在會寫「甚麼」和「著」（不再是「什麼」和「着」），「external benefit」除了「界外利益」，寫成「界外效益」亦可。 -->
- **Elasticity wording follows the EDB glossary.** The translator writes 彈性需求, 高彈性需求 and
  低彈性需求 (彈性供應, 低彈性供應), never 富彈性 or 缺乏彈性; the sample question in a new paper and
  the import-quota template's hint say the same. Text you quote from past papers is never
  changed, and saved worksheets stay as they are.
  <!-- zh: **彈性用詞跟從教育局詞彙表。** 翻譯會寫「彈性需求」、「高彈性需求」和「低彈性需求」（「彈性供應」、「低彈性供應」），不再寫「富彈性」或「缺乏彈性」；新試卷的範例題目和進口配額範本的提示亦一樣。你引用的歷屆試題文字不會被更改，已儲存的工作紙亦不受影響。 -->

## 0.9.1 — 2026-11-19

### Added
- **Past paper bank: keep each question's source on your worksheet.** When you add questions from the
  Past paper bank, tick **Show source (year + question no.)** and each one prints where it came from
  (its exam, year and question number in brackets, such as “(HKDSE 2019 Paper 1 Q12)”) at the right
  of its first line: on screen, in print, the PDF and Word, in English and 中文 papers. Off by default
  and remembered on this computer. Change it for a paper any time in Setup → Page (Show each
  question's source), or with the box above Past papers in the editor's 題庫 tab. Numbering, answer
  keys and your saved papers are unchanged.
  <!-- zh: **歷屆試題庫：在工作紙保留每題出處。** 從歷屆試題庫加入題目時，剔選「顯示出處（年份及題號）」，每題首行右方便會以括號印出其出處（考試、年份及題號，例如「(HKDSE 2019 Paper 1 Q12)」，中文試卷印作「（香港中學文憑考試 2019 卷一 第 12 題）」）：畫面、列印、PDF 及 Word 皆同，英文及中文試卷皆適用。預設關閉，並會在此電腦上記住你的選擇。之後可隨時在「頁面設定 → 頁面」（顯示每題出處）或編輯器「題庫」分頁的歷屆試題上方為個別試卷更改。題號、答案及你已儲存的試卷均不受影響。 -->
- **Past paper bank: a short source for students to look up.** Beside Show source, choose how the
  source prints: Full “(HKDSE 2019 Paper 1 Q12)”, as before, or Short “(DSE2019/P1/Q12)”, or Short
  with the paper in Roman numerals “(DSE2019/I/Q12)”. The short forms are the same on English, 中文
  and bilingual papers: CE for HKCEE, AL for HKALE and DSE for HKDSE; the sample and practice papers
  read DSESP and DSEPP. Your choice is remembered on this computer, and each paper keeps its own:
  change it in Setup → Page under Show each question's source, or in the editor's 題庫 tab. A source
  you wrote yourself that is not in the exam-year-question form stays in full.
  <!-- zh: **歷屆試題庫：方便學生查閱的簡寫出處。** 在「顯示出處」旁邊可選出處的格式：完整「(HKDSE 2019 Paper 1 Q12)」（與以往相同）、簡寫「(DSE2019/P1/Q12)」，或以羅馬數字表示試卷的簡寫「(DSE2019/I/Q12)」。簡寫在英文、中文及雙語試卷上都一樣：HKCEE 寫作 CE、HKALE 寫作 AL、HKDSE 寫作 DSE；樣本試卷及練習卷寫作 DSESP 及 DSEPP。你的選擇會在此電腦上記住，而每份試卷各自保留其格式：可在「頁面設定 → 頁面」的「顯示每題出處」下，或在編輯器的「題庫」分頁更改。你自己寫的出處如不是「考試、年份、題號」的格式，會照樣完整印出。 -->
- **A long source gets its own line, the same everywhere.** When a question's source does not fit
  at the end of its first line (often in Chinese, always on bilingual papers), it moves whole to a
  line of its own, at the right, in the editor, the PDF, Word and LibreOffice alike, instead of Word
  splitting it across two lines.
  <!-- zh: **較長的出處自成一行，各處一致。** 如題目出處無法放在首行末端（中文試卷較常見，雙語試卷一律如此），出處會整個移到下一行並靠右，編輯器、PDF、Word 及 LibreOffice 皆同，不會再被 Word 分拆成兩行。 -->

## 0.9.0 — 2026-11-17

### Added
- **Past paper bank 歷屆試題庫.** A second, separate question bank on the start screen, beside
  your own Question bank: HKCEE, HKALE and HKDSE multiple-choice questions with their official
  answers, by topic, in English and 中文. Browse a topic, search by words or a source ("DSE2016"),
  filter by exam and years, tick questions, then add them to a new worksheet, a new Paper 1, one of
  your papers, or copy them into your own Question bank. In the editor, the 題庫 tab has a switch at
  its top: My bank or Past papers, with Insert on each question. A shared passage goes in with its
  questions and is renumbered by your paper. It is read-only and downloaded only when you open it
  (kept on this computer, never counted as your documents); Settings → Past paper bank turns it off.
  <!-- zh: **歷屆試題庫。** 開始畫面新增一個獨立題庫，與你自己的題庫分開：HKCEE、HKALE 及 HKDSE 的 MC 題目連官方答案，按課題排列，中英對照。可瀏覽課題、按字詞或出處（例如「DSE2016」）搜尋、按考試及年份篩選，剔選題目後加到新工作紙、新 Paper 1、你的試卷，或複製到你自己的題庫。在編輯器中，「題庫」分頁頂部可切換「我的題庫」或「歷屆試題」，每題都有「插入」。共用資料會與其題目一併加入，並按你的試卷重新編號。此題庫為唯讀，只在你開啟時下載（保存在此電腦上，不計作你的文件）；可在「設定 → 歷屆試題庫」關閉。 -->
- **Past paper bank: search every topic, pick one paper, and diagram options two by two.** Search
  “Every topic” now answers at once without downloading the bank: each question's topic downloads
  only when you scroll to it. The new Paper filter shows one past paper (“HKDSE 2016 Paper 1”) from
  every topic, in question order. Questions whose four options are diagrams print as on the paper,
  A and B side by side, then C and D, each letter right above its diagram, the whole question on one
  page, in the editor, the PDF and Word, with the Chinese diagrams in 中文. Copy to my question bank
  now keeps a shared passage with its questions, and inserting such a question from your 題庫 brings
  its passage along. A table can now have no lines at all (No lines), to set out four numbered
  diagrams two by two.
  <!-- zh: **歷屆試題庫：搜尋所有課題、選取單一試卷，以及兩行兩列的圖表選項。** 「所有課題」搜尋現在即時顯示結果，不必下載整個題庫：捲動到某題時才下載它所屬的課題。新的「試卷」篩選可顯示單一份試卷（例如「HKDSE 2016 Paper 1」）在所有課題中的題目，按題號排列。四個選項都是圖表的題目會照原卷排列：A 與 B 並排，C 與 D 在下，每個字母都在其圖表正上方，整題保持在同一頁，編輯器、PDF 及 Word 皆然，中文版用中文圖表。「複製到我的題庫」現在會連同共用資料一併複製，從你的題庫插入這類題目時，資料亦會一同加入。表格現在可設為「無框線」，用來兩行兩列排列四幅編號圖表。 -->
- **Past paper bank: names follow the question language.** Topic names, paper names and question
  sources in the Past paper bank now follow the EN / 中文 switch for the questions, not the app's
  language, as topic names do everywhere else: with the app in 中文 and English questions, the
  topics read “Scarcity” and the sources “HKDSE 2016 Paper 1 Q34”, while the buttons stay in 中文.
  In the editor's 題庫 tab they follow your paper's language.
  <!-- zh: **歷屆試題庫：名稱跟隨題目語言。** 歷屆試題庫中的課題名稱、試卷名稱及題目出處，現在跟隨題目的 EN／中文 切換，而不是介面語言，與編輯器其他地方的課題名稱一致：介面用中文而題目用英文時，課題顯示為「Scarcity」，出處為「HKDSE 2016 Paper 1 Q34」，按鈕則仍是中文。在編輯器的「題庫」分頁中，名稱跟隨你試卷的語言。 -->
- **Past paper bank: topics grouped by syllabus part.** The topics are no longer one long list:
  they sit under the syllabus parts A to J (“C · Market and Price”), each part folding open or
  closed, with how many questions each part and each topic holds. The part of the topic you are
  in opens by itself, “Find a topic” searches every part at once (Enter opens the first match),
  and part names follow the EN / 中文 switch for the questions. On a phone the topics fold into
  one bar above the questions; tap it to choose another topic. In the editor's 題庫 tab the topic
  menu is grouped the same way.
  <!-- zh: **歷屆試題庫：課題按課程部分分組。** 課題不再是一長串清單，而是按課程的 A 至 J 部分排列（例如「C · 市場與價格」），每部分可展開或收起，並顯示每部分及每個課題的題目數量。你所在課題的部分會自動展開；「搜尋課題」會同時搜尋所有部分（按 Enter 開啟第一個結果）；部分名稱跟隨題目的 EN／中文 切換。在手機上，課題會收合成題目上方的一列，輕按即可選擇其他課題。編輯器「題庫」分頁的課題選單亦以同樣方式分組。 -->
- **A warning before the browser's storage fills up.** In the web version, all your documents share
  about 5 MB of the browser's storage, and pictures take the most room. The toolbar now says “Storage
  nearly full” once it is 80% used, and the Past paper bank tells you how full your picks would make
  it, refusing ones that would not fit. The desktop app has no such limit.
  <!-- zh: **瀏覽器儲存空間將滿前會提示。** 網頁版中，你所有文件共用瀏覽器約 5 MB 的儲存空間，圖片最佔空間。用量達 80% 時，工具列會顯示「儲存空間將滿」；歷屆試題庫亦會告訴你所選題目會令空間用到多少，放不下時不會加入。桌面版沒有此限制。 -->
- **A Chinese version of a picture.** Select a picture and use + Chinese picture to give it a
  second image (the same diagram with Chinese labels). Chinese output (preview, Word, copy)
  prints that one; English and bilingual output keep the original. Replace or remove it any time.
  <!-- zh: **圖片可另加中文版。** 圖片可另加「中文圖片」（同一幅圖、標籤改用中文）。選取圖片後按「+ 中文圖片」即可；輸出中文版（預覽、Word、複製）時會使用這張，英文及雙語版則維持原圖。可隨時更換或移除。 -->

### Changed
- **Past paper bank: fewer downloads, from a public mirror.** Topics now come from jsDelivr, a
  free public service that mirrors the bank on GitHub (GitHub itself is the backup), so a school
  where many teachers share one connection is not slowed or refused. Opening the bank again checks
  one tiny file; after the bank is updated, only the topics that changed download again, and every
  topic you opened before still works without a connection. Settings → Past paper bank says where
  the files come from.
  <!-- zh: **歷屆試題庫：下載更少，並經公共鏡像下載。** 課題現經 jsDelivr 下載（一個轉載 GitHub 上題庫的免費公共服務，GitHub 本身作後備），即使學校多位老師共用同一網絡，也不會被拖慢或拒絕。再次開啟題庫時只會檢查一個極小的檔案；題庫更新後，只會重新下載有改動的課題，而你以前開過的課題在沒有網絡時仍可使用。「設定 → 歷屆試題庫」會說明檔案從何處下載。 -->

### Fixed
- **Past paper tables sized to their words.** A table from the Past paper bank no longer spans the
  whole page: each column is as wide as its words, the table only as wide as its columns and
  centred under the question, with figures and short headings centred, as on the exam paper. A
  wide table still uses the full width. It carries over into your paper, your Question bank and
  Word, and a table you resize keeps your width. A table you already have can do the same with the
  table bar's new **Fit to content**; **Full width** stretches it back. The Past paper bank also
  fits a phone-width window now.
  <!-- zh: **歷屆試題的表格按內容調整闊度。** 歷屆試題庫的表格不再橫跨整頁：每欄按文字調整闊度，表格只用所需闊度並置於題目下方中間，數字及簡短標題置中，與試卷一樣；較闊的表格仍可用全寬。加入你的試卷、題庫及 Word 後亦保持一樣；你自行調整過的闊度會保留。已有的表格可用表格工具列新增的「配合內容」得到同樣效果，「全寬」則可還原。歷屆試題庫在手機闊度的視窗亦可正常使用。 -->
- **Question previews line up as on the paper.** In the Past paper bank, your Question bank's
  preview and Copy for Word, a long question's wrapped lines now start under its first word, not
  under its number, as in the editor and in Word; (1) (2) (3) statements and the A–D options hang
  the same way, and the line after a table is no longer pressed against it.
  <!-- zh: **題目預覽的排版與試卷一致。** 在歷屆試題庫、你的題庫預覽及「複製到 Word」中，較長題目換行後的文字現在會對齊第一個字，而不是退回到題號下方，與編輯器及 Word 一致；(1) (2) (3) 敘述及 A 至 D 選項亦同樣對齊，表格後的一行亦不再緊貼表格。 -->

## 0.8.7 — 2026-11-01

### Added
- **Put your school's watermark behind a paper with one click.** Save a school logo (PNG, JPG or
  SVG) or a line of text such as SAMPLE once, in Settings → Watermarks; save several and name
  each, for example one per school you teach at. On any paper, the Watermark button in the top
  bar puts the one you used last faintly behind every page, and the arrow beside it picks
  another. Each page has a small switch above its corner to leave the watermark off that page
  (or put it on just that one), and the cover has its own. Move or resize, above a page, lets you
  drag the watermark anywhere on the page and drag a corner to make it bigger or smaller (with a
  mouse, a trackpad or a finger); every page follows. Center, beside Done above the page and in
  Document setup on the Page tab, puts it exactly in the middle of the page and keeps the size you
  set; Reset to default there also brings back the default size. Strength and size are there too. The marking scheme
  carries the same watermark, in the same place, on the pages whose questions have it on the
  paper. The watermark shows on screen, in print and PDF, and in the Word file.
  A paper keeps its own copy, so it prints the same on another computer, and changing your saved
  list never changes a paper you have made.
  <!-- zh: **一按即可在試卷背後加上學校浮水印。** 在「設定 → 浮水印」儲存一次學校標誌（PNG、JPG 或 SVG）或一行文字（例如「樣本」）；可儲存多個並分別命名，例如你任教的每間學校各一個。在任何試卷上，按頂部工具列的「浮水印」按鈕，便會把你上次使用的浮水印以淡色放在每頁背後；旁邊的箭咀可選擇另一個。每頁角落上方有一個小開關，可在該頁關閉浮水印（或只在該頁開啟），封面亦有自己的開關。按頁面上方的「移動或調整大小」，即可把浮水印拖到頁面任何位置，或拖曳角落放大縮小（滑鼠、觸控板或手指皆可）；所有頁面都會跟隨，「置中」（在頁面上方「完成」旁，及「頁面設定」的「頁面」中）可把它放到頁面正中央並保持你設定的大小；「重設為預設」則同時回復預設大小。深淺及大小亦在該處設定。評卷參考亦會在相同位置顯示同一浮水印，凡其題目在試卷上有浮水印的頁面都會顯示。浮水印會在屏幕、列印、PDF 及 Word 檔中顯示。每份試卷保留自己的副本，所以在另一部電腦上列印效果相同，而更改已儲存的清單亦不會改變你已完成的試卷。 -->

- **Press Enter on the last option to add another, as in Word.** Typing in option D and pressing
  Enter now starts option E (then F), ready to type; pressing Enter on the new empty option takes
  it away again and finishes. One Undo takes either back. The answer you ticked stays where it
  is. On a Paper 1 the options stay A to D, as in the DSE, so Enter on D still finishes there.
  <!-- zh: **在最後一個選項按 Enter 即可再加一個選項，與 Word 相同。** 在選項 D 輸入後按 Enter，現在會開始選項 E（之後是 F），可直接輸入；在新增的空白選項上再按 Enter，便會把它移除並完成輸入。按一次「復原」即可取消任何一項。已選的答案保持不變。在 Paper 1 中，選項維持 A 至 D，與 DSE 相同，所以在 D 按 Enter 仍然是完成輸入。 -->

- **Choose how the editor looks: seven themes.** Settings → Appearance now offers Classic (the
  look you know), Dark, Midnight, High contrast, Sepia, Bright and Poster, each with a small
  preview. A theme changes the colours, corners and shadows of the toolbars, panels, dialogs and
  the desk around the page. Your worksheets never change: the page, print, PDF and Word file look
  exactly the same in every theme. System (the default) still follows your computer between
  Classic and Dark. High contrast is made for bright classrooms, projectors and low vision.
  <!-- zh: **自選編輯器外觀：七款主題。** 「設定 → 外觀」現提供經典（你熟悉的外觀）、深色、午夜、高對比、書卷、明亮及海報，每款都有小預覽。主題會改變工具列、面板、對話框及頁面周圍桌面的顏色、圓角和陰影。你的工作紙永不改變：頁面、列印、PDF 及 Word 檔在每款主題下都完全相同。「跟隨系統」（預設）仍會按電腦設定在經典與深色之間切換。高對比適合光線充足的課室、投影機及視力較弱的用家。 -->

### Fixed
- **Typing Chinese with an input method no longer jumps to the next field.** With Pinyin, Cangjie
  or Zhuyin, the Enter that confirms the characters you picked now only confirms them: it no
  longer starts a new paragraph, moves to the next option, starts a new mark point or closes the
  box, in the browser and in the desktop app on a Mac. Escape that closes the candidate list no
  longer closes the box (or a dialog), and characters typed straight after Enter are no longer
  lost or turned into Latin letters.
  <!-- zh: **用輸入法輸入中文時，不會再跳到下一欄。** 使用拼音、倉頡或注音時，按 Enter 確認所選的字，現在只會確認該字：不會再開新段落、跳到下一個選項、開新的評分要點或關閉輸入框；在瀏覽器及 Mac 桌面版都是如此。按 Esc 關閉候選字列表時，不會再關閉輸入框（或對話框）；按 Enter 後立即輸入的字，亦不會再遺失或變成英文字母。 -->

- **The Word file breaks its pages where the editor does, even with text missing in one
  language.** In an English copy of a paper where a question or option has only 中文 (or the
  other way round), Word still prints its number or letter on a line of its own, as the editor
  shows it; the page breaks in the Word file, and in the anonymised copy you attach to feedback,
  now count that line too, so a question no longer lands on a different page in Word.
  <!-- zh: **即使某題只有一種語言，Word 檔的分頁亦與編輯器一致。** 在英文版試卷中，如果某題或某選項只有中文（或相反），Word 仍會為其題號或字母印出一行，與編輯器所顯示的相同；Word 檔以及附在意見回饋中的匿名副本，現在分頁時亦計算這一行，題目在 Word 中不會再落在另一頁。 -->

## 0.8.6 — 2026-10-26

### Added
- **Choose the space between questions on any worksheet.** In Document setup, on the Page tab,
  Between questions now works on every kind of paper, not only a Paper 1 mock: pick 1 to 6 blank
  lines and the gap changes wherever a question stands straight under another of the same kind
  (two MC questions, or two structured questions). One question can have its own gap: Space above
  in its panel (structured questions have it now too), or drag the small handle beside it on the
  page; the panel says why when a number cannot be used, for example under a heading. A worksheet
  or booklet you already have prints exactly as before until you choose a number. The page, the
  thumbnails, the Word file and a copied question all follow, and a gap is never left at the top
  of a page.
  <!-- zh: **在任何工作紙上選擇題目之間的空位。** 在「頁面設定」的「頁面」，「題目之間」現在適用於所有類型的試卷，不再只限 Paper 1 Mock：可選 1 至 6 行空白，凡是緊接在同類型題目（兩條 MC 題，或兩條結構題）下方的題目，空位便會改變。個別題目可以有自己的空位：在其面板的「上方空位」設定（結構題現在也有），或在頁面上拖曳旁邊的小把手；如果數字無法生效（例如在標題下方），面板會說明原因。你現有的工作紙或試題簿，在你選擇數字之前，列印效果與以往完全相同。頁面、縮圖、Word 檔及複製出來的題目都一致，而空位不會出現在頁面頂部。 -->
- **Keep a question on one page, or start it on a new page.** Click a question and, in its panel,
  tick Start on a new page to begin it at the top of a page: the heading right above it, and any
  note under that heading, go with it, so a page never begins under a stranded heading. On a
  structured question you can also tick Keep this question on one page: if it does not fit what is
  left of a page, the whole question moves to the next page instead of running over (one taller
  than a page is still split). MC questions are always kept on one page, and so is every question
  of a Paper 1. Nothing changes in a worksheet until you tick one. The page, the thumbnails, the
  page list and the Word file all break where the editor does, and the start screen's card ends
  its first page there. A question copied into another worksheet leaves its Start on a new page
  behind.
  <!-- zh: **讓題目保持在同一頁，或由新頁開始。** 按一下題目，在其面板剔選「此題由新頁開始」，該題便會從頁面頂部開始：緊接其上的標題，以及標題下的說明，會一併移到新頁，頁面不會以孤立的標題開首。結構題還可以剔選「此題保持在同一頁」：如果頁面餘下的空位不夠，整題會移到下一頁，而不是跨頁分開（高於一頁的題目仍會分頁）。MC 題一向保持在同一頁，Paper 1 的每一題亦然。在你剔選之前，工作紙完全不變。頁面、縮圖、頁面列表及 Word 檔都在同一位置分頁，開始畫面的卡片亦會在該處結束第一頁。複製到另一份工作紙的題目，不會帶走「由新頁開始」。 -->
- **Start every question on a new page.** In Document setup, on the Page tab, tick Start every
  question on a new page for a long-question paper whose questions each want a page of their own.
  Every question after the first then begins a page, and the heading, lead-in or source right above
  it goes with it, as with a question's own Start on a new page; the first question, and one right
  under a New page, stay where they are. A question's own boxes (Keep this question on one page,
  Start on a new page, Space above) still work beside it. It is off in every paper you already
  have, so none of them moves, and it is not offered on a Paper 1. The page, the thumbnails, the
  Word file and a copied question all follow, and the start screen's card ends its first page there.
  While it is ticked, each question's panel says it already starts a page, and Between questions
  says it has nothing to space.
  <!-- zh: **每題由新頁開始。** 在「頁面設定」的「頁面」剔選「每題由新頁開始」，適合每題都想佔一頁的長題目試卷。第一題之後的每一題都會由新頁開始，緊接其上的標題、引言或資料會一併移到新頁（與個別題目的「此題由新頁開始」相同）；第一題，以及緊接「新頁面」的題目維持原位。題目自己的選項（「此題保持在同一頁」、「此題由新頁開始」、「上方空位」）仍然有效。你現有的試卷一律關閉，所以不會有任何移動；Paper 1 不提供此選項。頁面、縮圖、Word 檔及複製出來的題目都一致，開始畫面的卡片亦會在該處結束第一頁。剔選後，每題的面板會說明該題已由新頁開始，「題目之間」亦會說明暫時不起作用。 -->
- **Justify the text in a table cell.** Click a cell, or drag across several, and in the Table
  tools bar above the page press T≡ (Justify cell text), beside T⇤ T↔ T⇥. A sentence that wraps
  inside the cell then lines up with both of its edges, so a column of explanations can be
  justified in one click; a cell with one short line looks as it did. The page, the thumbnails,
  the Word file and a copied table all follow. Nothing changes in a worksheet until you press it,
  and Justify text in Document setup still leaves tables as they are. An older version of the app
  shows such a cell flush left, and its Word file still opens.
  <!-- zh: **表格儲存格內的文字可左右對齊。** 按一下儲存格（或拖曳選取多格），在頁面上方「表格工具」列按「T≡」（儲存格文字左右對齊），位於 T⇤ T↔ T⇥ 旁。在儲存格內換行的句子，各行會貼齊儲存格的左右兩邊，一欄解釋文字一按即可左右對齊；只有一短行的儲存格看來與以往相同。頁面、縮圖、Word 檔及複製出來的表格都一致。在你按下之前，工作紙完全不變；「頁面設定」的「文字左右對齊」仍不會改動表格。舊版程式會把這類儲存格顯示為靠左，其 Word 檔仍可正常開啟。 -->
- **A quiet “Buy me a coffee” link on the start screen.** If Econ Studio saves you time, the links
  at the bottom of the start screen now include a way to say thanks. It is a plain link that opens in
  your browser only when you click it; nothing is loaded or tracked, and it never appears while you
  edit.
  <!-- zh: **開始畫面多了一個低調的「支持 Econ Studio」連結。** 如果 Econ Studio 幫你省下時間，可以透過開始畫面底部的連結表達謝意。它只是一個普通連結，點擊後才會在瀏覽器開啟，不會載入或追蹤任何東西，編輯時也不會出現。 -->
- **Paste questions from Word and make them into questions.** Copy questions from a Word file
  or a web page and paste them into a question's text: when they look like questions (numbered,
  with options A–D or parts (a), (b)), a bar at the foot of the page says how many and offers Make
  these into questions. Click it and the pasted text becomes real questions after the one you
  pasted into, with their options, parts and marks, using the same reading as Import from Word; one
  ⌘Z (Ctrl+Z) turns them back into the pasted text. Click ✕, or keep typing, to keep it as text.
  <!-- zh: **從 Word 貼上題目，並轉為真正的題目。** 從 Word 檔或網頁複製題目，貼到題目文字中：如果內容看來是題目（有編號、有選項 A–D 或分題 (a)、(b)），頁面底部會顯示有多少條題目，並提供「轉為題目」。按下後，貼上的文字會變成真正的題目，放在你貼上的那題之後，連同選項、分題和分數，讀法與「從 Word 匯入」相同；按一次 ⌘Z（Ctrl+Z）即可變回貼上的文字。按 ✕ 或繼續輸入，則保留為文字。 -->
- **Paste a picture onto the page.** Copy a picture or take a screenshot, then press ⌘V (Ctrl+V):
  it goes into the question you have selected, or under the text you are typing in.
  <!-- zh: **把圖片貼到頁面上。** 複製圖片或截取屏幕畫面後按 ⌘V（Ctrl+V）：圖片會加到你所選的題目，或你正在輸入的文字下方。 -->
- **Find any command with ⌘K.** Press ⌘K (Ctrl+K on Windows), or tap the magnifier in the top bar
  on an iPad, and type what you want in English or 中文: "table", "fonts", "page break", "print",
  "字型", "分頁". Every insert, every Setup setting, every export and the views are listed, and
  Enter does it: "fonts" opens Setup with Fonts outlined, "page break" adds a new page, "print"
  opens Export on PDF. The toolbar stays as it is.
  <!-- zh: **用 ⌘K 搜尋任何指令。** 按 ⌘K（Windows 為 Ctrl+K），或在 iPad 上按頂列的放大鏡，然後以英文或中文輸入你想做的事，例如「table」、「fonts」、「page break」、「print」、「字型」、「分頁」。所有插入項目、頁面設定、匯出方式及檢視都會列出，按 Enter 即可執行：「字型」會開啟頁面設定並標示字型，「分頁」會加入新頁面，「列印」會開啟匯出並選取 PDF。工具列維持不變。 -->
- **Open a sample paper.** New to Econ Studio? On the start screen, or on an empty worksheet,
  choose Open a sample paper: a short, finished Classroom worksheet on demand and supply opens,
  in English and 中文, with three MC questions, a structured question with a table and a diagram,
  marks, and the MC answers and the mark points in the Marking scheme view. It is yours to change,
  print or delete, and its questions stay out of your 題庫.
  <!-- zh: **開啟示例試卷。** 初次使用 Econ Studio？在開始畫面或空白工作紙上選擇「開啟示例試卷」，便會開啟一份已完成的「需求與供應」課堂工作紙，中英對照，包括三條 MC 題、一條附有表格和圖表的結構題、分數，以及在「評卷參考」中的 MC 答案和評分要點。你可以隨意修改、列印或刪除，其題目不會加入你的題庫。 -->

### Changed
- **Typing works as in Word: one click, and Enter starts a new paragraph.** Click anywhere in a
  question's text, a part or an option and type: the cursor goes where you clicked, with no second
  click, and drag across words to select them. Letters you type straight away are never lost. In a
  question's text, Enter starts a new paragraph where the cursor is, and Backspace at the start of a
  paragraph joins it to the one before. In an MC question, Enter moves to the next option, and in the
  last option it finishes. Shift+Enter still starts a new line in the same paragraph, Esc or a click
  elsewhere finishes, and ⌘Z (Ctrl+Z on Windows) takes a new paragraph back in one step. To select a
  whole question, click its number or the space beside it. The header and footer still open with a
  double-click.
  <!-- zh: **輸入方式與 Word 一樣：按一下即可輸入，Enter 會開始新段落。** 在題目文字、分題或選項的任何位置按一下即可輸入：游標會出現在你按下的位置，毋須再按第二下；拖曳經過文字即可選取。即使你立即開始輸入，也不會漏掉任何字。在題目文字中按 Enter，會在游標位置開始新段落；在段落開頭按 Backspace，則會把它併回上一段。在 MC 題中按 Enter 會移到下一個選項，在最後一個選項按 Enter 則完成輸入。Shift+Enter 仍會在同一段落內換行；按 Esc 或按其他地方即完成輸入；⌘Z（Windows 為 Ctrl+Z）一步即可取消新段落。要選取整條題目，請按題號或旁邊的空位。頁首及頁尾仍需按兩下才可編輯。 -->
- **The Marking scheme types the same way.** In the Marking scheme view (and in the Teacher
  version), Enter in a marking point starts a new point after it with the same mark, so you can
  type a scheme line by line, each with its own (1); Enter on an empty point ends the list.
  Backspace at the start of a point joins it to the one before. Enter in an answer, a level or an
  explanation starts a new line in it. Shift+Enter is a new line, Esc finishes, and ⌘Z takes a new
  point back in one step. In the Suggested answers and Detailed table styles, Enter in a point starts
  a new line in it.
  <!-- zh: **評卷參考的輸入方式也一樣。** 在「評卷參考」檢視（及教師版）中，在評分要點按 Enter 會在其後開始新要點，分數相同，讓你逐行輸入評分參考，每點各有 (1)；在空白要點按 Enter 即結束列表。在要點開頭按 Backspace 會把它併回上一點。在答案、等級描述或解釋中按 Enter，會在其中換行。Shift+Enter 換行，按 Esc 完成輸入，⌘Z 一步即可取消新要點。在「參考答案」及「詳細表格」樣式中，在要點按 Enter 會在要點內換行。 -->
- **⌘S saves, as in Word.** Your work still saves by itself, but ⌘S (Ctrl+S on Windows) now saves
  at once, even while you are typing, and the top bar says Saved for a moment. It no longer opens
  the browser's "Save page as…" box, which saved the app's web page rather than your worksheet.
  Save now in the ⋯ menu shows the key.
  <!-- zh: **⌘S 即可儲存，與 Word 一樣。** 你的工作仍會自動儲存，但現在按 ⌘S（Windows 為 Ctrl+S）會立即儲存，即使正在輸入亦可，頂列會短暫顯示「已儲存」。它不再開啟瀏覽器的「另存網頁」視窗（那只會儲存程式的網頁，而不是你的工作紙）。⋯ 選單中的「立即儲存」亦會顯示這個快捷鍵。 -->
- **Pasted text keeps its bold, italic and underline.** Text pasted from Word or a web page now
  keeps bold, italic, underline, subscript, superscript and tabs, as Word does. Its font, size and
  colour are left behind, so it matches the text around it.
  <!-- zh: **貼上的文字會保留粗體、斜體和底線。** 從 Word 或網頁貼上的文字，現在會保留粗體、斜體、底線、下標、上標及 Tab，與 Word 相同；字型、字號和顏色則不會帶過來，所以與周圍的文字一致。 -->
- **The Element menu is now called Insert, and Table and Picture are at its top.** In the left
  strip, Element is now Insert, as in Word. Its first two entries are Table… (pick the size on the
  grid) and Picture… (choose a file): each goes at the end of the question you have selected, and
  the menu says which ("into Q3"); with no question selected, it starts a new question holding it.
  <!-- zh: **「版面」選單改名為「插入」，表格和圖片排在最前。** 左側工具列的「版面」現在叫「插入」，與 Word 相同。首兩項是「表格…」（在方格上選擇大小）和「圖片…」（選擇檔案）：兩者都會加到你所選題目的最後，選單會註明位置（例如「加入 Q3」）；沒有選取題目時，會開一條新題目放置它。 -->
- **"Stem" is now "Question text".** A question's panel, the Marking scheme layout and the import
  notes call a question's own wording its question text. In 中文 it is still 題幹.
  <!-- zh: **英文介面的「Stem」改稱「Question text」。** 題目面板、評卷參考的版面設定及匯入提示，都改用這個說法。中文介面仍稱「題幹」。 -->
- **One "Answer lines…" entry in the Insert menu.** Answer lines, Answer space and Answer space ·
  fill are now one entry: click it and choose Ruled lines, Dotted lines (as in a Question-Answer
  Book) or Dotted to page end. The lines themselves are unchanged.
  <!-- zh: **「插入」選單只有一項「答題線…」。** 「答題線」、「答題空間」及「答題空間・填滿」合併為一項：按下後選擇「橫線」、「點線」（試題答題簿的點線）或「點線至頁尾」。答題線本身沒有改變。 -->
- **A bilingual paper shows each part's marks once.** A part worth 2 marks now reads "(2 marks)"
  instead of "(2 marks) （2分）", on the paper, in its answer key, in the editor and when you copy
  it into Word. English and 中文 papers are unchanged.
  <!-- zh: **中英對照試卷的每部分只顯示一次分數。** 值 2 分的部分現在只顯示「(2 marks)」，不再顯示「(2 marks) （2分）」，試卷、答案、編輯器及複製到 Word 時都一樣。英文和中文試卷不變。 -->

### Fixed
- **A new line typed at the end of a table cell or an answer no longer adds a blank line.** When
  you pressed Enter (or Shift+Enter) at the very end of the text and kept typing, an empty line was
  saved after your words and printed in Word. It is gone once you finish typing.
  <!-- zh: **在表格儲存格或答案末尾換行，不再多出空行。** 以往在文字最末按 Enter（或 Shift+Enter）再繼續輸入，文字後面會多儲存一個空行，並在 Word 中印出。現在完成輸入後不會再有這個空行。 -->
- **Empty text on the page no longer says "Double-click".** Since one click types, an empty
  question, part or option now reads Click to add English (or Click to add 中文). Double-click is
  still what opens the header or footer, and a diagram's drawing canvas.
  <!-- zh: **頁面上空白的文字不再顯示「按兩下」。** 由於按一下即可輸入，空白的題目、分題或選項現在顯示「按一下以加入英文」（或「按一下以加入中文」）。頁首、頁尾及圖表的繪圖畫布仍需按兩下開啟。 -->
- **The edit hint and the zoom no longer overlap on an iPad, and Document setup fits an iPhone.**
  On an iPad held upright, the editing tip now sits just above the zoom
  buttons instead of on top of them. On an iPhone (or an iPad app in a third of Split View),
  Document setup and Settings show their tabs in a row along the top, so the settings below use
  the full width of the screen instead of a narrow column. Nothing changes on a Mac.
  <!-- zh: **iPad 上的編輯提示不再與縮放按鈕重疊，iPhone 亦可完整顯示「頁面設定」。** 直向使用 iPad 時，編輯提示現在位於縮放按鈕上方，不再蓋住它。在 iPhone（或在 iPad 分割畫面佔三分之一時），「頁面設定」及「設定」的分頁改為在頂部排成一行，下方的設定可使用整個畫面寬度，不再擠在窄欄內。Mac 上一切不變。 -->
- **⌘Z works right after you tick a box.** Ticking a box such as Start on a new page, then
  pressing ⌘Z (Ctrl+Z on Windows), did nothing until you clicked somewhere else. It now takes
  the tick back, and ⌘⇧Z puts it back again, as with any other change.
  <!-- zh: **剔選方格後可立即按 ⌘Z。** 剔選方格（例如「此題由新頁開始」）後按 ⌘Z（Windows 為 Ctrl+Z），以往要先按其他地方才有作用。現在會即時取消剔選，按 ⌘⇧Z 可重做，與其他更改一樣。 -->
- **The Content list counts every page.** When a long question ran onto a page of its own (because
  the next question starts a new page), that page was missing from the Content list, which jumped
  from Page 1 to Page 3. The question's group now says Pages 1–2, so the numbers match the page
  and the thumbnails.
  <!-- zh: **「內容」列表不再漏掉頁面。** 當一條長題目延續到只有它的一頁（因為下一題由新頁開始），該頁不會出現在「內容」列表，由第 1 頁直接跳到第 3 頁。現在該題所屬的組別會顯示「第 1–2 頁」，與頁面及縮圖的頁碼一致。 -->

## 0.8.5 — 2026-10-23

### Added
- **Send us an anonymised copy of your worksheet with a bug report.** In Send feedback,
  Attach an anonymised copy makes a copy on your computer in which every word, number and
  picture is replaced by random ones of the same length and size, so we can test the same
  layout without seeing your content. You check it page by page before anything is saved;
  Save this copy keeps exactly what you saw, as \`report-<date>.worksheet.json\`, and the
  report tells you to drag that file into the GitHub issue or email.
  <!-- zh: **回報問題時可附上工作紙的匿名副本。** 在「意見回饋」按「附上匿名副本」，會在你的電腦上製作一份副本，所有文字、數字和圖片都換成長度和尺寸相同的隨機內容，讓我們可以用相同版面測試，而看不到你的內容。儲存前你可以逐頁檢查；按「儲存此副本」會原樣儲存你看到的內容（\`report-<日期>.worksheet.json\`），報告會提示你把檔案拖放到 GitHub 問題記錄或電郵內。 -->
- **Set the option layout of every MC question at once.** In Document setup, under the text
  size, choose Fit each question, All stacked, All in a row or All 2 columns, and the options
  of every MC question change together, with the number changed and an Undo. Fit each question
  gives each question the layout that suits how long its options are, as the Fit to content
  button in the question's own panel does. It replaces layouts you chose one by one (you can
  still change a single question afterwards), and questions whose options are figures never go
  in a row. The page, the thumbnails, the Word file and a copied question all follow.
  <!-- zh: **一次設定全部 MC 題的選項排列。** 在「頁面設定」的文字大小下方，選擇「配合各題內容」、「全部直列」、「全部橫列」或「全部兩欄」，所有 MC 題的選項排列便會一起改變，並顯示更改了多少題及「復原」按鈕。「配合各題內容」會按各題選項的長短，為每題採用合適的排列，與題目面板內的「配合內容」按鈕一樣。這會取代你逐題選擇的排列（之後仍可個別修改），而選項是圖形的題目不會橫列。頁面、縮圖、Word 檔及複製出來的題目都一致。 -->

### Fixed
- **Dragging works in the desktop app.** Dragging a question in the Content list, dragging a
  question on the page, and dragging a page thumbnail did nothing in the desktop app (the Move up
  and Move down buttons worked, and in a browser they always did). All three work now. Dropping a
  worksheet, a backup, or a Word, PDF or picture file on the start screen works as before, and a
  file dropped anywhere else now does nothing, instead of replacing the app with that file.
  <!-- zh: **桌面版可以拖曳了。** 在桌面版中，在「內容」列表拖曳題目、在頁面上拖曳題目，以及拖曳頁面縮圖，以往都沒有反應（「上移」及「下移」按鈕則正常，在瀏覽器中亦一直正常），現在三種拖曳都可以使用。把工作紙、備份檔，或 Word、PDF、圖片檔拖到開始畫面的做法不變；拖到其他地方的檔案現在不會有任何動作，不會再取代整個程式畫面而開啟。 -->
- **Put questions after the last question on a page.** When a page ended with a New page,
  Move up and Move down in the Content list carried that New page along with the question
  before it. So nothing could go after the last question on the page, and moving the next
  question up jumped it in front of that question. Each press now moves a question one
  place, onto the end of the page before when it crosses a New page. Dragging a question
  onto the lower half of another row puts it after that row (the upper half still puts it
  before), so the end of a page is a place you can drop.
  <!-- zh: **可把題目放在頁面最後一題之後。** 若頁面以「新頁面」結束，在「內容」列表按「上移」或「下移」時，該「新頁面」會跟着它前面的題目一起移動，所以頁面最後一題之後放不到任何題目，把下一題上移又會跳到那一題前面。現在每按一次只移一格；越過「新頁面」時，題目會移到上一頁的末尾。把題目拖到另一列的下半部會放在該列之後（上半部仍放在之前），因此可以直接拖到頁面末尾。 -->

## 0.8.4 — 2026-10-22

### Added
- **Justify the (1)(2)(3) statements of a combination MC question.** Click any statement and
  press Justify, just as for the options (A–D). It applies to all of that question's
  statements, in the preview, the printed PDF, the copied question and the Word file. Left
  opts a statement out of a justified paper.
  <!-- zh: **組合 MC 題的 (1)(2)(3) 陳述可左右對齊。** 按選任何一項陳述，再按「左右對齊」，做法與選項（A–D）一樣。該題所有陳述同時生效，預覽、列印 PDF、複製題目及 Word 檔都一致。在已開啟左右對齊的試卷中，選「靠左」可讓陳述不左右對齊。 -->
- **Make your first 題型 right on the 題型 map.** With no 題型 yet, the map is no longer
  just an explanation: click a topic, click the questions that are alike, type a name and
  press Create. A preview beside the steps shows the sub-topic as the map will draw it, and
  fills in as you choose. Changed your mind? Undo is one click.
  <!-- zh: **直接在題型一覽建立第一個題型。** 未有題型時，題型一覽不再只是說明：按選一個課題，按選相似的題目，輸入名稱再按「建立題型」。步驟旁的預覽會顯示該子課題建立後在一覽中的樣子，並隨你的選擇即時更新。改變主意？按一下「復原」便可。 -->
- **Sort your questions into 題型 on one board.** The 題型 map now opens on your own
  topics: pick one (it suggests where most questions still need a 題型), tick the questions
  that are alike, type a name and press Enter. That makes the 題型 and files them in one go.
  After that, press 1–9 to send more questions into a 題型, and Z to undo. The map stays
  calm as you go: topics you have started get a box per sub-topic, the rest sit on one
  line. Sub-topic names on the map follow the interface language.
  <!-- zh: **在同一頁把題目分成不同題型。** 題型一覽現在會從你自己的課題開始：選一個課題（會建議待分類題目最多的課題），剔選相似的題目，輸入名稱再按 Enter，便會同時建立題型並把題目歸入其中。之後可按 1–9 把更多題目分類到該題型，按 Z 復原。分類期間一覽保持簡潔：已開始的課題按子課題分格顯示，其餘課題列在同一行。一覽上的子課題名稱會跟隨介面語言。 -->
- **"For examiner's use" marks grid on the cover.** Tick **Marks grid for the examiner** in
  Setup → Cover to print a box like the one on HKEAA papers: each question's number and
  full marks, an empty box for the score, and the Total. It updates itself as you add,
  remove or re-mark questions, wraps onto more rows for a long paper, and prints in the
  paper's language — on the page, in the PDF and in the Word file alike.
  <!-- zh: **封面「閱卷員專用」評分表。** 在「頁面設定 → 封面」剔選「閱卷員評分表」，即可印出與文憑試試卷相似的評分表：列出每題題號及滿分，附空白方格填分及總分。增刪題目或修改分數時會自動更新，題目多時會分成多行，並按試卷語言列印；頁面、PDF 及 Word 檔案一致。 -->
- **Tab works like Word.** In a paragraph, a question stem or a text element, Tab now types
  a tab instead of jumping out of the text, and the words after it line up on Word's
  0.5 in stops, on the page and in the Word file alike. Copy and paste into Word keeps the
  tabs too. In a table, Tab still moves to the next cell; use **→|** on the format bar to
  type one there. Press Esc, then Tab, to leave a field from the keyboard.
  <!-- zh: **Tab 鍵與 Word 一樣。** 在段落、題幹或文字元素中按 Tab 會插入定位字元，不再跳出文字；其後的文字會對齊 Word 每 0.5 吋的定位點，頁面與 Word 檔案一致，複製貼上到 Word 亦會保留。表格中按 Tab 仍移到下一格，可用格式列上的 **→|** 插入定位字元。用鍵盤離開欄位：先按 Esc，再按 Tab。 -->
- **Ruler and tab stops.** Press **└┘** on the format bar to show a ruler over the
  paragraph: click it to add a left, centre, right or decimal stop, drag a stop to move it,
  drag it off to remove it. **Tab stops…** sets exact positions in cm and a dotted, dashed
  or line leader, and offers three quick layouts: text to the right margin (for
  "(3 marks)" or a source line), an answer line to the margin, and a Name / Class / No.
  line. Stops export to Word as real tab stops you can still adjust there.
  <!-- zh: **尺規及定位點。** 按格式列上的 **└┘** 顯示段落的尺規：按一下加入靠左、置中、靠右或小數點定位點，拖曳可移動，拖離尺規即可移除。**定位點…** 可用 cm 設定準確位置及點線、虛線或底線前置字元，並提供三個快速版面：文字靠右邊界（用於「(3 marks)」或出處）、答題線至邊界，以及姓名／班別／學號行。定位點會以真正的定位點匯出到 Word，可在 Word 內再調整。 -->
- **Two new diagram templates.** *Price floor: deadweight loss* (under Price controls)
  draws a floor above equilibrium with the quantity sold read off D, the surplus, and the
  DWL. *Negative externality: overproduction* (under Tax & subsidy) draws MSC above MPC
  with D = MPB = MSB, the market output Qm, the efficient output Q* and the DWL between.
  <!-- zh: **兩個新的圖表範本。** 「價格下限：效率損失」（在價格管制內）畫出高於均衡的下限、由需求決定的成交量、過剩及效率損失。
  「負面界外效應：生產過剩」（在稅項與津貼內）畫出高於 MPC 的 MSC、D = MPB = MSB、市場產量 Qm、有效率產量 Q* 及其間的效率損失。 -->
- **Find questions with a diagram, and sort the 題庫 list.** Filter in the Question bank
  now has **Diagram**: only questions with a diagram or picture, or only those without. Its
  new **Sort** puts the list newest first (as before), least used first (fewest papers sat by
  a class, then the one used longest ago), oldest first, or most marks first. The sort stays
  when you clear the filters, and the list's count names it.
  <!-- zh: **找出有圖表的題目，並為題庫清單排序。** 題庫的「篩選」新增「圖表」：只顯示有圖表或圖片的題目，或只顯示沒有的。新的「排序」可把清單按最新的先（與以往一樣）、最少用的先（考過的班別卷最少，再按最久未用）、最舊的先或分數最高的先排列。清除篩選時排序會保留，清單的題數旁亦會註明。 -->
- **Total marks on each paper in your list.** Every worksheet and mock paper on the start
  screen now says what it is worth ("12 questions · 48 marks"), counted the way the cover
  counts it, so an "answer any ONE" section adds only one question. A paper last saved by
  an earlier version shows its total after your next change to it.
  <!-- zh: **工作紙清單顯示總分。** 開始畫面上每份工作紙及 Mock 試卷都會顯示總分（例如「12 條題目 · 48 分」），計法與封面相同，「任答一題」的部分只計一題。最後以舊版本儲存的試卷，在你下次修改後便會顯示總分。 -->
- **Search finds words inside your questions.** The search box on the start screen now
  looks through the questions of every saved paper as well as the names, in English and
  中文. A paper found by its questions shows which one matched and the words around it
  ("Q4 · …price **elasticity** of demand…").
  <!-- zh: **搜尋可找到題目內的字詞。** 開始畫面的搜尋框除了名稱，亦會搜尋每份已儲存試卷的題目，中英文皆可。因題目而找到的試卷會顯示是哪一題及相關字句（例如「第 4 題 · …需求價格**彈性**…」）。 -->
- **The 題型 map shows you how to start.** The Question bank's **題型** page (now called
  the 題型 map) explains what a 題型 is, shows a greyed example of a finished sub-topic,
  and lists the sub-topics where you have the most questions, each with **Review these**
  and **+ New 題型 here**, so you never pick from the full list of sub-topics. Once you
  have 題型, each sub-topic shows one list with an MCQ or LQ badge on every line, how many
  of its questions still have none, and ⋯ for Rename, Merge and Delete.
  <!-- zh: **題型一覽教你如何開始。** 題庫的「題型」頁（現稱題型一覽）會解釋甚麼是題型，展示一個完成後的子課題示例（灰色），並列出你題目最多的子課題，每個都有「查看這些題目」和「+ 在此新增題型」，毋須再從所有子課題中挑選。有了題型後，每個子課題只顯示一個清單，每行標示 MCQ 或 LQ，並顯示尚有多少題目未有題型；重新命名、合併及刪除收在「⋯」內。 -->
- **Find questions by 題型 in the editor.** In the 題庫 tab, choose a sub-topic and a
  **題型** list appears under the filters; each question also shows its 題型, and clicking
  it shows only the questions of that 題型.
  <!-- zh: **在編輯器內按題型找題目。** 在「題庫」分頁選擇子課題後，篩選下方會出現「題型」清單；每條題目亦會顯示其題型，按一下即只顯示該題型的題目。 -->

### Changed
- **Deadweight loss is labelled DWL in every diagram template.** The monopoly templates
  that said DL now say DWL, as the rest do. Diagrams already in your papers are unchanged.
  <!-- zh: **所有圖表範本的效率損失一律標示為 DWL。** 原本標示 DL 的壟斷範本現改為 DWL，與其他範本一致。已放在試卷中的圖表不受影響。 -->
- **Import keeps the tabs you typed.** A line from Word or a paste that uses Tab to line
  up text ("Name: → Class:", an answer with "→ (1)") now comes in with its tabs, instead
  of the gaps turning into single spaces or the line becoming a one-row table. Rows of
  tabbed lines still come in as a table, and option letters and labels are read as before.
  <!-- zh: **匯入會保留你輸入的定位字元。** 從 Word 或貼上的內容中，用 Tab 對齊文字的一行（例如「姓名： → 班別：」、答案後的「→ (1)」）現會連同定位字元一併匯入，不再變成單一空格或只有一列的表格。連續幾行以 Tab 分隔的內容仍會匯入為表格，選項字母和標籤的辨識亦與以往相同。 -->
- **Every 題型 is a link.** A 題型 named on a question, a 題型 heading in the question
  list, and the "N 題型" on a topic card now take you straight to those questions or to the
  題型 map.
  <!-- zh: **每個題型都是連結。** 題目資料中的題型、題目清單中的題型標題，以及課題卡上的「N 個題型」，現在一按便會帶你到該些題目或題型一覽。 -->
- **題型 means one thing.** In the 中文 interface, MCQ and LQ are now called 題目類型
  (question type) everywhere, so 題型 always means your own kinds of question within a
  sub-topic. In English the word stays 題型, explained as "question pattern".
  <!-- zh: **「題型」只有一個意思。** 中文介面現時一律把 MCQ 和 LQ 稱為「題目類型」，因此「題型」只指你在子課題下自訂的題目種類。英文介面仍用「題型」一詞，並註明為 question pattern。 -->
- **Word files no longer show a small black square beside every paragraph.** With
  formatting marks (¶) on, Word marked each paragraph because the file asked Word to keep
  it with the next one or keep its lines together. The file now asks for neither: the
  pages break exactly where the app's preview breaks them, with ordinary page breaks, the
  kind Ctrl+Enter makes. Copy for Word brings a New page you added as the same kind of
  page break.
  <!-- zh: **Word 檔案不再在每段旁顯示小黑方塊。** 開啟格式標記（¶）時，Word 以往會標示每一段，因為檔案要求 Word 把段落與下段同頁或保持整段同頁。現在檔案不再作這些要求：分頁位置與程式預覽完全相同，使用一般分頁符號，即按 Ctrl+Enter 所插入的那種。「複製到 Word」時，你加入的「新頁」亦會以同一種分頁符號貼上。 -->

### Fixed
- **A long unbroken word no longer runs off the page.** A string with no spaces (a web
  address, a run of letters) in a statement, option, stem or any other text now wraps at the
  text column in the editor, the preview and the page thumbnails, as it already did in the
  Word file.
  <!-- zh: **沒有空格的長字串不再超出頁面。** 陳述、選項、題幹及其他文字中沒有空格的長字串（例如網址）現在會在文字欄邊界換行，編輯畫面、預覽及頁面縮圖都與 Word 檔案一致。 -->
- **⌘Z works while you type.** Undo used to wait until you clicked away from the text,
  then took back one letter per press. Now ⌘Z (Ctrl+Z) in the text you are typing undoes
  what you just typed in one step, keeps the text open, and ⇧⌘Z (Ctrl+Y) redoes it.
  <!-- zh: **輸入時可用 ⌘Z 還原。** 以往要先點擊文字以外的地方才能還原，而且每按一次只還原一個字。現在輸入時按 ⌘Z（Ctrl+Z）會一次還原剛輸入的內容，文字仍保持可編輯；按 ⇧⌘Z（Ctrl+Y）重做。 -->
- **Importing a PDF no longer hides a caption or sentence inside a graph's picture.** Text
  right beside a graph, such as "Figure 1", "Study the graph below." or "(2 marks)", now
  comes in as text you can edit, instead of being cropped into the picture and lost from
  the question. Axis names and labels on the graph still stay with the picture.
  <!-- zh: **匯入 PDF 時，圖表旁的標題或句子不再被收進圖片。** 緊貼圖表的文字，例如「Figure 1」、「Study the graph below.」或「(2 marks)」，現在會以可編輯的文字匯入，不再被裁進圖片而從題目中消失。坐標軸名稱及圖上標示仍會留在圖片內。 -->
- **The page uses the full width between the margins.** Questions and text elements sat
  3 pt inside each margin on the page, so text set to the right margin stopped short of
  it and lines could wrap a little earlier than in Word. The Word file is unchanged.
  <!-- zh: **頁面使用左右邊界之間的全部闊度。** 題目及文字元素在頁面上原本離每邊邊界 3 pt，令靠右邊界的文字未能貼齊邊界，文字亦可能比 Word 稍早換行。Word 檔案不變。 -->
- **Tabbed text next to "(3 marks)" lines up as in Word.** Text a tab sends to the right
  margin stays on its line and only the marks move down; when part of it fits, that part
  stays and the rest wraps. Before, the page could push the tab, or the last word, a line
  lower than Word.
  <!-- zh: **與「(3 marks)」同一段的定位文字與 Word 排法一致。** 以定位字元推到右邊界的文字留在原行，只有分數移到下一行；若只放得下一部分，該部分留在原行，其餘換行。以往頁面可能把定位字元或最後一個字排得比 Word 低一行。 -->
- **A table in an MC question no longer splits across pages in Word.** The page always
  kept such a question whole, table included, but Word could break the table between
  rows. The Word file now keeps it together too.
  <!-- zh: **MC 題中的表格在 Word 不再跨頁分開。** 頁面一向把這類題目連同表格保持在同一頁，但 Word 可能在表格行與行之間分頁。現在 Word 檔案亦會保持完整。 -->
- **Opening a paper no longer waits for sync to finish.** With a synced folder, a paper
  opened while sync was busy waited for the whole library; now sync pauses after the paper
  it is on and carries on once yours is open.
  <!-- zh: **開啟試卷不再要等同步完成。** 使用同步資料夾時，若同步正在進行，開啟試卷要等整個資料庫同步完；現在同步會在處理中的那份試卷後暫停，待你的試卷開啟後再繼續。 -->
- **One copy, not two, when two computers meet the same cloud conflict.** If an older
  version of Econ Studio on your other computer resolved the same clash at the same moment,
  you could get the "(from another computer)" paper twice. Now you get it once.
  <!-- zh: **兩部電腦遇上同一個雲端衝突時，只會有一份副本。** 若另一部電腦上較舊版本的 Econ Studio 同時處理同一衝突，以往可能出現兩份「來自另一部電腦」的試卷；現在只會有一份。 -->
- **A library emptied on this computer refills from your synced folder.** If the papers on
  this computer were wiped (and none can be found), sync now brings every paper back from
  the folder, Trash included, instead of stopping with "Can't reach the storage folder".
  <!-- zh: **本機資料庫被清空後，會從同步資料夾重新載入。** 若本機的試卷被清除（且一份都找不到），同步現在會從資料夾取回所有試卷（包括垃圾桶），不再停在「無法連接儲存資料夾」。 -->

- **Pictures in the Word file are written in the order Word's format expects.** Nothing
  changes on the page; stricter readers of \`.docx\` files no longer see the picture's
  settings out of order.
  <!-- zh: **Word 檔案中的圖片設定改按 Word 格式規定的次序寫入。** 版面不變；較嚴格的 \`.docx\` 讀取程式不會再看到次序錯亂的圖片設定。 -->
- **A half-typed 題型 no longer stays behind.** Typing part of a name in a question's
  題型 box and pressing Enter, then cancelling the dialog, used to keep that fragment as a
  new 題型. Now a new 題型 is kept only when you save.
  <!-- zh: **未打完的題型名稱不會再被保留。** 以往在題目的題型欄輸入部分名稱並按 Enter，即使之後取消對話框，該片段仍會成為新題型；現在只有儲存時才會保留新題型。 -->
- **Topic cards count the same 題型 as the 題型 map.** A card used to leave out 題型 no
  question uses yet, so it could say "4 題型" while the map listed 5 under that topic.
  <!-- zh: **課題卡與題型一覽的題型數目一致。** 以往課題卡不計尚未有題目使用的題型，可能顯示「4 個題型」，而題型一覽在同一課題下列出 5 個。 -->

## 0.8.3 — 2026-10-18

### Added
- **Long tables run onto the next page, and the heading row can repeat.** A table too
  long for the page now continues on the next one between rows, as it does in Word,
  instead of jumping whole to the next page. Tick "Repeat the top row on each page" in the
  sidebar (or right-click a lower row to repeat several) and the heading prints again at
  the top of each page the table runs onto, on screen and in Word.
  <!-- zh: **長表格可延續到下一頁，標題列可在每頁重複。** 表格太長時，現在會在列與列之間延續到下一頁，與 Word 相同，不再整個移到下一頁。
  在側欄勾選「在每頁重複頂行」（或在較下方的列按右鍵以重複多列），表格延續到的每一頁頂部都會再印出標題列，屏幕上及 Word 檔案皆然。 -->
- **Put cell text at the top, middle or bottom.** Three new buttons in the table toolbar's
  Cell text group set where the text sits in a tall cell, for one cell or a selection.
  <!-- zh: **儲存格文字可置頂、置中或置底。** 表格工具列「儲存格文字」組新增三個按鈕，可為一格或所選範圍設定文字在高儲存格內的位置。 -->
- **Grey cell shading.** Pick a light, medium or darker grey from Shading on the table
  toolbar to pick out a row or a cell; it prints and exports to Word.
  <!-- zh: **灰色網底。** 在表格工具列的「網底」選擇淺灰、中灰或深灰，突出某一列或某一格；列印及匯出 Word 時都會保留。 -->

### Changed
- **Tables type like Word.** One click in a cell puts the cursor there, so you can start
  typing straight away. Enter starts a new line inside the cell; Escape or clicking away
  finishes. Tab in the last cell adds a new row, and the arrow keys move to the next cell
  when the cursor reaches the edge of the text.
  <!-- zh: **表格輸入方式與 Word 一樣。** 在儲存格按一下，游標便會出現，可即時輸入。Enter 在儲存格內換行；按 Esc 或點選別處即完成。
  在最後一格按 Tab 會加入新的一列；游標到達文字邊緣時，方向鍵會移到相鄰的儲存格。 -->
- **Insert a table of any size from the right-click menu.** Right-click on the page, choose
  Table… and pick the size on the grid; it is inserted where you clicked. Right-clicking a
  cell also offers Select table and Delete table.
  <!-- zh: **在右鍵選單插入任何大小的表格。** 在頁面上按右鍵，選「表格…」，再在方格上選擇大小，表格便會插入在你按右鍵的位置。
  在儲存格上按右鍵，亦可選「選取表格」及「刪除表格」。 -->
- **The table toolbar names its groups:** Cell text, Table position and Lines.
  <!-- zh: **表格工具列為各組按鈕加上名稱：**儲存格文字、表格位置及框線。 -->
- **Merge any block of cells.** Drag across cells — two across, three down, 2×2 — and
  press Merge cells on the table toolbar or in the right-click menu. Nothing is lost: the
  text of every cell is kept, one line under the other, as in Word.
  <!-- zh: **合併任何範圍的儲存格。** 拖曳選取儲存格（橫向兩格、直向三格或 2×2 皆可），再按表格工具列或右鍵選單中的「合併儲存格」。
  所有內容都會保留：每格的文字會逐行排列在合併後的儲存格內，與 Word 相同。 -->
- **Format a whole row at once.** Select cells by dragging and use the format bar, or
  press ⌘B, ⌘I or ⌘U: bold, italic, underline, size and colour apply to every selected
  cell.
  <!-- zh: **一次為整列設定格式。** 拖曳選取儲存格後使用格式列，或按 ⌘B、⌘I、⌘U：粗體、斜體、底線、字級及顏色會套用到每個所選儲存格。 -->
- **Paste a table from Word or Excel into the cells.** Click a cell and paste: the copied
  table fills the cells from there, and the table grows rows and columns if it needs
  more. Copying selected cells (⌘C) puts them on the clipboard as a table, ready for Word
  or Excel.
  <!-- zh: **把 Word 或 Excel 的表格貼到儲存格內。** 按一下儲存格再貼上：複製的表格會由該格開始填入，如有需要，表格會自動增加列和欄。
  選取儲存格後按 ⌘C，會以表格形式複製，可直接貼到 Word 或 Excel。 -->
- **Exact column width and row height.** With a cell selected, type a width or height in
  centimetres in the sidebar. Changing one column's width leaves the other columns as
  they are; clear the row height to let the row fit its text again.
  <!-- zh: **精確設定欄寬及列高。** 選取儲存格後，在側欄以厘米輸入欄寬或列高。更改一欄的寬度不會影響其他欄；清除列高，列便會回復按文字自動調整。 -->
### Fixed
- Merging cells no longer hides the text of the cells merged in, and a merge across two
  rows and two columns now opens in Word with every row the right width.
  <!-- zh: 合併儲存格時，被合併的儲存格文字不再被隱藏；橫跨兩列兩欄的合併在 Word 中打開時，每一列的寬度亦正確。 -->
- Clicking the question text just above a table could delete a table column. The delete
  buttons now appear only while you point at the table itself.
  <!-- zh: 點選表格正上方的題目文字時，有機會誤刪表格的一欄。現在只有指向表格本身時，才會出現刪除按鈕。 -->
- The table size menu in the sidebar no longer opens cut off at the panel's edge.
  <!-- zh: 側欄的表格大小選單打開時，不再被面板邊緣遮住。 -->
- A merged cell no longer has a column or row resize handle running through its middle,
  so clicking the centre of a merged heading selects the cell.
  <!-- zh: 合併後的儲存格中間不再有調整欄寬或列高的把手，按一下合併標題的中間便會選取該儲存格。 -->

## 0.8.2 — 2026-10-16

### Added
- **Justify MC options.** Click any option of a multiple-choice question and press Justify
  to line its options up with both margins; press it again to undo. All four options of the
  question change together, and the page, the Word file and the PDF match. It applies when
  the options are listed one per line. When the whole paper is justified, the same button
  turns it off for that question's options.
  <!-- zh: **MC 選項可左右對齊。** 點選 MC 題的任何一個選項，再按「左右對齊」，選項便貼齊左右兩邊；再按一次即取消。
  同一題的所有選項會一起改變，頁面、Word 檔案及 PDF 都一致。選項逐行排列時適用。整份試卷已左右對齊時，同一按鈕可為該題選項取消對齊。 -->
- **Justify the whole paper at once.** Turn on Justify text in Document setup, beside the
  text size, and every question, option, statement and passage lines up with both margins.
  Titles, headings, tables and the cover stay as they are, and any line you aligned yourself
  keeps its own alignment. In Word the justification lives in the paper's styles, so text you
  type there is justified too.
  <!-- zh: **一次把整份試卷左右對齊。** 在「頁面設定」的文字大小旁開啟「文字左右對齊」，所有題目、選項、陳述及段落文字都會貼齊左右兩邊。
  標題、分部標題、表格及封面維持不變，你自行設定對齊的文字會保留原有對齊。在 Word 中，對齊設定存於試卷的樣式內，所以在 Word 新輸入的文字同樣左右對齊。 -->

- **Add a screenshot to your feedback.** In Send feedback, paste a screenshot, drop an image
  or choose one. When you open GitHub or your email, the screenshot is on your clipboard and
  the message shows where to paste it. Nothing is attached unless you add it, and on GitHub
  the screenshot is public.
  <!-- zh: **意見回饋可附上截圖。** 在「意見回饋」中貼上截圖、拖放圖片或選擇圖片。開啟 GitHub 或電郵時，截圖已在剪貼簿內，
  訊息會註明貼上的位置。除非你自行加入，否則不會附上任何東西；在 GitHub 上，截圖會公開。 -->

### Fixed
- **Long MC options no longer break their row in Word.** When options set to Inline or
  2 columns are too long for their place on the line, they move to 2 columns, or to a grid
  where each option wraps inside its own cell, under its own text. A bilingual option, with its
  English and Chinese on two lines, gets its own cell too. The page, the Word file and the PDF
  match, the Option layout setting keeps your choice, and options that already fit print as before.
  <!-- zh: **較長的 MC 選項在 Word 不再弄亂整行。** 選項設為「橫列」或「兩欄」但太長、排不進該行的位置時，會改為兩欄，
  或改為方格排列，每個選項在自己的格內換行，續行對齊選項文字。雙語選項的英文和中文分兩行，同樣各佔一格。
  頁面、Word 檔案及 PDF 一致，「選項排列」保留你的選擇，原本已排得下的選項列印不變。 -->
- **Justified text in a bilingual worksheet no longer stretches the English line in Word.**
  The English half of a justified paragraph now ends as it does on the page, instead of being
  spread across the whole line before the Chinese.
  <!-- zh: **雙語工作紙中左右對齊的文字，在 Word 不再把英文行拉闊。** 左右對齊段落的英文部分現在與頁面一樣結束，
  不會在中文之前被拉滿整行。 -->
- **Tidier diagram templates.** In newly inserted diagrams, labels no longer touch lines or
  each other, in English, in Chinese or in both languages, and shift arrows sit between the
  two curves they join. The AD-AS template's axis reads Real output and its output tick reads
  Yf at LRAS, AD and SRAS shifting left together labels only Y, the notes on the ineffective
  ceiling, tax and subsidy diagrams appear in Chinese on a Chinese paper, and labour
  importation marks the fall in local employment. The production possibility curve now meets
  both axes, and the money market is labelled Ms and Md like the other money diagrams.
  Diagrams already in your worksheets are unchanged.
  <!-- zh: **圖表範本更整齊。** 新插入的圖表中，無論英文、中文或雙語，標籤不再碰到線條或其他標籤，移動箭嘴位於所連接的兩條曲線之間。
  AD-AS 範本的橫軸改為「實質產出」，LRAS 處的產出標示為 Yf；AD 及 SRAS 同時左移的範本只標示 Y；無效價格上限、稅項及津貼圖上的註解在中文試卷中以中文顯示；
  輸入勞工圖會標示本地就業下降。生產可能曲線現在與兩條軸相接；貨幣市場圖與其他貨幣圖一樣標示為 Ms 及 Md。工作紙內已有的圖表不受影響。 -->

## 0.8.1 — 2026-10-14

### Added
- **Choose the text size: 10, 11 or 12 pt.** In Setup, under Worksheet, pick the size of a
  paper's questions, options and answers. The page, the Word file and the PDF all follow it,
  and the lines stay evenly spaced. New worksheets still start at 11 pt and mock papers at 10 pt.
  <!-- zh: **可選擇文字大小：10、11 或 12 pt。** 在「頁面設定」的「工作紙」中，可選擇題目、選項及答案的文字大小。
  頁面、Word 檔案及 PDF 都會跟隨，行距保持一致。新工作紙仍以 11 pt 開始，Mock 試卷以 10 pt 開始。 -->
- **Deleting a worksheet can keep its questions in 題庫.** When you move a worksheet to the
  Trash and some of its questions are saved nowhere else, Econ Studio asks whether to keep them
  in 題庫 (the default) or move them to the Trash with the worksheet. Kept questions keep their
  topics, pictures and graphs, and restoring the worksheet later does not list them twice.
  Moving a bank to the Trash tells you how many of its questions are saved nowhere else, as
  they leave 題庫 until you restore it.
  <!-- zh: **刪除工作紙時可把題目保留在題庫。** 把工作紙移至垃圾桶時，如果其中有題目沒有儲存在其他地方，
  Econ Studio 會問你要把題目保留在題庫（預設），還是連同工作紙移至垃圾桶。保留的題目會保留課題、圖片和圖表；
  之後還原工作紙，題庫亦不會重複列出這些題目。把題庫移至垃圾桶時，會告訴你有多少條題目沒有儲存在其他地方；
  還原之前，這些題目不會在題庫出現。 -->

### Changed
- **One question bank.** Import and Copy to bank no longer ask which bank to use or for a bank
  name. Questions go to your question bank, and everything already in other banks still shows
  in 題庫.
  <!-- zh: **只有一個題庫。** 匯入和「複製到題庫」不再問要用哪個題庫，也不用為題庫命名。題目會加入你的題庫，其他題庫裡已有的題目仍會在題庫中顯示。 -->
- **Copy for Word has left the ⋯ menu.** To take the whole paper to Word, use Export → Word,
  which keeps the header, footer, page breaks and page setup. One question can still be copied
  from its ⋯ menu in the outline, and it now pastes at the paper's text size.
  <!-- zh: **⋯ 選單已移除「複製到 Word」。** 如要把整份試卷帶到 Word，請使用「匯出 → Word」，
  頁首、頁尾、分頁及頁面設定都會保留。單一題目仍可在大綱中該題的 ⋯ 選單複製，貼上時會跟隨試卷的文字大小。 -->

### Fixed
- **A multiple-choice question always stays on one page.** On any worksheet, an MC question that
  would not fit at the bottom of a page now moves to the next page whole, so its options are never
  separated from the question, on screen or in Word. A question taller than a whole page still
  breaks where the page ends.
  <!-- zh: **多項選擇題一定印在同一頁。** 在任何工作紙上，如果 MC 題在頁底放不下，整條題目會移到下一頁，選項不會再與題目分開，畫面和 Word 都一樣。比一整頁還長的題目，仍會在頁尾斷開。 -->

## 0.8.0 — 2026-10-10

### Added
- **Import a paper from Word or PDF.** On the home screen, choose Import from Word, PDF or picture… (or
  drop a .docx or .pdf file there). Econ Studio reads the file, works out which lines are
  questions, parts, options and marks, and shows them beside the questions as they will print.
  Fix any line with one click or one key, and the fix spreads to every line like it. Click an
  option to make it the answer. Pictures in a Word file come with it, and graphs in a PDF are
  cropped from the page. Where a picture is still missing (a chart Word drew, or a line such as
  "Figure 1" with nothing after it), select the place and paste a screenshot (⌘V). Then save it
  as a new Classroom worksheet, LQ worksheet, Paper 1 mock or Paper 2 mock, which opens ready to
  edit, or add the questions to 題庫 only, where questions it already has are skipped. A scanned
  PDF, an older .doc file or a file with a password says what to do instead. Choose or drop
  several files at once when the answers are in another file: Econ Studio tells the papers from
  the answer keys and marking schemes, pairs them by name, and lets you relink any of them. Each
  paper is then checked in turn with its MC answers and marking schemes already in place, shown
  as they will print in the teacher copy, with a list of anything to check (a missing answer, or
  an answer that differs from the paper). Save them all as new papers in one go, or add them to
  題庫.
  <!-- zh: **從 Word 或 PDF 匯入試卷。** 在主頁選擇「從 Word、PDF 或圖片匯入…」（或把 .docx 或 .pdf 檔案拖放到主頁）。
  Econ Studio 會讀取檔案，判斷哪些行是題目、分題、選項和分數，並在旁邊顯示列印效果。按一下或按一個鍵即可修正任何一行，
  修正亦會套用到所有相似的行。按一下選項即可設為答案。Word 檔案中的圖片會一併匯入，PDF 中的圖表會從頁面裁剪出來。
  如仍缺少圖片（例如 Word 繪製的圖表，或「圖一」之後沒有圖片），選取該位置後貼上截圖（⌘V）即可。然後把它儲存為新的
  課堂工作紙、LQ 工作紙、Paper 1 Mock 或 Paper 2 Mock，並直接開啟編輯，或只把題目加入題庫，題庫已有的題目會略過。
  掃描的 PDF、舊版 .doc 檔案或設有密碼的檔案，會說明應怎樣做。答案在另一個檔案？可一次選擇或拖放多個檔案：
  Econ Studio 會分辨哪些是試卷、哪些是答案或評卷參考，按檔名配對，你亦可重新配對。之後逐份檢查試卷，MC 答案和評卷參考
  已經放好，並以教師版的列印效果顯示，另列出需要檢查的地方（例如欠缺答案，或答案與試卷不同）。最後可一次把全部儲存為
  新試卷，或加入題庫。 -->
- **Desktop: your second computer finds your synced folder.** When Econ Studio starts on a
  computer with no folder chosen yet, and your Econ Studio folder is already in OneDrive, Google
  Drive, iCloud Drive or Dropbox, it asks once whether to use it here too. Choose it, and the
  folder picker opens right beside it. With nothing saved yet, the start screen also points to
  Storage location.
  <!-- zh: **桌面版：第二部電腦會找到你的同步資料夾。** Econ Studio 在未選擇資料夾的電腦上啟動時，如果你的
  Econ Studio 資料夾已在 OneDrive、Google Drive、iCloud Drive 或 Dropbox 內，會詢問一次是否也在這部電腦使用。
  按「選擇資料夾…」，選擇資料夾的視窗便會在它旁邊打開。未有儲存任何工作紙時，開始畫面亦會提示前往「儲存位置」。 -->
- **Choose the language of your papers apart from the app's.** Settings → Language now has two
  choices: UI language, for buttons and menus, and Paper language, the language a new paper starts
  in (EN, 中文 or EN+中). New worksheets, 題庫 and new graphs open in it, and each paper can still be
  switched on its own.
  <!-- zh: **試卷語言可與程式介面分開設定。** 「設定 → 語言」現有兩個選項：「介面語言」決定按鈕和選單的語言，「試卷語言」決定
  新試卷的起始語言（EN、中文或 EN+中）。新工作紙、題庫和新圖表都會以此語言開啟，每份試卷仍可個別切換。 -->
- **Even out rows and columns in a table, as in Word.** Drag across some cells, then choose
  ⇕ Same height to give those rows the height of the tallest one, or ⇔ Same width to share
  those columns' width equally. Only the cells you selected change; the rest of the table stays
  where it is.
  <!-- zh: **表格可平均分配列高和欄寬，與 Word 一樣。** 拖曳選取一些儲存格，再按「⇕ 平均列高」令這些列與最高的一列同高，
  或按「⇔ 平均欄寬」令這些欄平分它們的總寬度。只有所選的儲存格會改變，表格其餘部分保持不變。 -->
- **Importing a paper also brings its header, footer and title block.** The running header and
  footer come in with their page numbers, including a different header on page 1, and the lines
  above the first question (school, title, Name and Class blanks, full marks, time allowed) become
  the paper's title block, or fill the cover of a Paper 1 or Paper 2 mock. The file's header and
  footer replace the paper type's own; tick "Keep the preset header and footer instead" to keep
  them. Anything that cannot be brought in, such as a logo or a header laid out as a table, is
  listed with a Copy button so you can type it in yourself.
  <!-- zh: **匯入試卷時一併匯入頁首、頁尾及標題區。** 每頁的頁首和頁尾連同頁碼一併匯入，包括第 1 頁不同的頁首；第一題之前的
  各行（學校、標題、姓名和班別空格、總分、時間）會成為試卷的標題區，或填入 Paper 1 或 Paper 2 Mock 的封面。檔案的頁首和頁尾
  會取代試卷類型本身的；如要保留後者，請剔選「改用預設的頁首和頁尾」。未能匯入的部分（例如標誌，或以表格排版的頁首）會連同
  「複製」按鈕列出，方便你自行輸入。 -->
- **Desktop: import scanned papers and photos of a paper.** A scanned PDF, or pictures of a paper
  (PNG or JPEG, several at once in name order), is now read page by page on your computer, with
  nothing sent anywhere: "Reading page 3 of 12", and you can stop it or carry on in another
  app while it reads. The questions then open for
  checking as any import does, with a reminder that some letters and numbers may be misread.
  Graphs, charts and photos on a scanned page come in as pictures in their question, with their
  axis labels inside the picture rather than loose in the text; tables and answer grids stay
  text. A boxed flow chart comes in as one picture too, and a graph's picture leaves out the
  full stop of the option letter beside it, specks and the edge of a caption, while keeping its
  legend box whole. A scanned answer key or marking scheme can supply the answers too, and an answer key with one
  smudged cell keeps all its other answers. A scan whose title cannot be read is named after its
  file, never after a line of answers. On the web, a scan says that the desktop app reads it.
  <!-- zh: **桌面版：可匯入掃描試卷及試卷相片。** 掃描 PDF 或試卷圖片（PNG 或 JPEG，可一次選擇多張，按檔名排序）現會在你的
  電腦上逐頁讀取，不會傳送到任何地方：畫面顯示「正在讀取第 3 頁（共 12 頁）」，亦可隨時停止，或在讀取期間轉用其他程式。讀取後題目會如其他匯入一樣供你檢查，
  並提醒部分字母和數字可能有誤。掃描頁上的圖表、統計圖和相片會以圖片匯入所屬題目，座標軸標籤留在圖片內，不會散落在文字中；表格和答案格仍為文字。方框流程圖亦會以一張圖片匯入；圖表圖片不會再夾帶旁邊選項字母的句號、污點或圖題的邊緣，而圖例方框則會完整保留。掃描的答案表或評卷參考亦可提供答案；答案表即使有一格模糊，其餘答案仍會保留。未能讀出標題的掃描檔
  會以檔案名稱命名，不會以某行答案命名。在網頁版，掃描檔會
  提示可用桌面應用程式讀取。 -->

### Changed
- **Topic names and question previews follow the language of your questions.** In 題庫, topic
  and sub-topic names and each question's preview line read in the language the questions are
  shown in (EN, 中文 or both with EN+中), not the app's, and a new worksheet made from your picks
  is named in it too. In a paper, the side panel does the same. Buttons and counts stay in the
  app's language.
  <!-- zh: **課題名稱和題目預覽跟隨題目的語言。** 在題庫中，課題及分課題名稱和每條題目的預覽文字會以題目顯示的語言呈現
  （EN、中文，或 EN+中 時兩者並列），而非程式介面的語言；以所選題目建立的新工作紙亦以此語言命名。在試卷中，側欄亦然。按鈕和數目仍跟隨介面語言。 -->
- **Table tools: the buttons marked "T" align the text in a cell, the ones with a small table
  move the table.** In the bar above the page, T⇤ T↔ T⇥ align the text in the cells you
  selected, and the arrows with a table icon move the whole table on the page. With a cell
  selected, the formatting bar no longer shows a second set of alignment arrows, so each kind
  of alignment has one place. Their tooltips say so.
  <!-- zh: **表格工具：標有「T」的按鈕對齊儲存格內的文字，帶有小表格圖示的按鈕則移動表格。** 在頁面上方的工具列中，
  T⇤ T↔ T⇥ 對齊所選儲存格的文字，而帶有表格圖示的箭咀則移動整個表格在頁面上的位置。選取儲存格時，格式工具列不再
  顯示另一組對齊箭咀，每種對齊各有一個位置。按鈕提示亦有說明。 -->

### Fixed
- **A Paper 2 booklet shows as many pages as it prints.** Answer lines now carry on to the
  next page on screen, as they do in Word, instead of moving a whole question to a new page.
  An imported 2019 Paper 2 showed 31 pages but printed 24; it now shows 24. In a Paper 2 mock
  the last dotted line of a full page also stays inside the page frame in Word.
  <!-- zh: **Paper 2 答題簿在畫面上的頁數與列印相同。** 答題線現時會如 Word 一樣延續到下一頁，而非把整條題目移到新一頁。
  匯入的 2019 年 Paper 2 以往顯示 31 頁但列印出來只有 24 頁，現時顯示 24 頁。在 Paper 2 Mock 中，Word 檔案裏整頁的最後一條虛線亦會留在頁框之內。 -->
- **Table cells line up on the page as they print.** A cell's text sits where the table
  tools' alignment buttons put it, on the page, in the PDF, in Word and when copied. A cell
  centred with the formatting bar in an older version used to show centred on the page but
  printed on the left in Word; it now shows on the left everywhere. To centre it, use the
  table tools' centre button.
  <!-- zh: **表格儲存格在頁面上的對齊與列印一致。** 儲存格文字的位置由表格工具的對齊按鈕決定，頁面、PDF、Word
  及複製的內容都一樣。在舊版本用格式工具列置中的儲存格，以往在頁面上置中，但在 Word 列印時靠左；現在各處都靠左。
  如要置中，請用表格工具的置中按鈕。 -->
- **The formatting bar's close button no longer takes a line of its own.** In a narrow
  window the close button stays at the top right of the bar, and a table cell's bar fits on
  one line again.
  <!-- zh: **格式工具列的關閉按鈕不再獨佔一行。** 視窗較窄時，關閉按鈕會留在工具列右上角，表格儲存格的工具列亦
  再次只佔一行。 -->
- **In a narrow window the table tools no longer cover the formatting bar.** When the
  formatting bar folds onto two lines, the table tools now sit below both lines instead of
  hiding the second one.
  <!-- zh: **視窗較窄時，表格工具不再遮住格式工具列。** 格式工具列摺成兩行時，表格工具現在會放在兩行之下，
  不再遮住第二行。 -->
- **A page hint no longer opens over the tools bar.** With the page scrolled under the bar,
  pointing just above it could show "Edit the footer (double-click)" on top of the bar, and a
  double-click there opened the footer. That thin gap now belongs to the bar.
  <!-- zh: **頁面提示不再蓋住工具列。** 頁面捲動到工具列下方時，指向工具列上方的空隙可能會在工具列上顯示
  「編輯頁尾（按兩下）」，在該處按兩下更會開始編輯頁尾。現在這道空隙屬於工具列。 -->
- **Headers, footers and title blocks are laid out on the page as Word prints them.** A long
  line such as "DBS Economics G11 Enhancement Class (2025-26) Assessment 1" now stays on one
  line on the page and in the PDF instead of wrapping into a narrow column, and a centred title
  stays centred beside a Name line. In the Word file, a title block line that starts in the
  middle or on the right now prints there rather than at the left margin, a line with text on
  the left and the right keeps both on one line, and two items in the same place have a space
  between them.
  <!-- zh: **頁首、頁尾和標題區在頁面上的排版與 Word 列印的一致。** 較長的一行（例如「DBS Economics G11 Enhancement
  Class (2025-26) Assessment 1」）在頁面和 PDF 中會保持在同一行，不再擠成窄窄的一欄；置中的標題在「姓名」欄旁邊仍會置中。
  在 Word 檔案中，標題區內由中間或右邊開始的一行會印在該處，不再印在左邊界；左右兩邊都有文字的一行會保持在同一行；同一位置的兩項之間會有空格。 -->
- **A page number in the title block prints the page number in the Word file, not "#".**
  It now updates with the page, as the header and footer page numbers do. Copying a worksheet
  to paste into Word now brings the title block as lines spaced with tabs, as in the Word file,
  instead of a table.
  <!-- zh: **標題區內的頁碼在 Word 檔案中會印出頁碼，不再印出「#」。** 頁碼會隨頁面更新，與頁首和頁尾的頁碼一樣。
  複製工作紙再貼到 Word 時，標題區會以 Tab 對齊的文字行貼上，與 Word 檔案一致，不再變成表格。 -->
- **Long header, footer and title block lines now break where Word breaks them.** When a line
  is too long to fit, the page shows the same words on the same lines as the printed Word file:
  a centred title stays centred, and text that no longer fits beside it moves to the next line,
  as in Word. Header and footer text is shown at the size Word prints it, not smaller. The + for
  adding words before or after a page number, a total or a fill-in line now appears only when
  you point at it, and never sits in the page margin or over other text.
  <!-- zh: **較長的頁首、頁尾和標題區行，換行位置與 Word 一致。** 一行太長放不下時，頁面上每行的字與列印出來的 Word
  檔案相同：置中的標題保持置中，旁邊放不下的文字如 Word 一樣移到下一行。頁首和頁尾的文字以 Word 列印的字號顯示，不再較小。
  在頁碼、總分或填寫橫線前後加字的「+」只會在滑鼠指向時出現，亦不會再出現在頁邊或蓋住其他文字。 -->
- **MC options side by side and label lists now paste into Word as tabbed lines, not tables.**
  When you copy a worksheet to paste into Word, options printed in one row or two columns, and
  label lists such as numbered instructions, arrive as lines lined up with tabs at the same
  places as in the Word file, so they edit like the rest of the paper.
  <!-- zh: **並排的 MC 選項和標籤列表貼到 Word 時會以 Tab 對齊的文字行出現，不再變成表格。** 複製工作紙再貼到 Word 時，
  排成一行或兩欄的選項，以及編號指示等標籤列表，會以 Tab 對齊，位置與 Word 檔案相同，編輯起來與試卷其他部分一樣。 -->
- **Title block page numbers, and header and footer spacing, now match the Word file.** A page
  number in the title block shows its real number on the page and in the PDF, counting the
  cover, instead of "#". Copying or searching a PDF no longer finds stray "+" signs from the
  editing buttons. A header with a long line that wraps now pushes the questions down on every
  page by as much as Word does, and a large-print header or title line no longer has its tops
  cut off in Word.
  <!-- zh: **標題區頁碼和頁首、頁尾的間距與 Word 檔案一致。** 標題區內的頁碼在頁面和 PDF 上會顯示實際頁碼（連封面計算），
  不再顯示「#」。在 PDF 中複製或搜尋文字時，不會再找到編輯按鈕留下的「+」。頁首有較長的一行需要換行時，每一頁的題目都會
  像 Word 一樣向下移；較大字號的頁首或標題行在 Word 中亦不會再被切去頂部。 -->
- **Adding a file to 題庫 opens on the questions you just added.** After an import saved as
  題庫 only, tag as you go now starts on the first question added, and the others from the
  file follow in their order before any other untagged question. It used to open on whichever
  untagged question happened to come first.
  <!-- zh: **把檔案加入題庫後，會打開剛加入的題目。** 匯入時選擇「只加入題庫」後，邊看邊標記會由第一條加入的題目開始，
  檔案中其餘題目按原有次序排在其他未標記題目之前。以往會打開任何一條剛好排在最前的未標記題目。 -->
- **Importing a paper reads more layouts correctly.** An MC whose option letter was
  printed without its dot ("B (1) and (4) only" between "A." and "C.") now comes in as an MC
  with four options and its answer from the key, not as a written question. Two options printed
  only a space apart ("C. (1) and (3) only D. (1), (2) and (3)") now come in as two options. A
  table in a source whose rows are labelled (a), (b), (c) now stays a table, and the question's
  real parts after it stay its parts. An MC whose options are graphs, each letter printed beside,
  over or under its graph (DSE 2021 Paper 1 Q36), now comes in with every graph under its own
  letter, from a scan, a PDF or a Word table. In a scanned marking scheme, the notes printed
  beside a question's graph, between two-column tables, now go to that question.
  <!-- zh: **匯入試卷時，更多排版能正確讀取。** 選項字母印漏了句點的 MC（例如在「A.」和「C.」之間的「B (1) and (4) only」），
  現在會匯入為有四個選項的 MC，並按答案表取得答案，不會再變成文字題。兩個選項之間只隔一個空格（例如
  「C. (1) and (3) only D. (1), (2) and (3)」）時，現在亦會分開為兩個選項。資料中以 (a)、(b)、(c) 標示各行的表格會保持為表格，
  其後題目真正的分題亦會保持為分題。選項是圖表的 MC（字母印在各圖旁邊、上方或下方，例如 DSE 2021 Paper 1 第 36 題），
  不論來自掃描檔、PDF 或 Word 表格，現在每個圖表都會放在所屬字母之下。掃描的評卷參考中，印在某題圖表旁、夾在兩欄表格之間的
  評分說明，現在會歸入該題。 -->

## 0.7.0 — 2026-10-08

### Added
- **Desktop: use the same worksheets on two computers.** In Settings → Storage location,
  choose a folder inside OneDrive, Google Drive, iCloud Drive or Dropbox, then choose the same
  folder on your other computer. Your worksheets stay on each computer and are copied through
  the folder; if one was changed on both, both versions are kept and listed under Needs attention.
  <!-- zh: **桌面版：在兩部電腦使用相同的工作紙。** 在「設定 → 儲存位置」選擇 OneDrive、Google Drive、
  iCloud Drive 或 Dropbox 內的一個資料夾，再在另一部電腦選擇同一個資料夾。工作紙會保留在每部電腦，並透過該資料夾
  互相複製；如果同一份在兩邊都有修改，兩個版本都會保留，並列於「需要處理」。 -->
- **Storage location shows the cloud folders on your computer.** Before you choose, it lists
  the ones it finds, such as OneDrive or iCloud Drive; click one to start choosing there. If
  Google Drive is missing, it tells you to install Google Drive for desktop: the website alone
  gives no folder on your computer. If you pick a folder it can't use, such as a whole drive or
  your home folder, it says why so you can choose another.
  <!-- zh: **儲存位置會顯示電腦上的雲端資料夾。** 選擇之前，會列出找到的資料夾，例如 OneDrive 或
  iCloud Drive；按一下便可從該處開始選擇。如果未有 Google Drive，會提示你安裝 Google Drive for desktop
  （電腦版）：只用網頁版不會在電腦上有資料夾。如果所選的資料夾無法使用，例如整個磁碟或個人資料夾，
  會說明原因，讓你另選一個。 -->
- **A model answer diagram now has alt text and a title.** They sit under the diagram in the
  question's panel, as they do for a question's own diagram. Choosing another template
  updates the alt text, unless you typed your own.
  <!-- zh: **參考圖表現在可設定替代文字及標題。** 兩者位於題目面板中的圖表下方，與題目本身的圖表相同。
  選擇另一個範本時，替代文字會隨之更新，除非你已自行輸入。 -->
- **Graph space: any height, set on the page.** Type any height from 6 to 40 lines beside
  the four sizes, or click the graph space on the page and drag its bottom edge. Delete
  removes it.
  <!-- zh: **作圖空間：任何高度，可直接在頁面上調整。** 除四個預設高度外，可輸入 6 至 40 行的任何高度，
  或在頁面上按一下作圖空間，再拖曳其底邊。按 Delete 可移除。 -->

### Changed
- **Messages now float in the bottom-right corner instead of pushing the page around.**
  Results such as "Copied", a restored backup, an export error or a new version to install
  appear as small cards that never move your worksheet, list or dialog. Plain results fade
  after a few seconds, and a saved file's "Show in Finder" after ten; warnings, errors and
  other buttons stay until you close them. A message inside a dialog never hides a setting:
  scroll down to reach it. An Undo leaves with its worksheet when you go Home.
  In 題庫, Clear now closes your list at once and offers Undo in the corner.
  <!-- zh: **訊息改為浮現在右下角，不再推動頁面。** 「已複製」、還原備份的結果、匯出錯誤或新版本
  提示等，會以小卡片顯示，不會移動工作紙、清單或對話框。一般結果數秒後自動消失，已儲存檔案的「在 Finder
  中顯示」則十秒後消失；警告、錯誤及其他附有按鈕的訊息會保留，直至你關閉為止。對話框內的訊息不會遮住任何
  設定，向下捲動便可看到。返回主頁時，該工作紙的「復原」會一併消失。在題庫按「清除」會即時收起清單，並在
  角落提供「復原」。 -->

### Fixed
- **The editor no longer scrolls up to leave an empty space at the bottom of the window.**
  With a long paper or marking scheme, scrolling could push the whole editor up; now only the
  page and the side panel scroll.
  <!-- zh: **編輯器不會再向上捲動，在視窗底部留下一片空白。** 試卷或評卷參考較長時，捲動可能把整個編輯器推上去；
  現在只有頁面及側欄會捲動。 -->
- **A ✦ Fill made in 題庫 in another tab is no longer lost to this tab's autosave.** If you
  had nothing unsaved here, the paper now updates to the filled version. If you did, its
  topics are kept and a message offers Reload to see the other tab's version.
  <!-- zh: **在另一分頁的題庫使用 ✦ 填寫後，不會再被此分頁的自動儲存蓋掉。** 如果此分頁沒有未儲存的修改，
  試卷會更新為已填寫的版本；如有，則保留課題，並顯示訊息讓你按「重新載入」查看另一分頁的版本。 -->
- **Tagging the questions that have no topic in 題庫 no longer shifts the topic buttons
  after your first save.** The line that shows what was saved, with Undo, now has its own
  space from the start.
  <!-- zh: **在題庫為未有課題的題目加課題時，首次儲存後課題按鈕不再移位。** 顯示已儲存內容及
  「復原」的一行，一開始便預留位置。 -->
- **The minimum wage diagram's "surplus (unemployment)" label no longer touches the
  supply curve.** A newly inserted minimum wage diagram now places the label clear of both
  curves. Diagrams already in your papers keep their labels where they are.
  <!-- zh: **最低工資圖的「過剩（失業）」標籤不再碰到供應曲線。** 新插入的最低工資圖，標籤會與
  兩條曲線保持距離。工作紙內已有的圖，標籤位置保持不變。 -->
- **Typing while your work is being saved no longer loses those last keystrokes.** An edit
  made at the very moment of an automatic save, or of Save, used to be counted as saved
  without being written. It is now saved a moment later, like any other edit.
  <!-- zh: **在自動儲存期間輸入，最後幾個字不會再遺失。** 以往在自動儲存或按「儲存」的一刻所作的
  修改，會被當作已儲存但其實未寫入。現在會在稍後一併儲存，與其他修改一樣。 -->
- **Dragging a shifted curve in a new template diagram now moves its arrow too.** In a
  diagram such as a demand shift, the arrow from D₀ to D₁ now follows when you drag either
  curve or change the size of the shift. Diagrams already in your papers keep their arrows
  where they are.
  <!-- zh: **在新插入的範本圖中拖動已移動的曲線，箭咀亦會一併移動。** 例如需求移動圖，拖動任何一條
  曲線或改變移動幅度時，由 D₀ 指向 D₁ 的箭咀會跟隨移動。工作紙內已有的圖，箭咀位置保持不變。 -->
- **Shading and marked points on a curved line now sit exactly on it, whatever the graph's
  shape.** An area or point measured along a curved line, such as a U-shaped MC, could sit
  slightly off the line, most visibly on a tall or wide graph. It now follows the line as drawn.
  <!-- zh: **無論圖表形狀如何，沿弧形曲線的陰影及標示點都會準確貼着曲線。** 沿弧形曲線（例如 U 形
  的 MC）量度的陰影或標示點，以往可能稍為偏離曲線，在較高或較闊的圖表中尤其明顯，現在會緊貼畫出的曲線。 -->

## 0.6.0 — 2026-10-04

### Added
- **Give an essay question its own answer and marking scheme.** A structured question with
  no parts, such as a long essay, now takes a teacher answer and marking points, level
  descriptors and effective communication, as a part does. They print in the teacher
  version and the marking scheme, never in the student paper, and you can type them on
  the page in either.
  <!-- zh: **論述題可加入答案及評分方案。** 沒有分題的結構題（例如長篇論述題）現在可以像分題
  一樣加入教師答案、評分要點、等級描述及有效溝通。這些內容會印在教師版和評卷參考，不會出現在
  學生版，並可在任何一個版本的頁面上直接輸入。 -->
- **Lay out the marking scheme your way, or like an HKEAA one.** In the Marking scheme view,
  the Layout tab offers two styles: Classic (as before) and HKEAA style, with the MC key as a
  Question No. and Key table, a Marks column headed on every page, the notation legend and a
  note for markers. You can then switch the MC and long-question layouts, show question
  stems, MC explanations and totals for each question, section or the whole paper, and type
  your own title and subtitle on the page. The layout is saved with the paper, and Word, PDF
  and Copy for Word all follow it. Papers you have already made keep their key exactly as
  it was.
  <!-- zh: **按你的需要或仿照 HKEAA 編排評卷參考。** 在評卷參考檢視中，「版面」分頁提供兩種樣式：
  經典（與以往相同）和 HKEAA 評卷參考：MC 答案以「題號、答案」表格列出，每頁有分數欄，並附評分
  符號說明及閱卷聲明。你可再切換 MC 和長題目的版面，顯示題幹、MC 解說，以及每題、每部分或全卷
  的總分，並可直接在頁面上輸入自己的標題和副標題。版面會隨工作紙儲存，Word、PDF 和「複製到
  Word」都會跟從。已製作的工作紙，評卷參考保持原樣。 -->
- **Hand out suggested answers, or mark from a detailed table.** The Layout tab has two more
  styles. Suggested answers is a handout for students after the test: the answers, model
  diagrams and your marking points as plain bullets, with no marking notation, levels or
  notes for markers, and its Word file is named "Suggested answers". Detailed table lays out
  each long question as a Question, Answer, Marks and Guidance table that repeats its
  heading on every page, with levels in a table of their own, and MC answers with why the
  other options are wrong.
  <!-- zh: **派發參考答案，或以詳細表格評卷。** 「版面」分頁新增兩種樣式。「參考答案」供測驗後派發
  給學生：只列出答案、示範圖表及以要點列出的評分要點，不含評分符號、等級描述或閱卷備註，Word
  檔案名稱為「參考答案」。「詳細表格」以「題號、答案、分數、評分指引」表格列出每道長題目，每頁
  重複表頭，等級描述另列一表，MC 答案附其他選項錯誤的原因。 -->
- **Choose your own wording for terms the EDB glossary lists more than one way.** In
  Settings, Translation terms lists every such term, for example 本地生產總值 or
  國內生產總值 for GDP, and 總支出 or 總開支. Pick the one you write: AI translation and
  Check terms follow it, and the other listed wordings still count as correct. A choice
  can also apply to related terms, such as real GDP.
  <!-- zh: **為 EDB 詞彙表列出多於一種譯法的用語選擇你慣用的寫法。** 在「設定」的「翻譯用語」
  中列出所有這類用語，例如 GDP 的本地生產總值或國內生產總值，以及總支出或總開支。選擇你慣用的
  一種，AI 翻譯和檢查用詞就會跟從，其他列出的譯法仍然算作正確。你亦可把選擇同時用於相關用語，
  例如實質本地生產總值。 -->
- **Add your own translations and terms.** On any term in Settings, Translation terms,
  "Add my own…" adds a wording the EDB glossary does not list, and "Add a term" adds a term
  it does not have (with its abbreviation, such as ESG). Translation and Check terms use
  them like EDB terms. Export CSV keeps a copy or shares a department list, Import CSV shows
  what will change before you merge or replace, and backups include them.
  <!-- zh: **加入你自己的譯法和用語。** 在「設定」的「翻譯用語」中，任何用語都可按「加入我的譯法…」
  加入 EDB 詞彙表沒有列出的譯法；「加入用語」則可加入詞彙表沒有的用語（連縮寫，例如 ESG）。
  翻譯和檢查用詞會像使用 EDB 用語一樣使用它們。「匯出 CSV」可保留副本或分享科組的用語表；
  「匯入 CSV」會先顯示將有的改動，讓你選擇合併或取代。備份亦會包括這些用語。 -->
- **See, edit and print the marking scheme on screen.** Marking scheme now sits beside
  Student and Teacher. It shows the answer key on its own pages: the MC grids (one per
  version), every answer, model diagram and marking point. Click any answer or marking
  point and type, here or in the Teacher version; both show the same text. Export opens on
  the answer key from this view, and PDF now prints it.
  <!-- zh: **在畫面上查看、編輯和列印評卷參考。** 「學生版」和「教師版」旁新增「評卷參考」，
  把答案頁獨立成頁顯示：MC 答案表（每個版本一個）、所有答案、參考答案圖表和評分要點。按任何
  答案或評分要點即可輸入，在這裡或教師版修改都一樣，兩邊顯示同一段文字。在此畫面按「匯出」
  會預設評卷參考，亦可列印為 PDF。 -->
- **Preview a diagram while you draw it.** The drawing canvas has its own Edit | Preview
  switch, like the worksheet's. Preview shows the whole diagram exactly as it prints, with
  no handles, rings or hints over it, and Edit brings your tool and selection back. If the
  diagram has an answer drawn on it, switch between Student and Teacher to see each
  version; the page keeps its own setting.
  <!-- zh: **繪圖時可預覽圖表。** 繪圖畫布現有自己的「編輯 | 預覽」切換，與工作紙的一樣。
  預覽會顯示與列印完全相同的整幅圖表，不會有控點、圓圈或提示；按「編輯」即可回到原來的
  工具和所選項目。如圖表上已繪製答案，可在學生版和教師版之間切換，查看兩個版本；頁面本身
  的設定不會改變。 -->
- **Draw the answer on the question's own diagram.** In the drawing canvas, turn on Draw
  answer and draw the model answer (a PPF, a new curve, a labelled point) on the same axes
  the students get. It prints in red in the Teacher version and the answer key, and the
  Student version shows the blank diagram. Any element can be switched with Answer
  (teacher only).
  <!-- zh: **直接在題目的圖表上繪製答案。** 在繪圖畫布開啟「繪製答案」，便可在學生所用的
  同一組座標軸上畫出參考答案（例如生產可能曲線、新曲線或標示點）。答案會以紅色印在教師版
  和答案頁，學生版則只顯示空白圖表。任何元素都可用「答案（只限教師版）」切換。 -->
- **What's new in 繁體中文.** With the interface in 繁體中文, What's new shows every
  release's notes in Hong Kong Chinese, with its headings and dates in Chinese too.
  <!-- zh: **最新功能有繁體中文版。** 介面設定為繁體中文時，「最新功能」會以香港中文
  顯示每個版本的更新說明，標題和日期亦會以中文顯示。 -->
- **Settings → Language 語言: use Econ Studio in 繁體中文.** Choose English or 繁體中文
  for buttons, menus and dialogs, in the words Hong Kong teachers use (PDF, MCQ and
  Paper 1 stay in English). Worksheets print exactly as you wrote them in either
  language. The whole interface is translated, What's new included; only error text
  from an AI service stays in English.
  <!-- zh: **設定 → 語言：以繁體中文使用 Econ Studio。** 按鈕、選單和對話框可選英文或繁體中文，
  用語貼近香港教師慣用的說法（PDF、MCQ 和 Paper 1 保留英文）。不論用哪種語言，
  工作紙的列印效果都與你所寫的完全一致。整個介面均已翻譯，包括「最新功能」；只有 AI 服務
  傳回的錯誤訊息保留英文。 -->
- **Graphs 圖表庫: draw a graph once and keep it.** Open Graphs from the start screen,
  start from a template or blank axes, and draw on the full page. Graphs save as you work,
  sit in your backups, and copy straight into Word at their printed size, or download as
  a PNG.
  <!-- zh: **圖表庫：圖表畫一次便可保留。** 在開始畫面開啟圖表庫，由範本或空白座標軸開始，
  在整頁上繪圖。圖表會隨你操作自動儲存，包含在備份內，可按列印大小直接複製到 Word，
  也可下載為 PNG。 -->
- **Put your saved graphs into questions.** Diagram ▾ has a My graphs tab beside the
  templates: pick one and a copy goes into the question. From a graph, Use in a worksheet…
  adds it to any question (or a new one) and opens the worksheet there. A diagram's panel
  has Save to Graphs to keep it for later. Each copy is independent, so changing one
  never changes another.
  <!-- zh: **把儲存的圖表放進題目。** 圖表 ▾ 在範本旁多了「我的圖表」分頁：選一個，副本便會放進
  題目。在圖表頁按「用於工作紙…」，可把它加到任何題目（或新題目），並直接在該處開啟
  工作紙。圖表的面板有「儲存到圖表庫」，方便日後再用。每個副本互相獨立，改動其中一個
  不會影響其他。 -->
- **Pie charts, flow charts and forum figures in Graphs too.** New graph offers every
  template, and each is edited on the Graphs page the way it is in a worksheet: slices,
  boxes and arrows, speech bubbles. Save to Graphs, My graphs and Download PNG work for
  all of them. ⌘Z no longer changes the graph while Use in a worksheet… is open.
  <!-- zh: **圖表庫也支援圓形圖、流程圖和論壇圖。** 「新增圖表」提供所有範本，編輯方式與在工作紙
  中相同：扇形、方框和箭頭、對話氣泡。「儲存到圖表庫」、「我的圖表」和「下載 PNG」
  均適用於全部圖表。開啟「用於工作紙…」時，⌘Z 不再改動圖表。 -->
- **A proper welcome on first launch.** With nothing saved yet, the start screen shows
  the four kinds of paper as pictures of the page each one prints. Click one to name it
  and start, or open a file or restore a backup you already have.
  <!-- zh: **首次啟動有親切的歡迎畫面。** 尚未儲存任何內容時，開始畫面會以圖片顯示四種試卷
  各自列印出來的頁面。按一下其中一種，為它命名即可開始；也可開啟現有檔案或還原備份。 -->
- **Econ Studio opens with a short animation of its mark**: the axes, demand and supply
  draw in and meet at the equilibrium, then the mark settles into its place on the start
  screen. Click or press any key to skip it. It plays once per session and respects
  Reduce motion.
  <!-- zh: **Econ Studio 啟動時有一段標誌短動畫**：座標軸、需求線和供應線逐一畫出，相交於均衡點，
  然後標誌就位於開始畫面。按一下或按任何鍵可略過。每次使用只播放一次，並會遵從
  「減少動態效果」設定。 -->
- **Tag questions with DSE topics.** Pick a topic (A–J and the electives, or your own
  free tag) in the Edit panel. Tags never print. A free tag can't look like a topic code
  (such as "K" or "C.ped"), contain "::" or start with "@"; those are kept for topics.
  <!-- zh: **以 DSE 課題標記題目。** 在編輯面板選擇課題（A 至 J 及選修單元），或自訂標籤。
  標記不會列印。自訂標籤不可與課題代碼相似（例如「K」或「C.ped」），不可包含「::」，
  也不可以「@」開頭，這些保留給課題使用。 -->
- **Tag each part of a long question with its own topic and 題型.** Click a part on the
  page to tag it; a sub-part can follow its part or have its own. Click the stem to see
  every part's topics at once, which parts have none yet, and "Add to every part". With a
  topic chosen in the 題庫 tab, a long question says which part tests it.
  <!-- zh: **長題目的每個分題可各自標記課題和題型。** 在頁面上按一下分題即可標記；子分題可跟隨
  所屬分題，也可自行標記。按一下題幹，可一覽各分題的課題、尚未標記的分題，以及
  「加入所有分題」。在題庫分頁揀選課題後，長題目會指出哪個分題考核該課題。 -->
- **Say which classes sat a paper, and when.** In Setup, add the classes (type 5A and press
  Enter or a comma after each) and the date it was sat. The question bank counts a paper as used only once it names a
  class, and knows that 4A last year and 5A this year are the same students, so "not used
  with" follows a year group up the school (shown as DSE 2027 and so on). Tagging or
  correcting an old paper no longer makes it look used this year.
  <!-- zh: **記錄哪些班別考過試卷及考試日期。** 在頁面設定中加入班別（輸入 5A 後按 Enter 或逗號，
  逐個加入）和考試日期。題庫只會把已註明班別的試卷計作已使用，並明白去年的 4A 與
  今年的 5A 是同一班學生，因此「未曾用於」會隨年級升上去計算（顯示為 DSE 2027 等）。
  為舊試卷加標記或更正，也不會再令它看似今年已使用。 -->
- **Copy questions to a question bank from the outline.** Use a question's ⋯ menu to copy it to a bank (or start a new one); after you improve a question, "Update bank copy" refreshes the bank's version, and "Treat as a new question" cuts a copy loose from its origin (it explains what that means before it does anything, and one Undo reverses it). A new bank asks for its name, and the list of banks tells two alike apart. A bank that already has the question says so instead of taking a second copy, and offers "Update bank copy" when your version differs.
  <!-- zh: **從大綱把題目複製到題庫。** 用題目的 ⋯ 選單把它複製到題庫（或建立新題庫）；改良題目後，
  「更新題庫副本」會刷新題庫中的版本，而「視為新題目」會使副本脫離原題（動手前會先解釋
  其意思，一次復原即可還原）。新題庫會先詢問名稱，題庫清單也會分辨相似的題庫。
  題庫已有該題時，會直接告知而不重複收錄；若你的版本有分別，則提供「更新題庫副本」。 -->
- **Question bank 題庫, its own screen**: open it from the start screen to see every
  question from your worksheets as topic cards (how many of each, and which topics are
  thin) under a coverage bar across the topics. Open a topic to read its questions one by one at print size, in English, 中文 or
  both, Student or Teacher version, with the list grouped by sub-topic (hide it for more
  room; Tab reaches the list, and the arrow keys move through it). Each question shows its own number from its paper, and the Filter button counts the filters that are on. Tick questions to make a new worksheet from them or add them to the worksheet
  you had open last (if you have not opened one yet, only a new worksheet is offered).
  Adding skips any question that worksheet already has ("Skipped 1 already in this
  paper") and opens it at the new questions, highlighted, with one Undo for the lot.
  Picks stay in a list you can reorder (drag, or Alt+↑ ↓), put MCQ before LQ in one click,
  or trim, with the count, marks and MCQ/LQ split as you go. The list keeps while you open
  a question in its worksheet, go Home or reload the page, and empties once the questions
  are in a worksheet.
  Topics show by name, in English and 中文 ("Law of demand 需求定律"), never as a code.
  Each question in the list says which worksheet it lives in and its number, so copies and
  questions that start alike read apart, and an edited version says what it changed.
  Search finds questions by the name of their worksheet too (type "Mock 2026"). Each topic
  card's bar is drawn to scale, so a topic with one question looks like one.
  Untagged questions get a quick tagging mode: press 1 to 6 to pick a suggested topic,
  Enter to save and see the next. Pressed the wrong key? Backspace, ⌘Z or Undo brings the
  last question back with its topic taken off. Open any question right where it sits in its worksheet,
  and come back to the same place in the bank. ← Home takes you back.
  A long question shows which part tests the topic you are browsing ("Part (b) tests
  this"), and that part is highlighted on the paper. A question on two sub-topics is listed
  under both, each saying where else it is, and its topics show part by part.
  <!-- zh: **題庫：獨立的畫面**，從開始畫面開啟，即可看到你所有工作紙的題目，以課題卡片顯示
  （每個課題有多少題、哪些課題偏少），課題上方有覆蓋率長條。開啟課題後，可按列印
  大小逐題細閱，語言可選英文、中文或雙語，亦可切換學生版或教師版；清單按子課題分組
  （可收起以騰出空間；按 Tab 可進入清單，以方向鍵移動）。每題會顯示它在試卷中的
  題號，「篩選」按鈕會顯示已啟用的篩選數目。勾選題目即可建立新工作紙，或加到你上次
  開啟的工作紙（若你尚未開啟過，則只提供新工作紙）。加入時會略過該工作紙已有的題目
  （「已略過 1 條已在這份工作紙內的題目」），並在新題目處開啟、加上高亮，一次復原即可
  全部撤回。所選題目會保留在清單中，可重新排序（拖曳，或按 Alt+↑ ↓）、一鍵把 MCQ 排在
  LQ 之前，或刪減，同時顯示題數、分數及 MCQ／LQ 比例。你開啟某題所屬的工作紙、返回
  主頁或重新載入頁面時，清單都會保留；題目放進工作紙後，清單才會清空。
  課題以名稱顯示，附英文和中文（「Law of demand 需求定律」），不會只顯示代碼。
  清單中每題都會註明所屬工作紙和題號，因此副本和開頭相近的題目也能分辨；經編輯的版本
  會說明改了甚麼。搜尋也可按工作紙名稱找題目（輸入「Mock 2026」）。每張課題卡片的長條
  按比例繪畫，所以只有一題的課題看起來就只有一題。
  未標記的題目有快速標記模式：按 1 至 6 選擇建議的課題，按 Enter 儲存並看下一題。
  按錯鍵？按 Backspace、⌘Z 或「復原」，即可取回上一題並取消它的課題。可直接在工作紙
  中該題所在位置開啟任何題目，之後返回題庫的同一位置。按 ← 主頁即可返回。
  長題目會顯示哪個分題考核你正在瀏覽的課題（「分題 (b) 考核此課題」），該分題在試卷上
  亦會高亮。涉及兩個子課題的題目會在兩處都列出，並各自註明另一處；其課題也會逐分題顯示。 -->
- **題庫 tab in the editor**: find questions from your other worksheets by words, topic,
  type or marks and drag copies onto the page, or Fill a set by topic after the question
  you click, preferring ones your class has not seen. The list and Fill start on what your
  paper takes (MCQs on a Paper 1, LQs on a booklet or LQ worksheet, both on a classroom
  worksheet); add another type anyway and a short note says so. The new questions are
  highlighted on the page, and one Undo takes the whole set back out. Each question shows
  the worksheet it comes from on a line of its own, and two worksheets with the same name
  are told apart by date.
  <!-- zh: **編輯器中的題庫分頁**：按文字、課題、類型或分數，從其他工作紙找題目，並拖曳副本到
  頁面上；或在你按著的題目之後，按課題「填入」一組題目，並優先選擇班別未見過的。
  清單和「填入」會按你的試卷類型預設（Paper 1 用 MCQ，試題答題簿或 LQ 工作紙用 LQ，
  課堂工作紙兩者皆用）；仍可加入其他類型，並有簡短提示。新題目會在頁面上高亮，
  一次復原即可整組移除。每題會在獨立一行顯示來源工作紙，同名的工作紙以日期區分。 -->
- **Drag a question from the 題庫 tab onto the page.** While you drag, the page shows the
  result before you let go: the question sits where it would land, the questions after it
  renumber and the pages re-flow. Let go to insert it (one Undo takes it out); press Esc or
  let go off the page and nothing changes. Dragging replaces the Insert button; from the
  keyboard, Tab to the list, move with the arrow keys and press Enter to add a question after
  the one you clicked. On a small screen (1024 wide) the page now sits beside the sidebar
  instead of under it, so all of it takes the drop, and the page thumbnails show where the
  question will land.
  <!-- zh: **把題庫分頁的題目拖到頁面上。** 拖曳時，頁面會在你放開前預覽結果：題目放在落點位置，
  之後的題目重新編號，頁面重新編排。放開即插入（一次復原可撤回）；按 Esc 或在頁面外放開
  則不會有任何改變。拖曳取代了「插入」按鈕；用鍵盤時，按 Tab 進入清單，以方向鍵移動，
  再按 Enter，即可在你按著的題目之後加入題目。在小屏幕（1024 闊）上，頁面現在位於
  側邊欄旁而非下方，整頁都可接收拖放，頁面縮圖亦會顯示題目將放在哪裡。 -->

- **Your own 題型 (Patterns) in the question bank.** Inside a sub-topic, file questions
  under the kinds of question you set, such as "Calculate PED from a change in TR". Pick
  one or type a new name while you set a question's topic, in the bank or the Edit panel;
  MCQ and LQ keep separate lists. Typing part of a name and pressing Enter picks the
  existing 題型 (use the arrow keys to choose another, or New), a name close to one you
  already have is pointed out, and a new 題型 is kept even if you cancel the dialog. Set
  topic on selected questions can also clear a 題型, or remove only the 題型 and keep the
  sub-topic, for questions of any type. The bank groups each sub-topic's questions by 題型,
  filters by one, and counts them on the topic cards. The 題型 Patterns page lists them
  all and renames, merges or deletes one in every worksheet at once. They come with your
  backup and never print.
  <!-- zh: **在題庫自訂題型。** 在子課題內，按你設定的題目種類歸類題目，例如「由總收入變化
  計算 PED」。設定題目課題時（在題庫或編輯面板），可揀選現有題型或輸入新名稱；MCQ 和 LQ
  各有獨立清單。輸入部分名稱後按 Enter 會選用現有題型（用方向鍵選其他項目，或選
  「新增」），與現有名稱相近的會提示，即使你取消對話框，新題型也會保留。「設定課題…」
  亦可清除題型，或只移除題型而保留子課題，適用於任何類型的題目。題庫會按題型為
  每個子課題的題目分組、按題型篩選，並在課題卡片上計算數目。「題型」頁面列出全部題型，
  並可一次過在所有工作紙重新命名、合併或刪除。題型會包含在備份內，不會列印。 -->
- **✦ AI in the question bank.** On a topic's page, ✦ AI fills in missing 中文 or English
  for the question on screen, the questions in your list, or every question shown. Check
  terms (free, no key needed) finds terms that differ from the EDB glossary and replaces
  them. A question used in several worksheets changes in every copy that says the same
  thing, so the bank still shows it once; a copy you have edited, a paper hidden from the
  bank and a paper in Trash are left as they are. Up to 20 questions start straight away;
  more asks first and says roughly how long it takes, and Stop keeps what is done. What
  changed is highlighted in the list and on the paper, ‹ › steps through it, and Undo all
  puts it back. The Filter has a new Language choice: Missing 中文 or Missing English.
  <!-- zh: **題庫內的 ✦ AI。** 在課題頁面，✦ AI 可為畫面上的題目、清單中的題目或所有顯示的題目
  補上缺少的中文或英文。「按 EDB 詞彙表檢查用詞」（免費，無需 API key）會找出與 EDB
  詞彙表不同的用詞並加以替換。多份工作紙共用的題目，會在每個內容相同的副本中一併更改，
  因此題庫仍只顯示一次；你已編輯的副本、題庫中隱藏的試卷和垃圾桶中的試卷則維持不變。
  最多 20 條題目會立即開始；更多則會先詢問，並說明大約需時，按「停止」會保留已完成的部分。
  更改的內容會在清單和試卷上高亮，‹ › 可逐項查看，「全部復原」可還原。篩選新增「語言」
  選項：缺少中文或缺少英文。 -->
- **Choose where your export is saved.** In Chrome and Edge, exporting a worksheet, the
  worksheet file or a backup now asks where to save it, as the desktop app does. Exporting
  several files at once (Student and Teacher, versions A, B and C, or the answer key too)
  asks for one folder instead of once per file, and never replaces a file already there.
  Firefox and Safari still save to your Downloads folder.
  <!-- zh: **自選匯出檔案的儲存位置。** 在 Chrome 和 Edge 中，匯出工作紙、工作紙檔案或備份時，
  現在會詢問儲存位置，與桌面版相同。一次匯出多個檔案（學生版和教師版、A、B、C 卷，
  或連同答案頁）時，只需選一次資料夾，不用逐個檔案詢問，也不會覆蓋已有的檔案。
  Firefox 和 Safari 仍會儲存到「下載」資料夾。 -->
- **Sections where students answer any ONE question.** Select a section and set Candidates
  answer to "Any 1 of 2" (or any number). The section's marks, the paper's full marks, the
  time estimate, the paper check and the answer key total then count only the questions a
  student can choose, not all of them. A section can also have its own target marks, which
  the paper check compares against.
  <!-- zh: **可設定「任選一題」的部分。** 選取一個部分，把「考生須作答」設為「2 題中任選 1 題」
  （或任何題數）。該部分的分數、全卷總分、估計時間、試卷檢查和答案頁的總分，便只計算學生
  可選作答的題目，而不是全部題目。每個部分亦可設定自己的目標分數，試卷檢查會加以比較。 -->
- **Choose where your list goes in the question bank.** Above the list of questions,
  "Adding to" names the paper your list will go into, and you can switch it to any of your
  worksheets, or to a new classroom worksheet, Paper 1 or Paper 2. Questions that paper
  already holds read "Already in this paper", with their number. A new Paper 1 or Paper 2
  puts each question in the section for its type, before END OF PAPER.
  <!-- zh: **在題庫中選擇清單要加到哪裏。** 題目清單上方的「加入至」會列出清單將加到的試卷，
  你可以改為任何一份工作紙，或新增課堂工作紙、Paper 1 或 Paper 2。該試卷已有的題目會標示
  「已在此工作紙」及題號。新增的 Paper 1 或 Paper 2 會把每條題目放到其題型所屬的部分，並放在
  END OF PAPER 之前。 -->
- **Topic suggestions from the question's own words.** When you tag questions one at a
  time in the question bank, the first suggestions now come from economics terms in the
  question itself, in English or 中文 (a price ceiling suggests Market intervention), read
  with the EDB glossary on your computer, no AI key needed. They are underlined with dots,
  and pointing at one shows the terms that found it.
  <!-- zh: **按題目字詞建議課題。** 在題庫逐題標記課題時，最先的建議現在來自題目本身的經濟學
  詞語，英文或中文皆可（例如「價格上限」會建議「市場干預」）。建議以本機的教育局詞彙表判斷，
  毋須 AI 金鑰。這些建議以虛線底線標示，將游標移到上面便會顯示找到的詞語。 -->
- **Seven more diagram templates, so every diagram the marking schemes ask for starts from
  one.** Monopoly with a U-shaped MC, unitary elastic demand (a curved D where the revenue
  gain equals the loss), a tax's underproduction (MB above MC at Q₁), revenue net of a tax,
  an interest rate change as a movement along Md, a smaller ceiling DWL after demand falls,
  and growth with trade, where the CPF moves out with the PPF. In the PPF trade templates,
  consumption C now sits above A (the same amount of X as before trade) and the gain from
  trade is marked. Points on a curved line now sit exactly on the line you see.
  <!-- zh: **新增七個圖表範本，評分參考要求的每種圖表都有範本可用。** U 形邊際成本的壟斷、單一
  彈性需求（曲線 D，收入增加等於減少）、稅項引致的生產不足（在 Q₁ MB 高於 MC）、扣除稅款後的
  收入、利率變動即沿 Md 移動、需求下降後較小的價格上限效率損失，以及經濟增長與貿易（CPF 隨 PPF
  外移）。在 PPF 貿易範本中，消費點 C 現位於 A 的正上方（X 的數量與貿易前相同），並標示貿易得益。
  位於曲線的點現在與你看到的曲線完全吻合。 -->

### Changed
- **The paper check now warns when a marking scheme does not add up.** Before you export,
  it lists the questions whose marking scheme awards a different total from the marks
  printed on the paper. Before, you only saw this in the question's marking scheme panel.
  <!-- zh: **試卷檢查現會提示評分方案總分不符。** 匯出前，試卷檢查會列出評分方案總分與試卷印出
  分數不同的題目。以往只在該題的評分方案面板才看得到。 -->
- **A larger Settings window.** Settings now fills most of your screen, so Translation
  terms shows far more terms at once and the import preview has room to breathe. On a
  big monitor it stops growing at a comfortable size.
  <!-- zh: **「設定」視窗更大。** 「設定」現在佔用大部分屏幕，「翻譯用語」可一次顯示更多
  用語，匯入預覽亦更寬裕。在大屏幕上，視窗到了合適大小便不再放大。 -->
- **One New worksheet button on the start screen.** It opens a gallery of the four kinds
  of paper, drawn as the page each one prints, with the kind you made last already
  chosen. The Question bank now sits under Library, with room to spare on a small screen.
  <!-- zh: **開始畫面只有一個「新增工作紙」按鈕。** 按下後會開啟圖庫，顯示四種試卷，每
  種都畫成印出來的頁面樣子，並已預先選好你上次建立的類型。題庫現在放在資源庫之
  下，小屏幕上也有足夠空間。 -->
- **The Edit panel shows which row matches what you clicked.** Click a stem, a statement,
  an option, a table cell, a picture or a part of a long question on the page, and its row
  in the Edit panel lights up in blue with a brief glow, so you can see where to change
  its settings.
  <!-- zh: **編輯面板會標示你點選的是哪一行。** 在頁面上點選題幹、陳述、選項、表格儲存
  格、圖片或長題目的某一分題，編輯面板中對應的一行會以藍色亮起並短暫發光，讓你
  知道在哪裏更改設定。 -->
- **The "Double-click text to edit" tip is a small pop-up over the page.** It no longer
  takes a whole row under the page or covers the zoom control, and the page does not
  move when it goes. On a smaller screen it stays on two lines. Scrolling to the end of a
  document also no longer runs on past the last page.
  <!-- zh: **「按兩下文字即可編輯」的提示變成浮在頁面上的小提示框。** 它不再在頁面下方
  佔用一整行，也不會蓋住縮放控制，提示消失時頁面亦不會移動。在較小的屏幕上，提示會分
  兩行顯示。捲動到文件末端時也不會再多捲過最後一頁。 -->
- **The Add Question menu says where each type goes**: "in Section A" or "in Section B",
  instead of a heading cut off mid-word.
  <!-- zh: **「插入題目」選單會說明每種題型放在哪裏**：「在 Section A」或「在 Section B
  」，不再出現被截斷的標題。 -->
- **A tidier question panel.** The Add row (Text, Table, Image, Diagram, Source) fits on
  one line, and empty paragraphs simply say "Empty".
  <!-- zh: **更整潔的題目面板。** 新增一行（文字、表格、圖片、圖表、來源）可排在同一行
  ，空白段落只顯示「空白」。 -->
- **HKEAA wording on new exam papers.** New Paper 1 and Paper 2 mock papers end with
  試卷完 and say 選答一題, and AI translation writes END OF PAPER as 試卷完. Papers you
  already saved keep their own wording.
  <!-- zh: **新的試卷採用 HKEAA 用語。** 新建的 Paper 1 和 Paper 2 Mock 試卷以「試卷完
  」作結，並標示「選答一題」；AI 翻譯會把 END OF PAPER 譯作「試卷完」。已儲存
  的舊試卷保持原有用語。 -->
- **A new question looks calmer on the page.** Only the question text keeps the blue
  "Double-click to add" prompt; empty options, parts and captions show a short grey
  "Add English" or "Add 中文" instead. Prompts still never print or export.
  <!-- zh: **新題目在頁面上更清爽。** 只有題目文字保留藍色的「按兩下以加入」提示；空的
  選項、分題和圖說則改為較短的灰色「加入英文」或「加入中文」。這些提示一律不會
  列印或匯出。 -->
- **A tidier top bar with more room for the worksheet's name.** The summary chip shows
  marks and pages (point at it for the full count of each question type), and saving is
  a small dot: point at it to see when your changes were saved. It only says something
  in words if your changes could not be saved.
  <!-- zh: **更整潔的頂部列，工作紙名稱有更多空間。** 摘要標籤顯示分數和頁數（指向它可
  查看各題型的題數），儲存狀態改為一個小圓點：指向它可查看上次儲存修改的時間。
  只有在修改無法儲存時，才會用文字提示。 -->
- **Dialogs say when there is more below.** Export, Settings, Setup and New worksheet
  show "More below" when a setting is out of view; click it to scroll. In Export, the two
  version choices are now "Student or teacher copy" and "Shuffled versions". In AI
  settings, the model list shows each model's name in full with its details underneath.
  <!-- zh: **對話框會提示下方還有內容。** 匯出、設定、頁面設定和新增工作紙的對話框，在
  有設定不在視野內時會顯示「下方還有內容」，按一下即可捲動。在匯出中，兩個版本
  選項現在叫「學生版或教師版」和「選項亂序版本」。在 AI 設定中，模型清單會完整
  顯示每個模型的名稱，細節放在下方。 -->
- **A tidier start screen on smaller laptops.** Worksheet previews are one steady size
  however many you have, the search, filter, order and view controls fit on one line at
  1024 pixels wide, and What's new, Send feedback and Back up now stay easy to read at
  the bottom of the left panel.
  <!-- zh: **較小的手提電腦上，開始畫面更整齊。** 無論有多少份工作紙，預覽大小都一致；
  搜尋、篩選、排序和檢視控制項在 1024 px 闊度下可排在同一行；左側面板底部的「
  最新功能」、「意見回饋」和「立即備份」也保持清晰易讀。 -->
- **A new worksheet asks for its name first**, so it no longer appears as Untitled in
  your list. The name is for filing and the file name, and does not print on the paper.
  A duplicated worksheet is now listed as "(copy)" of that name.
  <!-- zh: **新增工作紙時先輸入名稱**，所以不會再在清單中顯示為「未命名」。名稱用於歸檔
  和檔案名稱，不會印在試卷上。建立副本的工作紙會顯示為該名稱的「（副本）」。 -->
- **A worksheet made from the question bank is named after its topic** (or "Questions
  from bank" when the questions cover several topics) instead of Untitled. Like any new
  worksheet, it prints no title until you type one.
  <!-- zh: **由題庫建立的工作紙以課題命名**（題目涵蓋多個課題時，則命名為「Questions fr
  om bank」），不再是「未命名」。與其他新工作紙一樣，在你輸入標題前不會印出標
  題。 -->
- **The app is now called Econ Studio (經濟備課室).** Your worksheets, settings and saved
  keys carry over unchanged. On Windows, updating replaces Econ Worksheet with Econ Studio
  in the Start menu; pin it to the taskbar again if you had pinned it. On a Mac, the app
  renames itself from Econ Worksheet to Econ Studio the first time it opens after the
  update, so Finder, Launchpad and Spotlight show the new name. If you already have both,
  they are the same app with the same worksheets: move Econ Worksheet to the Bin.
  <!-- zh: **本應用程式現在叫 Econ Studio（經濟備課室）。** 你的工作紙、設定和已儲存的 
  API key 原封不動地保留。在 Windows 上，更新後「開始」功能表中的 Econ Workshe
  et 會換成 Econ Studio；如果你曾把它釘選在工作列，請重新釘選。在 Mac 上，更新
  後第一次開啟時，應用程式會自行由 Econ Worksheet 改名為 Econ Studio，Finder、
  Launchpad 和 Spotlight 都會顯示新名稱。如果兩個都有，它們其實是同一個應用程
  式，工作紙也相同：把 Econ Worksheet 移到垃圾桶即可。 -->
- **The ⋯ menu no longer has "Worksheets…".** Click the app mark at the top left to go back to your worksheets.
  <!-- zh: **「⋯」選單不再有「工作紙…」。** 按左上角的應用程式標誌即可返回你的工作紙
  。 -->
- **Settings is easier to find.** Its gear now sits in the top-right corner of the start
  screen and the question bank. In a worksheet, Settings is still in the ⋯ menu.
  <!-- zh: **設定更容易找到。** 設定的齒輪圖示現在位於開始畫面和題庫的右上角。在工作紙
  中，設定仍在「⋯」選單內。 -->
- Start screen rows and saved worksheets now highlight on hover without the blue side bar.
  <!-- zh: 開始畫面的列和已儲存的工作紙，指向時會變色，不再出現藍色側邊條。 -->
- **See and test your saved AI keys.** Settings › AI & translation now starts with "Your
  keys": each saved key with its provider, only its last 4 characters shown, which one is
  in use, and a Test button that checks it any time. Providers with a key say "Key saved",
  and the key panel is shorter.
  <!-- zh: **查看並測試已儲存的 AI key。** 設定 › AI 與翻譯現在以「你的 API key」開始
  ：列出每個已儲存的 key 及其供應商，只顯示最後 4 個字元，並標明正在使用的一個
  ，另有「測試」按鈕，隨時可檢查。已有 key 的供應商顯示「已儲存 API key」，key
   面板也縮短了。 -->
- **Plainer wording in messages and hints.** Hints, notices and error messages now use
  short sentences instead of long dashes.
  <!-- zh: **訊息和提示的用字更簡潔。** 提示、通知和錯誤訊息現在用短句，不再用長破折號
  。 -->
- **Question bank: one action per question.** Reading a question, you now see only "Open
  in worksheet". To add questions to your last worksheet, tick them and use the bar at the
  bottom.
  <!-- zh: **題庫：每條題目只有一個操作。** 閱讀題目時，現在只會看到「在工作紙中開啟」
  。要把題目加入你最近的工作紙，請剔選題目，再使用底部的操作列。 -->
- **Question bank: one set of topics per question.** Changing a question's topics in the
  bank, or in the Edit panel of a worksheet, now changes every copy of it in your other
  worksheets ("Also updated in 2 other worksheets"), and the bank shows the same topics
  everywhere. Removing a topic removes it everywhere too, and it stays gone, even from a
  worksheet you restore from Trash later: the latest change always wins. A question you
  add from the bank brings its topics with it. Set topic for ticked questions can now
  add, remove or replace topics.
  In the bank, tag a long question as a whole or part by part: Edit topics lists its parts,
  so you tick topics for the whole question and then change one part (or sub-part) alone.
  Tagging as you go does the same: the keys tag the whole question until you pick a part
  (click it, or press [ and ]), and the paper marks the part you picked. Set topic for
  ticked questions gives every part the topic.
  <!-- zh: **題庫：每條題目只有一組課題。** 在題庫或工作紙的編輯面板更改題目的課題，現
  在會同步更改它在你其他工作紙中的所有副本（「同時已更新 2 份其他工作紙」），
  題庫在各處顯示的課題也一致。移除課題同樣會在各處移除，而且不會回來，即使日後
  從垃圾桶還原工作紙也一樣：一律以最新的更改為準。從題庫加入的題目會連同其課題
  一併加入。「為已剔選題目設定課題」現在可以新增、移除或取代課題。在題庫中，長
  題目可整題或逐個分題標記課題：「編輯課題」會列出它的各個分題，你可以先為整題
  剔選課題，再單獨更改某一分題（或子分題）。邊看邊標記也一樣：在你選取分題之前
  （按一下它，或按 [ 和 ]），快捷鍵會為整題標記，頁面上會標示你所選的分題。「
  為已剔選題目設定課題」會為每個分題加上該課題。 -->
- **Question bank: easier to read.** "Used in" puts each paper's full title on its own
  line, and the Class filter shows a short name ("Not used with DSE 2027") with the
  classes it covers listed underneath.
  <!-- zh: **題庫：更易閱讀。** 「使用於」把每份試卷的完整標題各佔一行；班別篩選顯示簡
  短名稱（「Not used with DSE 2027」），所涵蓋的班別列在其下。 -->
- **MCQ and LQ, the same words everywhere.** Setup's Target now counts MCQ and LQ, as the
  question bank does; the Edit panel says "1 mark", not "1 marks"; and the 題庫 tab's topic
  lists group each topic's sub-topics under it.
  <!-- zh: **MCQ 和 LQ，用語處處一致。** 頁面設定的「目標」現在像題庫一樣統計 MCQ 和 LQ
  ；編輯面板顯示「1 mark」而非「1 marks」；題庫分頁的課題清單會把每個課題的子
  課題歸入其下。 -->
- **The start screen shows when there's more to scroll.** Its left column fades at the
  bottom while more is below, and shows a thin line at the top once you have scrolled down.
  <!-- zh: **開始畫面會提示還有內容可捲動。** 還有內容在下方時，左欄底部會淡出；捲動後
  頂部會出現一條細線。 -->
- **Header & footer settings are organised by page.** In Setup, pick Page 1 or Pages 2
  onward, then choose whether page 1's header and footer are the same as later pages, its
  own, or nothing. Page 1's title settings sit with them.
  <!-- zh: **頁首和頁尾設定按頁面整理。** 在頁面設定中，先選「第 1 頁」或「第 2 頁起」
  ，再選擇第 1 頁的頁首和頁尾與其後頁面相同、自成一套，或不設。第 1 頁的標題設
  定也放在這裏。 -->
- **Looking at a question keeps your "Add to" paper.** In the question bank, opening a
  question in its worksheet just to look at it no longer changes the paper that "Add to"
  puts your picks in. Come back, and "Add to" still names the paper you chose.
  <!-- zh: **查看題目不會改變「加到」的工作紙。** 在題庫中開啟題目所在的工作紙查看，不會再改變
  「加到」放入所選題目的工作紙。返回題庫後，「加到」仍是你原先選定的工作紙。 -->
- **A large question bank stays quick to save on the desktop app.** Each worksheet's share
  of the question bank is kept in a small file of its own, so saving one paper writes only
  that file.
  <!-- zh: **桌面版中，大型題庫亦能快速儲存。** 每份工作紙在題庫中的資料各自存放在一個小檔案，
  儲存一份工作紙只會寫入該檔案。 -->
- **Check terms says how many terms already match.** The bar now reads, for example,
  "1 to fix · 12 match", and "12 terms match the EDB glossary" when nothing needs fixing.
  If the text uses no glossary term at all, it says so.
  <!-- zh: **「檢查用詞」會顯示有多少用詞已經一致。** 工具列現在會顯示例如「1 個需修正 · 12 個
  相符」；沒有需要修正的用詞時，會顯示「12 個用詞與 EDB 詞彙表一致」。如文字沒有用上詞彙表
  的任何用詞，也會說明。 -->

### Fixed
- **Consumer and producer surplus shade right up to the price axis.** In the "Consumer and
  producer surplus" graph and the TSS loss graph, the curves stopped just short of the price
  axis, so a thin unshaded strip was left beside it. The curves now start on the axis
  and the shading reaches it. Graphs you have already added keep their shape.
  <!-- zh: **消費者及生產者盈餘的陰影伸展至價格軸。** 在「消費者及生產者盈餘」圖表和總社會盈餘損失
  圖表中，曲線在價格軸前停下，軸旁留有一條沒有陰影的窄帶。現在曲線由價格軸開始，
  陰影亦伸展至軸上。已加入的圖表保持原狀。 -->
- **Q_A on the import quota diagram stays on the quota.** It is now a ←→ arrow under the
  flat step at the world price, so it moves and stretches with S, Pw and the size of the
  quota instead of staying where it was first drawn.
  <!-- zh: **進口配額圖中的 Q_A 會跟隨配額。** Q_A 現在是世界價格水平段下方的 ←→ 箭頭，會隨 S、Pw
  及配額大小移動和伸縮，不再停留在原來的位置。 -->
- **The arrow from "Shift a copy" follows the curves.** Move the original curve and the
  arrow moves with it and its copy; move the copy further and the arrow stretches. You can
  still drag the whole arrow somewhere clearer, and dragging one of its ends places it by
  hand.
  <!-- zh: **「平移副本」的箭頭會跟隨曲線。** 移動原曲線時，箭頭會隨它和副本一起移動；把副本移得更遠，
  箭頭亦會伸長。你仍可把整支箭頭拖到較清楚的位置；拖曳箭頭的一端則改為自行擺放。 -->
- **The CPF label no longer lands on the y-axis.** Dragging production point B up a curved
  PPF used to push the CPF's name onto the axis. It now sits just inside the graph, above
  the line.
  <!-- zh: **CPF 標示不再壓在 y 軸上。** 以往把生產點 B 沿弧形 PPF 向上拖，CPF 的名稱會被推到軸上。
  現在它會放在圖內、線的上方。 -->
- **The diagram drawing toolbar fits on one row on a laptop screen.** On narrower windows,
  Copy, Paste, Duplicate and Delete sit in one ⋯ menu, the tools show their icons with the
  names in the tooltip, and the Span tool's style and position choices appear over the
  drawing. Every control is still there.
  <!-- zh: **圖表繪製工具列在手提電腦的畫面上可放在同一行。** 視窗較窄時，複製、貼上、建立副本和刪除
  會收進一個 ⋯ 選單，工具只顯示圖示（名稱見提示），跨距工具的樣式和位置選項則顯示在圖上方。所有
  控制項仍然可用。 -->
- **A question now starts on the page it starts on in Word.** When a question did not fit the
  rest of a page, the page on screen and the PDF moved all of it to the next page, while Word
  started it where it was and carried on overleaf. They now break it at the same place as
  Word, and a heading or a last part that Word keeps with the next question moves with it.
  A Paper 1 question too long for one page no longer runs off the bottom of the page.
  <!-- zh: **題目現在與 Word 在同一頁開始。** 以往題目放不進該頁餘下的位置時，畫面和 PDF 會把整題移到下一頁，
  而 Word 則在原頁開始、再續到下一頁。現在兩者在同一位置分頁；Word 會與下一題連在一起的標題或最後一個分題，
  亦會一同移頁。Paper 1 中長過一頁的題目，不再超出頁底。 -->
- **On a paper with a cover, the page-1 header shows where Word prints it.** With the page 1
  header or footer set to Nothing or Its own, Word applies it to the first page after the
  cover, but the screen and the PDF showed the usual header there. They now match Word, a
  blank page 1 no longer prints a line across the top, and the setting says which page it
  means.
  <!-- zh: **設有封面的試卷，第 1 頁頁首的位置與 Word 一致。** 第 1 頁頁首或頁尾設為「不印」或「獨立設定」時，
  Word 會套用於封面後的第一頁，但畫面和 PDF 在該頁仍顯示一般頁首。現在兩者與 Word 一致；第 1 頁不印頁首時，
  頂部不再印出橫線；設定亦會註明所指的是哪一頁。 -->
- **Empty header and footer rows no longer print blank lines in Word.** A row you added and
  left empty shows nothing on the page, but the Word file printed it as a blank line, so a
  teacher version could open with two or more empty lines above "Teacher Version". Word now
  leaves such rows out, as the page and the PDF do.
  <!-- zh: **空白的頁首及頁尾行不再在 Word 印出空行。** 加入後留空的行在頁面上不會顯示，但 Word 檔案會把它印成空行，
  教師版因此可能在「Teacher Version」上方多出兩行或以上的空行。現在 Word 與頁面及 PDF 一樣略去這些行。 -->
- **Undo after changing a question's topics undoes it in every worksheet.** A topic change
  in the Topics row also updates the same question in your other worksheets. ⌘Z used to
  take it back in the open paper only, so the bank kept showing the change. Now ⌘Z takes
  it back everywhere, and ⇧⌘Z puts it back everywhere. A copy whose topics you changed
  again in the meantime keeps your newer topics, and the Topics row names it.
  <!-- zh: **更改題目課題後按復原，所有工作紙都會一併復原。** 在「課題」列更改課題，會同時更新
  其他工作紙中的同一題目。以往按 ⌘Z 只會復原目前開啟的工作紙，題庫仍顯示更改後的課題。現在
  ⌘Z 會在所有工作紙復原，⇧⌘Z 會在所有工作紙重做。期間再次更改過課題的副本會保留較新的課題，
  「課題」列會列出該工作紙。 -->
- **Topics set in one browser tab are no longer lost to a paper open in another.** If you
  tag questions in the 題庫 while the same paper is open in a second tab, that tab now
  picks up the new topics and keeps them when it saves, and a tag change no longer saves
  over an edit the other tab made a moment before.
  <!-- zh: **在一個瀏覽器分頁設定的課題，不會再被另一分頁開啟的同一工作紙覆蓋。** 在題庫為題目
  加上課題時，如同一份工作紙在另一分頁開啟，該分頁現在會接收新課題並在儲存時保留；更改課題
  亦不會再覆蓋另一分頁剛作出的修改。 -->
- **The question bank stays quick with thousands of questions.** The list beside a question
  scrolls and moves with the arrow keys smoothly however long it is. The desktop app opens
  the 題庫 from one saved file instead of reading a file for every worksheet, and changing
  topics across many worksheets, or typing in a long paper, no longer makes the bank
  refresh again and again.
  <!-- zh: **題庫有數千條題目時仍然流暢。** 題目旁的清單無論多長，捲動及用方向鍵移動都很順暢。
  桌面版開啟題庫時只需讀取一個已儲存的檔案，不必逐份工作紙讀取；在多份工作紙更改課題，
  或在長篇試卷中輸入內容，題庫亦不會再反覆重新整理。 -->
- **The teacher version says so at the top of every page, on screen and in the PDF.** Word
  already printed "Teacher Version / 教師版" in the header of each page. The page and the
  PDF now print it there too, after your own header text, and leave page 1 without it when
  page 1 has no header or its own. The questions stay where they were. A teacher version
  whose header is switched off no longer prints that header's hidden text in Word.
  <!-- zh: **教師版每頁頂部都會註明，畫面和 PDF 亦然。** Word 一向在每頁頁首印上「Teacher Version / 教師版」。
  現在頁面和 PDF 亦會在頁首、你自己的頁首文字之後印出；如第 1 頁沒有頁首或另有頁首，第 1 頁便不印。
  題目位置不變。關閉了頁首的教師版，Word 檔案不再印出該頁首隱藏的文字。 -->
- **Fill missing no longer translates image descriptions.** With "Include answers and mark
  schemes" on, Fill missing 中文 or English also sent the alt text of pictures and
  diagrams, so it counted more texts than the ✦ AI badge. It now covers answers and
  marking schemes only, and the two counts match. You can still fill a picture's
  description from its own field.
  <!-- zh: **「補上缺少的中文／英文」不再翻譯圖片描述。** 開啟「翻譯時包括答案和評卷參考」後，
  補上語言時亦會一併送出圖片和圖表的替代文字，因此數目比 ✦ AI 標記多。現在只包括答案和評卷
  參考，兩個數目一致。圖片描述仍可在它自己的欄位補上。 -->
- **A bilingual paper with one language missing is as long on screen as in Word.** When a
  title, question or option has English but no 中文 (or the other way round), the "Add 中文"
  prompt now sits at the end of the line instead of on a line of its own. The page and the
  PDF no longer gain a blank line there, so they break where Word does. Click the prompt to
  add the missing language, as before.
  <!-- zh: **缺少一種語言的雙語試卷，在畫面上與 Word 一樣長。** 若標題、題目或選項只有英文而沒有
  中文（或相反），「加入中文」提示現在會放在該行末端，而不再自佔一行。頁面和 PDF 不再因此多出
  空行，分頁位置與 Word 一致。按提示即可如常加入缺少的語言。 -->
- **A question bank saved in version 0.5.0 lists as a bank again.** If a bank was last
  saved with 0.5.0, the start screen showed it as a worksheet. It now shows as a bank
  straight away, without opening or saving it.
  <!-- zh: **以 0.5.0 版儲存的題庫會再次顯示為題庫。** 若題庫最後是以 0.5.0 版儲存，開始畫面會
  把它顯示為工作紙。現在無須開啟或儲存，它會即時顯示為題庫。 -->
- **The version letter prints once at the top of page 1.** With versions on, "Version B"
  above question 1 repeated the header's "Version B" on the same page. It now prints above
  question 1 only when "Header on page 1" is set to Nothing or Its own, so page 1's header
  does not show it. The page, the PDF and Word agree. Copy for Word still includes it.
  <!-- zh: **版本字母在第 1 頁頂部只印一次。** 開啟版本後，第 1 題上方的「版本 B」與同頁頁首的
  「版本 B」重複。現在只在「第 1 頁頁首」設為「不印」或「獨立設定」、第 1 頁頁首沒有版本時，才在第 1 題
  上方印出；畫面、PDF 和 Word 一致。「複製到 Word」仍會包括它。 -->
- **Every page of a paper version says which version it is.** With versions on, "Version B"
  now prints in the header of every page, not only above question 1, so a loose sheet
  still shows its version. It sits under your own header, or on its own if the paper has
  none. Papers without versions are unchanged.
  <!-- zh: **試卷每個版本的每一頁都標明版本。** 開啟版本後，「版本 B」會印在每頁的頁首，而不只
  在第 1 題上方，即使散頁也能看出屬哪個版本。它位於你自訂的頁首之下；若試卷沒有頁首，則
  單獨列出。沒有版本的試卷不受影響。 -->
- **The MCQ panel lists options in the order the page shows.** Viewing Version B, the
  options, the correct answer and the rationale rows in the side panel now follow Version
  B's order and letters, so A on the panel is A on the page.
  <!-- zh: **MCQ 面板的選項次序與頁面相同。** 檢視版本 B 時，側面板的選項、正確答案和解說
  列，現在都按版本 B 的次序和字母排列，面板上的 A 就是頁面上的 A。 -->
- **Export counts the pages of the paper you are about to export.** The paper check at the
  top of Export now adds the page count, and it follows the language, copy and version you
  choose there. Editing in EN+中 and exporting English, it says how long the English paper
  is, not the bilingual one on screen. The check of one-language text follows that choice
  too.
  <!-- zh: **匯出時會計算你即將匯出的試卷頁數。** 匯出視窗頂部的試卷檢查現在會列出頁數，並按你在
  該處選擇的語言、學生或教師版及版本計算。以 EN+中 編輯而匯出英文版時，顯示的是英文試卷的
  頁數，而不是畫面上雙語版的頁數。檢查只有一種語言的文字，亦按該選擇進行。 -->
- **A versioned answer key letters each explanation as that version prints it.** When
  options are shuffled, the key now gives every version its own explanations, with each
  option's rationale under the letter it has in that version, instead of one list in
  Version A's letters.
  <!-- zh: **有版本的答案頁，解說按各版本的字母列出。** 選項打亂後，答案頁現在為每個版本分別
  列出解說，每個選項的解說都用它在該版本的字母，而不是只按版本 A 的字母列一次。 -->
- **A Teacher Word file with no header text no longer starts its header with a stray
  dash.** It now prints "Teacher Version" on its own. A header with your own text still
  shows that text, then the dash, then "Teacher Version".
  <!-- zh: **沒有頁首文字的教師版 Word 檔案，頁首不再以多餘的破折號開頭。** 現在只印
  「Teacher Version」。有自訂文字的頁首，仍會在你的文字後加上破折號和「Teacher Version」。 -->
- **The margin note on a bilingual booklet now matches on screen and in Word.** "Answers
  written in the margins will not be marked" showed only in English on screen but stacked
  English over 中文 in Word, squeezed into a strip too narrow for both. Both now print
  English and 中文: two lines down each side margin, and one line along the bottom.
  <!-- zh: **雙語答題簿的邊界提示，在屏幕和 Word 中現在一致。** 「寫於邊界以外的答案，將不予
  評閱。」在屏幕上只顯示英文，在 Word 中卻把英文和中文擠在過窄的位置。現在兩者都印出英文和
  中文：左右邊界各兩行，底部一行。 -->
- **A bilingual Paper 2 cover fits on one page.** With English and 中文 stacked, the
  instructions ran off the bottom of the cover on screen and onto a second page in Word.
  A bilingual cover now uses less space between its lines, and the cover's two columns
  always fit inside the page margins, so it fits on one page everywhere, on any margins.
  On margins wider than the booklet's, the name and class panel's column is slightly
  narrower; covers are otherwise unchanged.
  <!-- zh: **雙語 Paper 2 封面可印在一頁內。** 英文和中文並列時，考生須知曾超出封面底部，在 Word
  中更會跑到第二頁。雙語封面現在行與行之間的空位較少，封面的兩欄亦一定在頁邊界之內，因此無論
  邊界大小，在任何地方都能印在一頁內。邊界比答題簿闊時，填寫姓名和班別的一欄會稍窄；封面其他
  部分不變。 -->
- **A page no longer ends one line early.** A page that starts with a heading or a closing
  line, such as Section B or END OF SECTION B, kept room for a gap that never prints at the
  top of a page. On screen and in the PDF, the last line could then move to a page of its
  own while Word fitted it, and a booklet's last page could get one answer line too few.
  <!-- zh: **頁面不再提早一行結束。** 以標題或結束語（例如 Section B 或 END OF SECTION B）開始
  的頁面，曾為一段不會在頁頂印出的空位預留位置。結果在屏幕和 PDF 上，最後一行可能被移到新的
  一頁，Word 卻放得下；答題簿最後一頁的答題線亦可能少一行。 -->

- **The year code in a bilingual cover's corner prints once.** A cover line that reads the
  same in English and 中文, like "2026-27", printed twice on a bilingual paper. It now
  prints once, on screen, in the PDF and in Word, and editing it changes both languages.
  <!-- zh: **雙語封面角落的年份編號只印一次。** 英文和中文相同的封面文字，例如「2026-27」，
  在雙語試卷上曾印兩次；現在在屏幕、PDF 和 Word 中都只印一次，修改時兩種語言一併更新。 -->
- **In the HKEAA marking scheme, a point's marks now sit on its first line.** A point that
  runs onto a second line shows its "(1)" beside where it starts, as HKEAA prints it, on
  screen, in the PDF and in Word.
  <!-- zh: **HKEAA 評卷參考中，評分要點的分數現在列在首行。** 要點跨越兩行時，「(1)」會列在要點
  開首的一行，與 HKEAA 的格式相同，在屏幕、PDF 和 Word 中都一樣。 -->
- **The HKEAA marking scheme numbers its model answer diagrams.** Each one is captioned
  "Figure 1", "Figure 2" and so on, after its marking points, which are headed "Indicate in
  Figure 1:" as in an HKEAA scheme.
  <!-- zh: **HKEAA 評卷參考為示範答案圖表編號。** 每幅圖表標上「圖1」、「圖2」等，列在評分要點之後，
  要點以「在圖1中顯示：」開首，與 HKEAA 評卷參考相同。 -->
- **A combined answer key prints each paper at its own size.** When Export joins several
  papers' keys in one Word file, each part now keeps its own paper's page size, margins,
  fonts and text size, so a 10pt Paper 2 key stays 10pt after an 11pt worksheet's.
  <!-- zh: **合併的評卷參考，每份試卷按其本身的大小列印。** 匯出時把多份試卷的評卷參考合併成一個
  Word 檔案，每部分現在會保留該試卷的紙張大小、邊界、字型和字體大小，10pt 的 Paper 2 評卷參考
  排在 11pt 的工作紙之後，仍保持 10pt。 -->
- **Pages with diagrams or pictures now break where Word breaks them.** On screen each
  figure took up nearly a line more than in the Word file, most visibly in the Marking
  scheme view, so a page could end two lines early.
  <!-- zh: **含圖表或圖片的頁面，現在與 Word 在同一位置分頁。** 以往每幅圖在屏幕上比 Word 檔多佔
  差不多一行，在評卷參考檢視中尤其明顯，令頁面可能提早兩行分頁。 -->
- **Papers using newer features warn you in an older version of the app.** A paper with
  answers drawn on a diagram, a marking scheme layout other than Classic, a section where
  students answer any ONE question, an essay question with its own answer or marking
  scheme, or an import quota diagram whose step follows Pw now opens read-only in versions 0.4 and 0.5, with a note to update first. Those
  versions cannot hide those answers from the student copy, follow the layout, total such a
  section correctly or print an essay's answer, and can no longer save over the paper. Every
  other paper, including one with topics, classes or a section's own target marks, still
  opens and edits there as before.
  <!-- zh: **使用新功能的工作紙，在舊版程式中會提示你。** 在圖表上繪有答案、評卷參考版面並非
  「經典」、設有「任選一題」的部分，論述題設有自己的答案或評分方案，或含跟隨 Pw 的進口配額圖表的工作紙，在 0.4 和 0.5
  版中會以唯讀方式開啟，並提示先更新。這些版本無法在學生版中隱藏這些答案、跟從評卷參考版面、
  正確計算這類部分的總分，或印出論述題的答案，而且不能再覆寫這份工作紙。其他工作紙（包括設有
  課題、班別或部分自訂目標分數的）在這些版本中照常開啟和編輯。 -->
- **Click an MC answer in the Marking scheme view to select its question**, as you can with
  a long question's answer. The question's number and key are tinted and its settings open
  in the sidebar.
  <!-- zh: **在評卷參考檢視中按一下 MC 答案，即可選取該題**，與長題目的答案一樣。該題的題號和
  答案會以顏色標示，側欄顯示其設定。 -->
- **A diagram's y-axis label in English and 中文 no longer sits on the arrow.** With labels
  in both languages, "價格" printed on top of the y-axis arrowhead; both lines now sit
  above it, on screen, in the Graphs editor, in the PDF and in Word.
  <!-- zh: **圖表的 y 軸標示，在英文和中文並列時，不再壓在箭頭上。** 兩種語言並列時，「
  價格」曾印在 y 軸箭頭上；現在兩行都在箭頭上方，在屏幕、圖表庫編輯器、PDF 和 
  Word 中都一樣。 -->
- **Back up now shows when you have graphs but no worksheets yet**, and the graph
  editor's tools fit on one row on a 13-inch screen.
  <!-- zh: **只有圖表、沒有工作紙時，也會顯示「立即備份」**，圖表編輯器的工具在 13 吋屏
  幕上也可排成一行。 -->
- **Bilingual papers no longer print the footer twice.** A paper code or page number that
  reads the same in English and 中文 now prints once, on screen, in the PDF and in Word.
  Cover instruction numbers such as (1) print once too.
  <!-- zh: **雙語試卷不再重複列印頁尾。** 中英文相同的試卷編號或頁碼，現在在屏幕、PDF 
  和 Word 中都只印一次。封面說明的編號如 (1) 也只印一次。 -->
- **A new question goes to the section made for its type.** With nothing selected, a
  Multiple Choice question lands in Section A and a Structured question in Section B,
  including questions added from 題庫. It used to land after the last heading whatever its
  type. Select a question or heading first to put it right after that instead.
  <!-- zh: **新題目會放進適合其題型的部分。** 沒有選取任何項目時，MC 題會放進 Section A
  ，結構題放進 Section B，從題庫加入的題目也一樣。以往不論題型，都會放在最後一
  個標題之後。若想放在某處之後，請先選取該題目或標題。 -->
- **A mislabelled button no longer deletes page 1's own header.** "Same as page 1" kept
  the later pages' header and removed page 1's. The new page choices replace it.
  <!-- zh: **標示錯誤的按鈕不再刪掉第 1 頁自己的頁首。** 「與第 1 頁相同」曾保留其後頁
  面的頁首，卻移除第 1 頁的頁首。新的頁面選項已取代它。 -->
- **PDF export on Mac (and in Safari) no longer shrinks the pages or runs them into each
  other.** Each sheet prints full size on its own page.
  <!-- zh: **在 Mac（及 Safari）匯出 PDF 時，頁面不再縮小或互相重疊。** 每一頁都以原尺
  寸印在自己的一頁上。 -->
- **A row added on page 1 stays on page 1.** When page 1 was set to no header or footer,
  adding a row there put it on every later page instead. Page 1 now gets its own rows.
  <!-- zh: **加在第 1 頁的列會留在第 1 頁。** 當第 1 頁設為沒有頁首或頁尾時，在該處加入
  的列曾出現在其後每一頁。現在第 1 頁有自己的列。 -->
- **Typing on the page is lighter.** The page no longer redraws twice for every key you
  press, which on a busy computer could stop the editor with an error mid-sentence.
  <!-- zh: **在頁面上打字更流暢。** 每按一個鍵，頁面不再重繪兩次；在繁忙的電腦上，這曾
  可能令編輯器在輸入途中出錯而停頓。 -->
- **Editing a duplicated question no longer changes the original.** Worksheets where a
  duplicate and its original were stuck together are separated when you open them.
  <!-- zh: **編輯重複的題目不再改動原題。** 以往複製出來的題目與原題連在一起，現在開啟
  這些工作紙時會把它們分開。 -->
- **Right-clicking anywhere inside a question now opens its menu**, including ✦ AI: the
  space beside a diagram, the question number, option letters and marks no longer bring
  up the browser's own menu.
  <!-- zh: **在題目內任何位置按右鍵，現在都會開啟其選單**，包括 ✦ AI：圖表旁的空位、題
  號、選項字母和分數，不再彈出瀏覽器自己的選單。 -->
- **Undo waits while you drag from the 題庫 tab.** Pressing ⌘Z (or Ctrl+Z) mid-drag used
  to change the worksheet under the question in your hand. Now it does nothing until you
  let go; after the drop, one Undo takes the new question out.
  <!-- zh: **從題庫分頁拖曳時，復原會暫停。** 拖曳途中按 ⌘Z（或 Ctrl+Z），以往會在你手
  上的題目下方改動工作紙。現在放手之前不會有任何動作；放下後，按一次復原便會把
  新題目移走。 -->
- **Changing topics in the question bank never brings a paper back from Trash.** A topic
  change that reached a copy in a paper you had just moved to Trash, or hidden from the
  bank, could save into it. Those papers are now left as they are, and the bank says why.
  <!-- zh: **在題庫更改課題，不會再把工作紙從垃圾桶救回。** 若課題更改涉及一份剛移到垃圾桶
  或已在題庫隱藏的工作紙中的副本，以往可能會儲存到該工作紙。現在這些工作紙會保持原樣，
  題庫亦會說明原因。 -->
- **✦ AI in the question bank marks text with bold or italic words inside it.** When you
  review a fill or a term check, the paper now highlights a sentence or term even where
  part of it is formatted differently. It used to stay unmarked.
  <!-- zh: **題庫的 ✦ AI 會標示夾有粗體或斜體字的文字。** 檢視填補或用詞檢查結果時，即使句子或
  用語中有部分格式不同，頁面現在亦會把它標示出來。以往這些文字不會被標示。 -->
- **⌘J (Ctrl+J on Windows) opens ✦ AI in the question bank too.** On a topic's page, the
  shortcut opens the ✦ AI menu, as it does in a worksheet.
  <!-- zh: **在題庫中亦可按 ⌘J（Windows 為 Ctrl+J）開啟 ✦ AI。** 在課題頁面按此快捷鍵，會開啟
  ✦ AI 選單，與在工作紙中一樣。 -->
- **"Update bank copy" keeps newer topics.** If the bank's copy had its topics changed
  after your worksheet's (for example in another tab), updating it now brings in your new
  wording but keeps those newer topics. The parts of a long question also stay matched to
  the bank's, so part-by-part topics still line up.
  <!-- zh: **「更新題庫副本」會保留較新的課題。** 若題庫副本的課題在你的工作紙之後才改動（例如在
  另一個分頁），更新時現在會帶入你的新內容，但保留那些較新的課題。長題目的各部分亦會與題庫
  的保持對應，逐部分設定的課題仍然一致。 -->
- **The 題型 page says when its list can't be saved.** If your 題型 list was saved by a
  newer version of Econ Studio, the 題型 page and the 題型 picker now say that changes to
  the list are not saved here, instead of seeming to save them.
  <!-- zh: **題型清單無法儲存時，題型頁面會說明。** 若你的題型清單由較新版本的 Econ Studio
  儲存，題型頁面和題型選擇器現在會說明在這裏對清單所作的修改不會儲存，而不會看似已經儲存。 -->
- **Tick boxes no longer glare in dark mode.** The tick boxes in the question bank (and
  elsewhere in the app) now draw dark to match the dark panels, with ticked ones in the
  accent colour.
  <!-- zh: **深色模式下的剔選方格不再刺眼。** 題庫（以及程式其他地方）的剔選方格現在以深色顯示，
  與深色面板一致，已剔選的方格則以強調色顯示。 -->
- **Older long questions keep "Set on the whole question".** A long question whose topics
  were set on the whole question, with copies in two or more worksheets, showed each part's
  topics as set on that part. Its Topic row now says they are set on the whole question.
  <!-- zh: **較舊的長題目會保留「已設定於整條題目」。** 課題設定於整條題目、並在兩份或以上工作紙有
  副本的長題目，以往會把每個分題的課題顯示為該分題自己的設定。現在課題列會說明課題設定於整條題目。 -->
- **Edit topics says which sub-parts have their own topics.** In the question bank's Edit
  topics, a sub-part with its own list now reads "Its own" in the part column, as the
  worksheet's Topic row does.
  <!-- zh: **編輯課題時會標明哪些小分題另設課題。** 在題庫編輯題目的課題時，另設課題的小分題現在會在
  分題欄顯示「另設課題」，與工作紙的課題列一致。 -->
- **The question list no longer hides the question you step to.** Moving up the list in
  the question bank with ↑ could leave the chosen question half under a topic's heading at
  the top. It now stops just below the heading.
  <!-- zh: **題目清單不會再遮住你移到的題目。** 以往在題庫按 ↑ 向上移動時，選中的題目可能有一半被
  頂部的課題標題遮住。現在會停在標題之下。 -->
- **Check terms' bar keeps up with your fixes.** After you replace a term from its card,
  the bar's count and its Replace button update straight away, instead of still offering
  the term you just fixed until you pressed Done.
  <!-- zh: **「檢查用詞」的工具列會即時更新。** 在卡片上取代一個用詞後，工具列的數目和「取代」
  按鈕會立即更新，不會再在你按「完成」之前，仍然顯示剛修正的用詞。 -->
- **When your AI balance runs out, the button opens the page where you add credit.** For
  Gemini, DeepSeek, OpenRouter, OpenAI and Claude it used to open the API key page. Qwen
  still opens the Model Studio console.
  <!-- zh: **AI 帳戶餘額不足時，按鈕會開啟增值的頁面。** Gemini、DeepSeek、OpenRouter、OpenAI 和
  Claude 以往會開啟 API key 頁面。Qwen 仍會開啟 Model Studio 控制台。 -->
- **DWL and TR on a diagram get their 中文.** A shaded area or a text label that reads just
  DWL or TR used to print in English on the 中文 paper, and Fill missing 中文 skipped it. It
  now fills in 效率損失 or 總收入 from the EDB glossary (or the wording you chose in
  Translation terms), and the ✦ AI count includes it. A new "DWL of a tax" area starts
  with 效率損失, like the other DWL areas. Curve and point letters such as D, S and E stay as
  they are.
  <!-- zh: **圖表上的 DWL 和 TR 會有中文。** 以往只寫著 DWL 或 TR 的陰影區域或文字標示，在中文試
  卷上會印出英文，「補上缺少的中文」也會略過。現在會按 EDB 詞彙表（或你在「翻譯用語」中選用的
  寫法）填上效率損失或總收入，✦ AI 的數目亦會計算在內。新加入的「稅項的效率損失」區域會以效率損
  失開始，與其他效率損失區域一致。D、S、E 等曲線和點的字母則保持不變。 -->
- **Translation terms you edited in Excel import with their Chinese.** Excel on a Hong Kong
  Windows computer saves a plain CSV in Big5, which used to import as garbled characters.
  Import CSV now reads it, and a backup you unzipped and zipped again still restores your
  terms.
  <!-- zh: **在 Excel 編輯過的翻譯用語，匯入時中文不會變亂碼。** 香港 Windows 電腦上的 Excel 以
  Big5 儲存一般 CSV，以往匯入後會變成亂碼。現在「匯入 CSV」可以讀取；解壓後再壓縮的備份，亦能還
  原你的用語。 -->
- **Clicking a row of a label list opens it in the Edit tab.** Clicking "Name:" or its
  value on the page used to leave the sidebar where it was. Now the Edit tab shows the
  list with that row marked, as it does for every other element.
  <!-- zh: **按標籤清單的一行，「編輯」分頁會顯示該清單。** 以往在頁面上按「姓名：」或其內容，
  側欄不會轉變。現在「編輯」分頁會顯示該清單並標示該行，與其他元素一樣。 -->
- **You can see where you are typing in an empty box.** Opening an empty table cell, answer
  or option showed no blinking cursor until the first letter appeared, in Chrome and Safari.
  The cursor now shows straight away, drawn in black so it stands out from the blue outline.
  <!-- zh: **在空白欄位中也看到輸入位置。** 以往開啟空白的表格儲存格、答案或選項時，在 Chrome
  和 Safari 中要輸入第一個字才會出現閃動的游標。現在游標會即時顯示，並以黑色繪畫，與藍色外框
  分得清楚。 -->
- **Undo waits while you resize on the page.** Pressing ⌘Z (or Ctrl+Z) while dragging a
  picture's, diagram's or answer space's handle used to change the paper under the drag.
  Now it does nothing until you let go, and Esc still cancels the resize.
  <!-- zh: **在頁面上調整大小時，復原會暫停。** 拖曳圖片、圖表或答題空間的控點時按 ⌘Z（或
  Ctrl+Z），以往會在拖曳途中改動試卷。現在放手之前不會有任何動作，按 Esc 仍可取消調整。 -->
- **Drawing a diagram, the tools fit on one row on a 13-inch or 14-inch laptop.** Zoom,
  Crop and Done no longer drop to a second row, so the diagram gets that room back. The
  tip for the tool you are using now shows above the diagram, and shortcuts such as ⌘C
  show when you point at Copy, Paste, Duplicate and Delete.
  <!-- zh: **繪製圖表時，工具在 13 吋或 14 吋手提電腦上可排成一行。** 縮放、裁剪和完成不再跌到
  第二行，圖表因此有更多空間。目前所用工具的提示現在顯示在圖表上方；把游標移到複製、貼上、建立
  副本和刪除上，便會顯示 ⌘C 等快捷鍵。 -->
- **"Shift a copy" now makes a curve that follows the original**, as the ready-made
  diagrams do. Move D and D₁ moves with it, and the new equilibrium stays where D₁ meets S.
  Drag D₁ itself to change how far it shifted, or choose "Detach: keep it where it is" to fix it in place.
  <!-- zh: **「平移副本」現在會建立跟隨原曲線的曲線**，與現成圖表一樣。移動 D 時 D₁ 會一起移動，
  新均衡點保持在 D₁ 與 S 的交點。拖曳 D₁ 本身可改變平移幅度，或選擇「分離：保持在原位」把它固定。 -->
- **A point on a PPF stays on it when you drag it.** Drag A or B in the PPF diagrams and it
  slides along the frontier, and the CPF and the export and import brackets follow. Choose
  "Detach: keep it where it is" first to move it off the curve.
  <!-- zh: **拖曳 PPF 上的點時，點不會離開曲線。** 在 PPF 圖表中拖曳 A 或 B，點會沿生產可能
  曲線滑動，CPF 及出口和進口括號亦會跟著移動。如要把點移離曲線，請先選擇「分離：保持在原位」。 -->
- **Arrow keys move a selected point, label or line end by a small step.** They used to send
  it to the bottom-left corner of the diagram.
  <!-- zh: **方向鍵會把選取的點、標示或線段端點移動一小步。** 以往會把它移到圖表的左下角。 -->
- **Stacked gap arrows no longer crowd in English and 中文.** In "Gap narrows", the label
  gap₁ / 差距₁ takes two lines, and the gap₀ arrow under it used to run through the second.
  An arrow stacked under another now moves down by each extra line, on screen, in the PDF
  and in Word.
  <!-- zh: **中英並列時，上下排列的差距箭嘴不再擠在一起。** 在「差距收窄」中，gap₁ / 差距₁ 標示
  佔兩行，其下的差距₀ 箭嘴以往會穿過第二行。現在排在另一箭嘴下方的箭嘴，會按每多出的一行向下
  移，在屏幕、PDF 和 Word 中都一樣。 -->
- **Shade a tax on a flat demand curve.** A horizontal line named D (perfectly elastic
  demand) now counts as demand in the Shade menu, so tax revenue, the sellers' burden and
  the deadweight loss shade as they do on a falling D.
  <!-- zh: **需求曲線為水平時，也可為稅項加陰影。** 名為 D 的水平線（完全有彈性的需求）現在在
  「陰影」選單中會被視為需求曲線，稅收、賣方稅負和效率損失都可以與向下傾斜的 D 一樣加上陰影。 -->
- **In the import quota diagrams, the quota step follows Pw.** Move Pw, or S, and "S with
  quota" keeps its step at the new world price, the quota wide, with the domestic price
  following it. Papers with these diagrams open read-only in versions 0.4 and 0.5.
  <!-- zh: **在進口配額圖表中，配額的一段會跟隨 Pw。** 移動 Pw 或 S 時，「有配額的供應」的水平段
  會保持在新的世界價格，長度等於配額，本地價格亦會跟著改變。含這些圖表的工作紙在 0.4 和 0.5 版
  中會以唯讀方式開啟。 -->
- **Pie chart hatching and dots print in solid black in the PDF.** They used to come out
  a faint grey, which a photocopy could lose.
  <!-- zh: **圓形圖的斜線和圓點在 PDF 中以實黑色印出。** 以往會印成淺灰色，影印時可能看不清。 -->

## 0.5.0 — 2026-09-28

### Added
- **Light or dark, your choice**: Settings → Appearance picks Light, Dark or System (follows
  your computer, as before). Worksheets still print black on white.
  <!-- zh: **淺色或深色，隨你選**：設定 → 外觀可選擇淺色、深色或跟隨系統（跟隨電腦設定，
  一如以往）。工作紙仍然是白底黑字列印。 -->
- **✦ AI**: one button (or ⌘J, Ctrl+J on Windows) holds every AI tool, for the whole
  paper or whatever you have selected — right-click any text, table or question for AI on
  just that part. The number on the button is how many texts still need translating. It
  uses your own AI account (Gemini, DeepSeek, Qwen and others): the first time, pick a
  provider and paste your key right in the menu, and the action you chose runs once the
  key works.
  <!-- zh: **✦ AI**：一個按鈕（或 ⌘J，Windows 用 Ctrl+J）集合所有 AI 工具，可用於整份
  試卷或你選取的部分。在任何文字、表格或題目上按右鍵，即可只對該部分使用 AI。按鈕上的
  數字是仍未翻譯的文字數目。它使用你自己的 AI 帳戶（Gemini、DeepSeek、Qwen 等）：首次
  使用時，直接在選單中選擇供應商並貼上 API key，key 生效後便會執行你剛才選的功能。 -->
- **Fill missing 中文 or English** with AI. Economics terms follow the Education Bureau
  glossary; a single field fills in place.
  <!-- zh: **用 AI 補上缺少的中文或英文**。經濟學用語依照教育局詞彙表；單一欄位會就地
  填寫。 -->
- **AI results go straight onto the page**, highlighted: walk through them with ‹ ›, and
  take them all back with **Undo all** or one ⌘Z. Anything worth a second look is marked
  in amber; a text that couldn't be translated safely is left as it was and listed.
  <!-- zh: **AI 結果直接放到頁面上**並以醒目標示：可用 ‹ › 逐項查看，亦可按**全部復原*
  *或按一下 ⌘Z 全部取消。值得再看一遍的內容會以琥珀色標記；無法安全翻譯的文字會保持原
  樣並列出。 -->
- **Check terms**: compare the Chinese with the EDB glossary — no key needed. Findings are
  underlined on the page; replace them one by one or all at once.
  <!-- zh: **檢查用詞**：將中文與教育局詞彙表比對，毋須 API key。問題會在頁面上加底線，
  可逐項或一次過替換。 -->
- **Settings** (⋯ → Settings…): app-wide preferences for this browser or computer,
  starting with AI & translation. The per-document dialog is now called **Setup**
  everywhere.
  <!-- zh: **設定**（⋯ → 設定…）：此瀏覽器或電腦的整體偏好，首先加入 AI 與翻譯。每份文
  件各自的對話框，現在統一稱為**頁面設定**。 -->
- New font choice **Times New Roman / 標楷體** (Setup → Fonts, or when creating a
  worksheet): Chinese text prints and exports in 標楷體. The default stays 新細明體.
  <!-- zh: 新增字型選擇 **Times New Roman / 標楷體**（頁面設定 → 字型，或新增工作紙時
  選擇）：中文會以標楷體列印和匯出。預設仍為新細明體。 -->

### Changed
- New diagrams and the sample paper now use the Education Bureau glossary's Chinese
  terms (物價水平, 總收入, 生產可能曲線, 洛倫茨曲線 …), and 效率損失 for deadweight loss,
  物品X and 廠商A as in HKDSE papers; the sample Paper 2 question now reads as an HKDSE
  paper would (寫出…, **一個**). Worksheets you already made keep their wording.
  <!-- zh: 新建的圖表和範例試卷現在採用教育局詞彙表的中文用語（物價水平、總收入、生產
  可能曲線、洛倫茨曲線 …），deadweight loss 用「效率損失」，並沿用 HKDSE 試卷的「物品X」
  和「廠商A」寫法；範例 Paper 2 題目的措辭也更貼近 HKDSE 試卷（寫出…、**一個**）。你已
  建立的工作紙用語不變。 -->
- The ‘untranslated’ count now covers the whole paper — cover, header and footer, tables
  and diagram labels — and shows in 中文 mode too.
  <!-- zh: 「未翻譯」數目現在涵蓋整份試卷，包括封面、頁首和頁尾、表格及圖表標示，在中
  文模式下也會顯示。 -->
- Status messages such as "Exported .pdf" float under the toolbar instead of pushing the
  page down, and "Saved" shows its time when you point at it.
  <!-- zh: 狀態訊息（例如「已匯出 .pdf」）改為浮在工具列下方，不再把頁面推低；將游標移
  到「已儲存」上會顯示儲存時間。 -->
- Getting around is easier: click **Worksheets** at the top-left of the editor to return
  to your home page of worksheets — your work is saved first — and click any worksheet
  there to open it. On the home page, Settings is the gear in the bottom-left corner.
  <!-- zh: 瀏覽更方便：按編輯器左上角的**工作紙**即可回到工作紙主頁（會先儲存你的工作），
  再按主頁上任何一份工作紙便可開啟。在主頁上，設定是左下角的齒輪。 -->

### Fixed
- **Clear saved documents** now clears the worksheet you have open too, even with
  unsaved changes — it no longer reappears on the home page afterwards.
  <!-- zh: **清除已儲存的工作紙**現在連你正開啟的工作紙也會清除，即使有未儲存的改動也
  一樣，之後不會再在主頁重新出現。 -->
- The toolbar stays on one line on smaller laptop screens: a long worksheet name is
  shortened with "…" (point at it for the full name), Setup shows as its icon, and
  "Saved" becomes a small dot until the window is wider.
  <!-- zh: 在較小的手提電腦屏幕上，工具列保持單行：過長的工作紙名稱會以「…」縮短（指向
  它可看到全名），頁面設定顯示為圖示，而「已儲存」在視窗未夠闊前會變成一個小圓點。 -->

## 0.4.0 — 2026-09-27

### Added
- **Paper summary with a target**: the toolbar shows what the paper holds — "38 MCQ ·
  2 structured · 52 marks · ~65 min · 5 pages". Set a target in Setup (questions per
  type, marks, minutes) and it reads "38/45 MCQ · 52/50 marks", tinted when you are over;
  the export check lists anything over or under. The time estimate now uses the DSE
  Paper 2 pace of 150 minutes for 120 marks.
  <!-- zh: **帶目標的試卷摘要**：工具列顯示試卷內容，例如「38 MCQ · 2 structured · 52 分 · 約 65 分
  鐘 · 5 頁」。在頁面設定中訂下目標（各題型題數、分數、時間），便會顯示「38/45 MCQ · 52/50 分」，
  超出時變色；匯出檢查會列出超出或不足的項目。時間估算改用 DSE Paper 2 的步速：
  120 分用 150 分鐘。 -->
- **Diagram templates follow your drags**: move a curve and the equilibria, dashed
  drops, P and Q arrows, shortage and import brackets, the tax wedge, output gaps and
  shaded areas move with it; D₁ or S + t keeps its shift, MR stays twice as steep as D,
  and the CPF stays tangent to the PPF. Shade ▾ now adds areas on a template without
  asking which curve is which.
  <!-- zh: **圖表範本跟隨你的拖曳**：移動一條曲線，均衡點、虛線垂線、P 和 Q 箭頭、短缺和進
  口括號、稅楔、產出差距和陰影區域都會一同移動；D₁ 或 S + t 保持其平移幅度，MR 維
  持 D 的兩倍斜度，CPF 保持與 PPF 相切。在範本上按陰影 ▾ 加入區域時，不再追
  問哪條是哪條曲線。 -->
- **22 more diagram templates**, one for each scheme item that had none: the MCQ
  double-shift grid, shortage before and after, a lowered ceiling, CS change under a
  ceiling, an ineffective ceiling, revenue at a fixed price, the minimum-wage bill, quota
  G / L and a demand rise under a quota, subsidy overproduction (MC > MB), TSS loss when
  MC rises, AD and SRAS both shifting left, AD at full capacity, gap₀ and gap₁, the
  inflationary self-adjustment, the substitute-good exchange-rate case, a demand rise
  under an import quota with quota rent, monopoly with rising MC, MC rising, a lump-sum
  tax, "same P and Q after MC falls", and two countries' PPFs on one figure.
  <!-- zh: **再多 22 個圖表範本**，補上評卷參考中尚未有範本的每一項：MCQ 雙重平移格、平
  移前後的短缺、下調的價格上限、價格上限下的消費者盈餘變化、無效的價格上限、固定價格下的收
  益、最低工資總額、配額 G / L 與配額下的需求上升、津貼過度生產（MC > MB）、
  MC 上升時的 TSS 損失、AD 與 SRAS 同時左移、AD 處於全部產能、gap₀ 與 gap
  ₁、通脹的自我調整、替代品匯率個案、進口配額下需求上升與配額租金、MC 上升的壟斷、MC 上
  升、一次性總額稅、「MC 下降後 P 和 Q 不變」，以及兩個國家的 PPF 並列於同一
  圖。 -->
- **Every welfare area the marking schemes name, one click from Shade ▾**: buyers' and
  sellers' burden, CS loss under a tax, consumer and producer benefit of a subsidy, DWL of
  a tax, subsidy, price control, tariff or monopoly, TSS loss, revenue or wage bill at a
  fixed price, CS + / − under a ceiling, tariff revenue, PS gain, CS loss and quota rent.
  Each is hatched apart from its neighbours, labelled in both languages, and follows the
  curves when you drag them. The menu is grouped, asks which curve is which when it
  cannot tell, and "Between two edges…" shades any region between two curves or levels.
  <!-- zh: **評卷參考提到的每種福利區域，在陰影 ▾ 一按即得**：買家和賣家的負擔、徵稅下的消費
  者盈餘損失、津貼的消費者和生產者利益、稅項、津貼、價格管制、關稅或壟斷的 DWL、TSS 損
  失、固定價格下的收益或工資總額、價格上限下的消費者盈餘增減、關稅收入、生產者盈餘增加、消
  費者盈餘損失和配額租金。各區域紋理互不相同，附有雙語標示，拖曳曲線時會跟隨移動。選單已分
  組，分不清哪條是哪條曲線時會詢問；「兩邊之間…」可為兩條曲線或水平之間的任何區域加上陰影。
   -->
- **Marking scheme in HKEAA notation** on structured question parts: marking points with
  marks, \`/\` alternatives, "any N @ 1", \`max: N\`, "mark the FIRST N only", OR routes,
  level descriptors and Effective Communication marks. Prints in the teacher version
  and the answer key; the student paper is unchanged.
  <!-- zh: **以 HKEAA 格式撰寫評卷參考**，用於結構題的分題：得分點及分數、\`/\` 代替答
  案、「any N @ 1」、\`max: N\`、「只評前 N 項」、OR 路徑、等級描述和 Effective Communication 分。
  教師版和答案頁會列印；學生試卷不變。 -->
- **MCQ rationale and source note**: per option, why it is right or wrong, and a
  "Source:" line such as "modelled on DSE 2023 Q1". Teacher version and answer key only;
  rationale follows its option when paper versions shuffle.
  <!-- zh: **MCQ 解釋和出處註**：逐個選項說明為何正確或錯誤，另有「Source:」一行，例
  如「modelled on DSE 2023 Q1」。只見於教師版和答案頁；試卷版本洗牌
  時，解釋跟隨其選項。 -->
- **Shaded areas on diagrams**: consumer surplus, producer surplus, deadweight loss and
  tax revenue presets, plus a free shape; grey shade or hatch, draggable label. Areas
  follow the curves they are built on.
  <!-- zh: **圖表上的陰影區域**：消費者盈餘、生產者盈餘、效率損失和稅收的預設區域，另有自由形狀；
  可選灰色陰影或紋理，標示可拖曳。區域跟隨其所依據的曲線。 -->
- **Hatch patterns for shaded areas**, so areas still tell apart on a black-and-white
  photocopy: diagonal, reverse diagonal, cross-hatch, horizontal, vertical or dots, at
  normal or dense spacing. New CS, PS, DWL and tax revenue areas each start in their own
  pattern; areas you already drew keep their look.
  <!-- zh: **陰影區域的紋理圖案**，黑白影印後仍分辨得出各區域：斜線、反斜線、交叉線、橫線、直線
  或點，疏密各有普通和密集。新增的消費者盈餘、生產者盈餘、效率損失和稅收區域各自採用不同圖
  案；已畫好的區域外觀不變。 -->
- **Revenue areas on diagrams**: total revenue (P × Q) at an equilibrium, and the revenue
  gain and loss between E₀ and E₁ after a shift — even when the gain or loss is an
  L-shape. Pick which points they measure; they follow the points when you drag them.
  <!-- zh: **圖表上的收益區域**：均衡點的總收入（P × Q），以及平移後 E₀ 與 E₁ 之間
  的收益增減，即使增減呈 L 形也可。自選量度哪些點；拖曳點時，區域隨之移動。 -->
- **Shift a curve**: shift D or S left/right/up/down by a percentage to get D₁ (or S₁),
  the shift arrow and the new equilibrium E₁ with guide lines and P₁/Q₁ labels.
  <!-- zh: **平移曲線**：將 D 或 S 向左、右、上、下按百分比平移，得出 D₁（或 S₁）、
  平移箭頭和新均衡點 E₁，並附輔助線和 P₁/Q₁ 標示。 -->
- **Model answer diagrams on long questions**: attach a diagram to a part's answer
  from its ⋯ menu ("Add model diagram") and draw it with the same diagram tools. It
  prints in the teacher version and the answer key; the student paper is unchanged.
  <!-- zh: **長題目的參考答案圖表**：從分題的 ⋯ 選單選擇「加入參考圖表」，並以同一套圖表工具
  繪畫。教師版和答案頁會列印；學生試卷不變。 -->
- **Graph answer space**: a blank-axes box (optional grid, axis labels, 12/16/20/24
  lines, half or full width) that students draw on, in any part or sub-part.
  <!-- zh: **圖表答題空間**：空白座標軸方格（可選格線、座標軸標示、12/16/20/24 行、
  半幅或全幅），供學生在任何分題或子分題中繪圖。 -->
- **Folders on the start screen**: create, rename and delete folders; move documents in
  from the menu or by dragging; search and filter inside a folder. Folders are kept in
  backups.
  <!-- zh: **開始畫面的資料夾**：建立、重新命名和刪除資料夾；從選單或拖曳將文件移入；在資料夾內
  搜尋和篩選。備份已包括資料夾。 -->
- **One Export button** for \`.docx\`, PDF and \`.json\`, chosen inside the dialog; options
  that do not apply to a format are greyed with a reason.
  <!-- zh: **單一匯出按鈕**，在對話框內選擇 \`.docx\`、PDF 或 \`.json\`；不適用
  於該格式的選項會變灰並說明原因。 -->
- **What's new**: the first time a new version opens, a short note lists what it adds,
  once. "What's new" beside Send feedback on the start screen, and in the editor's ⋯
  menu, lists every release.
  <!-- zh: **最新功能**：新版本首次開啟時，會顯示簡短說明列出新增項目，只顯示一次。開始畫面意見
  回饋旁的「最新功能」，以及編輯器 ⋯ 選單內的同名項目，會列出每個版本。 -->
- **Worksheets from a newer version open safely**: a file saved by a newer Econ Worksheet
  opens read-only with a note to update, and is never overwritten. "Duplicate as editable
  copy" makes a copy you can edit now.
  <!-- zh: **較新版本的工作紙可安全開啟**：較新版 Econ Worksheet 儲存的檔案會以
  唯讀方式開啟，並提示更新，絕不會被覆寫。「建立可編輯的副本」可立即產生能編輯的副本。 -->
- **Diagrams that stay connected**: an equilibrium placed on a crossing follows its
  curves, so shifting S₁ moves E₁ with it. Add MR (same intercept, twice as steep),
  a line parallel or tangent to another (CPF, terms of trade), price-level and vertical
  lines, and brackets or arrows between two points: shortage, the tax wedge "t",
  P₁→P₂ on the axis. They follow what they measure.
  <!-- zh: **互相連動的圖表**：放在交叉點上的均衡點會跟隨其曲線，所以移動 S₁，E₁ 便隨之移
  動。可加入 MR（截距相同、斜度兩倍）、與另一線平行或相切的線（CPF、貿易條件）、價格
  水平線和垂直線，以及兩點之間的括號或箭頭：短缺、稅楔「t」、座標軸上的 P₁→P₂。它們
  跟隨所量度的對象。 -->
- **Axis scales for diagrams**: give an axis a maximum (30 wheat, 60 cloth) and type a
  point's position as values; empty tick labels print their value.
  <!-- zh: **圖表座標軸刻度**：可為座標軸訂下最大值（30 小麥、60 布），並以數值輸入點的位
  置；空白刻度標示會印出其數值。 -->
- **Diagram templates for every diagram the marking schemes ask for**, grouped by topic
  with a search box: supply and demand shifts (one curve or both), elastic and inelastic
  revenue boxes, fixed supply, labour importation, surplus; price ceiling, minimum wage,
  quotas and deadweight loss; per-unit tax and subsidy burdens, Lorenz curve; AD–AS shifts,
  output gaps, self-adjustment, LRAS growth; money supply and demand shifts;
  exchange-rate revenue, tariff, import quota; monopoly (MC constant, MC = 0, MC falls)
  and PPF trade. Each ships the after-state — both curves, both equilibria, the arrows.
  <!-- zh: **評卷參考要求的每個圖表都有範本**，按課題分組，附搜尋框：供求平移（一條或兩條曲線）、
  彈性和無彈性的收益方格、固定供應、輸入勞工、剩餘；價格上限、最低工資、配額和效率損失；從
  量稅和津貼的負擔、Lorenz 曲線；AD-AS 平移、產出差距、自我調整、LRAS 增
  長；貨幣供應和需求平移；匯率收益、關稅、進口配額；壟斷（MC 不變、MC = 0、MC 下
  降）及 PPF 貿易。每個範本都附有變動後的狀態：兩條曲線、兩個均衡點和箭頭。 -->

### Changed
- **Diagrams draw P and Q change arrows the way marking schemes do**: outside the axes,
  below the Q₀ Q₁ labels and left of P₀ P₁, and the tick labels now sit right against
  their axis. Brackets and gaps on an axis sit there too; drag one to move it further out
  or back in. The tax t and subsidy s between S₀ and S₁ are always an arrow onto S₁ —
  up for a tax, down for a subsidy — and turn round if you drag S₁ past S₀.
  Equilibrium points now come without an E₀ / E₁ name, as schemes usually draw them;
  select a point and click **Label E₀** (it offers the next free number) to add one, and
  it lands right of the dot, clear of the curves. Diagrams you already made keep their
  names.
  <!-- zh: **圖表上的 P 和 Q 變動箭頭，畫法與評卷參考一致**：位於座標軸外，在 Q₀ Q₁ 標
  示之下、P₀ P₁ 之左，刻度標示亦緊貼座標軸。座標軸上的括號和間距也在該處；拖曳可將它
  移遠或移回。S₀ 與 S₁ 之間的稅項 t 和津貼 s 一律是指向 S₁ 的箭頭：稅項向
  上，津貼向下；將 S₁ 拖過 S₀ 時會掉轉方向。均衡點不再自動附帶 E₀ / E₁ 名
  稱，與評卷參考的一般畫法相同；選取點後按 **Label E₀**（會建議下一個空號）即
  可加上，標示會置於點的右側，避開曲線。已有的圖表保留原有名稱。 -->
- **Desktop: Export → PDF saves a file directly, no print sheet.** Choose where in the
  save dialog (it starts in your exports folder, like \`.docx\`); the status line then
  offers Show in Finder / Explorer. In a browser, PDF still goes through the print
  dialog's Save as PDF.
  <!-- zh: **桌面版：匯出 → PDF 直接儲存檔案，不再出現列印頁。** 在儲存對話框選擇位置（
  預設為匯出資料夾，與 \`.docx\` 一樣）；完成後狀態列提供「在 Finder 中顯示」
  （Windows 為 Explorer）。在瀏覽器中，PDF 仍經列印對話框的「另存為 PDF」。
   -->
- **Smoother buttons, menus and dialogs**: buttons press in and ease their colours,
  menus grow out of the button that opened them, and dialogs fade in instead of
  appearing all at once. Quick enough never to slow you down.
  <!-- zh: **更流暢的按鈕、選單和對話框**：按鈕有按下效果並平滑轉色，選單從開啟它的按鈕展開，對
  話框淡入而非突然出現。速度夠快，絕不拖慢操作。 -->

- **The inflationary and deflationary gap templates mark the gap just above the output
  axis**, between Y₀ and Yf, with its name above the arrow. It still follows AD, SRAS
  and LRAS when you drag them.
  <!-- zh: **通脹差距和通縮差距範本把差距標在產出軸之上**，位於 Y₀ 與 Yf 之間，名稱在箭
  頭上方。拖曳 AD、SRAS 和 LRAS 時，差距仍會跟隨。 -->
### Fixed
- **Shift a copy in an English-only worksheet named the copy S₅₀** (and its ticks P₅₀
  and Q₅₀). It is now S₁, with P₁ and Q₁.
  <!-- zh: **在純英文工作紙中平移副本，副本被命名為 S₅₀**（刻度為 P₅₀ 和 Q₅₀）。現
  在改為 S₁，刻度為 P₁ 和 Q₁。 -->
- **The import-tariff template had no imports**: Pw + t sat above the market's own
  equilibrium. It now sits between Pw and it, with Q₁, Q₂ and the imports QM marked. The
  old four-quantity figure is still there as "Tariff: welfare areas".
  <!-- zh: **進口關稅範本沒有進口量**：Pw + t 位於市場本身的均衡點之上。現在位於 Pw 與
  均衡點之間，並標示 Q₁、Q₂ 和進口量 QM。舊有的四數量圖仍保留為「Tariff: welfare areas」。
   -->
- **PDF printed every marks label twice** ("(4 marks)" after the text and again at the
  right margin). It now prints once, at the right.
  <!-- zh: **PDF 的分數標示列印了兩次**（文字後印一次「(4 marks)」，右邊界再印一次）。
  現在只在右邊印一次。 -->
- **Desktop PDF: the cover's corner box printed solid black.** Its diagonal now prints
  as a line.
  <!-- zh: **桌面版 PDF：封面角落的方格印成全黑。** 現在其對角線會印成一條線。 -->
- **Desktop: Export → PDF opens the print sheet** instead of failing silently.
  <!-- zh: **桌面版：匯出 → PDF 會開啟列印頁**，而不是無聲失敗。 -->
- **Print PDF lost every arrowhead and pie hatching** (axis arrows, shift arrows,
  flow-chart arrows, hatched and dotted pie slices). All now print.
  <!-- zh: **列印 PDF 時所有箭頭和圓餅圖紋理消失**（座標軸箭頭、平移箭頭、流程圖箭頭、有紋
  理和點狀的圓餅圖扇形）。現已全部列印。 -->
- **Dragging a document onto a folder now works in the desktop app.**
  <!-- zh: **現在可在桌面版把文件拖到資料夾上。** -->
- **Desktop: dropping a worksheet file onto the start screen imports it.** Drop several
  \`.json\` files at once to add them all to your list; nothing already there is replaced.
  <!-- zh: **桌面版：把工作紙檔案拖到開始畫面即可匯入。** 一次拖入多個 \`.json\` 檔案，
  可全部加到列表；原有文件不會被取代。 -->
- **The page rail now appears for a mock paper with a cover and one page** — the cover
  counts as a page, and its card lights up while you are on it.
  <!-- zh: **有封面和單頁的 Mock 試卷現在會顯示頁面列**：封面算作一頁，在封面上時其卡片會
  亮起。 -->

## 0.3.0 — 2026-09-24

### Added
- **Export dialog**: question paper, a separate **answer key** \`.docx\`, or both, in any
  language, with **include/omit the cover page and the answer space** toggles.
  <!-- zh: **匯出對話框**：可匯出試卷、獨立的**答案頁** \`.docx\`，或兩者皆有，並可選擇
  任何語言，亦可切換**包含或不包含封面和答題空間**。 -->
- **Paper versions A–D**: seeded MCQ option shuffles with a per-version key and a
  version map in the answer key.
  <!-- zh: **試卷版本 A 至 D**：MCQ 選項按種子隨機排序，每個版本有各自的答案，答案頁附有
  版本對照表。 -->
- **Export for other apps**: ZipGrade key, plain key CSV, Kahoot \`.xlsx\`, Blooket CSV.
  <!-- zh: **匯出給其他應用程式**：ZipGrade 答案、純答案 CSV、Kahoot \`.xlsx\`、Blooket 
  CSV。 -->
- **Pre-print paper check**: marks, timing, missing answers and translations, shown
  before export.
  <!-- zh: **列印前試卷檢查**：匯出前顯示分數、時間、缺少的答案和缺少的翻譯。 -->
- **Backup all as one zip** and restore (never overwrites); **Trash** with 30-day restore.
  <!-- zh: **全部備份為一個 zip** 及還原（不會覆蓋現有檔案）；**垃圾桶**可在 30 日內還
  原。 -->
- **File dashboard**: saved documents as first-page thumbnails or a list, with search,
  kind filter and ordering. Desktop dialogs start in \`~/Documents/Econ Worksheets\` and
  exported files can be revealed in Finder/Explorer.
  <!-- zh: **檔案總覽**：已儲存的文件可用第一頁縮圖或清單顯示，並可搜尋、按類別篩選和
  排序。桌面版的對話框預設在 \`~/Documents/Econ Worksheets\` 開啟，匯出的檔案可在 Finder
  /檔案總管中顯示。 -->
- **In-app feedback**: a prefilled GitHub issue, an email, or copy to clipboard.
  <!-- zh: **應用程式內意見回饋**：預先填寫好的 GitHub issue、電郵，或複製到剪貼簿。 -->
- **Paste-anywhere download widget** for other websites, always pointing at the latest
  release.
  <!-- zh: **可貼到任何網站的下載小工具**，永遠連到最新版本。 -->

### Changed
- Start-screen sidebar decluttered; version shown with a manual "Check for updates".
  <!-- zh: 開始畫面的側欄更簡潔；會顯示版本，並提供手動「檢查更新」。 -->
- Updates download silently and show the banner only when ready; one check per launch.
  Pending edits are saved before the restart.
  <!-- zh: 更新會在背景下載，準備好才顯示通知列；每次啟動只檢查一次。重新啟動前會先儲
  存未儲存的改動。 -->

## 0.2.0 — 2026-09-23

### Added
- **Desktop app for macOS and Windows** (Tauri 2). Documents become files under the app
  data folder, saving uses the native dialog, and the app updates itself from GitHub
  Releases. The web app is unchanged and stays the primary target.
  <!-- zh: **macOS 和 Windows 桌面版**（Tauri 2）。文件會成為應用程式資料夾內的檔案，
  儲存時使用系統對話框，並會從 GitHub Releases 自動更新。網頁版不變，仍是主要版本。 -->

### Changed
- The sidebar is an inspector: excerpt rows and a mark-scheme grid, no dead ends.
  <!-- zh: 側欄改為檢視面板：以摘要列和評卷參考格顯示，不再有死胡同。 -->
- Contextual tools dock over the page: table and figure rows, right-click menus.
  <!-- zh: 相關工具浮在頁面上：表格和圖片的工具列，以及右鍵選單。 -->
- MCQ options with figures lay out two per row.
  <!-- zh: 附圖的 MCQ 選項改為每行兩個。 -->

## Earlier (web app, July–September 2026)

The web editor before it was versioned: bilingual on-page authoring of HKDSE-format
papers with click-to-edit on the paginated preview; MCQ and structured questions with
derived numbering and marks; sections, headings, stimuli, labelled sources and tables;
supply–demand, business-cycle, pie and flow-chart diagrams with a drawing canvas; cover
page and Paper 2 answer booklet (LQ mode) with dotted answer space; headers and
footers with a separate first page; faithful \`.docx\` export, print-to-PDF and
copy-for-Word, all built in the browser; autosave with undo/redo; the warm studio
theme.
<!-- zh: 版本編號之前的網頁編輯器：以中英雙語直接在頁面上撰寫 HKDSE 格式的試卷，並可在
分頁預覽上按一下即編輯；MCQ 和結構題，編號及分數自動計算；部分、標題、資料、附來源的圖
片和表格；供求、經濟周期、圓形圖和流程圖，並附繪圖畫布；封面及 Paper 2 答題簿（LQ 模式），
附點線答題空間；可設不同首頁的頁首和頁尾；忠實的 \`.docx\` 匯出、列印成 PDF 及複製到
Word，全部在瀏覽器內完成；自動儲存及復原／重做；暖色工作室主題。 -->
`;
