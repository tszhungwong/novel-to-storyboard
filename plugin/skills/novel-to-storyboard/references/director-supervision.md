# 導演統籌欄位及預演

先讀[全片創作與取捨](directing-film.md)。依[決定歸屬](film-workflow.md#決定寫在哪裡)，全片導演方案沿用 `project.director_plan`，單集沿用[八項闡述](director-treatment.md)。要在工作台追蹤時，將本集已採用的決定摘要及其鏡頭依據寫入 [EPxx.json](fields-shots.md) 根層 `director_supervision`。此物件選填。簡單作品只需核心命題、優先事項和重要節拍。沒有分鏡的委託不虛構鏡號。已完成的舊案不用遷移。

## 最小片段

```json
{
  "director_supervision": {
    "version": "剪輯稿 3",
    "blueprint": {
      "theme": "來不及的告別",
      "priority": "保留手從車窗上移開後的空白，再考慮車站全貌。"
    },
    "beats": [
      {"shot":"EP01-001","focus":"窗上掌印","purpose":"建立等待","levels":[2,1,2,null]}
    ]
  }
}
```

每個項目只接受列出的欄名。底線開頭的內部備註略過。文字均為非空字串，以審稿語言填一次，不生成額外模型指令。集內時間只有一份，由 shots 順序、duration、合併組及下述 at 推算。

## 欄位

| 位置 | 必填 | 可選 |
|---|---|---|
| 統籌根層 | version 創作版本、blueprint 物件、非空 beats 陣列 | arcs、choices、reviews、screen 陣列，audience 初讀回饋（註明獨立初讀或知情自查）、verdict 導演結論。與簽核版本分開 |
| blueprint | theme 命題、priority 衝突優先序 | experience 觀眾體驗、pov 視點、question 戲劇問題、turn 轉折與代價、memory 記憶畫面、signature 聲音記號、climax 高潮、ending 餘韻、world 環境、camera 攝影、rhythm 剪輯、score 聲音音樂、color 光色視效、motion 動作 |
| arcs[] | character 角色、from 開場、turn 變化、to 結局 | style 個人表演語彙、residue 前後場的情緒或身體殘留。動作回合仍用 action_direction |
| beats[] | shot 鏡號、focus 主要注意力、purpose 敘事作用 | at 鏡內秒、anchor 保留短語、known 已知、hidden 暫藏、reveal 揭示、expect 下一個期待、guide 引導方式、sound 聲音、fx 特效、levels 四項估計。risk 及 fallback 需成對 |
| choices[] | shot、conflict 衝突、decision 決定、reason 理由、cost 犧牲、check 驗收方式 | 場景通行等沿用場次 director_choice，這裡只記關鍵取捨 |
| reviews[] | role 專業、shot、issue 問題、fix 修法或保留理由、status、evidence | proof 實際證據位置。status 用 open 待處理、resolved 已修、accepted 有意保留。evidence 用 text 文字或 media 已檢視媒體，後者須寫 proof，例如片名及時碼。只記錄實際判讀，腳本不能驗證真實觀感 |
| screen[] | shot 及 picture、sound 至少一項 | 只供預演。每鏡最多一筆，將內心旁註等換成可見或可聽內容，不改原鏡頭或模型詞。覆寫 sound 時含整鏡對白、環境和音樂 |

### 節拍時間

- at 預設為 0，使用非負數，最多六位小數，小於成片鏡長。同鏡同時點合成一個焦點。anchor 對照同鏡同秒 video_beats 的第一輸出語言文字。其他必要的起落幅或聲音仍用 [review_points](editorial-review.md)。
- 工作台按成片時間排列，每拍止於下次標記或本鏡結束。合併段秒從該段第一鏡起算。生成尾量不進下一鏡。未標記的區間不補分。
- levels 按戲劇張力、動作密度、資訊密度、聲畫強度排四項。每項為 1 至 5 的整數或 null。1 低，3 中，5 高。省略整欄表示全未評估。高密度重疊、短拍揭示缺引導、高張力有風險及未處理意見只提示，交導演判斷。缺鏡、錯秒、錯欄或錨點不符阻擋正式匯出。分批草稿只延後查尚未出現的鏡號。

## 如何審稿與返修

先按[初讀、預演與專業審查](paper-edit.md)選取材料並執行五種文字輸出。觀眾初讀不可接觸工作台、全稿或預期答案。

純聲畫讀取 action（缺時用 motion 或 frame）、音效與環境層、台詞、配樂。先人工排除混入的劇透與不可見解釋，必要時補 screen。連續版另列原起落幅和逐拍成片秒。可行性列出模型、時長、實際參考順序及風險備案，仍須驗證平台限制。只輸出文字，不寄送任務。

### 版本比對

在核心技能目錄執行 `node scripts/export_director_review.mjs NEW --compare OLD`，用實際的新、舊清單路徑替換 NEW 與 OLD。比對需兩份有統籌欄位的同集完整清單。列出變動決定、時碼、鏡號、前後鏡、合併組與任務依賴。wholeEpisode 提醒重新核對全片。這是複查範圍，並不批准重做。外部檔案同名換圖、劇本文意和素材實際採用狀態另依[返修流程](../../storyboard-fix/SKILL.md)核對。先更新來源，再重建所有受影響輸出。不可只修匯出稿。

[工作台](project-workbench.md)、正式表與最終稿均從同一份統籌資料讀取。內部意見不混入逐鏡或合併提示詞。工作台的審核摘要取自製作清單旁現有的審核紀錄，單獨刷新分集工作台時只查預設清單路徑。自訂路徑請在正式建置時指定。審核進度以 [status](user-review.md) 為準，HTML 本身入審時避免讓摘要改變簽核檔。
