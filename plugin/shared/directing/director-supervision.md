# 導演統籌欄位及預演

先讀[全片創作與取捨](directing-film.md)。依[決定歸屬](../workflow/film-workflow.md#決定寫在哪裡)，全片導演方案沿用 `project.director_plan`，單集沿用[八項闡述](director-treatment.md)。要在工作台追蹤時，將本集已採用的決定摘要及其鏡頭依據寫入 [EPxx.json](../specifications/fields-shots.md) 根層 `director_supervision`。此物件選填。簡單作品只需核心命題、優先事項和重要節拍。沒有分鏡的委託不虛構鏡號。已完成的舊案不用遷移。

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
| blueprint | theme 命題、priority 衝突優先序 | experience 觀眾體驗、pov 視點、question 戲劇問題、turn 轉折與代價、memory 記憶畫面、signature 聲音記號、climax 高潮、ending 餘韻、world 環境、camera 攝影、rhythm 剪輯、score 聲音音樂、color 光色視效、motion 動作、steady 刻意維持平穩的理由 |
| arcs[] | character 角色、from 開場、turn 變化、to 結局 | style 個人表演語彙、residue 前後場的情緒或身體殘留。動作回合仍用 action_direction |
| beats[] | shot 鏡號、focus 主要注意力、purpose 敘事作用 | at 鏡內秒、anchor 保留短語、known 已知、hidden 暫藏、reveal 揭示、expect 下一個期待、guide 引導方式、sound 聲音、fx 特效、levels 四項估計、emotion 情緒強度。risk 及 fallback 需成對 |
| choices[] | shot、conflict 衝突、decision 決定、reason 理由、cost 犧牲、check 驗收方式 | 場景通行等沿用場次 director_choice，這裡只記關鍵取捨 |
| reviews[] | role 專業、shot、issue 問題、fix 修法或保留理由、status、evidence | proof 實際證據位置。status 用 open 待處理、resolved 已修、accepted 有意保留。evidence 用 text 文字或 media 已檢視媒體，後者須寫 proof，例如片名及時碼。只記錄實際判讀，腳本不能驗證真實觀感 |
| screen[] | shot 及 picture、sound 至少一項 | 每鏡最多一筆。送獨立初讀時兩項都填，再補 reviewed 核對指紋。只改預演摘錄，不改原鏡或生成提示詞 |

### 節拍時間

- at 預設為 0，使用非負數，最多六位小數，小於成片鏡長。同鏡同時點合成一個焦點。anchor 對照同鏡同秒 video_beats 的第一輸出語言文字。其他必要的起落幅或聲音仍用 [review_points](../review/editorial-review.md)。
- 工作台按成片時間排列，每拍止於下次標記或本鏡結束。合併段秒從該段第一鏡起算。生成尾量不進下一鏡。未標記的區間不補分。
- levels 按戲劇張力、動作密度、資訊密度、聲畫強度排四項。每項為 1 至 5 的整數或 null。1 低，3 中，5 高。省略整欄表示全未評估。高密度重疊、短拍揭示缺引導、高張力有風險及未處理意見只提示，交導演判斷。缺鏡、錯秒、錯欄或錨點不符阻擋正式匯出。分批草稿只延後查尚未出現的鏡號。

- `emotion` 是本拍焦點人物的情緒強度，另填 1 至 5 的整數或 null。人物外表克制時張力仍可很高。已評估的三拍以上若四項全相同，回看有意維持的差別，再決定是否寫 `blueprint.steady`。情緒不替其他軸補分。

## 如何審稿與返修

「创作问题与证据」由事件、審稿意見、動作比較、文字聲畫及節拍推導。衝突先修，風險查備案，待驗證指回缺失或過期依據，未評估保留空白。已驗證限所列事件與證據層級。創作保留須有 accepted 和 proof，不能抵消其他衝突。一次複核可同時涵蓋不同狀態，均不代替作者簽核。

先按[初讀、預演與專業審查](../review/paper-edit.md)選取材料並執行五種文字輸出。觀眾初讀不可接觸工作台、全稿或預期答案。

原有五種輸出只供內部預演。audience、picture、sound 在缺少覆寫時沿用 action（缺時用 motion 或 frame）、音效與環境層、台詞、配樂，可能帶入內心或幕後解釋。連續版另列原起落幅和逐拍成片秒。可行性列出模型、時長、實際參考順序及風險備案，仍須驗證平台限制。只輸出文字，不寄送任務。

### 逐鏡清理與核對

1. 依[文字預演](../review/paper-edit.md)把檢視名稱換成 `screen-check`，只交內部編輯。舊清單缺少依據時先重建。逐鏡對照原起落幅、節拍與 `screen.evidence` 的動作、運動、道具和完整聲音。動作段前後另讀 `actionCut`。先遮住其餘資料，連讀上一鏡和下一鏡的觀眾稿，再以原收勢、起幅、上鏡末拍及本鏡前兩拍核對。失去支撐後若又接觸，觀眾看得到哪一方停在哪裡、另一方怎麼追上嗎？漏了必要一步，改回最早丟失它的稿件。刻意暫時看不懂，須能指出哪拍還得清楚。另核對劇本、場景和字幕。提示 `flags` 只抓部分可疑用詞，可能誤報或漏報。
2. 在來源 `director_supervision.screen` 逐鏡寫兩軌。例如 `{"shot":"EP01-003","picture":"手提起錶鍊，紙上寫著「周　3/12」。","sound":"隔著玻璃傳來人聲與機車聲。三月十二日，是明天。" }`。無聲明寫「靜默」，黑畫面明寫「全黑」。不得把未核實的缺項當成留白。
3. 重建再讀 `screen-check`。確認 `screen.explicit` 為 true，並逐鏡核對摘錄後，才把該鏡 `screen.fingerprint` 的 64 位小寫十六進位值抄入來源同筆 `reviewed`。不要用程式批次回填。再重建，檢查每鏡 `screen.status`。draft 尚未核對，reviewed 與核對版本相符，stale 表示原鏡資料、解析後的聲畫依據、時間或摘錄已有變動，須重看後更新。指紋只追蹤版本，無法判斷內容真偽或證明人工已審。
   - 動作以接觸、借位或分離成立時，除了逐點查入框，也查物件兩端的相對位置。需要貼合可在關鍵取樣點用 `screen_spans.max_ratio` 限制兩輪廓的投影間隙。另核前後深度與遮擋，不能由兩點都在畫內推定相碰。連戲要對上同一部位，座標已改名或沒有取樣的位置仍須翻回原詞。
4. 有 `film_review` 時先完成上一步並重建，再從這份整集清單逐筆核對事件。紙上放映的確認狀態也屬事件依據，同版內先抄事件再改摘錄確認會令關聯事件失效。最後重建應同時核對 `staleScreen`、`filmReview.rows[].stale` 與衝突，不能拿前一版通過的狀態代替。
4. 完整清單逐鏡通過後，用 `reader` 匯出時間與兩軌，`reader-picture` 或 `reader-sound` 分別只輸出時間與一軌。分批、缺審或失效時整份拒絕輸出。只交付核對後的初讀正文。所有診斷、清單及檢查稿留在內部。

**舊稿與依據換版。** 2.29 起，`screen.dependencies` 綁定本鏡的送件任務、相依素材、參考模板及合併詞中的本鏡段落。`source` 另含所用造型、說話人的聲線、可見道具與環境。缺少新版依據的舊清單仍可作內部預演。先從來源重建，再按上面步驟逐鏡重讀。僅改製片待辦不改摘錄。舊初讀回執只可在原清單核對，即使新正文逐字相同也不轉簽。

`screen-check` 看每鏡直接影響，[版本比對](#版本比對)另追整組和下游。高點的每個動詞對一次逐鏡與組內原句，從可見證據還原誰看誰、誰碰到誰、如何停住。若生成詞只寫回頭，摘錄不能加成已對視。

### 雙版試剪

需要比較兩種剪法時，先按[剪輯審查](../review/review-editing.md#試一個變因)備妥兩份完整製作清單，分開重建並逐鏡核對。以下從插件安裝目錄執行，`A.json`、`B.json` 換成實際清單路徑，`trial-01` 換成尚不存在的私用目錄。

```sh
node shared/scripts/export_director_review.mjs A.json --trial B.json trial-01
```

- 兩版都要能匯出 `reader`，同集、同成片總長、同語言與畫幅。若有故事連結，兩版須連到相同的故事原文。沒有連結時由導演核實同一作品與底稿，不可只認集號。只改鏡號、備註或把同樣的聲畫拆行分鏡，不構成對照。
- `private.json` 只給主持人。A、B 按命令順序記版本、隨機代碼 `code`、清單與正文的 SHA-256。`changes` 按兩版所有切點切開成片秒區間 `[start,end)`，`shots` 列對應鏡號，僅列不同的 `picture` 或 `sound` 原摘錄。這是兩版該段文字的差異，不代表某個動作或聲音持續整段，也不能推斷觀眾注意到了它。
- 目錄下兩個代碼子目錄各有一份 `reader.txt`。依[觀眾初讀](../review/review-audience.md)分交，**每人只交一份正文**，不共享路徑、整個目錄或終端紀錄。主持人收回一份未經提示的 UTF-8 原答，立即執行一次下列命令，把 `CODE` 換成這份正文的代碼，另一份另存、另執行：

```sh
node shared/scripts/export_director_review.mjs trial-01 --freeze CODE 原答.txt
```

確認正文未變才在私用目錄根層寫入 `CODE.json`，保留代碼、完整原答及對照檔、正文、原答三份檔案的 SHA-256，不覆寫既有回覆。兩道命令的標準錯誤各印出本次新寫的私用 JSON 指紋，另存到當輪紀錄。解盲前核對兩份 `privateSHA256` 都等於開局指紋，原清單、正文與答卷也仍相符。指紋只綁定檔案位元組，不能證明隔離、實看或評審身分。換版、外洩、缺件或指紋不合，不能挪用舊答；換新目錄與新讀者重試。

### 版本比對

在插件安裝目錄執行 `node shared/scripts/export_director_review.mjs NEW --compare OLD`，用實際的新、舊清單路徑替換 NEW 與 OLD。比對需兩份有統籌欄位的同集完整清單。列出變動決定、時碼、鏡號、前後鏡、合併組與任務依賴。wholeEpisode 提醒重新核對全片。這是複查範圍，並不批准重做。外部檔案同名換圖、劇本文意和素材實際採用狀態另依[返修流程](../../skills/storyboard-fix/SKILL.md)核對。先更新來源，再重建所有受影響輸出。不可只修匯出稿。

`filmReview` 列出新增、刪除或修改的判讀編號，鏡號包含調整前後的完整範圍。`recheckFilmReview` 列出過期、衝突或內容未改但涉及變動鏡頭的判讀。`staleScreen` 列出失效的初讀摘錄。合併版會重核共同指令、素材次序、對應正文與兩處素材模板。只改餘量不應改戲。舊版合併摘錄保留原證據，逐鏡聽讀、核對再重寫指紋。草稿狀態另查 `screen-check`。

[工作台](../production/project-workbench.md)、正式表與最終稿均從同一份統籌資料讀取。內部意見不混入逐鏡或合併提示詞。工作台的審核摘要取自製作清單旁現有的審核紀錄，單獨刷新分集工作台時只查預設清單路徑。自訂路徑請在正式建置時指定。審核進度以 [status](../workflow/user-review.md) 為準，HTML 本身入審時避免讓摘要改變簽核檔。
