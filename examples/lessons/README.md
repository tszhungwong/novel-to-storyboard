# 六個獨立教學專項

本次採用 v2.26.0 的編劇、導演、表演與分鏡規則重建，隨 v2.27.0 發布。[插件教學頁](../../plugin/patterns/README.md)各保留一份。全流程見[《午夜當鋪》](../novel-to-storyboard/README.md#午夜當鋪十二秒短版)。

每個目錄以 `brief.md` 定題、`script.md` 演戲、`choices.json` 回放人物的所知、選擇與結果。讀者只收到 `reader.txt`。編輯另存 `forecast.json`，先確定哪一拍應當知道什麼，再用 [audience_check](../../plugin/shared/scripts/audience_check.mjs) 核對[原答、摘要指紋與判讀](../../tests/fixtures/lessons/)。這些是模型文字初讀。判讀由編輯給出，程式檢查版本、引文、截止點和分類，不替觀眾表態。

| 原稿 | 額外驗證 | 初讀觀察 |
|---|---|---|
| [提詞](story/) | 六集專案與第六集摘錄 | 大哥先走，女兒留下，戲本變成坐墊。 |
| [收工以後](acting/) | 表演稿與台詞 | 第二次像私下邀請，阿斌沒有明說赴約。 |
| [亂鼓](motion/) | 鼓點、雙槳與帶動次序 | 先搶拍再分槳，復齊由槳手帶，勝負未明。 |
| [在這間](space/) | 門縫、伸手距離與照片位移 | 遠處鞋聲和近處說話分開，設餌仍是推測。 |
| [二十年一拍](effects/) | 回程年份、收發音列、末音交接 | 首音等二十年，最後一音由白槌落下。 |
| [握手](delivery/) | 預檢、表演、分鏡、後配與七份輸出 | 讀到掩飾，第二眼也可能才發現沒戴錶。 |

在倉庫根目錄執行 `node --test tests/lessons.test.mjs tests/examples.test.mjs`。測試在臨時目錄重建，保留原始檔案。分鏡可重建，編劇與排演稿由創作者按技能編寫。單項練習只跑表中適用的流程。

要重建《握手》，先複製 delivery 到空白工作位置，在副本執行以下指令，S 指向插件 shared/scripts 的絕對路徑。

```sh
node "$S/production_preflight.mjs" bible.json EP01
node "$S/check_performance.mjs" script.md EP01-performance.md
node "$S/build_storyboard.mjs" bible.json EP01.json --production-plan plan.json
cp EP01-post.srt out/EP01.srt
```

最後一步是後配。單鏡暫用字幕會把多句口令提前顯示，交付改用四段逐句時碼。「您不用」留在 4.8 秒狗吠之後。聲音、動物口型、距離與表演效果仍須用實際素材核對。
