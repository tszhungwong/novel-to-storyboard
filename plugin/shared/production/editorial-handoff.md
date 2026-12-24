# 剪輯回連與後期交接

先由[媒體製作](media-production.md)的 `timeline` 取得這次採用的 `timelineFile`。若只選部分鏡頭，零點與總幀數只涵蓋這段。交接前確認鏡序與範圍。以下在插件安裝目錄執行，將路徑換成本案檔案。需要 Node 和製作階段同一套 FFmpeg，無須安裝剪輯軟體。

```
node shared/scripts/editorial_handoff.mjs timeline.json cut-v01 24
node shared/scripts/editorial_handoff.mjs --verify timeline.json cut-v01
```

輸出目錄必須尚未存在，上一層需已存在。幀率填正整數或分數，如 `24000/1001`。只處理同一固定幀率、首幀在零點、原速直切的素材。程式核對影片 SHA-256、解碼幀界、剪點、字幕區間和成片總長。變幀率、不同幀率或聲畫起點不一的檔案需另行套片，保留同步依據。舊版合併鏡若缺原片路徑與摘要，請重建時間線。

- `edit.otio` 是單一影像軌。合併鏡回連完整原片，逐鏡素材回連已登記採用的檔案。使用本機絕對檔案網址，未複製媒體。跨機交接另附可交付的原片、分切檔與後期檔，接收方依摘要重連。外發前檢查路徑資訊。
- `handoff.json` 以 `timelineSha256` 標認本次輸入，另存 OTIO 摘要、幀率、鏡號、採用片段 `clip` 和回連來源 `source`。幀號從零開始，入點含該幀，出點不含。每鏡 `sourceIn/sourceOut` 對應 `recordIn/recordOut`。`headFrames/tailFrames` 只計檔案前後剩餘幀數，可能含鄰鏡內容，使用前看過再決定。字幕沿用成片秒數，缺少實測標記的舊字幕一律列為估算。另交同版 SRT。

## 重放、裁取與跨切字幕

執行器輸出保留原樣。手工重剪時另存一份時間線，按實際放映順序重算起訖、總長和字幕，換版重新交接及驗證。以下只用於原速直切。

- 同一鏡每次使用可填不同的 `shots[].useId`。未填時用原 `id`。使用位置不可重名。OTIO 用位置命名並在 metadata 保留原鏡號。
- 逐鏡裁取時 `file` 和 `digest` 仍是實際分切檔。另填 `original` 的 `file`、`digest`、`startFrame` 及 `endFrame` 回連原片。區間等長，不與合併欄位並用。程式只核摘要和幀界，畫面是否一致需另對照。
- 字幕 `shotId` 指起點所在的使用位置，跨切才指定 `endShotId` 為最後涵蓋的位置。開始要落在首段，結束可貼齊末段出點。未指定仍限本段。跨切不代表聲音已同步。

## 補交聲音、調色約定與看片報告

可先用上次輸出的 `timelineSha256`，在後期紀錄寫入同一份時間線的完整摘要。其餘欄位都可省略。下例中的檔名、同步幀和看聽區間請換成實際資料，檔案路徑相對於紀錄檔。

```json
{
  "timelineSha256": "換成這份 timeline.json 的 SHA-256",
  "colorTransform": "填入雙方約定的輸入、工作與輸出色彩空間及變換版本",
  "stems": [
    { "role": "DX", "file": "dialogue.wav", "syncFrame": 12 },
    { "role": "MX", "file": "music.wav", "syncFrame": 12 },
    { "role": "FX", "file": "effects.wav", "syncFrame": 12 }
  ],
  "reviews": [
    { "file": "review.md", "startFrame": 0, "endFrame": 48 }
  ]
}
```

```
node shared/scripts/editorial_handoff.mjs timeline.json cut-v02 24 post.json
node shared/scripts/editorial_handoff.mjs --verify timeline.json cut-v02 post.json
```

`syncFrame` 記錄對照聲畫的成片幀，請在報告說明該點聽見的聲音、分軌時間位置、偏差及處理。程式核對音檔可解碼、登記區間未超界，並記下後期紀錄、音檔與報告的摘要。調色約定不會自動套用，分軌不會混入影像軌。缺件保持未交付。

`--verify` 用原輸入與現存檔案重算，逐字比對兩份交接檔。它能指出交接後的換檔或改剪，無法證明原始報告內容屬實。剪輯師另在目標軟體匯入、重連，核對各鏡首幀與出點前一幀、總長及聲橋。依交付約定複查色彩、同步、聲道、響度、真峰值和字幕，在[影片複核](../review/film-review.md)留下實際看聽版本、區間和未決項。重新剪輯後另存版本，重新核對受影響的項目。
