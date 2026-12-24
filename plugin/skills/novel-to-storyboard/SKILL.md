---
name: novel-to-storyboard
description: 從角色或場景素材、設定、小說章節、劇本或分集劇本開始。依使用者交付目標製作關鍵幀、逐鏡影片或整集成片，也可只拆成可直接用於 AI 影片／圖像生成的分鏡表（storyboard / shot list）：角色與場景設定檔、逐鏡走位、按需編寫的關鍵幀、可複製貼上的圖像與影片提示詞、角色定妝、場景定稿與九宮格提示詞、機位裁圖、連戲與風險檢查，並能跨章節沿用同一套設定。適用 AI 漫劇、AI 短劇（豎屏微短劇）、AI 動畫、真人寫實劇與電影感短片，以及 MV、廣告、推文解說這類影片；目標是畫面穩定、角色不走樣、不像 AI。使用者要把一段故事做成分鏡或影片時使用：提到分鏡、分鏡表、分鏡腳本、拍攝腳本、鏡頭拆解、小說轉影片、推文影片，要把故事做成漫劇、短劇、微短劇、AI 動畫、AI 真人劇，或貼上小說章節、劇本、分集劇本並想用可靈、即夢、Seedance、Veo、Sora、Runway、Vidu、Midjourney、FLUX 這類工具做成影片，即使沒有明說「分鏡表」。接續前一章、前一集繼續拆（「接著做下一集」）時也使用，小說或劇本切成短集的專案也是；用大綱做的專案（series.json 的 source_type 是大綱）接著做下一集時，用 story-to-script。單段製作提示詞也先核對兩個模型；只問工具用法與一般知識時可直接回答。只有一句話、故事大綱，或要先切成每集固定長度的短集時，先用 story-to-script；拿到劇本要拆鏡時，先用 script-to-treatment 定導演闡述，再用 script-to-performance 寫表演稿，動作密集段接著做動作指導；已經拆好的分鏡要修改、選定或換了生成工具、照分鏡生成出來的結果不對時，用 storyboard-fix。
---

# 從故事與素材製作分鏡或影片

