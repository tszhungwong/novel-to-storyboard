# 分鏡範例

[範例導覽](../README.md) · [插件內的創作主示例](../../plugin/patterns/master-example.md) · [六份專項](../../plugin/patterns/README.md)

下表有八組示例、十一份分集分鏡。雨夜茶館的兩個版本共用原稿。每組可讀到採用的導演方案、分集闡述與表演稿，並從設定與分鏡來源重建結果。

[中文角色設定圖](out/settings.md#資產提示詞) 展示同一造型的四視圖、頭像、表情、局部和無字色票提示詞。[真人定妝](live-action/out/settings.md#資產提示詞) 同時提供中英文。[茶壺與白狐](creature-fx/out/settings.md#資產提示詞) 展示非人角色如何用可見狀態、材質和尺度組圖。

| 範例 | 內容 | 示範什麼 | 什麼時候看 |
|---|---|---|---|
| [創作主示例：午夜當鋪](#午夜當鋪十二秒短版) | 一場、三句、四鏡，原生音訊 | 從人物選擇、表演、持物到逐鏡與合併提示詞、字幕及影片複核 | 第一次看完整交付或採用標準製作目錄 |
| 技術基礎例：[雙人對話](out/EP01-storyboard.md)（[設定](bible.json)、[分鏡](EP01.json)） | 中文提示詞、漫劇 9:16、後配口型；已選定工具（可靈圖像 4.0、可靈 4.0） | 場次設計、走位、機位、過肩正反打、畫外音與接續、靜幀運鏡、聲線與配樂提示，以及動態分鏡用的 animatic 與 srt | 對照平面目錄與基本欄位。自己開案先確認兩個模型及提示詞語言 |
| `creature-fx/` | 一場茶館夜戲；中文提示詞、漫劇 9:16、原生音效 | 半人狐妖的兩個形態、用影子拍變身、沒有嘴的茶壺怎麼說話、分階段的掌心印記，以及後製才加的特效 | 有非人角色或特效時 |
| [茶館參考生影片](#雨夜茶館參考生影片) | 12.5 秒簽約片段，沿用茶館原稿與設定 | 八項導演闡述、角色形態和兩個特效狀態的普通參考，四鏡皆以文字交代起訖 | 要用參考素材生成影片時 |
| `live-action/` | 一場宴會打臉戲。真人寫實的豎屏短劇，生圖採用 Seedream 5.5，生影片採用 wan3.0，明確選擇雙語提示詞 | 定妝照、實景定稿與九宮格、焦段、潑酒與鞠躬的節拍、定格加人物字卡 | 做短劇、真人寫實，或需要核對雙語輸出時 |
| `en-action/` | 一段追逐戲，英文提示詞、動畫 16:9、原生音訊，002 與 003 可共用一次影片生成 | 圖像提示詞的圖序、影片的多圖參考與時間碼、造型變體，以及高風險動作的備案 | 要用多張參考圖讓一個動作跨鏡延續，或要拆動作戲時 |
| `multi-scene/` | 一篇短篇小說的兩章做成兩集（EP01 四場、EP02 一場）；中文提示詞、動畫 16:9、文字生影片、原生音訊加旁白 | 一場一場寫、跨場接戲（換裝、受傷、道具移位）、時間跳躍與回憶的轉場、同一個地點的午後、深夜、回憶與清晨（後面的場景定稿圖由第一張改）、場景裡熄燈的光線覆寫、背景路人（`extras`），以及從 `log` 接續的 EP02 | 一集有好幾場、做下一集或用文字生影片前 |
| [stamp-counter/](stamp-counter/README.md) | 夜班櫃台，三份手部短分鏡共用兩枚印章、一張契紙 | 懸章用單首幀，壓印用雙幀鎖住印跡，袖口換章用同向切近與反打分次揭示 | 要交代手勢、遮擋或道具移交時。桌緣、契紙和拇指已交代操作空間，三案都直接從局部開始 |

### 如何用成品核對自己的作品

- **兩個機位，一段腳步**　[夜市 G01](en-action/out/EP01-storyboard.md) 先拍 1.5 秒白鞋踏過水窪，再硬切 2 秒背影全景。依序掛上 002 首幀圖、003 首幀圖、003 尾幀圖，分別控制鞋子的入畫方向、全景構圖與跑者遠離後的位置。這三張都是普通影片參考。照本案檔位生成 4 秒，原剪輯使用 3.5 秒。比對兩鏡原本的逐鏡提示詞，可以單獨重拍任一機位。

- **接續與畫框**　雙人對話 005 在陳嶼的畫外問句上留看林晚，006 從 005 已驗收影片的實際末幀接住對視。對好台詞後，還要看見目光落到信上。`EP01-animatic.csv` 會標出草剪暫代圖。看 008 時，先遮住旁白，確認右指尖把完整信封推到門口那側的桌緣。機位固定，小幅變焦過後，指尖、紙與桌緣仍在畫內。
- **後配與反打**　宴會 004 潑完即把空杯收回胸前。007 首幀左腕抬著，向後一擺發生在影片裡。008 用標準焦段保留沈知意的前景肩背、周經理和許曼的杯子。底片先給兩秒可對口型的直身畫面，再鞠躬。成片要聽見「到了」收音才彎腰。009 改用中長焦讀沈知意的視線；010 接到許曼僵住的笑與胸前不動的杯緣。
- **從道具倒查動作**　茶館 005 阿遠右手攥布、左手空著，櫃台上有白瓷杯。倒回 002，能看見他用左手放杯、鬆開，右手留下布。壺蓋與狐影的插入鏡則靠蓋緣的反光、兩聲輕碰和三尾的輪廓交代變化。
- **關鍵切點**　把前鏡的收尾和下一鏡的起點並排，說出觀眾跟著哪道視線、哪個動作或哪一聲找到新資訊。追逐 005 的帽兜繃向畫面右側，006 聽見撕布、看見盒子落地，007 同框看清鬆開的雙手與裂縫。兩人一起盯著盒子的停頓已足夠讀懂反應。009→010 的刮地聲跨鏡，省去撈盒，留給拇指沿凹痕摸過的動作。這些交接理由寫在 `continuity` 或導演表，`cut` 留給分段或切集。
- **跨集換工具與收束**　`multi-scene/` 的 EP01 用共用設定，EP02 用本集 `tool_profile`。分鏡表會指向採用的設定表，EP01 與 EP02 可任意順序重建。EP02 最後用以安把結束營業告示收進抽屜的動作收束，不另加懸念。範例中的版本與參數用於重現本案。
- **驗收**　在倉庫根目錄跑 `node --test tests/examples.test.mjs tests/stamp-counter.test.mjs tests/workflow-checks.test.mjs tests/reviewer-defects.test.mjs`，核對產出、生成依賴、單集設定隔離、正反例與埋錯資料。真實生成的片段另做媒體與內容驗收。

分集表與分集劇本的範例在 [劇本案例](../story-to-script/)。

### 午夜當鋪十二秒短版

從[長版第一集](../story-to-script/midnight-pawnshop-script/01_act-1-opening.md)的 1-2 抽出三句原話，另編為獨立的 [1-1](pawnshop/script/EP01-script.md)。木格櫃改空，不拍亮燈、當票與來客。墨墨要等她抬眼才續句；同一片箱蓋翹起兩次，第二次少了一個動作。

1. **故事**：看[人物選擇](pawnshop/script/choices.json)。墨墨為何不直接扒箱？小禾為何不低頭撿膠帶？
2. **共用設定**：[全片方案](pawnshop/storyboard/shared/director-plan.md)和[設定](pawnshop/storyboard/shared/bible.json)定下櫃腳高度與手勢。對照[共用設定表](pawnshop/storyboard/shared/out/settings.md)。
3. **單集來源**：[導演闡述](pawnshop/storyboard/episodes/EP01/out/EP01-director-treatment.md)由[八項決定](pawnshop/storyboard/episodes/EP01/source/EP01-director-treatment.json)匯出。對讀[表演](pawnshop/storyboard/episodes/EP01/source/EP01-performance.md)與[分鏡來源](pawnshop/storyboard/episodes/EP01/source/EP01.json)。`story_link` 與[工作台附件](pawnshop/storyboard/episodes/EP01/source/EP01-workbench.json)都從 `source/` 指回同一份劇本。`line.cues` 保護「櫃」後停手，003 接住正在下落的膠帶，手留在畫外。
4. **交付**：打開[逐鏡與合併詞](pawnshop/storyboard/episodes/EP01/out/EP01-storyboard.md)、[粗剪表](pawnshop/storyboard/episodes/EP01/out/EP01-animatic.csv)和[字幕](pawnshop/storyboard/episodes/EP01/out/EP01.srt)。003 的 0.2 秒是 G01 的 6.5 秒；單鏡圖 1 的膠帶在組內變成圖 3。末句止於 11.2 秒，留 0.8 秒看她等回答。用[插件的送審問題](../../plugin/patterns/delivery.md)自查。這是文字排演，沒有實片或使用者簽核。

在倉庫根目錄用 Bash 重建。先匯出共用表和導演闡述，再建單集，否則少了工作台要讀的附件。

```sh
S=plugin/shared/scripts
B=examples/novel-to-storyboard/pawnshop/storyboard
E="$B/episodes/EP01/source"
node "$S/production_preflight.mjs" "$B/shared/bible.json"
node "$S/build_storyboard.mjs" "$B/shared/bible.json"
node "$S/write_director_treatment.mjs" "$E/EP01-director-treatment.json"
node "$S/production_preflight.mjs" "$B/shared/bible.json" EP01
node "$S/build_storyboard.mjs" "$B/shared/bible.json" "$E/EP01.json" --workbench
```

開啟 `pawnshop/storyboard/shared/out/workbench.html`，在「剧本」看原稿，切到「导演总览」和「影片复核」核對聲畫。工作台和 `episodes/EP01/out/production/EP01.json` 在本機重建，不隨範例保存。`media/` 留給實際生成的素材，文字示例沒有試片。

### 兩種取景與新版初讀

[第一輪封存](../../tests/fixtures/story-craft/cuts.json)含兩份十二秒的聲畫、事先的預測、相同問題、各一份隔離模型原答及校驗值。兩版只換 3–6.3 秒的取景。只見手的那位記得指甲停擦，直到 8.5 秒才想到貓；雙人鏡那位在 4.4 秒就猜到聲源，卻仍問「新掌櫃」在叫誰。首輪不代表真人，也沒有證明哪版更討喜。

**這一版改的是黑貓在等誰。** 牠看著低頭的人叫職銜，等她抬眼才續句；沒加一句解釋。四鏡的聲畫清稿在分鏡來源的 `director_supervision.screen`。按上節重建後，只把下列第二行輸出交給未讀者，不附這一頁。先收自由復述和第一個改變理解的時刻，再對照舊版。若還分不清牠叫的是誰，先看兩人的眼線，不提前鬆手。

[後續兩次初讀原答](../../tests/fixtures/story-craft/gaze.json)都保留了稱呼的疑問。第二次把貓先閉嘴再等她抬眼這一拍寫清楚，讀者記住了那一下。採用第二份清稿；不宣稱它消除了誤讀。若目標是看完就能確認誰接店，還需要另一版劇本。

```sh
P="$B/episodes/EP01/out/production/EP01.json"
node "$S/export_director_review.mjs" "$P" --view reader
```

改拍後若初讀匯出被攔下，用 `--view screen-check` 逐鏡核對實際來源、時間與摘錄。只在看過後更新該鏡的 `reviewed` 再重建。文字核對不等於試映；若要比較新舊兩份完整清單，見[雙版預演](../../plugin/shared/directing/director-supervision.md)。

### 雨夜茶館參考生影片

這四鏡示範如何從闡述的高點落到逐鏡生成。001 參考白霜的人形與狐火。002 從狐形設定圖只借三尾輪廓，拍牆上的剪影。003 的兩張特效參考分別用於花苞和半開，004 沿用半開狀態。粗剪可使用分鏡另列的代表圖，影片任務的輸入全是普通參考。[獨立導演闡述](creature-fx/reference-video/out/EP01-director-treatment.md) · [分鏡與提示詞](creature-fx/reference-video/out/EP01-storyboard.md) · [參考素材與設定](creature-fx/reference-video/out/EP01-settings.md)

在倉庫根目錄重建範例與製作清單。

```sh
S=plugin/shared/scripts
E=examples/novel-to-storyboard/creature-fx
R="$E/reference-video"
node "$S/build_storyboard.mjs" "$E/bible.json" "$R/EP01.json" --out "$R/out" --production-plan review/tea-house/plan.json
node "$S/write_director_treatment.mjs" "$R/EP01-director-treatment.json" --out "$R/out"
```

在 `plan.json` 核對四個影片任務的 `inputs` 都是 `reference`，順序與提示詞對應。003 的 `@Image1` 是花苞，`@Image2` 是半開。兩個階段的用途各自寫明，生成後按動作進度與實際切點驗收。用 `node --test tests/examples.test.mjs` 可重跑參考素材與匯出結果的檢查。

### 只用文件驗證合併生成

在倉庫根目錄執行以下指令。第一行檢查資料規則，第二行將分鏡、CSV 和製作清單寫到獨立目錄。

```sh
node plugin/shared/scripts/build_storyboard.mjs examples/novel-to-storyboard/en-action/bible.json examples/novel-to-storyboard/en-action/EP01.json --check-only
node plugin/shared/scripts/build_storyboard.mjs examples/novel-to-storyboard/en-action/bible.json examples/novel-to-storyboard/en-action/EP01.json --out review/en-action --production-plan review/en-action/plan.json
```

打開產出的 `EP01-storyboard.md`，找到 G01。第一鏡結束時白鞋已跑出畫面，第二鏡才切到巷道背影。對照 `plan.json`，三張參考圖依序負責地面特寫、切後的全景與跑遠時的位置。兩鏡分界在 1.5 秒，動作在 3.5 秒結束，剩下 0.5 秒供剪輯取捨。在 `EP01-merges.csv` 核對同一組起訖鏡號，實際切點欄留給選片後填寫；回到逐鏡表仍可分別取得兩鏡的提示詞。
