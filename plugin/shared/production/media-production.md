# 從製作清單交付關鍵幀與影片

使用者要求實際媒體時，主技能先依[使用者分階段審核](../workflow/user-review.md)建立或讀回記錄。分鏡、實際清單與試製範圍獲准後才啟動。新案按[任務及預留額度](../workflow/user-review.md#按任務控制新製作)送審。批量製作另等試製審核與授權。儲存 JSON 觸發的校驗 hook 只做檢查。

## 產生清單及選定範圍

把核准的拍法、可觀察的失敗條件與備案對應到本批實際任務。

沿用本集的設定和鏡號，以 Node 執行插件內 `shared/scripts/` 下的腳本。以下以已有審核記錄的本集為例。建置後先查狀態，若分鏡待審，送審後停下；獲准才查可執行的下一項。

```text
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json storyboard/episodes/EP01/source/EP01.json
node "<插件安裝目錄>/shared/scripts/review_stages.mjs" storyboard/episodes/EP01/out/production/EP01.json status
```

通過後只接續核准的鏡頭與用量。

```text
node "<插件安裝目錄>/shared/scripts/run_production.mjs" storyboard/episodes/EP01/out/production/EP01.json next --goal clips --shots EP01-001,EP01-002
```

`--goal frames` 交付選定鏡頭實際規劃的獨立關鍵幀及專用起止幀。續接前段尚缺的影片時，先尋找已完成片段綁定；新增影片生成需要在委託範圍內。`--goal clips` 交付逐鏡影片，省略 `--shots` 會涵蓋本集。根據現有授權決定服務、模型和用量。依[使用者分階段審核](../workflow/user-review.md)先查進度。自動模式只在核准範圍呼叫工具，試製與終審都要停下。在途任務可查詢、收件。受限案每次 `start` 帶 `--provider`，保留 `attemptId` 供結算。`userReview.used` 含預留，`available` 是本版剩餘額。

## 選素材、執行與續跑

角色整合型設定圖以造型編號管理。定稿時核對所有角度、臉部、表情、細節和色票。逐鏡可以從母圖裁出可獨立閱讀的全身、背面或局部，特寫優先選獨立頭像。裁出的圖片可在影片的 `video_inputs.references` 以 `file` 掛上並寫明用途。掛整張母圖時，參考用途限於角色的外貌、衣著與比例，提示詞標明應忽略分格、色票、棚拍背景和站姿。

1. 核對製作清單、實際檔案和已採用版本。角色定稿、道具狀態、同朝向背景、已生成的首尾幀與影片，都可用 `bind 任務ID 本機檔案` 登記。既有實圖可以省去該節點的上游生成。用 `status` 檢查綁定結果。檔案內容和任務配方會參與重用判定；每個版本請用獨立檔名。
2. 清單頂層的 `models.image_tool`、`models.video_tool` 須對應本次已確認的兩個模型。舊清單若要開始新的圖像或影片任務，先補記模型或從設定重建。確定性裁圖使用本機工具。
3. 讀取 `next`，按 `inputs` 的順序與用途傳入檔案，在 `task.prompts` 選模型適用的語言，保留畫幅、動作與聲音要求。依生成服務的欄位區分純參考、起始幀和結束幀。若要附加可選圖，從 `next.optionalReferences` 選已有實圖、服務支援的項目，每張在下步加一次 `--use-ref "候選任務ID"`。未選的候選圖可留空。
4. `solid_frame` 依下表本機渲染。模型任務下單前執行 `start 任務ID signature`，簽章取自剛讀到的 `next`。圖片任務按回傳的 `imageRequest.prompt` 和 `imageRequest.attachments` 送件。改寫圖片提示詞或調整附件時，先用 `--image-request` 交回實際請求校驗。影片任務依原順序附上必需素材及回傳的 `adoptedReferences`。保存回傳的 `attemptId`，把它與本次請求和服務回報一起保存。素材內容和任務配方的變化仍依既有重用規則處理。
5. 服務受理後執行 `submitted 任務ID 服務任務ID --attempt 嘗試ID`。重新開啟後，對 `submitted` 以原服務任務 ID 查詢，對 `started` 先向服務核對有無受理。已受理但暫時無法下載時保留原 ID。服務確認失敗後執行 `failed 任務ID "原因" --attempt 嘗試ID`，可重試時才執行 `retry 任務ID --attempt 嘗試ID` 並重新讀取 `next`。新一次 `start` 有自己的嘗試 ID，各次回報一律使用原送件時保存的 ID。
6. 下載媒體並執行 `finish 任務ID 本機檔案 --attempt 嘗試ID`。本機渲染可以從 `start` 直接 `finish`。同次嘗試可重送同一完工回報。新版清單的逐鏡影片會接著進入待內容驗收，見下節。每次更新後再讀 `next`，只有 `complete: true` 且畫面、鏡長與聲音符合委託，才交付該範圍。

### 逐鏡影片登記和採用

新版製作清單的 `clipAcceptance` 啟用逐鏡驗收。舊清單中本來帶有 `takeReview` 的鏡頭也適用。影片用 `bind` 或 `finish` 登記時，腳本會解碼並檢查畫幅、可用片長與需要的原生音軌。登記後，`next` 提供 `needs_clip_review`、檔案位置、技術檢查結果和 `clipReviewSignature`。此時影片可以觀看，通過內容驗收後才會供交付、剪輯或下一鏡抽末幀使用。

逐鏡影片要留存送件版本時，在服務受理後加 `submitted --video-request <JSON>`，提供實際送出的模型、提示詞、附件次序及選填的返修資料。`finish` 為每條影片寫出自己的 `submissionFile`。工作台可掛載這個檔案，格式見 [留存試片的送件資料](project-workbench.md#留存試片的送件資料)。

對照 `acceptance` 看完試片後，用下列命令採用或退回。啟用 `take_review` 的鏡頭採用時必須提供通過的驗收單，並核對該份清單和試片的摘要，以及實測時間與順序。退回請留原因，再用同一鏡號重出或重新登記另一條試片。已啟用逐鏡聲畫驗收的鏡頭改走逐鏡製作，其他合併組仍沿用切點驗收。

```text
node "<插件安裝目錄>/shared/scripts/run_production.mjs" EP01-production.json review-clip EP01-022:video <clipReviewSignature> accept --audit review/022/audit.json --shots EP01-022
node "<插件安裝目錄>/shared/scripts/run_production.mjs" EP01-production.json review-clip EP01-022:video <clipReviewSignature> reject "首句未完就抬手" --shots EP01-022
```

未設定 `take_review` 的鏡頭可直接用 `review-clip … accept` 記錄人工採用。已驗收的影片如果另存成剪輯檔，重新 `bind` 登記並核對該剪輯版本。

| 任務 | 主技能使用的能力 |
|---|---|
| `image` | 全新圖用圖像生成。有 `reference` 輸入時，使用能接收這些圖片的生成或編輯工具，按清單順序掛圖。 |
| `image_edit` | 以 `source` 為底圖，按 `editMode` 執行局部編輯、裁切或擴圖。首幀派生使用較早鏡頭的已確認首幀，尾幀編輯使用本鏡首幀。按每項輸入的 `use`、`ignore` 限定參考用途。結尾才出現的狀態圖在尾幀階段加入。 |
| `crop_grid_cell` | 九宮格確認後，以 `crop-grid-cell <任務ID> <signature>` 在本機裁出指定格。用實際九宮格圖檔作為 `grid` 輸入，後續鏡頭掛上裁出的單格。 |
| `scene-overlay` | 白模機位登記後，用 `scene-overlay --goal scene-assets` 檢查白模疊圖，記錄實測地標。依 [場景取景](scene-grid.md) 在 accept 備註後附觀測 JSON。 |
| `compose_scene_grid` | 已提供俯視參考的場景，先逐張產出與審查 `場景機位 N`。獨立機位通過後即可提供給鏡頭；九格全部通過後用 `--goal scene-assets` 與 `compose-scene-grid <任務ID> <signature>` 在本機拼版。 |
| `video_i2v`、`video_t2v` | 用已選影片工具。按 `inputs` 的角色與順序掛 `first_frame`、`last_frame` 或 `reference`，按各項的 `use` 核對用途。`reference` 依出現順序就是提示詞的圖號，專用首尾幀不編號。若有 `sourceFile`，先綁定該定稿。核對所選模型接受整組輸入後再建連線。 |
| `extract_last_frame` | 執行 `extract 任務ID`，逐幀解碼上一段完成影片並保存最後顯示的一幀。需要支援該來源編碼及 PNG 輸出的 FFmpeg，可用 `FFMPEG_PATH` 指定程式。 |
| `solid_frame` | 固定純色、純黑或只需加字的色底走本機。執行 `render-solid 任務ID signature`，由 FFmpeg 生成符合畫幅的 PNG 並登記，或用 `bind` 登記剪輯器輸出的色底。字幕、音橋和停留秒數由剪輯處理。 |
| `still_post` | 用可用的本機剪輯或合成工具，照 `render`、`camera`、`instructions` 和時長製成片段並驗收。 |
| `external` 或 `needs_file` | 核對已有素材後 `bind`；缺少檔案時記下具體任務 ID 和用途。 |

所有命令均為 `node "<插件安裝目錄>/shared/scripts/run_production.mjs" 清單路徑 命令 [參數] [--goal ...] [--shots ...]`。同一輪沿用選定範圍。預設狀態目錄是清單路徑加 `.run`。同一清單若要保留不同服務或不同渲染版本，分別給 `--state-dir 目錄`，並在交付說明標明採用的版本。寫入期間另個程序如遇鎖定，等現有命令退出再讀；異常退出留下的鎖包含主機和 PID，可於確認該程序已終止後移除。

平台以畫布節點引用圖片時，按[在 LibTV 綁定參考圖](prompt-writing.md#在-libtv-綁定參考圖)用清單的 `referenceTemplates` 換成 `{{Node}}`，核對圖號順序、契約與實際附件。

若選定入口只接收一般圖片附件，按清單順序加圖，並在提示詞明寫哪張控制起點、哪張控制終點。驗收時實際檢查第一幀、動作中段與最後一幀。若交付要求精確鎖定端點，需選用有專用端點欄位的模式，或驗收輸出與定稿圖的差異。

在 `start` 加上 `--provider` 和 `--model` 可記錄服務與模型，執行器同時記下送件時間；完成、登記或失敗時再記完成時間。`status` 逐筆列出供應商、模型與這兩個時間，CSV 的生成紀錄可以照抄。`bind`、`finish` 和 `extract` 用 FFmpeg 解碼驗收，圖片須有可讀像素，影片須有可完整解碼的影格。分鏡用 `file` 加掛的參考影片與聲音，在製作清單裡是 `media` 為 `video` 或 `audio` 的 `external` 任務，`bind` 時照影片或聲音解碼（聲音須能完整解碼出長度大於零的內容）；任務輸入也帶著 `media`，送件時放進影片或聲音的欄位，不要當成圖片上傳。可設定 `FFMPEG_PATH`，或使用 PATH 中的 FFmpeg、Python 已安裝的 imageio-ffmpeg。驗收失敗會顯示原因，這次產物仍待完成。

舊狀態檔可用原本的清單與狀態目錄繼續。寫回後採用狀態格式第 2 版，之後請沿用新版執行器。`next` 或 `status` 會為舊任務補上穩定的嘗試 ID。在處理尚在服務端的舊工作之前，先以該筆原服務任務 ID 或送件紀錄核對歸屬。舊產物第一次使用時須重新解碼，失敗會顯示 `needs_validation`、原登記路徑與原因。補好解碼器後重讀，或用 `bind` 登記已驗收替代品。若舊生成紀錄缺少可選圖採用明細，請核對成品後綁定，或用本次嘗試 ID 執行 `retry` 後重新選圖生成。受影響的在途任務顯示 `changed_during_job`，核對原服務結果後可用 `failed`、`retry` 重新送件。

## 圖片實際送件

使用清單原詞和已綁定素材時，`start` 會組出並校驗請求。改用其他語言、加上局部返修文字或使用已驗收圖的副本時，由宿主將最後要送出的提示詞和圖片依序寫到 JSON，再執行 `start 任務ID signature --image-request request.json`。例如一張底圖加一張角色參考圖：

```json
{
  "prompt": "以圖1為底圖修正右手位置，圖2只參考白素的墨青袖口。",
  "attachments": [
    {"taskId": "EP01-022:first", "file": "frames/022-approved.png"},
    {"taskId": "asset:C02-a 角色設定圖", "file": "assets/白素.png"}
  ]
}
```

`taskId` 與檔案路徑取自本次 `next.inputs`。有選用的候選圖時，追加在清單指定的順序並照常傳 `--use-ref`。路徑可用絕對路徑或相對於目前工作目錄的路徑。改採不同素材時，先更新對應的製作清單或綁定，再重新讀 `next`。

校驗會檢查最終文字引用的圖號是否越界、附件是否依任務 ID 對應每一個圖位，以及檔案內容是否與已驗收來源一致。錯配時這次嘗試仍待開始，可修正請求後重送 `start`。校驗通過後按回傳的順序上傳。圖中人物、道具狀態和畫面是否符合文字用途，仍按該鏡的驗收條件核對。

## 合併生成、驗收與逐鏡替補

在本次授權範圍內，`--goal clips` 涵蓋已核實的整個 [merges](../specifications/fields-shots.md#merges) 組時優先製作合併段。照 `next.inputs` 的順序附參考素材，逐項帶上用途與限制，用整段提示詞、模型秒數及一個 `start` 登記一次嘗試。試排組不可送件，依[逐鏡備援](prompt-writing.md#單人製作如何選鏡與模型)核對替代方案。同段已有單鏡送件或定稿時接續既有進度。只選組內部分鏡號走個別流程，已驗收的分切片段可直接取用。只要關鍵幀時維持 `--goal frames`。

1. 收到影片後確認可完整播放，照常 `finish`。已有段落來源也能 `bind` 整段的任務 ID。此時 `next.status` 為 `needs_review`，輸出會提供來源檔、`reviewSignature` 和預期區間 `expectedCuts`。
2. 逐格看片，按動作、構圖、角色、道具、聲音與各鏡驗收條件找出實際切點。填入來源影片的秒數，按原鏡序逐一記錄。可略去過場多出的畫格與片尾停留。不可用的鏡號填具體 `reject` 原因。以下示意兩種紀錄。

   ```json
   [
     {"id":"EP01-002","start":0.1,"end":1.6},
     {"id":"EP01-003","reject":"反應鏡裡道具換手"}
   ]
   ```

3. 用剛讀到的 `reviewSignature` 登記。以下命令中的 `<reviewSignature>` 換成實際值。

   ```text
   node "<插件安裝目錄>/shared/scripts/run_production.mjs" storyboard/episodes/EP01/out/production/EP01.json review G01:merged-video cuts.json <reviewSignature> --shots EP01-002,EP01-003
   node "<插件安裝目錄>/shared/scripts/run_production.mjs" storyboard/episodes/EP01/out/production/EP01.json next --shots EP01-002,EP01-003
   ```

   `review` 會核對鏡序、時間範圍與交疊，按最近的來源影格邊界裁切。每個採用區間用 FFmpeg 的 H.264 與 AAC 編碼器輸出獨立可解碼 MP4，保留第一條音軌。狀態一次寫入各鏡採用結果。相同來源與裁點可重送，已驗收的姊妹鏡會保留；檔案遺失時同一份驗收單能補切。修訂已採用的裁點可將來源綁定到獨立狀態目錄，或綁定另一版本的整段來源後重新看片。
4. `next` 會把退回鏡號交給原來的逐鏡任務。工具無法受理整段時，在該輪各命令加 `--no-merges` 即可逐鏡生成；已向服務送件的工作先用原嘗試 ID 查詢並處置。服務確認整段失敗並登記 `failed` 後，預設便會安排逐鏡替補。仍要重試整段時，先按原嘗試 ID 執行 `retry`。先前已驗收的單鏡或分切檔可由 `status` 查看。後續需取上一鏡實際末幀時，由相應分切片段執行 `extract`。

若已採用分切片段，後來需要重做其中一鏡，在原狀態目錄的返修命令同時加上 `--no-merges --shots 鏡號`。例如：

```text
node "<插件安裝目錄>/shared/scripts/run_production.mjs" storyboard/episodes/EP01/out/production/EP01.json next --goal clips --no-merges --shots EP01-003
```

沿用相同參數處理需要的幀圖、送件與完工回報。其他鏡號和接入用的上一鏡末幀會沿用已採用檔案。已在途的任務會傳回原嘗試與服務任務 ID。若返修失敗，一般剪輯流程仍可取用已採用的分切片段；重試返修時沿用指定鏡號與 `--no-merges`。個別版本完成後，整集時間線會採用新版。只指定 `--shots` 可以查看目前採用檔案。若返修仍需修剪頭尾或中段，先另存剪輯檔，再 `bind 該鏡影片任務ID 剪輯檔`；下游的末幀和接續任務也會依新版重新核對。

### 實剪時碼

新版清單啟用 clipAcceptance 時，合併段的 next 會附 cutRequirements。切點從來源的**首個畫面**算起。每鏡先按最近的來源幀界裁切，容差為末幀長度，上限 0.1 秒。超過容差時：

- 有 film_review 事件跨過該鏡（包括有時序要求的反應）就先改原稿及時碼、重建送審，或逐鏡替補。單憑理由不能略過。舊的合併採用會要求依新規重審，原始影片可以沿用。
- 其他鏡允許有意改剪。每個偏離的鏡號加 retimeReason，寫明犧牲與保留。含字幕時須逐句提供 measuredSubtitles，依已剪片的鏡內時間填 start、end，沿用清單原文，不能重疊、漏句或超界。沒有變更片長也可以交實測字幕。例如原定兩秒的鏡頭，實際從來源 3 秒開始取 1.6 秒：

```json
{"id":"EP01-002","start":3,"end":4.6,"retimeReason":"收短開頭空景，保留抬眼","measuredSubtitles":[{"start":0.2,"end":1.1}]}
```

沒有 clipAcceptance 的舊清單維持舊版彈性裁切。重建清單後才啟用時碼保護。逐鏡與分切畫面有效長度按末幀結束減首幀時刻計算。原始聲畫錯開時，時間線保留 videoOffset 或 sourceVideoOffset，另在剪輯軟體核對實際聲音起點。

## 關鍵姿勢預演與樣片聲畫驗收

只在鏡內有接觸、遮擋、眼神接力或台詞卡動作的鏡頭填 `take_review`。事件按預演時間排列。每項填 `id`、鏡內秒數 `at`，再填一項 `frame`（這一格看得見的姿勢）或 `audio`（要聽見的起音、字尾或音效）。`before` 每組為 `[先發生的 ID, 後發生的 ID, 選填的最小間隔秒數]`。例如 `["first_end","lift",0.03]` 要求字尾先結束，至少隔 0.03 秒才抬手。

舊版採用的 `take_review` 試片會重新要求核對。保留原始片段，按本次剪點重走驗收，毋須直接重製。一般逐鏡採用簽章不變。

沒有列出 `before` 規則時，預演時間不同的事件實測可同時發生，但不能顛倒。同一個 `at` 的事件不分先後。聲音與畫面刻意交疊時，用非空的 `before` 只列必須遵守的先後關係。列出的前一項須嚴格早於後一項。

需看清某個姿勢時，可在事件加上以下限制。所有時間以鏡頭起點為零，單位為秒。

```json
{
  "events": [
    {"id":"lift","at":0.4,"frame":"掌心朝向鏡頭","window":[0.35,0.5],"min_duration":0.3,"until":"lower"},
    {"id":"lower","at":0.9,"frame":"掌心離開畫面"}
  ]
}
```

- `window` 是允許的最早、最晚時刻，含兩端，必須包含 `at`。事件必須發生在剪點之前。
- `min_duration` 是正數。從事件實測時刻算到 `until` 指定的後續事件，省略 `until` 就算到剪點。若姿勢會提前消失，務必另標消失時刻。中途是否一直看得清要由人看片確認。
- 有效剪點取成片鏡長與實測片長較短者。樣片多出的尾量不能補足可讀時間。上例若在 0.5 秒才看見掌心、0.7 秒已離畫，即使樣片還有兩秒，仍只停留 0.2 秒。

```text
node "<插件安裝目錄>/shared/scripts/take_review.mjs" prepare EP01-production.json EP01-022 review/022
node "<插件安裝目錄>/shared/scripts/take_review.mjs" sample EP01-production.json EP01-022 review/022 sample.mp4
node "<插件安裝目錄>/shared/scripts/take_review.mjs" audit EP01-production.json EP01-022 review/022 sample.mp4 observed.json
```

- 先用 `prepare` 產出姿勢卡、音軌落點和掛圖角色。用同一構圖預演手、臉或道具的關鍵位置，核對紙面、接觸點、視線和先後。可用實圖、手繪或測試幀。預演卡供製作與審查，不會自動加進影片參考素材。
- `sample` 從實際樣片抽取規劃秒數當時顯示的影格，包含最後一幀的顯示區間。有音訊事件時，同步抽出同一樣片的 WAV。取樣清單與驗收單指向 `evidence/` 內按 SHA-256 保存的檔案。重用目錄時，先前清單指向的幀與音軌仍可核對，目錄下的預覽檔則顯示最新取樣。用聲軌標出音節或音效落點，用實際畫格標姿勢。可用已錄音軌排節奏，再用樣片音軌或最後合成的音軌核對成片。
- `observed.json` 填 `media-evidence.json` 的 `clipSha256` 和 `observed` 物件，如 `{"first_end":2.96,"lift":2.1,"return":null}`。秒數是實測時刻，`null` 是沒出現，省略是未審。可補 `notes` 記錄口型、字音或取樣誤差。
- `audit` 核對同一版清單、影片和抽出的音軌，檢查實測順序與最小間隔，保存實測幀和結果。有時間限制時查看 `inWindow`、`observedDuration` 與 `durationMet`。事件落在剪點上或之後會標 `afterCut`。執行器採用時按清單和實測時刻重新計算。語音辨識和逐格表演由審查者確認。關鍵姿勢或聲畫規則未通過時，先留成試片。

## 整集成片

選定鏡頭都已驗收後，用 `timeline` 匯出實際剪輯表。例如：

```text
node "<插件安裝目錄>/shared/scripts/run_production.mjs" storyboard/episodes/EP01/out/production/EP01.json timeline --goal clips
```

回傳的 `timelineFile` 列出每鏡採用檔案、實際片長與剪輯時間線起訖。合併段另有來源切點 `sourceStart`、`sourceEnd`，剪輯時直接使用已分切的檔案。逐鏡檔長於預定秒數而還有可裁影格時，執行器會指出待剪鏡號。按該鏡的裁切指示保留銜接幀、完整動作和台詞，將剪好的版本另存後用 `bind` 登記，再匯出時間線。含字幕資料的製作清單另輸出 `subtitlesFile`，優先用該鏡實測字幕，其他按採用鏡長等比例估時、重算各鏡開始時間。時間線的 estimated 為 true 時仍需實聽定位。合併來源另記原始路徑及摘要，供[剪輯回連與後期交接](editorial-handoff.md)核對。選取部分鏡頭時，時間線從所選首鏡的零秒開始。

整集交付時匯出涵蓋全劇集的最新 `timelineFile` 和 `subtitlesFile`，用專案的剪輯、聲音與後製工具輸出整集。若舊清單缺字幕資料，以原 SRT 的台詞配合最新時間線重新對時。混音時依實際發聲位置微調字幕，打開最終媒體核對鏡序、裁點、銜接幀、字幕、聲音和總時長。若仍缺配音、合成或匯出能力，交付已驗收片段並標出欠缺工序。

需要檢查附件實圖與次序時，用[圖片送件預覽](continuity-references.md)讀取和 start 相同的送件資料。啟用[相鄰幀審核](keyframe-review.md)的鏡頭，依 next 的審核或返修狀態處理；status 中的 keyframeReview.summary 區分首輪判定、採用版本和重審。