**分鏡與製作入口**　先按[電影創作流程](../../shared/workflow/film-workflow.md)界定範圍。純故事、劇本與拍法討論不等模型；進入正式分鏡或製作提示詞前，依[製作前確認](../../shared/workflow/intake.md)核對兩個模型。全自動可按委託[一次完成文字稿](../../shared/workflow/user-review.md#一次完成文字稿)。分段送審和實際製作另依[使用者分階段審核](../../shared/workflow/user-review.md)取得當版批准。文字委託不啟動媒體。

把文字故事拆成「每鏡一個主要敘事目的、可以直接餵給 AI 生成工具」的分鏡。漫劇、短劇、動畫、真人寫實劇、MV 與廣告用的是同一套拆鏡方法，差在節奏、景別、聲音方案與資產圖的做法（形式怎麼判斷見 [intake.md](../../shared/workflow/intake.md) 的「形式」，拍法見 [shot-craft.md](references/shot-craft.md) 的「依形式調整」，資產圖見 [prompt-writing.md](../../shared/production/prompt-writing.md) 的「真人寫實」）。

核心原則：**AI 容易亂猜的地方，在分鏡裡先替它決定好。** 生成工具沒被告知的東西（外貌、左右位置、手上拿什麼、光從哪裡來），每次都會猜得不一樣。畫面不穩、角色走樣、看起來「很 AI」，大多是從這裡來的。

回覆跟隨使用者，預設繁體中文。只問用法或一般知識直接回答。只製作一段提示詞也先核對並記錄兩個模型，只交付該段。

## 跨鏡需要對位時

**製作或重做同一場景的正式九宮格、多機位背景時，由助手自動建立或沿用三維白模。** 使用者無須另下建模指令、提供模型或執行腳本。先讀場景定稿實圖、俯視圖和分鏡走位。缺俯視圖就依定稿與走位補畫，缺模型就建立共用的 `model.json`，記下推估值。依[白模流程](../../shared/production/scene-grid.md)填好 `grid_layout.file`、`grid_layout.blockout` 和九條 `grid_views`，主動執行投影與核對。不得因舊案缺欄位而直接生成整張拼圖。

製作實圖時，白模作底圖，定稿供美術，俯視圖供方位。先試全景與戲用局部，逐格疊圖量測並核對遮擋。地標偏離、遮擋反向或裝飾不連戲時退回重做。各鏡的 `setup` 直接引用已驗收的獨立圖，九格通過後才拼版。僅在使用者指定快速勘景或其他製法時依其指定處理。只問用法或只要文字時，遵守原交付範圍。同一機位沿用同一張圖，合併段依子鏡引用實際需要的機位。走位與視線用門窗、桌沿等固定地標描述。[場景定稿與九宮格](../../shared/production/scene-grid.md)

遞物、倒吊翻正、落地、人物或道具需對尺時，把可見的手、承重點及比例記入[跨鏡身體與持物狀態](references/physical-continuity.md)。生成提示詞寫出肢體來源、接觸點和入畫方向。軸線改變可改畫面左右，持物仍跟隨角色自身那隻手。

關鍵反應若前移或延後會改變戲意，在[影片複核](../../shared/review/film-review.md)用 cue_after 和 anchor 鎖定台詞段落，並把前後反應列入時序。獲准試製才做[原速試剪](../../shared/production/animatic.md)。交剪時按[實剪時碼](../../shared/production/media-production.md#實剪時碼)核對字幕和反應，再按需輸出[後期交接](../../shared/production/editorial-handoff.md)。

說到指定字詞才動時，用 `line.cues` 把可見動作放在該處台詞之後。拍交接時寫出接觸、接方握穩、交方才鬆手的次序，同時用場記核對前後的持物手。審稿時核對[首尾幀、影片動作與保留條件](../../shared/production/prompt-writing.md#生成前審稿)。

交付前主動完成[逐鏡複核交接](../../shared/production/prompt-writing.md#逐鏡複核交接)。重建後對讀採用詞、逐鏡備案、後配單和外置字幕，讓使用者只需處理仍待決的取捨。

寫影片提示詞時，依實際發生的順序分段。已定時點標秒數，其餘用動作或台詞接續。寫法見[按時間分段的模板](../../shared/production/prompt-writing.md#按時間分段的模板)。

動作會發聲時，先用一句話還原「誰持什麼、哪兩個物件接觸、何時響或止」。遇到持物關係有兩種讀法，從下個動作倒推，優先採用能一氣完成、無須臨時添取物或換手的一種，必要時說明假設。原稿明示的動作優先。同一段換錄音方案時沿用相同的物件動作，各版分別交代[後配對時](../../patterns/delivery.md)。

以問題選[參考圖與局部返修方式](../../shared/production/continuity-references.md)。需要採用圖片作後鏡依據時，啟用[相鄰幀實圖審核](../../shared/production/keyframe-review.md)，並排前鏡尾、本鏡首與本鏡尾，保留每張的判定。


## 先定交付目標

一句話或開放大綱先交[故事開發](../story-to-script/references/development.md)，已有定稿只讀回其約束。尊重使用者指定的審核順序。

依使用者要收到的檔案選擇終點。沒有其他委託時，只有點子先交故事。已要求一次完成文字稿時，即使只給點子，也依[單人製作](../../shared/production/prompt-writing.md#單人製作如何選鏡與模型)完成各層文字交付。說「拆分鏡」時，預設交付正式分鏡。提到影片模型或影片提示詞可以只是要做分鏡。明說「把這集做成影片」則以整集成片為目標；指定「每鏡各一段」就交逐鏡影片。

| 目標 | 完成條件 |
|---|---|
| 導演闡述或拍法比選 | 由 [script-to-treatment](../script-to-treatment/SKILL.md) 獨立交付。委託包含分鏡時，把採用的闡述交給表演稿。 |
| 專案工作台或一頁查看分鏡與試片 | 分集專案首次正式建置即自動匯出新版離線工作台，後續建置同步刷新。完整合併時預設按段顯示，段內可逐鏡閱讀並複製整段。平面專案用 `--workbench` 匯出同一版面。分集目錄一律使用 `storyboard/shared/out/workbench.html` 切換集數。用 `build_storyboard.mjs storyboard/shared/bible.json --workbench-only` 可以只重建工作台。見[專案工作台](../../shared/production/project-workbench.md)。 |
| 分鏡 | 交付獨立的導演闡述與表演稿，以及設定、逐鏡分鏡與提示詞。此處結案。 |
| 關鍵幀 | 交付所選鏡頭實際需要的獨立關鍵幀或專用起止幀，標出鏡號和用途。 |
| 逐鏡影片 | 所選鏡頭各自有可播放且已核對的片段。 |
| 整集成片 | 有一支按分鏡順序合成、可播放並核對過的影片。依約定檢查畫幅、時長、聲音與字幕。 |

把目標、指定的集／鏡號、已給的素材、工具與用量限制，以及是否自動繼續，帶到分集、拆鏡、返修和媒體製作各階段。製作目標持續到交付或使用者改口；「自動做完」只在當前階段內連續進行。使用者指定的看片、預算或工具限制照常生效。

### 分鏡的前置稿件

拆第一鏡前，在本次指定的每一集核對三項。從小說直拆、單場、無對白或自動做完也依此順序，沿用符合當前劇本版本的既有稿。

1. **劇本自己的影片導演方案**，全劇共用一份。寫清此故事的觀眾視點、影像與聲音語彙、剪輯節奏，以及用原稿哪個事件體現這些選擇。可引用劇本說明中已採用的獨立段落。記入 `project.director_plan`；插件內的通用導演規則僅供寫作參考。
2. **當集導演闡述**，從本集的劇情轉折寫拍法與收尾。缺稿或已換劇本版本時，依 [script-to-treatment](../script-to-treatment/SKILL.md) 補寫或更新。
3. **當集表演稿**，依本版原稿與已採用闡述，把人物動機、反應與停頓落到場次和台詞。依 [script-to-performance](../script-to-performance/SKILL.md) 補寫，並驗收原文覆蓋。

逐份開啟並核對來源、稿件和集數。從插件的 `shared/scripts/` 執行 `node "<插件安裝目錄>/shared/scripts/production_preflight.mjs" <bible.json> EP01 EP02`（換成本次集號）。確認通過後才寫 `plan`、`shots` 或提示詞。交付時連結這三類文件，分鏡中只寫各鏡實際採用的內容。單項寫作只產出委託的稿件，進入拆鏡時再做完整檢查。

## 資料分三層，各寫一次

新專案請按[多集製作目錄](../../shared/workflow/project-layout.md)放置資料。續作時先查現有專案採用的路徑。

| 層 | 內容 | 放在哪裡 |
|---|---|---|
| 設定 | 專案參數、角色、場景、道具、風格鎖定句 | `bible.json`，整個專案共用 |
| 分鏡 | 每一鏡獨有的東西：走位、動作、對白、時長 | `EPxx.json`，一集一個檔 |
| 成品 | 分鏡表、可複製的提示詞、資產提示詞、檢查結果 | 由 [build_storyboard.mjs](../../shared/scripts/build_storyboard.mjs) 組合產生 |

這樣分的原因：角色外貌必須在每一鏡的提示詞裡一字不差，手抄一定會漂移。交給腳本從設定檔組合，一致性由程式保證；使用者之後改外貌、風格或換工具，重跑一次，所有鏡頭一起更新。你只需要寫「這一鏡獨有的內容」，不要在分鏡裡重複外貌或場景描述。

欄位定義分三份（設定檔 [fields-bible.md](../../shared/specifications/fields-bible.md)、分鏡檔 [fields-shots.md](../../shared/specifications/fields-shots.md)、用詞 [vocab.md](../../shared/specifications/vocab.md)），每一步只讀要用的那一份。初次建置先按本案畫幅、模型和交付語言確認欄位。需要寫法時才查[片段索引](../../patterns/README.md)，雙語格式見[提示詞片段](../../patterns/delivery.md)。

技能各有同名的相鄰資料夾，未自動載入時按起點讀取對應 `SKILL.md`。闡述、表演、分鏡與驗收沿用[導演規則](../../shared/directing/director-rules.md)，修改前查[決定歸屬](../../shared/workflow/film-workflow.md#決定寫在哪裡)。審查分工見[文字預演](../../shared/review/paper-edit.md#專業審查分工)。

## 流程

### 1. 判斷輸入

- **現成素材或設定**：先查看使用者指定的資料夾、附件及已有分鏡，辨認角色、場景、道具、聲音和可沿用的鏡頭。把可用檔案對應到設定或鏡號，記下缺件。已有劇本照劇本拍；只有設定而使用者委託發展故事時，依素材寫出人物目標、衝突和結局，再進分集或拆鏡。只委託整理現成故事、又找不到原文時，先詢問來源。
- **小說**：把敘述轉成拍得出來的動作。心理描寫改用微表情、小動作、環境細節或旁白表現，例如「她很難過」寫成「她盯著杯子，手指停在杯緣，視線垂下」。概述、背景交代、比喻、潛台詞各有處理方式，見 [shot-craft.md](references/shot-craft.md) 的「小說怎麼變成畫面」。
- **劇本**：沿用場次和原文對白。先找這一集的導演闡述，沒有就按 [script-to-treatment](../script-to-treatment/SKILL.md) 寫。再找本集 `source/EPxx-performance.md` 或現有的表演稿，已有且符合採用的拍法就沿用，否則按 [script-to-performance](../script-to-performance/SKILL.md) 寫或更新。依節拍、反應與停頓拆鏡。拆鏡前核對劇本的影片導演方案與本集兩份前置稿。
- **一句話、大綱或故事梗概**（舊案沿用 `series.json` 與 `EPxx-script.md`）：照 [story-to-script](../story-to-script/SKILL.md) 先寫成劇本，再走導演闡述、表演稿與拆鏡。大綱寫了集數與單集長度的，照它的規格。
- **使用者給了時長**：先確認指定的交付範圍。已有單集劇本或只做一集時，把秒數用作本集剪輯目標，完成同一範圍的前置稿件後拆鏡。原文要重新切成多集時才先排分集表，填 `source_type`，依各集範圍準備前置稿件與分鏡。
- **接續既有專案**：`bible.json` 旁邊有 `series.json` 時，先看它的 `source_type` 決定下一集要不要先寫分集劇本，見 [intake.md](../../shared/workflow/intake.md) 的「接續專案」。

### 2. 問參數

先完成不依賴工具的委託。改編或跨場接續先查[敘事接續](../story-to-script/references/episodes.md#跨集要記住的事)，只將此時可知的事交給表演與鏡頭。若原稿不支持預定的高點，按[創作取捨與退回](../../shared/workflow/film-workflow.md#創作取捨與退回)處理。進入以下製作步驟前依[製作前確認](../../shared/workflow/intake.md)讀回模型與已定參數；文字規劃缺型號時按該規則先查可用選擇，沿用可靠資料或暫選後存檔核對，無從判斷才問。

### 3. 設定檔

新作品或新增資產，先依[美術與調度](../../shared/directing/previsualization.md)核對世界規則、造型辨識、場景尺度、色彩和可見狀態。沿用已確認資產，變體依故事發生點另記。

先找現有的 `storyboard/shared/bible.json`、平面專案的 `storyboard/bible.json`，或使用者貼上來的前一章設定表。有就沿用，已有的角色與場景描述一個字都不要改，只新增（新角色、新造型、新場景）。改寫舊描述會讓前後集的角色長得不一樣；真的要改，先問使用者（審查意見也一樣，見「檢查與審查」）。

建立新專案時先依[多集製作目錄](../../shared/workflow/project-layout.md)執行 `node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" --init .`，再填寫 `storyboard/shared/bible.json`。初始化會寫入 `project.video_mode` 的預設值 `t2v`（全能參考）。寫之前讀 [fields-bible.md](../../shared/specifications/fields-bible.md)（欄位）與 [prompt-writing.md](../../shared/production/prompt-writing.md) 的「六條通則」「設定檔的片段」（寫法、用詞與好壞對照）。設定檔裡的片段會進到每一鏡的提示詞。用具體的外觀、材料和光線描述，「氣質清冷」「溫馨的房間」這類形容畫不出固定的樣子。

| 要寫的 | 要點 | 完整寫法 |
|---|---|---|
| 角色 | 外貌 `look` 與造型 `variants` 分開，換裝、受傷、弄髒各開一個造型；身高寫 `stature`；有台詞的寫 `voice`，有旁白寫 `project.narrator_voice` | [fields-bible.md](../../shared/specifications/fields-bible.md)「characters[]」；[prompt-writing.md](../../shared/production/prompt-writing.md)「`look`：固定外貌」「`outfit`、`outfit_top`、`state`：造型」 |
| 短稱 | 每人一個 `tag`，影片提示詞用它指人；一群人登記成一個角色、填 `group` | [prompt-writing.md](../../shared/production/prompt-writing.md)「`tag`：短稱」 |
| 場景 | `space` 先寫這是什麼地方（含時代與地域），再寫不會動的東西；不寫畫面左右 | [prompt-writing.md](../../shared/production/prompt-writing.md)「`space`：場景的固定結構」；[fields-bible.md](../../shared/specifications/fields-bible.md)「scenes[]」 |
| 光與色彩 | `light`、`time`、`palette` 各管各的；`palette` 排在一起就是色彩腳本 | [prompt-writing.md](../../shared/production/prompt-writing.md)「`light`、`time`：光線」「`palette`：場景的色彩」 |
| 風格鎖定句 | 會加到每一張圖，只寫媒材、線條、上色、飽和度與對比、質感 | [prompt-writing.md](../../shared/production/prompt-writing.md)「`style_lock`：風格鎖定句」 |
| 道具 | 反覆出現的登記在 `props`，鏡頭裡寫 `{P01}` | [fields-bible.md](../../shared/specifications/fields-bible.md)「props[]」；[prompt-writing.md](../../shared/production/prompt-writing.md)「`props[].desc`：道具」 |
| 資產圖的細節 | `detail` 只進資產圖，寫做工、材質、磨損與陳設 | [prompt-writing.md](../../shared/production/prompt-writing.md)「`detail`：只進資產圖的細節」 |
| 真人寫實 | 填 `project.medium: "真人寫實"`，外貌寫真人的樣子 | [prompt-writing.md](../../shared/production/prompt-writing.md)「真人寫實」 |
| 非人角色與特效 | 填 `kind`、`mouthless`；特效登記在 `effects` | [creatures-and-effects.md](references/creatures-and-effects.md) |
| 負面詞 | 先寫成要什麼；`negative_global` 只給有負面詞欄位的工具 | [prompt-writing.md](../../shared/production/prompt-writing.md)「六條通則」；[fields-bible.md](../../shared/specifications/fields-bible.md)「project」 |

**原文沒寫的外貌、聲線或場景**：補一個具體的暫定值寫進設定，並列入 `pending`（待確認）。留空的話生成工具會自己猜，而且每鏡猜得不一樣；暫定值至少前後一致。原文自相矛盾且影響因果、已定狀態或人物所知時，先列原文位置與衝突，未裁決不以暫定值改戲。

### 表演稿後、拆鏡前的動作指導

逐場判斷觀眾是否需要看懂連續的身體動作與局勢變化。打鬥、追逐、舞蹈、體育、飛行、變身等動作密集段，先依[動作指導](references/action-direction.md)排角色身體風格、回合前後變化、空間與重心，再估鏡。一般文戲略過。這一步沿用表演稿，無須另交前置稿。拆鏡後在本集 `action_direction` 對應實際鏡號，逐拍動作、時間和聲音只寫入 `shots`。

### 拆鏡前的場面調度與導演拍板

[因果反查](../../shared/review/editorial-review.md#從分歧倒查第一拍)　把人物的判斷依據和實際結果落到鏡頭。按[初讀落差](../../shared/review/review-audience.md#核對初讀落差)保留預測、未提示原答與首次分歧，未讀到的項目不可宣稱通過。　開工前列關鍵選擇，交付前核對實際掛圖、時間、動作與聲音，回報仍未驗證的部分。同一格須看清遠近兩處、反射、分秒藏露或極限裁切時，由助手填[取景複算](../../shared/specifications/fields-shots.md#取景複算)，估值須註明。同框讓位、關節承重、硬物轉動、切在同一握點時，助手用 distances 量易錯的間距並復核前鏡末態。視線影響下一步選擇時，按遮擋體分別查鏡心與人物眼位。機位已定就將高度寫回各鏡，對最後的單鏡與組段提示核對。場地影響選擇時查[空間與視線](references/world-space.md)，填場次拍板，將證據放進起幅、節拍與落幅。

依[全片導演統籌](../../shared/directing/directing-film.md)先排觀眾的知情順序與全片視聽演變，確認高潮與最後反應要留給誰。鏡號確定後依委託深度把重要決定、節奏及返修追蹤寫入[導演統籌欄位](../../shared/directing/director-supervision.md)的 `director_supervision`。已有定稿人物選擇與成片時碼，依[故事對時](../../shared/review/film-review.md#故事與分鏡對時)連回分鏡，核對角色目標、逐字台詞和字幕。複雜走位、聲畫先後、關鍵反應和備選剪法依[影片複核](../../shared/review/film-review.md)追到工作台及實際驗收。簡單作品可只在原稿交代，既有專案不強制新增。

表演和適用的動作編排完成後，依[前期設計](../../shared/directing/previsualization.md)走完整場。先確定空間與高點，再協調攝影、剪輯、光色、聲音及適用的視效，檢查生成可行性。重大取捨用 [director_choice](../../shared/specifications/fields-shots.md#director_choice) 記在本場。簡單場次沿用原有 plan，無須為此加文件或停等。拆完核對採用要求是否寫進實際鏡頭。

### 4. 估篇幅與分批

**一章一集。** 沒有指定單集長度時，原文一章就是一集（一個 `EPxx.json`），長短由故事決定，不設片長或鏡數上限；很長的一集分批做，見下面。使用者指定別的範圍（「只拆前半章」「這三場算一集」）就照做。未指定範圍時先做第一章，再說明下一章從哪裡接。已明確委託多章或多集時逐集處理，保留每集的審查與成果。

需要重新分集時由分集表決定集數，先審分集表。小說忠實直拆沿用原文，免寫分集劇本。每集交付時核對長度、節奏與聲音。

**先估鏡數與片長**，方法見 [shot-craft.md](references/shot-craft.md) 的「估鏡數」。

**拆鏡前**　先分項確認角色、場景與道具清單，再審導演和表演安排。一次完成文字稿時先逐項內審，正式分段送審才按停點取得確認。

**長的一集分批做。** 估計超過約 50 鏡或約 3 分鐘時（兩三千字的網文章節常常上百鏡），一次寫完對話裝不下，審查角色也讀不完。仍然是同一集、同一個 `EPxx.json`，但分成幾批：一批是連續的一到幾場、約 30 到 50 鏡（一場太長就在節拍之間切開）。每一批寫完、跑腳本、審查。一次完成文字稿可逐批內審直到最後交齊。分段送審按約定停下。收批時記下最後完成的鏡號、`beat` 及原文到哪個動作或哪句台詞。復工時對照 `plan` 和現有鏡頭的 `beat`、`source`，先補當前場次最早未拍的內容；同一節拍拆成多鏡時，接在已拍原文之後。第一階段的場景清單就標出怎麼分批。

第一階段用 `bible.json` 匯出設定與資產清單。回覆附上成果位置、估計鏡數與時長，只列本輪需要使用者拍板的設定。

### 5. 拆鏡

順序是場次 → 節拍 → 鏡頭。拆鏡前讀 [shot-craft.md](references/shot-craft.md)（方法與理由）、[fields-shots.md](../../shared/specifications/fields-shots.md)（分鏡檔的欄位）、[vocab.md](../../shared/specifications/vocab.md)（用詞），以及片段的寫法：[prompt-writing.md](../../shared/production/prompt-writing.md) 的「六條通則」「腳本怎麼組合」「分鏡檔的片段」與 [fields-bible.md](../../shared/specifications/fields-bible.md) 的「提示詞片段與語言」（接續既有專案、跳過設定檔那一步時也要讀）。下面是規則與完整寫法的對照：

| 規則 | 完整寫法 |
|---|---|
| **先寫場次設計（`plan`）再拆鏡**：目的、視點、節拍、高點；兩人以上同場寫走位（`blocking`），不用畫面左右。每一鏡用 `beat` 指回節拍（`"1.3"`） | [shot-craft.md](references/shot-craft.md)「先設計場次，再拆鏡頭」；[fields-shots.md](../../shared/specifications/fields-shots.md)「plan[]」 |
| **每鏡一個主要敘事目的，可含多個連貫的 `video_beats`**。`frame` 寫起幅可見的構圖，`video_beats` 或 `motion` 交代改變。要讓關鍵拍點在逐鏡與合併段正確對位，填 `video_beats[].at`。道具交接、換位、過門、揭示與接續鏡都要用 `end` 交代可見收尾。推拉後確認關鍵手勢與物件仍在畫內 | [shot-craft.md](references/shot-craft.md)「從節拍到鏡頭」與 [vocab.md](../../shared/specifications/vocab.md) |
| **有接觸的鏡頭先判斷有沒有回饋。** 有回饋時，寫清角色和物件各自的變化 | [接觸姿勢與受力](../../shared/production/prompt-writing.md#接觸姿勢與受力) |
| 對白不是誰說話就拍誰；來回切的戲先定兩到四個機位（`setups`）；守軸線，相鄰同主體鏡頭要換景別或角度 | [shot-craft.md](references/shot-craft.md)「對話戲怎麼拍」「機位與連戲」；[fields-shots.md](../../shared/specifications/fields-shots.md)「setups[]」 |
| 運鏡跟著觀眾要看見的變化走。選一個主要運鏡，交代觸發、方向與收勢。固定鏡可直接填固定 | [shot-craft.md](references/shot-craft.md)「運鏡的理由」；[vocab.md](../../shared/specifications/vocab.md)「運鏡（`camera`）」 |
| 運鏡若要露出原取景外的空間、改變遮擋或呈現前後景視差，優先交給影片生成，寫進 `camera` | [shot-craft.md](references/shot-craft.md)「運鏡交給生成或後製」 |
| 量出台詞和主動作需要的成片時間，確認要保留的入剪、出剪狀態及完整音節。按實際送件的單鏡或合併段選生成檔位與剪接餘量 | [shot-craft.md](references/shot-craft.md)「節奏」、[tool-capabilities.md](../../shared/specifications/tool-capabilities.md)「秒數與裁頭尾」 |
| `link` 是怎麼生成（多數是「切」），`transition` 是怎麼剪；要兩鏡配合的轉場在拆鏡時定；時間跳躍與回憶要標出來 | [fields-shots.md](../../shared/specifications/fields-shots.md)「shots[]」；[vocab.md](../../shared/specifications/vocab.md)「轉場（`transition`）」；[shot-craft.md](references/shot-craft.md)「在哪裡切，怎麼接」 |
| 同一場戲裡光線改變，用那一鏡的 `light`（和 `palette`）覆寫 | [fields-shots.md](../../shared/specifications/fields-shots.md)「shots[]」 |
| 動作戲、揭示與卡點 | [shot-craft.md](references/shot-craft.md)「動作戲怎麼拍」「資訊控制與揭示」 |
| 畫面裡要讀得懂的字 | [prompt-writing.md](../../shared/production/prompt-writing.md)「畫面裡要讀得懂的字」 |
| 建議分段或切集的位置（`cut`） | [shot-craft.md](references/shot-craft.md)「建議切點」 |
| 拍法依形式與聲音方案調整。觸發動作的事件須在這段生成中可觀察，後配台詞用可見姿態或所需時長安排 | [shot-craft.md](references/shot-craft.md)「依形式調整」「聲音方案怎麼拍」 |

**難拍的鏡頭先照戲寫，風險記下來。** 打鬥、奔跑、多人肢體接觸、手部特寫、拿取小物件、轉身、變身、法術對打、大量人群，是生成工具比較容易做壞的鏡頭，但每個工具強弱不同。按選定模型和這場戲的需要，在 `risk` 寫一句可能失敗的動作與備案，依 [anti-ai-rules.md](../../shared/production/anti-ai-rules.md) 的「替代拍法」換。

**不改劇情。** 每一鏡填 `source`（原文的一小句或段落號），使用者才能核對有沒有漏。刪減、合併、新增、調動順序都寫進 `changes`，並在交付時說明。

拆鏡後把要保留的時刻、動作觸發、跨鏡換態與起訖構圖寫回 `EPxx.json`。新的每一鏡都填 `video_inputs`。全能參考專案的一般動態鏡預設以文字定起訖。所選模式能接收鏡頭所需的素材時，填 `mode: "reference"`，依實際掛載順序寫各份素材的用途，並在提示詞用圖號或名稱指名。採純文字、指定畫格、靜幀或回用片段時，各填對應模式。[逐鏡製作決策](references/shot-decisions.md) · [影片輸入](../../shared/specifications/fields-shots.md#影片輸入)

有角色互相反應、聲光觸發、受力切點或揭示的鏡頭，優先用 `video_beats` 記下可觀察的順序。按這場戲檢查共用描述能否只交代一次，前鏡的可見末態如何接到後鏡起幅，運鏡由什麼觸發並露出什麼，該景別看得見哪個反應，以及聲響和光變各由哪個動作引起。逐鏡與合併提示詞都從審定的同一組節拍生成，素材圖號依各任務的實際掛載順序取得。

**相鄰鏡頭預設合併生成**　每场拆完后逐一检查相邻切点。同一场景、时间连续，就登记为合并组，同时核对模型时长和参考素材限制。合併提示詞沿用各鏡原定的轉場或接續方式。依[合併欄位](../../shared/specifications/fields-shots.md#merges)核對專用畫格與後製依賴。使用者要求逐鏡生成時照做。

保留原有鏡號、剪輯時長及逐鏡提示詞。按組內時間寫清楚何時切、切後看什麼、每張參考圖從何時起生效。製作時優先用合併段，單鏡返修時用逐鏡版本。見[合併生成與單鏡補拍](../../patterns/master-example.md)。

**出圖前核對用途。** 先按分鏡核對角色、場景、道具、特效各圖的使用鏡號、合併段或製圖用途。故事裡的特效即使在動作中改用別稱，也要對應設定檔的編號，逐鏡填 `fx`，狀態和時點依劇情。依[素材用途](../../shared/specifications/fields-shots.md#asset_usage)區分圖片、文字、後製與備用。先看製作清單的 `assetUsage`，未分配的圖先判斷是否需要；只用文字的圖不必生成。交付前重新核對每組實際附件、圖號與漏掛警告，勿為消除警告把所有圖標備用。

採用全能參考時，先逐鏡按實際入畫內容選素材，寫明用途，並在合併段保留這些引用。共用圖已能交代的資訊沿用同一張；有不同機位、近景表情或道具細節時，選能補足該鏡的素材。場景九宮格取適用的單格。合併時，同一文件只掛一次，各鏡用途仍可追到。組級清單可補充素材。最後按所選模型的參考模式核對時長及各類素材上限。[合併組欄位](../../shared/specifications/fields-shots.md#merges)

交付前跑 `--merge-review` 讀 staging 逐項處理起幅時序、換場認人、返回同機位的物件、調度與字幕空缺，查完整切點，由你挑出漏合併、應保留單製及可復用的段，採納到工作稿後重建。以 LibTV 規劃時，再用 `prepare_libtv_prompt.mjs` 的 `--compare` 比對實際任務。依[單人製作](../../shared/production/prompt-writing.md#單人製作如何選鏡與模型)交一套建議和受影響的備案。

### 6. 寫分鏡檔、跑腳本

把分鏡寫到本集的 `source/EPxx.json`，鏡號用 `EP01-001` 這種格式，換集不重號。分鏡檔的 `episode` 要和檔名與分集資料夾一致。以 EP01 為例，先建置共用表，再建置本集。

```bash
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json storyboard/episodes/EP01/source/EP01.json
```

**一集有兩場以上時，一場一場寫。** 一次寫幾十鏡，後段容易變敷衍、漏欄位，甚至被輸出長度截斷。做法（見[空間交接](../../patterns/space.md)）：

1. 先寫第一場的鏡頭，執行腳本，修到沒有錯誤。
2. 寫下一場前，從上一場最後可見的門、手、持物與光線狀態接戲。關鍵改變要能從前鏡動作、已開始的動勢或 `continuity` 說明的合理省略追回。同場切去別人再切回時也要核對。見[門內外的道具連戲](../../patterns/space.md)。
3. 用編輯檔案的工具把下一場的鏡頭接到同一個檔案的 `shots` 尾端，不要整檔重寫。再執行腳本。
4. 全部寫完後最後跑一次，看整集的片長和節奏。

單一場超過約 30 鏡時，也拆成前後兩段寫。批次草稿加 `--partial` 存到 `out/drafts/<集數>/`，可同時用 `--check-only` 只檢查。最終驗收與匯出製作清單時使用完整建置，每場要有鏡頭或在 `plan` 寫下 `omit_reason`。分批仍使用同一集的分鏡來源檔。

共用建置把 `settings.md`、`assets.csv` 放在 `storyboard/shared/out/`。單集的分鏡表、逐鏡表、動態分鏡、字幕、機位清單及製作清單放在該集的 `out/`。使用 `tool_profile` 的集數另產 `EPxx-settings.md` 與 `EPxx-tool-assets.csv`。舊平面專案沿用原本的 `storyboard/out/`。CSV 的手填紀錄會在重跑時保留，見 [generation-qa.md](../../shared/production/generation-qa.md) 的「重跑時紀錄怎麼保留」。提示詞請改來源分鏡或設定後再重跑。

第二個參數也可以是 `series.json`（產出 `series.md`）或劇本 Markdown（逐集列出台詞估時與未計入的段落，結果印在畫面上）。分幕劇本可用 `--episode EP01` 只看一集。格式與估時口徑見 [分集劇本](../../shared/specifications/fields-bible.md#分集劇本epxx-scriptmd)。

正式建置會從工作台的 `documents.script` 或同資料夾的 `EPxx-script.md` 對照逐鏡台詞的說話者、原文與順序，並串到導演表、製作清單與 SRT。請使用 UTF-8 劇本；劇集標集數與場次，電影沿用全片場號，依[專案目錄](../../shared/workflow/project-layout.md)連結原幕與 `source_scene`。已指定的原稿缺失或無法解析時會停止正式匯出。直接從小說製作且沒有劇本時，可省略此附件。場次對應見 [場次設計](../../shared/specifications/fields-shots.md)。

逐鏡及合併段的影片提示詞以「素材引用」列出這次影片輸入的順序、素材名稱與用途，方便整段複製。使用 LibTV 時，依[畫布節點綁定](../../shared/production/prompt-writing.md#在-libtv-綁定參考圖)核對實際掛載。`EPxx-merges.csv` 可留存生成來源、實測切點與採用的鏡號。逐鏡 CSV、動態分鏡與臨時字幕仍按分鏡時長排列，成片剪輯用驗收後的實測區間。

**提示詞片段的寫法在拆鏡前就要讀過**（[prompt-writing.md](../../shared/production/prompt-writing.md) 的「腳本怎麼組合」）：首幀、尾幀、影片提示詞各由哪些片段、照什麼順序組成，寫過的才不會在別的片段重複或矛盾。每種片段怎麼寫（走位、表情、背景、構圖、動作、聲音、英文片段）在同一份的「分鏡檔的片段」「英文片段」；參考圖怎麼指稱在「參考圖模式」。畫幅不在提示詞裡，是生成工具的選項（見 [fields-bible.md](../../shared/specifications/fields-bible.md)「project」的 `aspect`）。

### 7. 檢查與審查

有場次拍板時，由導演在交審前及返修後從工作台「项目概览」回跳高點，對照採用的取捨和實際生成提示詞。核對場次、聲畫與高點後再交付。程式只檢查結構與節拍對應，戲意和畫面可讀性由審查者核對。

腳本會檢查機械性的問題，清單見 [anti-ai-rules.md](../../shared/production/anti-ai-rules.md) 的「腳本已經檢查的」；和工具有關的檢查（「工具定了才檢查的」）只在填了對應的工具欄位之後才會跑。「錯誤」必須修；「警告」修掉，或有理由保留時在交付中說明；「提示」自行判斷。有任何錯誤時腳本什麼檔案都不寫，`out/` 還是上一版：修好再跑，產出才會更新。改完重跑到乾淨為止。

裝成 plugin、而且工具支援 hook 時，改了 `bible.json`、`EPxx.json`、`series.json` 或分集劇本，腳本會自動跑一次，錯誤與警告直接回到對話裡；沒有錯誤和警告時不會出聲。hook 只檢查、不更新 `out/` 的產出：交給審查角色之前、交付之前，一定自己執行一次腳本。沒有 hook 的環境照樣自己執行；hook 只是保險，有沒有它都要看檢查結果。

本輪建置成功後依[文字預演](../../shared/review/paper-edit.md)先做隔離初讀，無法隔離明記知情自查。若要比較同片長的兩種剪法，先定判準，再做[雙版試剪](../../shared/directing/director-supervision.md#雙版試剪)。收回答案後才做四次推演和[專業分審](../../shared/review/paper-edit.md#專業審查分工)。整集或核心揭示變更時看完全片，單鏡返修追受影響的理解及接點。

腳本檢查後，照 [prompt-writing.md](../../shared/production/prompt-writing.md) 的「生成前審稿」對照分鏡表指定的本集設定表、`out/EPxx-storyboard.md` 與掛圖清單。資產、首幀、尾幀及影片各按用途核對。這一輪和下列審查一起做，逐項找出要修的來源欄位。

- **導演（你自己）** 照 [anti-ai-rules.md](../../shared/production/anti-ai-rules.md) 的「導演自己看」，對照場次設計核對高點、揭示順序、主動作和原文覆蓋。交付前核對各場的相鄰切點都已評估，合格組已寫入 `merges`。若整集未設合併組，在交付說明具體原因。連同本批相交的每個完整合併段一起審。對照組內逐鏡版本、整段正負提示詞、參考圖及剪輯餘量，核對每個切點前後應出現的畫面與聲音。關鍵鏡頭要能從提示詞讀出預定的畫面變化，生成後也能在「驗收重點」核對取景、收尾或後製落點。
- **分派任務**　依[專業審查交接](../../shared/review/paper-edit.md#專業審查交接)提供本批材料。觀眾初讀者不收專業資料。

- **收回意見後由你拍板**：照場次設計裡這場戲的目的取捨。兩個角色的意見衝突時（攝影要遠景交代空間、表演要近景看臉），以這一場的目的和高點為準。採用的回到最早有誤的來源改。共用設定一旦改動，按第 6 步先重出共用表，再重建受影響的分集和工作台。從同一份最終來源核對改過的項目在設定表、素材清單、逐鏡、相交的完整合併段及工作台是否一致。只重建工作台不會刷新舊表。動作返修後重審該段及相鄰接點。沒採用的「必改」項，交付時說明理由。按[導演終審](../../shared/review/paper-edit.md#終審與回報)再查跨場回收、初讀落差、視聽節奏及未核實風險，勿以程式檢查代替終審。
- **設定定稿後，審查不直接改設定。** 第一集交付之後，或使用者說資產圖已經定稿時，`bible.json` 既有的外貌、造型、場景描述、光線、色彩與風格鎖定句不因審查意見直接改：能在鏡頭層修的（這一鏡的 `bg`、`light`、`face`）在鏡頭層修；需要新的樣子就新增造型變體或道具狀態；非改不可時先問使用者，說明哪些資產圖和集數要重出。

改了設定（定稿前的自查或審查，或使用者同意之後），`pending` 裡對應的那一條和分集表裡的描述也一起改。

### 8. 交付

分鏡目標照下列清單交付。目標包含關鍵幀、逐鏡影片或整集時，完成分鏡內審後先備妥送審資料，依使用者批准的範圍接續[媒體製作流程](../../shared/production/media-production.md)。用 `build_storyboard.mjs` 的 `--production-plan <path>` 匯出該集製作計畫，將實際清單納入分鏡審核，通過並獲試製授權後才用 [run_production.mjs](../../shared/scripts/run_production.mjs) 接續工作。已有分鏡可從這裡開始。提供已驗收的實際檔案或結果連結，標明任何缺件、失敗的鏡號或未完成的聲畫工序。只有逐鏡片段時，整集狀態仍是待合成。

正式分集建置會從同一份製作清單自動產出 `out/storyboard_final.md`。要從已有清單另存交付稿，可從插件安裝目錄執行以下命令，路徑換成實際清單與交付檔案。

```bash
node shared/scripts/export_storyboard_final.mjs plan.json --out storyboard_final.md
```

交付稿沿用清單中逐鏡與合併任務的提示詞原文，列出成片秒數、生成秒數、組內切點與素材順序。LibTV 單人流程另按[單人製作](../../shared/production/prompt-writing.md#單人製作如何選鏡與模型)加 `--libtv <models.json>` 匯出採用稿，放在本集輸出目錄，優先交這一份；採用稿每次只用一種語言，預設清單首種。一般交付稿省略 `--lang` 會匯出所有可用語言。只要一種時可填 `--lang zh` 或 `--lang en`。提示詞需要修改時，更新分鏡或設定、重建製作清單，再以同一份清單匯出。

回覆附上本集分鏡、稿件與使用者委託的成品。只列需要決定的問題、影響製作的風險或未完成項。逐鏡操作詞留在可複製的檔案中，有要求再貼到對話。

做完一集，在 `bible.json` 的 `log` 加一行收尾狀態（誰在哪裡、穿什麼、道具狀態、時間），下一集從這裡接戲，見[設定欄位](../../shared/specifications/fields-bible.md)。

## 換工具、修改、生成結果不對

返修時回到原分鏡核對出錯的拍點。若人物反應、聲光觸發、受力或揭示丟失，先把可觀察的動作補進 `video_beats`，修正受影響的起幅、末態或素材用途，再重建逐鏡和合併任務。沿用拆鏡時的五項核對，換圖或調整掛載次序後從新清單核對圖號並重新匯出。

選定或換了工具、要修改已經做好的分鏡、使用者回報生成結果不對時，照 `storyboard-fix` 技能做（`../storyboard-fix/SKILL.md`）。同一個對話裡剛交付的分鏡要小改，也照它的「修改既有分鏡」：插入鏡頭用 `EP01-004a` 這種鏡號，不要重編後面的號碼。

## 沒有程式執行環境時

手動核對已記錄的兩種模型與三項前置稿，逐份開啟。無法確認稿件或模型紀錄時，先完成缺件並交付，待可以核對後再拆鏡。

不能執行腳本時，照[文字交付片段](../../patterns/delivery.md)的版面直接在對話輸出：設定表寫一次，接著是精簡表，然後每一鏡的提示詞放在各自的程式碼區塊裡完整展開，不留 `[角色描述]` 這種佔位符，因為使用者要能直接複製。提示詞照 [prompt-writing.md](../../shared/production/prompt-writing.md) 的「腳本怎麼組合」自己組。一次輸出一個場景，免得中途被截斷。然後依 [anti-ai-rules.md](../../shared/production/anti-ai-rules.md) 的「自查清單」逐項自查，包含腳本原本會代勞的那些，再照 [prompt-writing.md](../../shared/production/prompt-writing.md) 的「生成前審稿」及「檢查與審查」的適用審查檔核對，為資產和關鍵鏡頭列出可觀察的驗收重點。沒有腳本就沒有 CSV、`animatic.csv` 和 `.srt`：交付的製作順序裡，粗剪改成照精簡表的秒數排列實際可用的畫格或試片，臨時字幕照台詞自己打。

要求媒體交付時，列出已交付的素材、目前受阻的工序及恢復所需的工具或檔案。

## 參考檔案

分鏡專項在本技能的 `references/`，跨技能文件在插件的 `shared/`。按本次工作選讀。

| 檔案 | 內容 | 什麼時候讀 |
|---|---|---|
| [director-rules.md](../../shared/directing/director-rules.md) | 全片共用的導演規則，涵蓋闡述、表演、分鏡、生成與驗收 | 從劇本接手或開始拆鏡時 |
| [intake.md](../../shared/workflow/intake.md) | 兩個模型的確認、缺項詢問、寫入專案與接續製作 | 「問參數」 |
| [fields-bible.md](../../shared/specifications/fields-bible.md) | 片段的通用寫法；`bible.json`、`series.json`、分集劇本的欄位 | 寫設定檔前 |
| [fields-shots.md](../../shared/specifications/fields-shots.md) | `EPxx.json` 的欄位 | 寫分鏡檔前 |
| [用詞表](../../shared/specifications/vocab.md) | 景別、運鏡、轉場、台詞類型這類用詞 | 拆鏡時；攝影審查 |
| [action-direction.md](references/action-direction.md) | 動作指導、角色風格與回合 | 表演稿後、拆鏡前，限動作密集段 |
| [review-action.md](../../shared/review/review-action.md) | 動作審查角色 | 動作密集段初審與返修複查 |
| [全片導演統籌](../../shared/directing/directing-film.md)、[統籌欄位](../../shared/directing/director-supervision.md) | 創作藍圖、視聽節奏與取捨 | 拆鏡前及返修 |
| [全片文字預演](../../shared/review/paper-edit.md)、[觀眾](../../shared/review/review-audience.md)、[剪輯](../../shared/review/review-editing.md)、[聲音](../../shared/review/review-sound.md) | 初讀、專業審查與導演終審 | 依作品規模與聲音需求 |
| [shot-craft.md](references/shot-craft.md) | 拆鏡方法 | 拆鏡前 |
| [prompt-writing.md](../../shared/production/prompt-writing.md) | 片段的寫法、組合方式、生成前審稿、參考圖模式、真人寫實 | 寫設定檔與分鏡檔前、組合提示詞後 |
| [生成風險與自查](../../shared/production/anti-ai-rules.md) | 任何工具都適用的規則、替代拍法、自查清單、後製建議 | 拆鏡前；工具定了再讀「替代拍法」 |
| [review-camera.md](../../shared/review/review-camera.md)、[review-acting.md](../../shared/review/review-acting.md)、[review-art.md](../../shared/review/review-art.md) | 常設審查角色要看的地方與回報格式 | 「檢查與審查」 |
| [tool-capabilities.md](../../shared/specifications/tool-capabilities.md) | 各生成工具的能力、怎麼填工具欄位 | 問工具時；工具定了由 `storyboard-fix` 照它適配 |
| [generation-qa.md](../../shared/production/generation-qa.md) | 驗收、症狀與改法、CSV 紀錄怎麼保留 | 交付時；使用者回報生成結果時 |
| [media-production.md](../../shared/production/media-production.md) | 媒體製作計畫、生成、登記、續跑與輸出 | 要做關鍵幀、逐鏡影片或整集時 |
| [creatures-and-effects.md](references/creatures-and-effects.md) | 非人角色與特效 | 有妖怪、會說話的非人角色或特效時 |

首次做完整交付或不確定如何把導演取捨落到成片時，讀[《午夜當鋪》創作主示例](../../patterns/master-example.md)。對照本案的關鍵動作，從原文追到逐鏡、合併詞與剪點，不套用示例的情節或秒數。局部問題直接選[六份專項](../../patterns/README.md)。用普通參考圖控制角色或特效時，核對[素材用途與排除條件](../../shared/production/prompt-writing.md)。
