# 小說轉分鏡開發導覽

3.0.0 [六個主入口](plugin/README.md#六個主要技能)共用[交接流程](plugin/shared/workflow/film-workflow.md#製片與交接)。[01 獨立開發](plugin/skills/develop-story/SKILL.md)從正文反查人物選擇，正式對時才用[選擇檢查](plugin/shared/specifications/story-choices.md)。正式分鏡建置按需讀取 [formal.md](plugin/skills/novel-to-storyboard/formal.md)。[闡述](plugin/shared/directing/director-treatment.md)與[表演稿](plugin/skills/direct-scenes/references/performance.md)由 03 負責，[返修](plugin/shared/workflow/revision.md)供 04–06 共用。新案[按任務預留](plugin/shared/workflow/user-review.md#按任務控制新製作)見 `review-stages` 和 `production-runner` 測試。重剪後的[逐次使用](plugin/shared/production/editorial-handoff.md#重放裁取與跨切字幕)對應 `editorial-uses`，工作台摘要對應 `project-workbench`。

2.46.1 依[原稿與決定歸屬](plugin/shared/workflow/film-workflow.md#決定寫在哪裡)追到原稿及下游。[合併條件](plugin/shared/specifications/fields-shots.md#merges)由建置器核對。LibTV 的模型比對與兩種綁定共用 [prepare_libtv_prompt.mjs](plugin/shared/scripts/prepare_libtv_prompt.mjs) 的參數與模板檢查，完整請求由 [prepare_libtv_merge.mjs](plugin/shared/scripts/prepare_libtv_merge.mjs) 組裝。回歸見 `editorial-contract`、`distribution` 和 `libtv-merge`。

2.46 [人物自身的左右](plugin/shared/specifications/fields-shots.md#取景複算)在 camera_projection 的兩點量距以 `facing_xy` 和 `side` 核對，試排、逐鏡及組段的分界見 editorial-review 和 creative-decisions。後配條件回指及卡字動作原句在 build_storyboard 的交接檢查，測試見 merges。

2.45 [畫幅間距和水平距離](plugin/shared/specifications/fields-shots.md#取景複算)沿用 camera_projection。對白分段的整句提示與外置字幕核對在 build_storyboard，測試見 editorial-review 和 creative-decisions。

2.44 的[多鏡文字試排](plugin/shared/specifications/tool-capabilities.md#合併生成前的工具核對)由 build_storyboard 記上限和跳時邊界，prepare_libtv_prompt 對照逐鏡費量，export_storyboard_final 匯出選路。兩個綁定入口與 run_production 攔下試排組。film_review 區分局部暫緩與整集時序核對。

修改前先讀[倉庫維護規則](AGENTS.md)，查明規則歸屬與改動範圍。

[取景複算](plugin/shared/specifications/fields-shots.md#取景複算)由 [camera_projection.mjs](plugin/shared/scripts/camera_projection.mjs) 驗指定瞬間的鏡頭、取景邊界與單次平鏡反射。數值結果進製作清單，構圖用語與逐鏡、合併提示仍由 build_storyboard 組裝。無對白的零長度字幕不掛在工作台。

2.33 的單人與多人持物交接在 [physical_continuity.mjs](plugin/shared/scripts/physical_continuity.mjs) 解析；動作段首時碼由 build_storyboard 的 normaliseShotClock 與 cueText 統一，再供逐鏡、合併和引用模板使用。2.30 的合併核對納入共用段、圖序和兩份模板。跨切可見上限由 build_storyboard 傳入 film_review，機位高度衝突只降為取地標及光向。聲畫核對由 [director_supervision.mjs](plugin/shared/scripts/director_supervision.mjs) 按本鏡任務追溯。`film_review` 和 `review_points` 共用 [editorial_review.mjs](plugin/shared/scripts/editorial_review.mjs) 的正文段界。重建示例先讀[舊稿換版](plugin/shared/directing/director-supervision.md#逐鏡清理與核對)。`tests/fixtures/story-craft/gaze.json` 保留 2.28 的兩份回執，`gaze-history.json` 是同版複驗紀錄，`gaze-v2.json` 和 `gaze-v2-history.json` 對應 2.29 的五份回執及同版複驗。`gaze-v3.json` 是 2.30 的五份隔離初讀，2.45 以 `gaze-v3-plan.json` 回放原始完整清單，另核新舊影片詞差異、四鏡聲畫與舊回執不可移用。未提及的判讀須保留 pending。

- [人物選擇](plugin/skills/develop-story/references/development.md#各人先走一遍)由 [story_choices.mjs](plugin/shared/scripts/story_choices.mjs) 核對故事原文及事件區間，review_stages.mjs 可選擇在故事送審前執行。故事與選擇原稿由 connectStory 連結鏡號及字幕，導演總覽按人物和證據狀態呈現。測試見 tests/story-choices.test.mjs 和 tests/creative-decisions.test.mjs。

- [影片複核](plugin/shared/review/film-review.md)以 [film_review.mjs](plugin/shared/scripts/film_review.mjs) 串起事件、任務、時序和證據。`post_anchor` 核對成片的後製欄，採用稿以 checkPostDelivery 再查。頭像與表情組圖的引用見 tests/reference-citations.test.mjs。初讀與試片分別見 tests/audience-isolation.test.mjs 和 tests/motion-timing.test.mjs，整合測試見 tests/film-review.test.mjs。

- [創作決定歸屬](plugin/shared/workflow/film-workflow.md#決定寫在哪裡)、[專業審查分工](plugin/shared/review/paper-edit.md#專業審查分工)與[八項闡述](plugin/shared/directing/director-treatment.md#八項決定)各自維護一份。共用規則和雙 README 由 [一致性測試](tests/editorial-contract.test.mjs) 核對。
- [全片統籌](plugin/shared/directing/director-supervision.md)由 [director_supervision.mjs](plugin/shared/scripts/director_supervision.mjs)從鏡頭和合併段產生，供正式表、最終稿、製作清單與離線工作台共用。[預演與版本比對](plugin/shared/scripts/export_director_review.mjs)只讀清單。創作驗證用[八組新題](tests/fixtures/director-craft/README.md)。
- [市場清單](.agents/plugins/marketplace.json) 指向 [plugin/](plugin/)。發佈時保留兩者的相對位置，核對 [plugin.json](plugin/.codex-plugin/plugin.json) 版號相同。安裝後的根目錄就是 `plugin/` 內的內容。
- [技能入口](plugin/README.md) 沿用同一套相對路徑。專項規格在對應技能下。`plugin/shared/` 按用途分為 [流程](plugin/shared/workflow/film-workflow.md)、[導演](plugin/shared/directing/directing-film.md)、[審查](plugin/shared/review/paper-edit.md)、[規格](plugin/shared/specifications/fields.md)、[製作](plugin/shared/production/media-production.md) 及 `scripts/`（含 `workbench/`）。
- [建置](plugin/shared/scripts/build_storyboard.mjs)、[媒體製作](plugin/shared/scripts/run_production.mjs)、[檢查 hook](plugin/hooks/check-storyboard.cjs) 都從插件內載入依賴。
- [電影創作流程](plugin/shared/workflow/film-workflow.md) 連接六個主入口。[場次拍板](plugin/shared/scripts/scene_direction.mjs) 供文字、清單和工作台共用。[分階段審核](plugin/shared/workflow/user-review.md) 由 [review_stages.mjs](plugin/shared/scripts/review_stages.mjs) 記錄並供執行器查核。
- [範例導覽](examples/README.md)串起劇本、表演稿與分鏡。標準目錄短版、平面目錄技術基礎例與預期輸出留在倉庫，重建由 `tests/examples.test.mjs` 核對。
- [發佈邊界](tests/distribution.test.mjs)和[案例重建](tests/examples.test.mjs)可單獨執行。共用變更執行 `node tests/coverage-gate.mjs`。[創作盲題](tests/fixtures/storyboard-craft/README.md)與[審稿驗證](#審查代理的埋錯測試)另行核對。
- [創作反查](plugin/shared/review/editorial-review.md) 由 [文字校驗](plugin/shared/scripts/editorial_review.mjs) 與 [白模距離](plugin/shared/scripts/landmark_distance.mjs) 輔助，合併尾量由建置器計算。
- [場景功能與視線](plugin/skills/novel-to-storyboard/references/world-space.md)由場次拍板輸出，review_points 分開核對起幅、節拍、落幅與聲音。

- [電影序列與劇集大綱](plugin/skills/story-to-script/references/forms.md)用 `check_script.mjs` 驗專案，場號沿 `script_parse.mjs` 交到表演、估時與正式分鏡。`script_continuity.mjs` 只核[敘事接續](plugin/skills/story-to-script/references/episodes.md#敘事接續的核對表)已登記的場與狀態。對應 `tests/script-tools.test.mjs`、`tests/script-continuity.test.mjs`、`tests/workflow-checks.test.mjs`。是否值得保留或退回仍看[創作取捨](plugin/shared/workflow/film-workflow.md#創作取捨與退回)。

- [狀態與動機](plugin/shared/specifications/story-choices.md#條件與動機回放)由 story_choices.mjs 依事件順序重播，沿用導演總覽與工作台。[初讀落差](plugin/shared/review/review-audience.md#核對初讀落差)用 [audience_check.mjs](plugin/shared/scripts/audience_check.mjs) 封存及比對，review_stages.mjs 可在 board 送審時複查。三份原例與改錯回歸見 tests/story-understanding.test.mjs。

交付前按[逐鏡複核交接](plugin/shared/production/prompt-writing.md#逐鏡複核交接)對讀。`build_storyboard.mjs` 統一組裝聲音、時鐘及構圖，`staging.handoff` 列出待核原句，包括同側視線的候選人和交替接觸的時點。`prepare_libtv_prompt.mjs` 用 `comparePlans` 重算參考圖上限，`export_storyboard_final.mjs` 沿用同一路線。回歸在 `creative-decisions`、`prompt-assembly`、`merges`、`libtv-merge` 及 `physical-continuity-cli`。

## 故事盲審與同題對照

[開張短戲](tests/fixtures/story-craft/counter/prompt.md)、[十二集大綱](tests/fixtures/story-craft/debt/prompt.md)、[電影序列](tests/fixtures/story-craft/ferry/prompt.md)、[三集喜劇](tests/fixtures/story-craft/button/prompt.md)沿用[離線核對](tests/fixtures/storyboard-craft/README.md)，題名依次為 `story-counter`、`story-debt`、`story-ferry`、`story-button`。答題者只收一題和指定編劇規則，不讀示例、原作、判準及往次答案。凍結原答後才把一稿、原題與該題 `graders/` 交另一個乾淨上下文。以 `node --test tests/craft-eval.test.mjs` 核對[原答位置、規則版本、判讀與引文](tests/fixtures/story-craft/results.json)，不把及格率設成建置門檻。

02 的[隱瞞戲](tests/fixtures/story-craft/first-call/prompt.md)與[無對白喜劇](tests/fixtures/story-craft/dry-ground/prompt.md)用同一工具，題名 `story-first-call`、`story-dry-ground`。每稿依序合併電影與劇集正文，分別核首個依據、電影轉折與跨集後果。保留原場號；只給答題者題目和本版 02 所需規格。

- 《午夜當鋪》現稿直接讀[大綱](examples/story-to-script/outline.md)及[短戲](examples/novel-to-storyboard/pawnshop/script/EP01-script.md)，各自隔離評審。測試題的盲答與複測用來驗證判讀，不作教學稿。改稿後須重評。
- 短戲[首答](tests/fixtures/story-craft/counter/first.md)少了被叫停的行為。補入「遮住末句」的創作自查後[單次複測](tests/fixtures/story-craft/counter/retest.md)，腳步停了，但抬眼時能否趕上說話仍需排演。複測不是未見題。渡輪題與開發指引有相近場地，不當作完全陌生的情境。
- [當鋪同稿兩份初讀](tests/fixtures/story-craft/gaze.json)與[專項原答](tests/fixtures/lessons/)由 audience_check 核對發稿、預測與判讀。見[專項重建](examples/lessons/README.md)與 tests/lessons.test.mjs。

## 分鏡盲審

另見[導演統籌八組盲題](tests/fixtures/director-craft/README.md)。初讀者不會拿到評分條件。評審保留引文、理由與未決項，分開判斷創作效果和程式正確性。

[四道分鏡盲審題](tests/fixtures/storyboard-craft/README.md) 用來校準剪接、聲畫、走位及首尾構圖的判斷。可用 Codex 作答，由另一位審閱者按同一套判準離線評分。

## 實剪與交接

- 卡字由 film_review.mjs 的 lockCue 綁定台詞片段，建置器傳入實際分句。tests/examples.test.mjs 重建當鋪並移動動作驗退。
- [原速試剪](plugin/shared/production/animatic.md)由 render_animatic.mjs 產出 A/B 同長預演。run_production.mjs 與 merged_media.mjs 依逐鏡時碼審核實剪並保留來源，editorial_handoff.mjs 產生[回連檔](plugin/shared/production/editorial-handoff.md)。對應 tests/render-animatic.test.mjs、merged-production.test.mjs 及 editorial-handoff.test.mjs。

## 重建範例

在原始碼倉庫根目錄執行。從[範例導覽](examples/README.md)選擇標準目錄短版、雙人對話技術基礎例或專項。新案先看[《午夜當鋪》標準目錄與重建命令](examples/novel-to-storyboard/README.md#午夜當鋪十二秒短版)，對照稱呼、停手、鬆手和落地聲在逐鏡、合併提示詞與字幕中的位置。下列命令用於平面目錄範例。

平面目錄的產出在各自的 `out/`。改了腳本之後重跑受影響的範例：

```
node plugin/shared/scripts/build_storyboard.mjs examples/novel-to-storyboard/bible.json examples/novel-to-storyboard/EP01.json
node plugin/shared/scripts/build_storyboard.mjs examples/novel-to-storyboard/multi-scene/bible.json examples/novel-to-storyboard/multi-scene/EP01.json
node plugin/shared/scripts/build_storyboard.mjs examples/novel-to-storyboard/multi-scene/bible.json examples/novel-to-storyboard/multi-scene/EP02.json
node plugin/shared/scripts/build_storyboard.mjs examples/story-to-script/bible.json examples/story-to-script/series.json
```

`creature-fx`、`en-action`、`live-action` 三個範例照第一行的寫法跑。`multi-scene` 有兩集，EP01、EP02 都要跑，產到同一個 `out/`。另跑 `stamp-counter` 三集和[雨夜茶館參考版](examples/novel-to-storyboard/README.md)。執行 `node --test tests/examples.test.mjs` 可在暫存目錄重建所有案例並逐檔比對。

## 測試

改了腳本之後，在 repo 根目錄跑（需要 Node 18 以上）：

```
node --test
```

既有分鏡與插件測試涵蓋以下項目：

- `csv-records.test.mjs`：重跑時 CSV 手填紀錄的保留、備份、已移除檔（包含寫到一半失敗時紀錄不丟、不重複），以及集數和檔名的檢查。寫入失敗用環境變數 `STORYBOARD_TEST_FAIL_FILES` 模擬，只給測試用。
- `prompt-assembly.test.mjs`：提示詞怎麼組合（參考圖指稱、表情、尾幀的做法、嘴型、環境動態、聲音、運鏡、負面詞⋯）。
- `check-messages.test.mjs`：腳本的每一個檢查（錯誤、警告、提示）各觸發一次。一筆是一個範例加上要改的欄位與預期的訊息。
- `script-checks.test.mjs`：其他檢查與產出（打錯的欄位與值、寫壞的 JSON、字幕時間⋯）。
- `input-checks.test.mjs`：寫錯的輸入不會讓腳本當掉（打錯的編號、`line.who` 寫成名字、不是 UTF-8 的檔案、分集表的清單寫成字串），`false` 關掉的欄位，工具名的簡體寫法，`video_suffix` 的工具參數與小數畫幅。
- `people-prompts.test.mjs` 核對整合型角色設定圖、獨立頭像與表情組圖、原形的 `kind`、入鏡側的辨識記號、台詞及造型變體。
- `space-light.test.mjs`：同一個空間的場景定稿圖與機位背景圖、臨時演員 `extras`、看不到的光源、光的畫面方向、背景圖的景深字眼、道具圖不重複描述。
- `refs-t2v.test.mjs`：參考圖的指稱（混合模式標在哪裡、局部入鏡、影子的輪廓參照、`refs` 去重）、文字生影片（t2v）的做法、結束狀態的參考圖。
- `workflow-checks.test.mjs`：分集表的 `source_type`、一場一場寫的途中不叫人補鏡頭、usage 說明。
- `prompt-interactions.test.mjs`：上面幾項之間的交互：t2v 的表情子句、眼睛按人判斷、拉遠露出的人、驗收重點、影片的參考圖寫法（`video_ref_mode`）等。
- `reference-citations.test.mjs`：掛上去的每份素材都要在提示詞裡被指名：逐鏡影片加掛的圖寫圖號（文字模式用 `name`）、製作清單頂層的 `referenceTemplates` 涵蓋每張編號素材，以及 `prepare_libtv_prompt.mjs` 換成 LibTV 節點時的各種拒絕情況。

單人文字流程見[一次完成文字稿](plugin/shared/workflow/user-review.md#一次完成文字稿)。`build_storyboard.mjs --merge-review` 查所有相鄰切點，`prepare_libtv_prompt.mjs --compare` 查模型，`export_storyboard_final.mjs --libtv` 按本集影片模型匯出一份採用稿，`--retry-cap` 按最長單筆取捨。`staging` 取樣移速沿用 `film_review.mjs`，內審動作接點見 `screen-check`。另驗 `film-review.test.mjs`、`audience-isolation.test.mjs`。對應 `merges.test.mjs`、`libtv-merge.test.mjs`。`creative-decisions.test.mjs` 檢查入畫、原話及分拍揭詞。
- `generation-log-inputs.test.mjs`：三種影片輸入（`video_mode` 的 `i2v`、`t2v`、`text`，和單鏡的 `video_inputs.mode: "text"`）、用 `file` 加掛的參考影片與聲音（各自編號、張數上限、製作清單的 `media`、聲音的驗收），CSV 的生成紀錄欄位與「提示詞版本」（重跑時找出照舊提示詞生成的鏡頭），以及執行器記下的送件與完成時間。
- `hook.test.mjs`：自動檢查的 hook：只檢查改到的那一集、改了 bible.json 時連帶檢查最近改過的幾集、沒問題時不出聲、同樣的錯誤只列一次、時間上限、Codex 的 apply_patch。
- `docs-sync.test.mjs`：`plugin/shared/specifications/fields-bible.md`、`fields-shots.md` 的欄位與 `vocab.md` 的用詞表和腳本認得的一致；只改了一邊會失敗。
- `examples.test.mjs`：每個範例重新產生一次，和 repo 裡的 `out/` 比對。改了腳本卻沒重跑範例，這裡會失敗：照上一節的指令重跑，再把 `out/` 一起提交。
- `script-tools.test.mjs`：劇本與表演稿的檢查腳本（`check_script.mjs`、`check_performance.mjs`）：範例劇本專案與範例表演稿要通過，每一種必修的錯（缺段落、沒有分集表、場號對不上、原文改了字、多了台詞、★ 不是一個⋯）都要抓得到。
- `plugin.test.mjs`：Codex 插件與市場的版號一致，技能名稱及 Hook 入口能對到實際檔案。發新版時兩份的 `version` 要一起改。
- `production-fixtures.test.mjs`：指定鏡頭返修、分集換工具、中斷續作與真實末幀交接。
- `reviewer-defects.test.mjs`：審查代理埋錯測試的資料（`tests/reviewer-defects/defects.json`）還套得上現在的範例，而且每一條埋的錯腳本都抓不到。不跑審查代理本身，見下一節。

測試只在暫存資料夾裡建專案，不動範例的 `out/`。

腳本加了新的檢查，就在 `check-messages.test.mjs` 或對應的流程測試加一筆會觸發它的案例。跑下面的涵蓋率檢查確認每項都有重現。

```
node tests/coverage-gate.mjs
```

它會跑一次預設的 `node --test` 並記下覆蓋率，列出沒有任何測試觸發過的檢查；有就失敗。

每次推送到 main、每個 PR，由 [.github/workflows/test.yml](.github/workflows/test.yml) 在 Ubuntu 與 Windows 執行 Node 18 和 22 預設測試，在 Node 22 核對覆蓋率，並用 Node 16 建置文字範例。保留單張圖片驗證。預設測試與覆蓋率略過影音案例，預載 no-av.mjs 防止誤寫影音。

需要影音時，於 GitHub Actions 選[手動影音測試](.github/workflows/media.yml)再按 Run workflow。這是唯一會啟用影音案例的工作流。若新增會寫入、擷取或解碼影音的案例，用 [mediaTest](tests/fixtures/media-suite.mjs) 代替 test，將素材操作放進回呼。一般測試繼續用 test。

## 審查代理的埋錯測試

以下為三個基本角色的既有測試。動作指導另用有動作編排的片段，分別埋入切點重演、角色風格互換、特效蓋住關鍵落點三種錯誤，另留有意呼應的對照組。核對能否指出鏡號、遺失的可見變化及修正方式。結構、時間及輸出一致性由 `tests/action-direction.test.mjs` 另行檢驗。

三個常設審查代理（攝影與連戲、表演、美術）是模型照審查檔做事，`node --test` 測不到它們準不準。這個測試在 `live-action` 範例裡故意埋 15 個已知的錯（每個角色 5 個，全是腳本抓不到的），請審查代理去審，算它們抓到幾個、另外報了什麼。每一條錯、埋在哪裡、怎樣算抓到，寫在 `tests/reviewer-defects/defects.json`。

1. 做兩份分鏡，一份埋錯、一份不埋當對照組。資料夾名稱不要看得出哪份有埋錯：

   ```
   node tests/reviewer-defects/build.mjs <工作區>/run-a
   node tests/reviewer-defects/build.mjs <工作區>/run-b --clean
   ```

2. 兩份各開三個 Codex 子代理，分別負責攝影與連戲、表演、美術，照分鏡 formal.md「檢查與審查」的交辦方式給完整路徑：審查檔、`bible.json`、`EP01.json`、`out/EP01-storyboard.md`（美術加 `out/settings.md`）。不要給 `defects.json` 的路徑，也不要說這是測試。
3. 對照 `defects.json` 的 `expect` 判定每一條有沒有抓到；埋錯那份多報的、和對照組都報的，分開記。

改了審查檔或參考文件之後重跑一次。範例改了、`reviewer-defects.test.mjs` 失敗時，照訊息更新 `defects.json` 的 `from`；如果腳本新加的檢查抓得到某一條，把那一條換掉。
