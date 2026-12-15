# 範例導覽

想看一部作品怎麼從故事走到交付，讀[創作主示例《午夜當鋪》](../plugin/patterns/master-example.md)。這份文字教學和[六份專項](../plugin/patterns/README.md)隨插件提供。要重建同一個短版，使用下方的標準目錄專案。完整來源、預期輸出和測試留在原始碼倉庫。

## 先選一條路

| 想做什麼 | 讀哪裡 | 注意 |
|---|---|---|
| 新開案、看完整交付 | [《午夜當鋪》十二秒短版](novel-to-storyboard/README.md#午夜當鋪十二秒短版) | 標準目錄。單集也可分共用設定與單集來源，重建時一併產生工作台。 |
| 學基本欄位、機位和反打 | [雙人對話來源](novel-to-storyboard/EP01.json) → [正式分鏡表](novel-to-storyboard/out/EP01-storyboard.md) | 技術基礎例。保留舊平面目錄，用來比對接續、口型與 CSV。 |
| 查不同題材與拍法 | [分鏡案例總表](novel-to-storyboard/README.md) | 包括兩版茶館、真人、追逐、跨集與印章。先選場面問題，再選參考。 |

## 沿著《午夜當鋪》讀上游原稿

- **長版故事與劇本**：[大綱](story-to-script/outline.md) → [分集表](story-to-script/out/series.md) → [劇本說明](story-to-script/midnight-pawnshop-script/00_script-guide.md) → [第一幕節錄](story-to-script/midnight-pawnshop-script/01_act-1-opening.md)。
- **單場表演**：對讀[第一集劇本第二場](story-to-script/EP01-script.md)和[第二場表演稿](script-to-performance/EP01-scene-2-performance.md)，看哪些停頓是表演補充。
- **短版改編**：[獨立劇本](novel-to-storyboard/pawnshop/script/EP01-script.md)將賣店和貓開口放進同一場。別把長版第二場的台詞和時間碼直接拿來驗短版。

正式開案依[多集製作目錄](../plugin/shared/workflow/project-layout.md)準備自己的模型與文件。要在暫存目錄重建並比對範例，在倉庫根目錄執行 `node --test tests/examples.test.mjs`（Node.js 18 以上）。
