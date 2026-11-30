# 從製作清單交付關鍵幀與影片

使用者要求實際媒體時，由主技能在同一次委託內完成下列步驟。一般分鏡沿用原本的建置命令。媒體製作在主技能讀取清單後啟動；儲存 JSON 觸發的校驗 hook 只做檢查。

## 產生清單及選定範圍

沿用本集的設定和鏡號，以 Node 執行插件內 `scripts/` 下的兩個腳本。例：

```text
node build_storyboard.mjs storyboard/bible.json storyboard/EP01.json --production-plan storyboard/out/EP01-production.json
node run_production.mjs storyboard/out/EP01-production.json next --goal clips --shots EP01-001,EP01-002
```

`--goal frames` 交付選定鏡頭的實際首幀與適用的尾幀。續接前段尚缺的影片時，先尋找已完成片段綁定；新增影片生成需要在委託範圍內。`--goal clips` 交付逐鏡影片，省略 `--shots` 會涵蓋本集。根據現有授權決定服務、模型和用量。自動模式由插件持續呼叫工具、查詢現有任務到交付或出現阻礙。

## 選素材、執行與續跑

1. 核對製作清單、實際檔案和已採用版本。角色定稿、道具狀態、同朝向背景、已生成的首尾幀與影片，都可用 `bind 任務ID 本機檔案` 登記。既有實圖可以省去該節點的上游生成。用 `status` 檢查綁定結果。檔案內容和任務配方會參與重用判定；每個版本請用獨立檔名。
2. 讀取 `next`。使用回傳的 `inputs` 實體檔案、順序與用途，並選 `task.prompts` 中目標模型適用的語言。保留畫幅、參考圖、動作、聲音要求以及工具實際接受的參數。純參考、起始幀和結束幀在服務上各有用途。只有服務確實支援而且已有實圖時，才附上 `optionalReferences`。
3. 遠程下單前呼叫 `start 任務ID signature`，取本次 `next` 給的簽章。服務接受後立即 `submitted 任務ID 服務任務ID`。重開後，`submitted` 的工作以原 ID 查詢；`started` 表示送件結果未記錄，要先向服務核對。服務明確拒單時，用 `failed 任務ID 原因` 保留斷點。恢復條件滿足後才用 `retry 任務ID`，再從 `next` 繼續。已受理但暫時無法下載的工作保留原 ID。
4. 下載可用的本機媒體，對照該鏡 `acceptance` 驗收，再 `finish 任務ID 本機檔案`。本機渲染可以從 `start` 直接 `finish`。狀態檔記錄檔案路徑、內容雜湊、配方簽章、任務 ID 與來源；畫面品質、鏡長及聲音仍須實際檢查。每次更新後再讀 `next`。只有 `complete: true` 且輸出檔符合委託，才交付該範圍。

| 任務 | 主技能使用的能力 |
|---|---|
| `image` | 全新圖用圖像生成。有 `reference` 輸入時，使用能接收這些圖片的生成或編輯工具，按清單順序掛圖。 |
| `image_edit` | 以 `source` 為底圖，按 `editMode` 執行局部編輯、裁切或擴圖。結尾才出現的狀態圖在這一步加入。 |
| `video_i2v`、`video_t2v` | 用已選影片工具。圖生按角色傳入 `first_frame` 和可選 `last_frame`；文生使用本鏡完整提示詞及工具支援的參考圖。 |
| `extract_last_frame` | 執行 `extract 任務ID`，逐幀解碼上一段完成影片並保存最後顯示的一幀。需要支援該來源編碼及 PNG 輸出的 FFmpeg，可用 `FFMPEG_PATH` 指定程式。 |
| `still_post` | 用可用的本機剪輯或合成工具，照 `render`、`camera`、`instructions` 和時長製成片段並驗收。 |
| `external` 或 `needs_file` | 核對已有素材後 `bind`；缺少檔案時記下具體任務 ID 和用途。 |

所有命令均為 `node run_production.mjs 清單路徑 命令 [參數] [--goal ...] [--shots ...]`。同一輪沿用選定範圍。預設狀態目錄是清單路徑加 `.run`。同一清單若要保留不同服務或不同渲染版本，分別給 `--state-dir 目錄`，並在交付說明標明採用的版本。寫入期間另個程序如遇鎖定，等現有命令退出再讀；異常退出留下的鎖包含主機和 PID，可於確認該程序已終止後移除。

本機或遠程影片在完成登記時會檢查容器；MP4/MOV 需要完整索引和媒體資料。設定 `FFMPEG_PATH` 時還會解碼整條視訊軌，解碼失敗會保留待完成狀態。可在 `start` 加上 `--provider` 和 `--model` 記錄實際採用的服務與模型。

## 整集成片

逐鏡完成後，用原有時間線、成片秒數和字幕，配合專案已配置的剪輯、聲音與後製工具輸出整集。核對鏡序、裁點、字幕、聲音和總時長，實際打開最終媒體。若仍缺配音、合成或匯出能力，交付已驗收片段並標出欠缺工序。既有逐鏡執行器可繼續用同一份狀態復工。
