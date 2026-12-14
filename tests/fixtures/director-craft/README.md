# 導演統籌盲題

用八個不同題材測試十二項能力。每題兩項，合計十六項。盲答者只收到正在測試的技能版本與各題 `prompt.md`。共通約定為 GPT Image 與 HappyWan，僅就既有素材做文字評析或方案，不建檔、不啟動媒體。原題已指定的時長、狀態、台詞和限制均須保留。評審接受不同拍法，需要稿面可核對的聲畫或時間依據。

| 題名 | 盲題 | 主要觀察 |
|---|---|---|
| director-sky | [神話競渡](sky/prompt.md) | 導演藍圖、戲劇代價、角色動作差異、特效取捨 |
| director-lunch | [靜音離別](lunch/prompt.md) | 資訊揭示、角色反應、無聲剪接 |
| director-studio | [錄音室對話](studio/prompt.md) | 攝影策略、反應時間、純聲音預演 |
| director-platform | [站台懸疑](platform/prompt.md) | 初看視角、未知與誤讀、導演終審的追問 |
| director-market | [三人追逐](market/prompt.md) | 鏡外時間、地標、聲音與剪輯 |
| director-glass | [奇幻港](glass/prompt.md) | 世界規則、環境敘事、光效狀態、驗證邊界 |
| director-flask | [產品廣告](flask/prompt.md) | 原速留料、資訊優先、製作可行性與試製 |
| director-violin | [跨集返修](violin/prompt.md) | 人物弧線、共用資產與跨集決策 |

## 作答與判讀

1. 在不帶導演意圖或解答的獨立上下文先做站台題。凍結初看答案後再比較不同判讀，保留原始歧義。其餘各題也分開作答。
2. 凍結每題的 UTF-8 原答。由另一位審閱者讀取該題、原答與同題 `graders/a.md` 和 `graders/b.md`，獨立判斷。每項需要可追溯引文與理由。缺答、未決及答案更新的處理見[離線核對](../storyboard-craft/README.md)。
3. 比較不同版本時使用相同條件，保留題目、原答、判讀表、得分與失分原因。檢查程式只驗證判讀證據與材料一致性，不能代替創作審查、真人試映或媒體驗收。

下列命令從倉庫根目錄執行。其餘七題換成表中對應題名與獨立檔名。

```bash
node --test tests/director-craft.test.mjs
node tests/fixtures/storyboard-craft/review.mjs sheet director-sky sky.md sky-review.json
# 由審閱者填好 sky-review.json
node tests/fixtures/storyboard-craft/review.mjs score sky.md sky-review.json
```
