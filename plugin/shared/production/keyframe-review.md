# 相鄰關鍵幀實圖審核

本集設定 `keyframe_review: true` 可啟用逐鏡審核，個別鏡頭可設 `keyframe_review: false`，或以 `{ "previousShot": null, "checks": ["畫左握傘的手是否仍低於桌面"] }` 指定切換和觀察項目。預設對照前一鏡，也能填入較早鏡號。製作清單的對應欄位是 `shots[].keyframeReview`。沒有啟用的舊清單沿用原有流程。

[試製白名單](../workflow/user-review.md#在專案內記錄)只填清單內獲准的幀圖、試片及前置任務 ID，不填執行時才建立的 `:keyframe-review`。`next.keyframeReview.blocks` 列出等待這次人工比對的試製任務；只交幀圖時用 `--goal frames` 查。審核、退回或 `redo-frame` 重設都不擴大白名單或重試額度。缺少返修授權時先停下，不能因對照需要前鏡就自行生成前鏡。

## 看實圖並作決定

1. 照常生成、抽幀或綁定影格。執行器保存檔案與 SHA-256。本鏡尾幀可從本鏡首幀候選派生，讓兩張圖能在同一次審核並排查看。每次更新後讀 `next`。當狀態是 `needs_keyframe_review`，記下該鏡審核任務 ID 和 `signature`。
2. 執行下方的 `keyframe-board` 命令，開啟回傳的本機 HTML。從左至右看前鏡尾幀、本鏡首幀、本鏡尾幀。並排頁內嵌解碼後的像素、來源種類、任務 ID、來源檔 SHA-256，以及本鏡驗收條件與物理狀態。在細部難以辨認時，同時放大原始檔。未規劃尾幀的鏡頭會顯示空位說明。
3. 先比較剪接點兩側的位置、面向、視線、手和道具的接觸，再逐項對照本鏡首尾的支撐、遮擋、控制物與動作落點。針對每個實際候選分別填 `accept` 或 `reject` 與可定位的畫面觀察。鏡位改變時按新機位推算可見關係。關鍵細節不可見且屬驗收必需時，記下遮擋原因並退回該幀。宿主或審核人須實際開啟並觀看圖片。
4. 把結果以 UTF-8 JSON 傳給 `review-keyframes`。只有整組通過，該鏡的幀圖交付、跨鏡派生和相依影片才可繼續。退回時 `next` 提供 `needs_keyframe_repair` 和原觀察。可直接 `bind 幀任務ID 修訂圖路徑`，或用 `redo-frame` 指定退回的單張後依 `next` 重新生成。保留每版原圖並用不同檔名。重新開啟新版本對照頁，再提交新簽章和逐幀決定。

```text
node "<插件安裝目錄>/shared/scripts/run_production.mjs" plan.json keyframe-board EP01-002:keyframe-review --goal frames --shots EP01-002
node "<插件安裝目錄>/shared/scripts/run_production.mjs" plan.json review-keyframes EP01-002:keyframe-review report.json <signature> --goal frames --shots EP01-002
node "<插件安裝目錄>/shared/scripts/run_production.mjs" plan.json redo-frame EP01-002:keyframe-review EP01-002:tail <signature> --goal frames --shots EP01-002
```

```json
{
  "frames": [
    {
      "role": "currentFirst",
      "verdict": "accept",
      "observation": "前鏡尾與本鏡首的傘柄都握在左手，右掌撐住桌緣。"
    },
    {
      "role": "currentTail",
      "verdict": "reject",
      "observation": "傘柄移到右手，畫面沒有換手動作。返修時保留左手握傘。"
    }
  ]
}
```

## 前鏡尾幀與缺件

對照時優先從已採用的前鏡影片逐格解碼至最後一幀，其次採用已登記的實際末幀、另行提供的實際末幀，最後採用分鏡規劃的尾幀。頁面會標示證據來源；規劃尾幀若也有審核，其審核須完成。合併片段的實測分切可以作為後續鏡頭的前鏡來源。若某組的參考幀須先看同組影片才有對照，執行器轉為逐鏡製作，以免合併任務等待自己的結果。

前鏡已有實際末幀時，可按 `next.keyframeReview.supplyPreviousTask` 指定的任務用 `bind` 登記，例如 `bind EP01-001:review-end-evidence frames/001-actual-last.png`。若這次只製作幀圖，前鏡也沒有可對照實圖，畫面會明示缺件。在報告頂層填寫具體的 `previousUnavailable`，例如「本次只交付首幀，上一鏡尚未產生尾幀與片段」。該記錄表示本次只觀察到本鏡影格。取得前鏡實圖後重讀 `next`，執行器會要求重新對照。劇首及明示 `previousShot: null` 的切換免填缺件原因。

## 續跑與統計

實圖、版本或驗收依據更新後，舊簽章失效。先前審核和退回理由保存在本機狀態。依賴該版本的生成任務需重新讀 `next`；既有外部影片若仍適用，可在新版幀圖通過後重新登記。進行中的服務任務沿用本次嘗試 ID 查詢。

`status` 的審核任務含 `keyframeReview.history`、`registrations`、`summary`。每筆審核記錄對應來源證據、各幀檔案雜湊、採用或退回與觀察。`firstPassAccepted` 指第一次審核的全組結果。`summary.frames` 列出各幀首次裁決、審核次數、不同圖檔內容數、退回次數及當前採用檔案雜湊。相同圖片因鄰鏡更新重新受審會增加審核次數，圖檔版本數仍依 SHA-256 去重。重送相同簽章和相同裁決會沿用既有紀錄。未審核的首次裁決為 `null`。`completedRunnerAttempts` 只計已登記輸出的執行器生成嘗試；外部素材在供應商端的實際抽卡次數未知。
