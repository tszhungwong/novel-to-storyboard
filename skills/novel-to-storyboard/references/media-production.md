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
2. 讀取 `next`，按 `inputs` 的順序與用途傳入檔案，在 `task.prompts` 選模型適用的語言，保留畫幅、動作與聲音要求。依生成服務的欄位區分純參考、起始幀和結束幀。若要附加可選圖，從 `next.optionalReferences` 選已有實圖、服務支援的項目，每張在下步加一次 `--use-ref "候選任務ID"`。未選的候選圖可留空。
3. 下單前執行 `start 任務ID signature`，簽章取自剛讀到的 `next`。保存回傳的 `attemptId`，把它與本次請求和服務回報一起保存。按回傳的 `adoptedReferences` 順序附上選用的圖。每張實際採用的圖都會記錄路徑與內容摘要，日後變更會使該次生成結果失效。
4. 服務受理後執行 `submitted 任務ID 服務任務ID --attempt 嘗試ID`。重新開啟後，對 `submitted` 以原服務任務 ID 查詢，對 `started` 先向服務核對有無受理。已受理但暫時無法下載時保留原 ID。服務確認失敗後執行 `failed 任務ID "原因" --attempt 嘗試ID`，可重試時才執行 `retry 任務ID --attempt 嘗試ID` 並重新讀取 `next`。新一次 `start` 有自己的嘗試 ID，各次回報一律使用原送件時保存的 ID。
5. 下載媒體並對照該鏡 `acceptance` 驗收後，執行 `finish 任務ID 本機檔案 --attempt 嘗試ID`。本機渲染可以從 `start` 直接 `finish`。同次嘗試可重送同一完工回報。每次更新後再讀 `next`，只有 `complete: true` 且畫面、鏡長與聲音符合委託，才交付該範圍。

| 任務 | 主技能使用的能力 |
|---|---|
| `image` | 全新圖用圖像生成。有 `reference` 輸入時，使用能接收這些圖片的生成或編輯工具，按清單順序掛圖。 |
| `image_edit` | 以 `source` 為底圖，按 `editMode` 執行局部編輯、裁切或擴圖。首幀派生使用較早鏡頭的已確認首幀，尾幀編輯使用本鏡首幀。按每項輸入的 `use`、`ignore` 限定參考用途。結尾才出現的狀態圖在尾幀階段加入。 |
| `video_i2v`、`video_t2v` | 用已選影片工具。按 `inputs` 的角色與順序掛 `first_frame`、`last_frame` 或 `reference`，按各項的 `use` 核對用途。若有 `sourceFile`，先綁定該定稿。核對所選模型接受整組輸入後再建連線。 |
| `extract_last_frame` | 執行 `extract 任務ID`，逐幀解碼上一段完成影片並保存最後顯示的一幀。需要支援該來源編碼及 PNG 輸出的 FFmpeg，可用 `FFMPEG_PATH` 指定程式。 |
| `still_post` | 用可用的本機剪輯或合成工具，照 `render`、`camera`、`instructions` 和時長製成片段並驗收。 |
| `external` 或 `needs_file` | 核對已有素材後 `bind`；缺少檔案時記下具體任務 ID 和用途。 |

所有命令均為 `node run_production.mjs 清單路徑 命令 [參數] [--goal ...] [--shots ...]`。同一輪沿用選定範圍。預設狀態目錄是清單路徑加 `.run`。同一清單若要保留不同服務或不同渲染版本，分別給 `--state-dir 目錄`，並在交付說明標明採用的版本。寫入期間另個程序如遇鎖定，等現有命令退出再讀；異常退出留下的鎖包含主機和 PID，可於確認該程序已終止後移除。

若選定入口只接收一般圖片附件，按清單順序加圖，並在提示詞明寫哪張控制起點、哪張控制終點。驗收時實際檢查第一幀、動作中段與最後一幀。若交付要求精確鎖定端點，需選用有專用端點欄位的模式，或驗收輸出與定稿圖的差異。

在 `start` 加上 `--provider` 和 `--model` 可記錄服務與模型。`bind`、`finish` 和 `extract` 用 FFmpeg 解碼驗收，圖片須有可讀像素，影片須有可完整解碼的影格。可設定 `FFMPEG_PATH`，或使用 PATH 中的 FFmpeg、Python 已安裝的 imageio-ffmpeg。驗收失敗會顯示原因，這次產物仍待完成。

舊狀態檔可用原本的清單與狀態目錄繼續。寫回後採用狀態格式第 2 版，之後請沿用新版執行器。`next` 或 `status` 會為舊任務補上穩定的嘗試 ID。在處理尚在服務端的舊工作之前，先以該筆原服務任務 ID 或送件紀錄核對歸屬。舊產物第一次使用時須重新解碼，失敗會顯示 `needs_validation`、原登記路徑與原因。補好解碼器後重讀，或用 `bind` 登記已驗收替代品。若舊生成紀錄缺少可選圖採用明細，請核對成品後綁定，或用本次嘗試 ID 執行 `retry` 後重新選圖生成。受影響的在途任務顯示 `changed_during_job`，核對原服務結果後可用 `failed`、`retry` 重新送件。

## 整集成片

逐鏡完成後，用原有時間線、成片秒數和字幕，配合專案已配置的剪輯、聲音與後製工具輸出整集。核對鏡序、裁點、字幕、聲音和總時長，實際打開最終媒體。若仍缺配音、合成或匯出能力，交付已驗收片段並標出欠缺工序。既有逐鏡執行器可繼續用同一份狀態復工。
