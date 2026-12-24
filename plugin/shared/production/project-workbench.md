# 專案工作台

`build_storyboard.mjs` 可把各集的分鏡與附加資料寫到 `storyboard/shared/out/workbench.html`。在頁首切換集數，劇本、分鏡、試片、九宮格機位裁圖和實際規劃的關鍵幀會跟著切換。頁面離線可用，影片及附圖沿用專案裡的檔案。移動專案時請保留相對路徑，或重新匯出。平面專案沿用 `out/EP01-workbench.html`。

有統籌資料且審核紀錄已把同目錄的工作台 HTML 列作送審檔時，重建會保留該頁，另存 `workbench.preview.html`（平面案為 `EP01-workbench.preview.html`）。若預覽也已入審，另用帶序號的預覽檔。以建置輸出路徑為準。改稿後先核對預覽，再依實際版本重送。

已填[導演統籌](../directing/director-supervision.md)的單集可進「导演总览」。按時間看觀眾焦點、資訊與取捨，按節奏圖同一欄跳回該鏡。情緒獨立於四項節奏。啟用[故事對時](../review/film-review.md#故事與分鏡對時)後，在「角色状态追踪」切換人物查看當下目標、轉向、位置和餘留狀態。從「创作问题与证据」篩選並回到原鏡。評估留白表示未填，圖表不推測觀眾反應。切換到未使用統籌欄位的集數會回到「项目概览」。「导演取舍」對應跨場意圖，「项目概览 → 场次拍板」對應單場取捨。到「验证边界」查看「观众视角反馈」，未註明初讀方式時不可假定獨立盲讀。頁內只顯示建置時的人工審核摘要，批准仍在對話和審核紀錄中處理。

有 [film_review](../review/film-review.md) 時展開「影片复核」，橫條按成片時間顯示。可篩選衝突及過期、聲音、空間與遮擋、備選剪法和待驗收，點首尾鏡號可跳回原鏡。依據過期須重審。「纸上剪辑」可在聲畫、純畫面及純聲音間切換，僅作內審。獨立初讀另交[核對後的聲畫](../directing/director-supervision.md#逐鏡清理與核對)。「动作编排」有相似回合時可並看提示和兩個鏡號。

「影片复核」按成片時間指出最早待查的鏡號與事件，分列衝突或過期、待人工複核及待試製。過期項只計一次。摘要只反映本版已有的紀錄，製作授權另查審核檔。

```sh
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json storyboard/episodes/EP01/source/EP01.json --workbench
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json --workbench-only
```

使用標準分集路徑時，首次正式單集建置即自動產生工作台，後續建置刷新同一個入口。平面專案或自訂輸出位置以 `--workbench` 匯出相同版面。`--workbench-only` 只讀取各集正式來源並重建工作台 HTML，可在共用資料變動或移除集數後使用。已指定的劇本須可讀取以核對正式台詞。其他附件缺檔時會列出警告並標為待補。有錯誤的集數會在總覽列為未載入。加 `--out` 時可獨立匯出單集預覽。`--check-only --workbench` 核對指定集數的附件，草稿不匯出工作台。

批次建置時，前幾集加 `--defer-workbench`。每集仍照常驗證並匯出分鏡、CSV 和製作清單。最後一集用 `--workbench` 一次更新全劇頁面。如果所有集數都已延後刷新，完成後執行 `node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json --workbench-only`。

每集沿用插件的工作台版面。專案總覽列出本集規格、匯出連結和分鏡檢查結果。劇本依場次編排，導演闡述與表演稿依原文標題建目錄，並呈現原稿的段落、表格與清單。分鏡與驗收頁在寬螢幕並排鏡頭清單、預覽與詳情，窄螢幕則依閱讀順序排列。附件仍由各集設定，生成新集數時可直接重建。

時間線在所有鏡頭依序完整合併時預設顯示合併段，可切回逐鏡。僅部分合併時保留全部單鏡，從涉及的鏡頭選取合併提示詞。切換段內鏡號可同步預覽與閱讀節拍。選取合併提示詞時，複製按鈕始終複製完整合併原文。切到單鏡則只複製該鏡。未能分段的格式直接顯示原文。

「素材库」直接使用本集的製作清單，列出共用資產、機位背景和鏡頭首尾幀。可搜尋、展開複製提示詞及追到來源素材。點擊參考圖數量可檢查上傳順序與用途，特效圖另標出圖號和適用鏡號。已綁定相同機位格號的白模與空景可滑動對照。分鏡的「素材」與「提示詞」也可開啟對應條目。資產條目上的圖片代表已綁定的圖檔，試片的首尾幀仍在所屬試片下查看。

共用資產依製作任務 ID 合併。同一項有不同提示詞或圖檔時，工作台會依所選集數顯示對應版本。可在 `storyboard/shared/workbench.json` 設定 `"assets": { "asset:C01-a 設定圖": "assets/C01-a.png" }`，圖檔路徑以 `shared/` 為準，各集共用。單集附件設定可覆蓋該集的綁定。

## 場次拍板

本集有 [director_choice](../specifications/fields-shots.md#director_choice) 時，在「项目概览」展開採用的逐場取捨。高點標在對應分鏡按鈕上，點按後回到逐鏡模式。依場次與節拍歸屬，同一地點的多場戲分開顯示。重新建置才同步。未填的舊案不顯示此區。製作清單的 `sceneDirection`、分鏡表與最終稿同源，審稿註記不送入生成模型。

## 掛載一集的資料

附件設定可選填。需要指定檔案時，把 `EP01-workbench.json` 放在該集分鏡檔旁，所有附件路徑以這個資料夾為準。只需填已有的文件和素材。有這份設定時，之後完整重建分鏡會一併更新工作台。

```json
{
  "openShot": "EP01-022",
  "documents": {
    "script": { "file": "../../../../script/01_act-1.md", "heading": "## 第 1 集" }
  },
  "shots": {
    "EP01-022": {
      "title": "推眼鏡",
      "takes": [
        {
          "id": "take-02",
          "label": "試片 02",
          "status": "待返修",
          "clip": "../media/takes/022/take-02/clip.mp4",
          "poster": "../media/takes/022/take-02/poster.jpg",
          "audio": "../media/takes/022/take-02/take-audio.wav",
          "audit": "../media/takes/022/take-02/audit.json",
          "submission": "../media/takes/022/take-02/submission.json",
          "eventLabels": { "first_end": "首句句尾", "lift": "抬手" }
        }
      ]
    }
  }
}
```

- `title` 可指定專案顯示名稱。每鏡可指定短標題及多個試片，影片必填。其餘可加入 `poster`、`first`、`tail`、`duration`、`notes`。試片狀態為「試片」、「待返修」或「已採用」。只有已決定採用的素材才填「已採用」。
- `assets` 可用製作清單的圖片任務 ID 對應圖檔相對路徑，例如 `"assets": { "EP01-001:first": "../media/frames/001-first.png" }`。條目也會預覽製作清單中已指定且存在的圖片檔。
- 文件可用路徑，或用 `file` 和完整 Markdown `heading` 只顯示其中一段。另可使用 `documents.director_plan`（本劇採用的影片方案）、`documents.treatment`、`documents.performance`。省略時會查找同集的 `EPxx-script.md`、`EPxx-director-treatment.md`（可位於 `out/`），以及 `performance/EPxx-performance.md`、同層的 `EPxx-performance.md` 或舊專案的 `表演稿/EPxx-表演稿.md`。
- `audit` 沿用 `take_review.mjs audit`，可一起掛載該試片抽取的 16-bit PCM `audio`。建置會核對驗收單的鏡號、影片與音軌摘要。畫面上的可點時間點使用實測紀錄，並分別顯示待驗、通過與未通過。驗收只涵蓋該單所列檢查，試片採用狀態由附件設定另行記錄。
- `submission` 指向該版試片的送件紀錄。建置核對鏡號和影片 SHA-256。切換試片時，可在「當時送件」看實送提示詞、模型、附件提交順序與返修內容，另可切回「目前分鏡」查看最新提示詞。缺檔或摘要不符時，該版的送件紀錄會顯示待補。
- 頁面備註按鏡頭、試片和播放位置存於瀏覽器，可下載 JSON 留存。正式驗收仍走原有流程。工作台不會把瀏覽器備註寫回分鏡、製作清單或驗收單。

## 留存試片的送件資料

使用製作腳本逐鏡生成時，服務受理後在 `submitted` 加 `--video-request <JSON>`，交回從實際請求取得的 `request`，可同時填 `revision`。每次 `finish` 通過檔案檢查後，會保留該次生成的獨立送件紀錄，並回傳 `submissionFile`。將此檔掛到對應試片的 `submission` 即可查看。外部生成或舊試片可由平台回執建立同一格式。

```json
{
  "schemaVersion": 1,
  "shotId": "EP01-022",
  "clipSha256": "<試片的 SHA-256>",
  "jobId": "<服務回傳的任務 ID>",
  "request": {
    "provider": "LibTV",
    "model": "wanx3.0",
    "modelLabel": "Wan 3.0",
    "mode": "frames2video",
    "duration": 8,
    "prompt": "<完整實送提示詞>",
    "attachments": [
      { "role": "first_frame", "label": "右手貼腰的首幀", "referenceId": "<實際素材 ID>" }
    ]
  },
  "revision": {
    "fromTake": "take-01",
    "changes": ["更換首幀，讓白素右手從腰側起手。"],
    "reused": ["沿用白素與小滿的造型。"],
    "toRedo": ["用定好的對白核對抬手時點。"]
  }
}
```

附件依實際送件順序排列，專用幀使用 `first_frame` 或 `last_frame`。有獨立負面詞時可填 `request.negativePrompt`。`jobId`、`modelLabel`、`mode`、`duration`、`referenceId` 與 `revision` 可依平台回執及已知資料選填。
