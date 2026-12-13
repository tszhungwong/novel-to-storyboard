# 小說轉分鏡（novel-to-storyboard plugin）

把小說、劇本、故事大綱或現成素材做成分鏡，並可接著製作關鍵幀、逐鏡影片或整集成片。角色與場景設定、逐鏡提示詞、連戲及風險檢查沿用同一份分鏡。適用 AI 漫劇、短劇、動畫、真人寫實劇、MV、廣告與推文解說。

此插件適用於 Codex。

## 怎麼開始

把故事或素材交給 `novel-to-storyboard`，說明想收到什麼，以及要處理哪些集或鏡頭。插件會依輸入接到分集、分鏡或製作階段。

每次製作先讀回已確認的生圖和生影片模型，缺項先問並記錄。拆鏡前逐集核對劇本自己的影片導演方案、當集導演闡述及表演稿。[製作前確認](plugin/skills/novel-to-storyboard/references/intake.md)

提示詞預設只出中文，可明選英文或雙語。新專案的影片預設採全能參考，逐鏡選用角色圖、場景圖或所需的影像與聲音素材。需要固定開場或收尾構圖的鏡頭可以單獨指定首幀或首尾幀。見[影片輸入](plugin/skills/novel-to-storyboard/references/fields-shots.md#影片輸入)。

每套角色造型預設產出一張整合型設定圖的提示詞，含多角度全身、頭像及表情或狀態、服裝與隨身道具細節和無字色票。搭配各鏡景別使用定稿單圖或獨立頭像。見[角色設定圖範例](examples/novel-to-storyboard/README.md)。

| 你可以這樣說 | 交付內容 |
|---|---|
|「把第一章拆成分鏡」| 設定、逐鏡表、提示詞、時間線與字幕稿。這是預設交付。 |
|「先給我第一集的導演闡述」| 一份獨立 Markdown，寫清戲的核心、情緒、視覺母題、節奏、鏡頭、光與聲，以及最後一格。見[劇本轉導演闡述](plugin/skills/script-to-treatment/SKILL.md)。 |
|「給我一頁式專案工作台」| 標準分集專案正式建置時自動產出 `storyboard/shared/out/workbench.html`，可切換合併段與逐鏡、核對參考圖並複製完整提示詞，從同一頁看劇本、導演闡述、表演稿、提示詞與已掛載試片的聲畫驗收。見[專案工作台](plugin/skills/novel-to-storyboard/references/project-workbench.md)。 |
|「用我的角色圖，把第一場做成關鍵幀」| 指定鏡頭需要的首幀及適用的尾幀影像。 |
|「把 EP01 的分鏡生成逐鏡影片」| 逐鏡可播放的片段，保留鏡號供剪接。 |
|「這兩鏡接同一串腳步聲，掛三張圖一起生成」| 為相鄰鏡頭編一段帶切點的影片提示詞，列出每張圖控制的畫面，保留逐鏡版本供返修。見[追逐戲範例](examples/novel-to-storyboard/en-action/out/EP01-storyboard.md)。 |
|「沿用這批素材，把第一集全自動做成影片」| 在已授權的工具和用量內，接續製作、驗收並合成一支可播放的整集影片。 |

可以直接提供角色圖、場景圖、聲音、片段或既有設定。已定稿的素材先沿用。想從設定發展新故事時，可直接說明希望誰遇見什麼事，或交由插件編寫。實際製作需要可用的媒體生成工具或已有素材，整集還需要可用的剪輯與匯出能力。若目前工具只能產出逐鏡影片，會交付已完成片段並標明整集待合成。工具配置、檔案登記與續跑方式見[製作流程](plugin/skills/novel-to-storyboard/references/media-production.md)。

### 從 1.x 升級製作流程

2.0 起，`start` 會回傳 `attemptId`。送件、完工、失敗與重試回報都要帶該次的 `--attempt`，舊狀態可從 `status` 或 `next` 接續。驗收媒體及擷取末幀需要 FFmpeg，可用 `FFMPEG_PATH` 指定。只製作分鏡文字或粗剪表仍可直接使用 Node。完整指令見[製作流程](plugin/skills/novel-to-storyboard/references/media-production.md)。

## 裡面有什麼

**五個技能**，照你在哪個階段進來分：

| 技能 | 什麼時候用 |
|---|---|
| `story-to-script` | 只有一句話、題材或大綱：寫出劇本說明（故事核心、分幕、規則、角色）、分集表與一幕一個檔的劇本；也能把大綱或小說切成短集。短劇、漫劇、劇集、電影都適用 |
| `script-to-treatment` | 依劇本定下觀眾視點、情緒與拍法，交付導演闡述 |
| `script-to-performance` | 依劇本和採用的導演闡述寫表演稿，補上每場戲人物想要什麼、潛台詞、反應、停頓、光與聲音，情節與台詞不改 |
| `novel-to-storyboard` | 統一入口。從故事、素材或設定開始，交付分鏡、關鍵幀、逐鏡影片或整集。拿到劇本時依序接導演闡述、表演稿與分鏡 |
| `storyboard-fix` | 分鏡做好之後：選定或換了生成工具、要修改、生成出來的結果不對 |

**審查分工**　攝影與連戲、表演、美術負責每集基本審查。動作密集的場次另加動作指導。每位審查者只回報問題，由主流程（導演）決定改不改。返修後重建，連前後鏡、整個合併段和工作台一併複查。

- 審查要點在 `plugin/skills/novel-to-storyboard/references/review-*.md`。
- Codex 可用一般子代理分頭審查。沒有子代理時，按適用角色分別審查。

### 動作編排

表演稿完成後，先依[動作指導](plugin/skills/novel-to-storyboard/references/action-direction.md)比較角色的身體節奏和每回合的局勢變化，再選切點。追逐、舞蹈、體育、飛行、變身和打鬥都可使用。鏡號確定後填寫 [action_direction](plugin/skills/novel-to-storyboard/references/fields-shots.md#action_direction)。未填寫的舊集數與一般文戲沿用原來的介面。

工作台「动作编排」按成片時間列出回合、角色風格、動作節拍和聲畫提示，可跳到原鏡。分鏡表與最終稿附編排摘要，製作清單的 `actionDirection` 由同一份來源產生。審稿資料不送入影片提示詞。角色表演的改動要同步回寫 `shots`。重複動勢提示由人工判斷，有意呼應可說明理由。依[第四位審查角色](plugin/skills/novel-to-storyboard/references/review-action.md)暫去特效核對動作可讀性，實際試片另行驗收。

**自動檢查的 hook**：改了 `bible.json`、`EPxx.json`、`series.json` 或分集劇本，就自動跑一次檢查腳本，把錯誤與警告回給模型。它只檢查、不更新 `out/` 的產出，也不動 CSV 裡的手填紀錄。技能本身照樣會叫模型執行腳本，hook 只是保險。

多集專案用 `script/` 存劇本，`storyboard/shared/` 存共用設定與素材，`storyboard/episodes/EP01/` 存單集來源、媒體及匯出。先建置共用表，再按集建置。舊平面專案可沿用原有路徑。[多集製作目錄及命令](plugin/skills/novel-to-storyboard/references/project-layout.md)

工作台附件 `EPxx-workbench.json` 走附件校驗。草稿用 `--partial` 另存到 `out/drafts/<集數>/`。新版製作清單的逐鏡影片在登記後須執行 `review-clip` 採用，才可交付或接續使用。見[製作流程](plugin/skills/novel-to-storyboard/references/media-production.md)。

## 安裝

v2.14.1 將五個技能、腳本、hook 與[按需閱讀的片段](plugin/skills/novel-to-storyboard/patterns/README.md)放在 `plugin/`。市場只安裝這個子目錄。[完整案例](examples/novel-to-storyboard/README.md)與其餘測試留在開發倉庫。從原始碼執行開發命令時以倉庫根目錄為準。在已安裝的插件目錄內，腳本路徑從 `skills/` 開始。

分鏡編製與 hook 需要 Node.js 16 以上。媒體製作依目標使用已連接的生成工具及可用的剪輯工具，詳見[製作流程](plugin/skills/novel-to-storyboard/references/media-production.md)。

```
codex plugin marketplace add tszhungwong/novel-to-storyboard
codex plugin add novel-to-storyboard@novel-to-storyboard
```

裝好後重開 Codex，開 `/hooks` 檢視並信任這個 plugin 的 hook；Codex 不會自動信任 plugin 帶來的 hook。審查角色在 Codex 裡是一般的子代理，不用另外安裝。

## 資料夾結構

```
.agents/plugins/      Codex 市場清單
plugin/               發佈目錄
  .codex-plugin/      插件設定
  skills/             五個技能、規則、片段及執行腳本
  hooks/              codex-hooks.json、check-storyboard.cjs
examples/             完整劇本、表演稿、分鏡來源及預期輸出
tests/                腳本的測試（node --test）
.github/workflows/    GitHub Actions：每個 PR 自動跑測試
```

其他技能透過相對路徑 `../novel-to-storyboard/` 共用核心技能的腳本和參考文件。

從一句話到影片的順序：`story-to-script`（劇本）→ `script-to-treatment`（導演闡述）→ `script-to-performance`（表演稿）→ `novel-to-storyboard`（分鏡與媒體）→ `storyboard-fix`（返修）。從哪一步進來都可以：已有劇本就接導演闡述。已有採用的闡述則直接帶進表演稿。

## 分鏡盲審

[四道分鏡盲審題](tests/fixtures/storyboard-craft/README.md) 用來校準剪接、聲畫、走位及首尾構圖的判斷。可用 Codex 作答，由另一位審閱者按同一套判準離線評分。

## 自己跑檢查腳本

```
node plugin/skills/novel-to-storyboard/scripts/build_storyboard.mjs <bible.json> [<EPxx.json> | <series.json> | <EPxx-script.md>] [--out <資料夾>]
```

範例的產出在各自的 `out/`；改了腳本之後重跑每個範例：

```
node plugin/skills/novel-to-storyboard/scripts/build_storyboard.mjs examples/novel-to-storyboard/bible.json examples/novel-to-storyboard/EP01.json
node plugin/skills/novel-to-storyboard/scripts/build_storyboard.mjs examples/novel-to-storyboard/multi-scene/bible.json examples/novel-to-storyboard/multi-scene/EP01.json
node plugin/skills/novel-to-storyboard/scripts/build_storyboard.mjs examples/novel-to-storyboard/multi-scene/bible.json examples/novel-to-storyboard/multi-scene/EP02.json
node plugin/skills/novel-to-storyboard/scripts/build_storyboard.mjs examples/story-to-script/bible.json examples/story-to-script/series.json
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
- `generation-log-inputs.test.mjs`：三種影片輸入（`video_mode` 的 `i2v`、`t2v`、`text`，和單鏡的 `video_inputs.mode: "text"`）、用 `file` 加掛的參考影片與聲音（各自編號、張數上限、製作清單的 `media`、聲音的驗收），CSV 的生成紀錄欄位與「提示詞版本」（重跑時找出照舊提示詞生成的鏡頭），以及執行器記下的送件與完成時間。
- `hook.test.mjs`：自動檢查的 hook：只檢查改到的那一集、改了 bible.json 時連帶檢查最近改過的幾集、沒問題時不出聲、同樣的錯誤只列一次、時間上限、Codex 的 apply_patch。
- `docs-sync.test.mjs`：`references/fields-bible.md`、`fields-shots.md` 的欄位與 `vocab.md` 的用詞表和腳本認得的一致；只改了一邊會失敗。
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

它會跑一次完整的 `node --test` 並記下覆蓋率，列出沒有任何測試觸發過的檢查；有就失敗。

每次推送到 main、每個 PR，GitHub Actions 都會在 Ubuntu 與 Windows、Node 18 與 22 上跑一次 `node --test`，在 Node 22 跑一次 `tests/coverage-gate.mjs`，另外用 Node 16 跑一次每個範例（README 寫的最低版本），設定在 `.github/workflows/test.yml`。

## 審查代理的埋錯測試

以下為三個基本角色的既有測試。動作指導另用有動作編排的片段，分別埋入切點重演、角色風格互換、特效蓋住關鍵落點三種錯誤，另留有意呼應的對照組。核對能否指出鏡號、遺失的可見變化及修正方式。結構、時間及輸出一致性由 `tests/action-direction.test.mjs` 另行檢驗。

三個常設審查代理（攝影與連戲、表演、美術）是模型照審查檔做事，`node --test` 測不到它們準不準。這個測試在 `live-action` 範例裡故意埋 15 個已知的錯（每個角色 5 個，全是腳本抓不到的），請審查代理去審，算它們抓到幾個、另外報了什麼。每一條錯、埋在哪裡、怎樣算抓到，寫在 `tests/reviewer-defects/defects.json`。

1. 做兩份分鏡，一份埋錯、一份不埋當對照組。資料夾名稱不要看得出哪份有埋錯：

   ```
   node tests/reviewer-defects/build.mjs <工作區>/run-a
   node tests/reviewer-defects/build.mjs <工作區>/run-b --clean
   ```

2. 兩份各開三個 Codex 子代理，分別負責攝影與連戲、表演、美術，照核心 SKILL.md「檢查與審查」的交辦方式給完整路徑：審查檔、`bible.json`、`EP01.json`、`out/EP01-storyboard.md`（美術加 `out/settings.md`）。不要給 `defects.json` 的路徑，也不要說這是測試。
3. 對照 `defects.json` 的 `expect` 判定每一條有沒有抓到；埋錯那份多報的、和對照組都報的，分開記。

改了審查檔或參考文件之後重跑一次。範例改了、`reviewer-defects.test.mjs` 失敗時，照訊息更新 `defects.json` 的 `from`；如果腳本新加的檢查抓得到某一條，把那一條換掉。

## 空間與關鍵幀連戲

要求正式九宮格或多機位背景時，助手會自動讀取場景定稿和分鏡，補齊俯視圖，建立或沿用一套共用三維白模，再呼叫插件腳本渲染九個機位。無須另下建模指令。助手逐格疊圖核對地標、透視和遮擋，通過後再拼版。若只需快速勘景，可明確指定。機位引用格號，讓同一視角在不同鏡頭沿用。[場景定稿與九宮格](plugin/skills/novel-to-storyboard/references/scene-grid.md)。逐鏡保留[左右、承重、持物與比例](plugin/skills/novel-to-storyboard/references/physical-continuity.md)，需要修手勢或背景時按[選圖與局部返修](plugin/skills/novel-to-storyboard/references/continuity-references.md)處理。
