# 小說轉分鏡（novel-to-storyboard plugin）

把小說、劇本、故事大綱或現成素材做成分鏡，並可接著製作關鍵幀、逐鏡影片或整集成片。角色與場景設定、逐鏡提示詞、連戲及風險檢查沿用同一份分鏡。適用 AI 漫劇、短劇、動畫、真人寫實劇、MV、廣告與推文解說。

同一個資料夾同時是 Claude Code 與 Codex 的 plugin。

## 怎麼開始

把故事或素材交給 `novel-to-storyboard`，說明想收到什麼，以及要處理哪些集或鏡頭。插件會依輸入接到分集、分鏡或製作階段。

| 你可以這樣說 | 交付內容 |
|---|---|
|「把第一章拆成分鏡」| 設定、逐鏡表、提示詞、時間線與字幕稿。這是預設交付。 |
|「用我的角色圖，把第一場做成關鍵幀」| 指定鏡頭需要的首幀及適用的尾幀影像。 |
|「把 EP01 的分鏡生成逐鏡影片」| 逐鏡可播放的片段，保留鏡號供剪接。 |
|「沿用這批素材，把第一集全自動做成影片」| 在已授權的工具和用量內，接續製作、驗收並合成一支可播放的整集影片。 |

可以直接提供角色圖、場景圖、聲音、片段或既有設定。已定稿的素材先沿用。想從設定發展新故事時，可直接說明希望誰遇見什麼事，或交由插件編寫。實際製作需要可用的媒體生成工具或已有素材，整集還需要可用的剪輯與匯出能力。若目前工具只能產出逐鏡影片，會交付已完成片段並標明整集待合成。工具配置、檔案登記與續跑方式見[製作流程](skills/novel-to-storyboard/references/media-production.md)。

### 從 1.x 升級製作流程

2.0 起，`start` 會回傳 `attemptId`。送件、完工、失敗與重試回報都要帶該次的 `--attempt`，舊狀態可從 `status` 或 `next` 接續。驗收媒體及擷取末幀需要 FFmpeg，可用 `FFMPEG_PATH` 指定。只製作分鏡文字或粗剪表仍可直接使用 Node。完整指令見[製作流程](skills/novel-to-storyboard/references/media-production.md)。

## 裡面有什麼

**三個技能**，照你在哪個階段進來分：

| 技能 | 什麼時候用 |
|---|---|
| `outline-to-episodes` | 手上只有大綱，或要切成每集幾十秒的短集：排分集表、寫分集劇本 |
| `novel-to-storyboard` | 統一入口。從故事、素材或設定開始，交付分鏡、關鍵幀、逐鏡影片或整集。 |
| `storyboard-fix` | 分鏡做好之後：選定或換了生成工具、要修改、生成出來的結果不對 |

**三個審查角色**：攝影與連戲、表演、美術。拆完一集、腳本檢查乾淨之後，三個角色各從自己的角度挑問題，只回報不改檔，由主流程（導演）決定改不改。

- 審查要點寫在 `skills/novel-to-storyboard/references/review-*.md`，兩個工具共用同一份。
- Claude Code 用 `agents/` 裡的三個代理；Codex 和其他能開子代理的工具，由技能叫它開一般的子代理，把審查要點交給它。
- 不能開子代理的環境（例如 claude.ai 的聊天），技能會自己照三份要點各走一遍。

**自動檢查的 hook**：改了 `bible.json`、`EPxx.json`、`series.json` 或分集劇本，就自動跑一次檢查腳本，把錯誤與警告回給模型。它只檢查、不更新 `out/` 的產出，也不動 CSV 裡的手填紀錄。技能本身照樣會叫模型執行腳本，hook 只是保險。

## 安裝

分鏡編製與 hook 需要 Node.js 16 以上。媒體製作依目標使用已連接的生成工具及可用的剪輯工具，詳見[製作流程](skills/novel-to-storyboard/references/media-production.md)。

**Claude Code**

```
/plugin marketplace add tszhungwong/novel-to-storyboard
/plugin install novel-to-storyboard@novel-to-storyboard
```

本機開發時，直接載入這個資料夾：`claude --plugin-dir <這個資料夾>`。

**Codex**

```
codex plugin marketplace add tszhungwong/novel-to-storyboard
codex plugin add novel-to-storyboard@novel-to-storyboard
```

