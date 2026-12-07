# 專案工作台

`build_storyboard.mjs` 可把一集的分鏡與附加資料寫到同一個 HTML。直接用瀏覽器開啟該集的 `out/EP01-workbench.html`。頁面離線可用，影片及附圖沿用專案裡的檔案。移動專案時請保留相對路徑，或重新匯出。舊平面專案沿用原有的工作台位置。

```sh
node build_storyboard.mjs storyboard/shared/bible.json storyboard/episodes/EP01/source/EP01.json --workbench
```

`--out` 可指定輸出資料夾。頁面使用與分鏡表相同的提示詞建置器及製作計畫，不需要另行匯出 JSON。`--check-only --workbench` 可核對附件，草稿不匯出工作台。找不到已設定的文件或試片時列出警告，照常匯出一般分鏡，頁面將缺少的附件標為待補。

每集沿用插件的工作台版面。專案總覽列出本集規格、匯出連結和分鏡檢查結果。劇本依場次編排，導演闡述與表演稿依原文標題建目錄，並呈現原稿的段落、表格與清單。分鏡與驗收頁在寬螢幕並排鏡頭清單、預覽與詳情，窄螢幕則依閱讀順序排列。附件仍由各集設定，生成新集數時可直接重建。

「資產素材」直接使用本集的製作清單，列出共用資產、機位背景和鏡頭首尾幀。可搜尋、展開複製提示詞及追到來源素材。分鏡的「素材」與「提示詞」也可開啟對應條目。資產條目上的圖片代表已綁定的圖檔，試片的首尾幀仍在所屬試片下查看。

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
- 文件可用路徑，或用 `file` 和完整 Markdown `heading` 只顯示其中一段。另可使用 `documents.treatment`、`documents.performance`。省略時會查找同集的 `EPxx-script.md`、`EPxx-director-treatment.md`（可位於 `out/`），以及 `performance/EPxx-performance.md`、同層的 `EPxx-performance.md` 或舊專案的 `表演稿/EPxx-表演稿.md`。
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
