# 範例導覽

想看一部作品怎麼從故事走到交付，讀[創作主示例《午夜當鋪》](../plugin/patterns/master-example.md)。這份文字教學和[六份專項](../plugin/patterns/README.md)隨插件提供。要重建同一個短版，使用下方的標準目錄專案。完整來源、預期輸出和測試留在原始碼倉庫。

[六個獨立專項的原稿、檢查與初讀](lessons/README.md)涵蓋劇本、表演、動勢、空間、聲畫及交付。以下另列倉庫中的技術案例。

## 先選一條路

| 想做什麼 | 讀哪裡 | 注意 |
|---|---|---|
| 新開案、看完整交付 | [《午夜當鋪》十二秒短版](novel-to-storyboard/README.md#午夜當鋪十二秒短版) | 標準目錄。單集也可分共用設定與單集來源，重建時一併產生工作台。 |
| 寫電影，不拆成假集數 | [《小房間》序列表](story-to-script/ferry-film/00_script-guide.md) → [候船室](story-to-script/ferry-film/01_departure.md) → [棧橋與船艙](story-to-script/ferry-film/02_crossing.md) → [第 38 場表演](script-to-performance/ferry-scene-38.md) | 保留第 36–38 場。父親接連替女兒做決定，最後把箱子轉回去給她寫。 |
| 編三集喜劇、返修倒敘 | [《門要關了》每集大綱](story-to-script/button-series/00_script-guide.md) → [認人與閃回](story-to-script/button-series/01_original.md) → [補拍](story-to-script/button-series/02_correction.md) | 觀眾先看見袖口，再知道誰剪掉了誰。把第二集挪到最前，網站狀態不變，觀眾的歸責順序卻要重寫。 |
| 學基本欄位、機位和反打 | [雙人對話來源](novel-to-storyboard/EP01.json) → [正式分鏡表](novel-to-storyboard/out/EP01-storyboard.md) | 技術基礎例。保留舊平面目錄，用來比對接續、口型與 CSV。 |
| 查不同題材與拍法 | [分鏡案例總表](novel-to-storyboard/README.md) | 包括兩版茶館、真人、追逐、跨集與印章。先選場面問題，再選參考。 |

## 沿著《午夜當鋪》讀上游原稿

- **長版故事與劇本**：[大綱](story-to-script/outline.md) → [分集表](story-to-script/out/series.md) → [劇本說明](story-to-script/midnight-pawnshop-script/00_script-guide.md) → [第一幕節錄](story-to-script/midnight-pawnshop-script/01_act-1-opening.md)。
- **單場表演**：對讀[第一集劇本第二場](story-to-script/EP01-script.md)和[第二場表演稿](script-to-performance/EP01-scene-2-performance.md)，看哪些停頓是表演補充。
- **短版改編**：[獨立劇本](novel-to-storyboard/pawnshop/script/EP01-script.md)取自長版 1-2，只到反問。比較[兩種取景](novel-to-storyboard/README.md#兩種取景與新版初讀)：同樣十二秒，觀眾可以早四秒猜出誰在說話。長版還有下文，不共用短版秒數。

## 換形式後也要接得上

電影節選只有三場，並非長片成品；劇集示範的是三集微型喜劇，不把一頁大綱當成一季正片。兩案都是從[保留的創作試題](../PROJECT_MAP.md)另行改編，沒有繼承原答評分。從倉庫根目錄核對各自的規格、時序和逐字台詞：

```sh
S=plugin/shared/scripts
D=examples/story-to-script
node "$S/check_script.mjs" "$D/ferry-film"
node "$S/check_script.mjs" "$D/button-series"
node "$S/check_performance.mjs" "$D/ferry-film/02_crossing.md" examples/script-to-performance/ferry-scene-38.md --scene 38
```

正式開案依[多集製作目錄](../plugin/shared/workflow/project-layout.md)準備自己的模型與文件。要在暫存目錄重建並比對範例，在倉庫根目錄執行 `node --test tests/examples.test.mjs`（Node.js 18 以上）。