裝好後重開 Codex，開 `/hooks` 檢視並信任這個 plugin 的 hook；Codex 不會自動信任 plugin 帶來的 hook。審查角色在 Codex 裡是一般的子代理，不用另外安裝。

> Codex 的部分照 Codex 的 plugin 格式寫好了，但還沒有在 Codex 上實際跑過；遇到問題請回報。

**claude.ai**

在 Customize > Plugins > Add > Upload plugin 上傳整個 plugin（把這個資料夾壓成 zip）。聊天只載入技能，hook 和代理會被略過，審查改由技能自己照三份要點走。另外兩個技能用 `../novel-to-storyboard/` 讀核心技能的檔案，官方文件沒有說聊天裡技能之間的相對路徑讀得到：三個技能要一起上傳，讀不到時從 `novel-to-storyboard` 開始。在 Customize > Skills 單獨上傳技能時，只有 `skills/novel-to-storyboard` 能自己用。

## 資料夾結構

```
.claude-plugin/       Claude Code 的 plugin 與 marketplace 設定
.codex-plugin/        Codex 的 plugin 設定
.agents/plugins/      Codex 的 marketplace 設定
skills/
  novel-to-storyboard/  核心技能、參考文件、範例、scripts/build_storyboard.mjs 與 scripts/run_production.mjs
  outline-to-episodes/  大綱轉分集：SKILL.md、examples/
  storyboard-fix/       換工具、修改、生成結果不對：SKILL.md
agents/               Claude Code 的三個審查代理
hooks/                hooks.json（Claude Code）、codex-hooks.json（Codex）、check-storyboard.cjs
tests/                腳本的測試（node --test）
.github/workflows/    GitHub Actions：每個 PR 自動跑測試
evals/                評測案例（claude plugin eval 讀這裡）
evals-craft/          剪接、聲畫與走位的四題正反對照
```

其他兩個技能共用核心技能的腳本與參考文件，用相對路徑 `../novel-to-storyboard/` 指過去，所以三個技能要一起安裝。

## 評測

本機與 CI 用 `node --test tests/eval-suite.test.mjs` 驗證評分規則、正反例和既有專案夾具。正式模型測試用 Claude Code 的 `plugin eval` 比較安裝與未安裝插件的結果。案例涵蓋從故事開始、單集限時、指定鏡返修、每集切換工具、場內中斷續作、真實末幀與缺聲軌交付。

單題試跑可在 Linux 或 WSL2 用 `claude plugin eval . --case fix-one-shot --runs 1 --ablation none --scaffold --no-publish --allow-tools Bash Write Edit`。發布對照組的版本固定、成本上限、留存逐項結果與四個結構核對命令見[評測操作說明](evals/README.md)。

需要校準審稿判斷時，另跑四道[分鏡創作評測](evals-craft/README.md)。題目成對提供可直接採用與需要修正的剪法，分別檢查保住首尾及音節、後配與原生聲音的交接、持物與畫框，以及三種常用拍法的例外。

## 自己跑檢查腳本

```
node skills/novel-to-storyboard/scripts/build_storyboard.mjs <bible.json> [<EPxx.json> | <series.json> | <EPxx-script.md>] [--out <資料夾>]
```

範例的產出在各自的 `out/`；改了腳本之後重跑每個範例：

```
node skills/novel-to-storyboard/scripts/build_storyboard.mjs skills/novel-to-storyboard/examples/bible.json skills/novel-to-storyboard/examples/EP01.json
node skills/novel-to-storyboard/scripts/build_storyboard.mjs skills/novel-to-storyboard/examples/multi-scene/bible.json skills/novel-to-storyboard/examples/multi-scene/EP01.json
node skills/novel-to-storyboard/scripts/build_storyboard.mjs skills/novel-to-storyboard/examples/multi-scene/bible.json skills/novel-to-storyboard/examples/multi-scene/EP02.json
node skills/novel-to-storyboard/scripts/build_storyboard.mjs skills/outline-to-episodes/examples/bible.json skills/outline-to-episodes/examples/series.json
```

