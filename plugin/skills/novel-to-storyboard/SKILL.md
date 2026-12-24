---
name: novel-to-storyboard
description: 把小說章段、劇本或場面設計成逐鏡分鏡、畫面調度和預演。支援忠實直拆、續拆、既有分鏡返修、換工具、合併段修正、正式分鏡表、工作台及連同製作詞交稿。已有素材重剪交 edit-and-deliver。
---

# 04　分鏡與預演

按[共用流程](../../shared/workflow/film-workflow.md)確認本次版本和終點。全自動可[一次完成文字稿](../../shared/workflow/user-review.md#一次完成文字稿)，分段送審和實際製作依[審核紀錄](../../shared/workflow/user-review.md)核當版批准。文字委託不啟動媒體。涉及正式建置或製作詞時依[製作前確認](../../shared/workflow/intake.md)核工具。

## 先定交付範圍

只要鏡頭設計就交逐鏡稿，含原文位置、場鏡號、構圖、動作、聲音、估時、接點及風險。短問直接給拍法，機位試排不必選模型。明說正式建置、工作台、連生成詞或舊案已有約定，依[正式分鏡](formal.md)連同 [05](../produce-shots/SKILL.md) 離線規劃，沿用原格式和交付物。已拆鏡要換工具或修改，先按[返修規格](../../shared/workflow/revision.md)定位最早錯因。只問診斷就指出問題與建議，不改稿。

一句話先交[01](../develop-story/SKILL.md)，指定分集交[02](../story-to-script/SKILL.md)。小說直拆保留原章段及敘述立場，已有劇本保留原場號。缺前提先由[03](../direct-scenes/SKILL.md)試演。

## 排連續畫面

1. 從結果倒推最早的觸發，先用一個看得見人物關係的位置走完，找到第一次看不清或看見太早的地方。依[拍法](references/shot-craft.md)試拿掉插鏡、留在聽者、延後切點。能一直看懂就保留長鏡。
2. 依[空間](references/world-space.md)查軸線、進出方向、視線、接觸、遮擋、畫外路程及各畫幅。標記失去線索的實際區間。需合成或換機位先查共用物件、光向與接續條件。
3. 按[事件規則](../../shared/review/film-review.md#事件寫法)分清不可改的結果、本版要留的起態和可調時間。排原句、聲橋、停頓、字幕和足夠辨讀的連續區間，並行動作只算一次。按[合併條件](../../shared/specifications/fields-shots.md#merges)保留跳時和每鏡替代。
4. 先與[06](../edit-and-deliver/SKILL.md)試最會改變理解的段落，再按場展開，接回前後反應和跨集回收。逐項告訴 05 哪個狀態無法缺、哪些位置可替代。沒有實際聲畫就只交預演判斷。

### 分鏡的前置稿件

正式建置前按[本次原稿](../../shared/workflow/film-workflow.md#決定寫在哪裡)逐集核對三項。小說直拆、單場、無對白或自動做完也依此順序，沿用同版既有稿。

1. **劇本自己的影片導演方案**，全劇共用一份。寫清此故事的觀眾視點、影像與聲音語彙、剪輯節奏，以及用原稿哪個事件體現這些選擇。可引用劇本說明中已採用的獨立段落。記入 `project.director_plan`；插件內的通用導演規則僅供寫作參考。
2. **當集導演闡述**，從本集的劇情轉折寫拍法與收尾。缺稿或已換劇本版本時，依 [導演闡述](../../shared/directing/director-treatment.md) 補寫或更新。
3. **當集表演稿**，依本版原稿與已採用闡述，把人物動機、反應與停頓落到場次和台詞。按 [表演稿](../direct-scenes/references/performance.md) 補寫或更新 `source/EPxx-performance.md`，按[原文覆蓋驗收](../direct-scenes/references/performance.md#5-驗收)區分劇本與小說。

逐份開啟，核對來源、版本和集數。從製作專案根目錄執行 `node "<插件安裝目錄>/shared/scripts/production_preflight.mjs" <bible.json> EP01 EP02`（替換本次集號）。通過後才寫 `plan`、`shots` 或製作提示詞。交付連結這三類文件，分鏡只寫各鏡採用的內容。單項寫作只產出委託的稿件，進入拆鏡才做完整檢查。

### 7. 檢查與審查

正式建置依[檢查與審查](formal.md#7-檢查與審查)核對來源、工具、完整合併段和輸出。已鎖版本不靠修改匯出稿來更新。