`creature-fx`、`en-action`、`live-action` 三個範例照第一行的寫法跑。`multi-scene` 有兩集，EP01、EP02 都要跑，產到同一個 `out/`。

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
- `people-prompts.test.mjs`：人物的提示詞：頭像保留髮型、表情延續句和台詞與嘴唇不打架、原形的 `kind`、原生音訊誰不開口、看不到那一側的記號、四視圖與表情組圖的寫法、造型變體改了頭髮。
- `space-light.test.mjs`：同一個空間的場景定稿圖與機位背景圖、臨時演員 `extras`、看不到的光源、光的畫面方向、背景圖的景深字眼、道具圖不重複描述。
- `refs-t2v.test.mjs`：參考圖的指稱（混合模式標在哪裡、局部入鏡、影子的輪廓參照、`refs` 去重）、文字生影片（t2v）的做法、結束狀態的參考圖。
- `workflow-checks.test.mjs`：分集表的 `source_type`、一場一場寫的途中不叫人補鏡頭、usage 說明。
- `prompt-interactions.test.mjs`：上面幾項之間的交互：t2v 的表情子句、眼睛按人判斷、拉遠露出的人、驗收重點、影片的參考圖寫法（`video_ref_mode`）等。
- `hook.test.mjs`：自動檢查的 hook：只檢查改到的那一集、改了 bible.json 時連帶檢查最近改過的幾集、沒問題時不出聲、同樣的錯誤只列一次、時間上限、Codex 的 apply_patch。
- `docs-sync.test.mjs`：`references/fields-bible.md`、`fields-shots.md` 的欄位與 `vocab.md` 的用詞表和腳本認得的一致；只改了一邊會失敗。
- `examples.test.mjs`：每個範例重新產生一次，和 repo 裡的 `out/` 比對。改了腳本卻沒重跑範例，這裡會失敗：照上一節的指令重跑，再把 `out/` 一起提交。
- `plugin.test.mjs`：三份 manifest 的版號一致，技能與代理的名稱和檔名對得上。發新版時三份的 `version` 要一起改。
- `reviewer-defects.test.mjs`：審查代理埋錯測試的資料（`tests/reviewer-defects/defects.json`）還套得上現在的範例，而且每一條埋的錯腳本都抓不到。不跑審查代理本身，見下一節。

測試只在暫存資料夾裡建專案，不動範例的 `out/`。

腳本加了新的檢查，就要在 `check-messages.test.mjs` 加一筆會觸發它的案例。跑這個看有沒有漏：

```
node tests/coverage-gate.mjs
```

它會跑一次完整的 `node --test` 並記下覆蓋率，列出沒有任何測試觸發過的檢查；有就失敗。

每次推送到 main、每個 PR，GitHub Actions 都會在 Ubuntu 與 Windows、Node 18 與 22 上跑一次 `node --test`，在 Node 22 跑一次 `tests/coverage-gate.mjs`，另外用 Node 16 跑一次每個範例（README 寫的最低版本），設定在 `.github/workflows/test.yml`。

## 審查代理的埋錯測試

三個審查代理（攝影與連戲、表演、美術）是模型照審查檔做事，`node --test` 測不到它們準不準。這個測試在 `live-action` 範例裡故意埋 15 個已知的錯（每個角色 5 個，全是腳本抓不到的），請審查代理去審，算它們抓到幾個、另外報了什麼。每一條錯、埋在哪裡、怎樣算抓到，寫在 `tests/reviewer-defects/defects.json`。

1. 做兩份分鏡，一份埋錯、一份不埋當對照組。資料夾名稱不要看得出哪份有埋錯：

   ```
   node tests/reviewer-defects/build.mjs <工作區>/run-a
   node tests/reviewer-defects/build.mjs <工作區>/run-b --clean
   ```

2. 兩份各開三個審查代理（Claude Code 裝了這個 plugin 時用 `storyboard-camera-reviewer`、`storyboard-acting-reviewer`、`storyboard-art-reviewer`；其他環境開一般的子代理，給它代理檔的內容），照核心 SKILL.md「檢查與審查」的交辦方式給完整路徑：審查檔、`bible.json`、`EP01.json`、`out/EP01-storyboard.md`（美術加 `out/settings.md`）。不要給 `defects.json` 的路徑，也不要說這是測試。
3. 對照 `defects.json` 的 `expect` 判定每一條有沒有抓到；埋錯那份多報的、和對照組都報的，分開記。

改了審查檔、代理檔或參考文件之後重跑一次。範例改了、`reviewer-defects.test.mjs` 失敗時，照訊息更新 `defects.json` 的 `from`；如果腳本新加的檢查抓得到某一條，把那一條換掉。
