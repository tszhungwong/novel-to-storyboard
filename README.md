# 小說轉分鏡（novel-to-storyboard plugin）

把小說、劇本、故事大綱或現成素材做成分鏡，並可接著製作關鍵幀、逐鏡影片或整集成片。角色與場景設定、逐鏡提示詞、連戲及風險檢查沿用同一份分鏡。適用 AI 漫劇、短劇、動畫、真人寫實劇、MV、廣告與推文解說。

此插件適用於 Codex。尚未安裝可先看[安裝](#安裝)。

**v2.46.1**　[全流程與六個獨立專項](plugin/patterns/README.md) · [原稿與改編範圍](plugin/shared/workflow/film-workflow.md#決定寫在哪裡) · [一次完成文字稿](plugin/shared/workflow/user-review.md#一次完成文字稿) · [合併生成與例外](plugin/shared/specifications/fields-shots.md#merges) · [LibTV 綁定檢查](plugin/shared/production/prompt-writing.md#在-libtv-綁定參考圖)

| 工作 | 核對重點 |
|---|---|
| 故事與表演 | 先查提出規則的人為何這樣做。主動退讓時，分開驗證可行的另一條路與實際放棄的時刻。編劇、[整場試讀](plugin/skills/story-to-script/references/script-format.md#劇本自查)與表演審查都要回看每人的舊判斷、獲知時刻及行動如何改變。見[條件與動機回放](plugin/skills/story-to-script/references/development.md#條件與動機回放)。 |
| 角色與分鏡 | 頭像及表情組圖引用首個造型。多人共持道具在原場並列角色編號，檢查握持、雙語名單及交接，提示詞採當鏡造型。[取景複算](plugin/shared/specifications/fields-shots.md#取景複算)核對機位高度、指定朝向下的左右與跨切可見秒數。匯出前[逐鏡複核](plugin/shared/production/prompt-writing.md#逐鏡複核交接)同側多人視線、交替動作接觸時刻及每段參考圖上限。 |
| 聲音與字幕 | 後配單列出台詞、聲線、實說時窗與語氣。原生台詞有話窗時依[鏡內節拍](plugin/shared/review/film-review.md)排序，逐鏡與合併共用。分開核對劇本、外置字幕、後製讀字與送件提示詞，用 `post_anchor` 核對本鏡後製原文。 |
| 初讀與剪輯 | [核對初讀落差](plugin/shared/review/review-audience.md#核對初讀落差)時，合併鏡頭要查共用段、素材順序及兩處模板。換版重核摘錄。可用[原速雙版試剪](plugin/shared/production/animatic.md)比較，再按[實剪時碼](plugin/shared/production/media-production.md#實剪時碼)做[剪輯回連與後期交接](plugin/shared/production/editorial-handoff.md)。 |
| 舊案與返修 | 先看[聲畫重建與核對](plugin/shared/directing/director-supervision.md#逐鏡清理與核對)，核對劇本指南異體，重建製作清單。設定修改連同共用表及分集交付一起重建。時碼或文字位置改變時重讀受影響的鏡頭。 |

**流程索引**　[故事與分鏡對時](plugin/shared/review/film-review.md#故事與分鏡對時) · [創作流程與決定歸屬](plugin/shared/workflow/film-workflow.md) · [送審與返修](plugin/shared/workflow/user-review.md) · [預演與專業審查](plugin/shared/review/paper-edit.md) · [工作台](plugin/shared/production/project-workbench.md)

[從一次誤讀看導演如何改拍](plugin/patterns/master-example.md#七交片前先找可能誤讀的地方) · [電影、劇集與分鏡完整來源](examples/README.md)

**想讓這部片有自己的拍法？** 「如果我們始終不拍門外那個人，哪一場最有力，哪一場會看不懂？保持原片長，只換一個切點試給我看。」先按[導演立場](plugin/shared/directing/directing-film.md#讓觀眾認出這部片)選擇聲畫，再用[雙版試剪](plugin/shared/directing/director-supervision.md#雙版試剪)比較，定稿後可[鎖定送件短語](plugin/shared/review/editorial-review.md#能由程式核對的部分)。另見[六種題材的示範](plugin/patterns/README.md)。

**人物為什麼現在行動？** 有人搶時間、改變目標或看似在等對方時，先各自推演，再合到同一條時間線。故事審核會指出誰最先知道、空檔從哪裡來、台詞想改變誰，以及哪件事結束後還剩什麼。可要求「先替每個人試一次更直接的選擇，把不合理的等待列給我」。[檢查方式與限制](plugin/skills/story-to-script/references/development.md#各人先走一遍)

**只有點子也能開始。** 「照相館每天收到一張明天才會拍的照片。先給我兩種立場不同的結局，推薦一種，挑出最可能讓故事不成立的地方。」故事、劇本、拍法比較與表演稿都不必先選模型。創作有衝突時，會指出最早的缺口、代價及影響，已定稿不擅改。[如何決定保留或重寫](plugin/shared/workflow/film-workflow.md#創作取捨與退回)

**電影和劇集分開寫。** 電影按序列、跨幕場號接續，劇集可用每集 A/B 故事，不必套短劇卡點。要查前後矛盾，可以說「分開追這件事實際何時發生、每個人何時知道、觀眾何時才看懂。改第二幕後列出要重看的場。」[片種與格式](plugin/skills/story-to-script/references/forms.md) · [敘事接續與限制](plugin/skills/story-to-script/references/episodes.md#跨集要記住的事)

## 第一次用，先貼這段

在 Codex 開啟要存放作品的資料夾，在對話中選取 **小說轉分鏡**，貼入故事或附上檔案，再說明想做到哪一步。已約定「一次完成文字稿」的專案，直接給故事即可。插件沿用你的限制，連續完成故事、劇本、導演與表演、分鏡、合併決策和可用提示詞，列出待核部分。用 LibTV 且能確認模型時，另附一份按剪輯次序排好的採用稿，核對單筆重做範圍。無須逐鏡操作，也不提交媒體。下方是另一種分段送審的用法。

> 用小說轉分鏡，從一句話做成 28 秒短片的文字分鏡。兩名男神將在南天門交手五回合，結尾封門。使用 GPT Image 和 HappyWan 規劃提示詞。階段內自動完成，每個停點先給我看。最後用一張 11 鏡表列時間、畫面、運鏡、特效和音效。只做文件，不生成圖片或影片。

**選分段送審時，第一輪先看故事。** 插件會讀回現有設定，先問缺少的必要資料，再列出本次流程、故事方案、採用理由、代決項和待確認處。例如先交代為何無法立刻封門、最後誰留在門外。你可以直接回「開場讓我看見守門人離銅環還有三步，先只改故事」。看過新版後回「這版故事通過，開始寫劇本」。

已有劇本時可改說「沿用附檔的劇本和結局，先給我角色、場景與道具清單」。已有分鏡時可說「只修改 EP01 第 9 鏡，連前後鏡一起檢查，列出會變動的檔案」。插件會列出沿用哪些定稿，從本次要處理的階段接手。

## 每次停下來，要看什麼、怎麼回

完整影片有七個停點。上面的文字短片只走前五個。每次會列目前階段、版本、已通過和待決項、修改差異、明細或檔案連結，以及下一步和可能的費用。想從一句話直接拿到劇本、分鏡、逐鏡與合併提示詞，可說「一次完成文字稿」。已表明這項偏好時給故事即可。五項由插件連續內審，不代簽、不提交生成。選擇分段送審或實際製作時，每次只決定眼前這版。

| 停點 | 你會看到 | 可以這樣回 |
|---|---|---|
| 1 故事 | 主題、雙方動機、知情與反應、機會和代價、結局收束範圍與時長取捨 | 「保留結局，先改開場給我看。」 |
| 2 劇本 | 全文、場次秒數、人物弧線、情緒轉折、對白和伏筆 | 「本版劇本通過，整理共用資產。」 |
| 3 資產 | 角色、場景、道具、空間功能和狀態，附既有素材和缺件 | 「角色和道具通過，場景重做，標清門內外。」 |
| 4 導演 | 全片藍圖、表演、動作、走位、攝影、剪輯節奏、光色、聲音、特效與取捨 | 「第四回合看不出局勢變化，先調整再拆鏡。」 |
| 5 分鏡與送件 | 逐鏡表、提示詞、預演、審查與備案。媒體另列試製鏡號、前置任務、數量和預算 | 「文字版通過，到此交付。」或「只批准清單內的試製，完成就停。」 |
| 6 試製 | 實際樣圖或樣片與導演意圖對照、接鏡檢查、已用和剩餘預算 | 「樣片效果可以，先不要批量做。」或「按這版清單和預算上限完成餘下鏡頭。」 |
| 7 終審 | 完整交付檔、全片視聽與主題回收、缺件、限制及總用量 | 「這版驗收通過，保留本機，不發佈。」 |

- **分項退修**　上述資產例子會保留未變的角色和道具，等你確認新版場景才進導演階段。提問、沉默及技術檢查通過都不算同意。
- **暫停與續作**　回「先停，列出已完成和待決項」。下次開啟同一專案，說「接續 EP01，先讀回審核進度，列出待審版和已送出的任務」。已送出的遠端任務可能仍在執行，先查結果以免重複扣費。
- **改動已通過的內容**　說「退回劇本改結局，先列影響」。重送劇本會撤銷後續簽核，沿用的內容也會列明。若從文字改做影片，需另外確認實際清單、試製和費用。
- **查看工作台**　標準分集建置後，開啟 `storyboard/shared/out/workbench.html`。有填場次拍板時，在「项目概览 → 场次拍板」點「高点」回到原鏡。動作場次可在「动作编排」逐回合看。正式的通過或退修請在 Codex 對話回覆，工作台的看片備註不會替你簽核。若本次建置另存預覽，請以回報的預覽路徑核對新版，保留已送審的原頁。

### 什麼時候用導演總覽

完整分鏡在送審前會做文字預演。需要在工作台追蹤跨場決定、角色弧線與節奏時，可以說「全片先定下觀眾跟著誰、哪一刻改變理解、最要保留的畫面和聲音。在導演階段給我看取捨，分鏡完成後做一次觀眾盲讀和全片文字預演，把結果放進導演總覽。只做文字。」

未填 `director_supervision` 的簡單作品及舊案沿用原頁，按同樣順序手動預演，不必遷移。只有文字時，實際演出與混音效果仍待驗。

例如拍一段月台送別。列車開動前，觀眾要先看見窗上的掌印，還是先看見旅客收回手？導演會比較兩種順序，說明各自讓觀眾知道了什麼，再把決定連回實際鏡頭、時碼和驗收方式。你可以回「保留掌印，但提前抽走配樂，列出前後鏡和合併詞的變動，先讓我看文字」。

- **看全片**　打開工作台「导演总览」。先看創作藍圖，再點時碼看角色在等什麼、哪個資訊暫時隱藏。點節奏圖可跳回分鏡。張力、動作、資訊、聲畫和情緒五列均為人工估計，按節拍等距排列，空白表示未評。點時碼查看該拍的觀眾焦點。
- **跟著角色看**　可以說「沿用定稿故事與選擇記錄，連到分鏡，按人列出誰何時改主意。逐句查說話人和起訖秒，先停在分鏡審核。」有對時來源時，打開「角色状态追踪」，再從「创作问题与证据」篩選衝突、高風險、待驗證、已驗證、未評估或創作保留，點鏡號回看。未連結的台詞沿用估時，文字通過仍需實際試演。
- **換個角度審稿**　寫劇本時可要求「遮住姓名連讀整場，再把像漏了一句的地方放回原戲看」。分鏡初讀另給未讀過劇本的人按時間排列的聲畫，收回第一印象後再對照原意。能看懂和人物真會這樣做分開判斷。「验证边界 → 观众视角反馈」記錄初讀或知情自查，未隔離不得當成盲讀。
- **決定是否修改**　「导演取舍」看跨場選擇，「场次拍板」看單場安排，從鏡號回查實際聲畫。「专业审查」看問題與處理方式，「验证边界」看終審意見及限制。不要用工作台簽核。頁內進度是建置時的摘要，最新狀態請在對話查詢。只改局部會追查前後鏡、相交的合併段和素材引用。

### 讓我核對重要場面

可直接說「保持原定片長，先試排最難的一段。把人物行動、畫外路程、鏡頭移動和辨認時間放在一起看。交給我比較原剪法與備案，先只做文字。」

- **排戲**　每場保留主要高點，可有次轉折。比較最相近的兩回合，檢查實際動勢與後果。建置會提示逐拍重複、部分近似動勢和節奏，刻意呼應仍交導演決定。
- **審片**　在「导演总览 → 影片复核」按聲音、遮擋、備選剪法及衝突篩選，點鏡號回到原鏡。需要追蹤時用 `film_review`。L1 到 L5 依次標示表演試讀、文字、空間、動態試剪及實片的證據範圍。已驗證只對當版、該級別及所列範圍有效。
- **獨立初讀**　「纸上剪辑」的三種視圖只供內部檢查。清理聲畫後才交出 `reader` 正文。若原鏡改動或未核對，先停用舊摘錄。
- **比較兩版**　雙版試剪把同集、等長、已核對的兩份文字聲畫分開匿名，保留兩邊的第一印象，再對照畫面和聲音改在何時。這不是實片試映。
- **保住關鍵一拍**　可指定「連單鏡補拍和合併詞都要看得見她收手」。鎖定送件短語後，若只剩相鄰鏡頭或摘要寫到，會阻止匯出。已對時的台詞按單鏡或合併段分別起算，字幕仍用成片時間。
- **驗收**　需要卡字或留足反應時，在 `take_review` 設時窗和最低留時。舊資料未指定先後規則時，異時事件顛倒或落在剪點外會被退回。刻意錯序請明列實際依賴並重新核對。舊案不用重填全部鏡頭。曾用 `take_review` 採用的舊片會要求重新核對，沿用原檔，無需重生成。

### 分鏡交付前再查一次

可以直接說「先查主角最早能作選擇的時刻、鏡外人物的移動時間、關鍵反應、機位實圖和聲音。有問題先列鏡號和依據」。插件按劇情與分鏡反查規則核對。有動作編排時建置會提示重複拍點等風險。需要保護特定表演可填 review_points，合併段可用 tail_seconds 預留剪輯時間。實際畫面仍要人工驗收。

### 場景裡的人能去哪裡、能看見什麼

可以說「先說明這個地點兩邊各是什麼、能否繞過去，再給我看哪幾鏡證明它。」當地點決定劇情，故事階段先推敲替代路線，導演再定人物與觀眾各能看見的範圍。工作台「项目概览 → 场次拍板」可看空間邊界、通行規則、視線與遮擋。沒有這類取捨時沿用原流程，不增加審核停點。

例如車站送別，開頭要從車窗看見月台上的人，結尾被立柱遮住。用 review_points 的 frame 和 end 分別鎖定兩個畫面。建置只核對填入的原文，不能判定視角可行或舊圖相符。舊圖與新設計衝突時先標明停用範圍，再由你決定要不要重做。

### 需要自己查進度時

[事件與依據](plugin/shared/review/film-review.md) · [清理聲畫](plugin/shared/directing/director-supervision.md#逐鏡清理與核對) · [樣片驗收](plugin/shared/production/media-production.md#關鍵姿勢預演與樣片聲畫驗收)

在專案內可直接問「目前等我審哪一版？把所有未通過項目貼出來」。若要用命令列查詢，在**原始碼倉庫根目錄**執行下列唯讀命令，把引號內換成該集實際製作清單的完整路徑。

```sh
node plugin/shared/scripts/review_stages.mjs "/path/to/storyboard/episodes/EP01/out/production/EP01.json" status
```

`current` 是目前階段與狀態，`batches` 列分項和版本，`history` 保留歷次決定。出現 `changed` 時先核對哪些檔案有異動。記錄在清單旁的 `EP01.json.review.json`。純對話未建檔時直接回看對話。舊案若沒有記錄，請先在對話說「按本次範圍建立審核進度，先列出沿用的定稿」，不要把缺少記錄當成已通過。

進一步了解[劇情與分鏡反查](plugin/shared/review/editorial-review.md)、[電影創作流程](plugin/shared/workflow/film-workflow.md)、[版本與分項審核命令](plugin/shared/workflow/user-review.md)和[實際媒體製作](plugin/shared/production/media-production.md)。

## 其他委託與交付方式

正式分鏡、製作提示詞、工具適配或媒體生成前，讀回已確認的生圖和生影片模型，缺項先問並記錄。拆鏡前核對影片導演方案、對應的導演闡述及表演稿。[製作前確認](plugin/shared/workflow/intake.md)

提示詞預設只出中文，可明選英文或雙語。新專案的影片預設採全能參考，逐鏡選用角色圖、場景圖或所需的影像與聲音素材。需要固定開場或收尾構圖的鏡頭可以單獨指定首幀或首尾幀。見[影片輸入](plugin/shared/specifications/fields-shots.md#影片輸入)。

每套角色造型預設產出一張整合型設定圖的提示詞，含多角度全身、頭像及表情或狀態、服裝與隨身道具細節和無字色票。搭配各鏡景別使用定稿單圖或獨立頭像。見[角色設定圖範例](examples/novel-to-storyboard/README.md)。

| 你可以這樣說 | 交付內容 |
|---|---|
|「把第一章拆成分鏡」| 設定、逐鏡表、提示詞、時間線與字幕稿。這是預設交付。 |
|「先給我第一集的導演闡述」| 一份獨立 Markdown，寫清戲的核心、情緒、視覺母題、節奏、鏡頭、光與聲，以及最後一格。見[劇本轉導演闡述](plugin/skills/script-to-treatment/SKILL.md)。 |
|「給我一頁式專案工作台」| 標準分集專案正式建置時自動產出 `storyboard/shared/out/workbench.html`，可切換合併段與逐鏡、核對參考圖並複製完整提示詞，從同一頁看劇本、導演闡述、表演稿、提示詞與已掛載試片的聲畫驗收。見[專案工作台](plugin/shared/production/project-workbench.md)。 |
|「用我的角色圖，把第一場做成關鍵幀」| 指定鏡頭需要的首幀及適用的尾幀影像。 |
|「把 EP01 的分鏡生成逐鏡影片」| 逐鏡可播放的片段，保留鏡號供剪接。 |
|「這兩鏡接同一串腳步聲，掛三張圖一起生成」| 為相鄰鏡頭編一段帶切點的影片提示詞，列出每張圖控制的畫面，保留逐鏡版本供返修。見[追逐戲範例](examples/novel-to-storyboard/en-action/out/EP01-storyboard.md)。 |
|「沿用這批素材，把第一集全自動做成影片」| 逐階段送審，試製通過且批量獲准後才繼續製作、驗收與合成。 |

可以直接提供角色圖、場景圖、聲音、片段或既有設定。已定稿的素材先沿用。想從設定發展新故事時，可直接說明希望誰遇見什麼事，或交由插件編寫。實際製作需要可用的媒體生成工具或已有素材，整集還需要可用的剪輯與匯出能力。若目前工具只能產出逐鏡影片，會交付已完成片段並標明整集待合成。工具配置、檔案登記與續跑方式見[製作流程](plugin/shared/production/media-production.md)。

### 從 1.x 升級製作流程

2.0 起，`start` 會回傳 `attemptId`。送件、完工、失敗與重試回報都要帶該次的 `--attempt`，舊狀態可從 `status` 或 `next` 接續。驗收媒體及擷取末幀需要 FFmpeg，可用 `FFMPEG_PATH` 指定。只製作分鏡文字或粗剪表仍可直接使用 Node。完整指令見[製作流程](plugin/shared/production/media-production.md)。

## 裡面有什麼

**五個技能**，照你在哪個階段進來分：

| 技能 | 什麼時候用 |
|---|---|
| `story-to-script` | 只有一句話、題材或大綱：寫出劇本說明、序列表或分集規劃與一幕一個檔的劇本；也能把大綱或小說切成短集。短劇、漫劇、劇集、電影都適用 |
| `script-to-treatment` | 依劇本定下觀眾視點、情緒與拍法，交付導演闡述 |
| `script-to-performance` | 依劇本和採用的導演闡述寫表演稿，補上每場戲人物想要什麼、潛台詞、反應、停頓、光與聲音，情節與台詞不改 |
| `novel-to-storyboard` | 統一入口。從故事、素材或設定開始，交付分鏡、關鍵幀、逐鏡影片或整集。拿到劇本時依序接導演闡述、表演稿與分鏡 |
| `storyboard-fix` | 分鏡做好之後：選定或換了生成工具、要修改、生成出來的結果不對 |

**審查分工**　先隔離觀眾初讀，再按[審查分工表](plugin/shared/review/paper-edit.md#專業審查分工)核對，主導演核對觀眾理解、全片節奏與衝突，記錄保留理由與未驗風險。返修後重建，連前後鏡、整個合併段和工作台一併複查。

- 審查要點在 `plugin/shared/review/review-*.md`。
- Codex 可用一般子代理分頭審查。沒有子代理時，按適用角色分別審查。

### 動作編排

表演稿完成後，先依[動作指導](plugin/skills/novel-to-storyboard/references/action-direction.md)比較角色的身體節奏和每回合的局勢變化，再選切點。追逐、舞蹈、體育、飛行、變身和打鬥都可使用。鏡號確定後填寫 [action_direction](plugin/shared/specifications/fields-shots.md#action_direction)。未填寫的舊集數與一般文戲沿用原來的介面。

工作台「动作编排」按成片時間列出回合、角色風格、動作節拍和聲畫提示，可跳到原鏡。分鏡表與最終稿附編排摘要，製作清單的 `actionDirection` 由同一份來源產生。審稿資料不送入影片提示詞。角色表演的改動要同步回寫 `shots`。重複動勢提示由人工判斷，有意呼應可說明理由。依[動作審查](plugin/shared/review/review-action.md)暫去特效核對動作可讀性，實際試片另行驗收。

**自動檢查的 hook**：改了 `bible.json`、`EPxx.json`、`series.json` 或分集劇本，就自動跑一次檢查腳本，把錯誤與警告回給模型。它只檢查、不更新 `out/` 的產出，也不動 CSV 裡的手填紀錄。技能本身照樣會叫模型執行腳本，hook 只是保險。

多集專案用 `script/` 存劇本，`storyboard/shared/` 存共用設定與素材，`storyboard/episodes/EP01/` 存單集來源、媒體及匯出。先建置共用表，再按集建置。舊平面專案可沿用原有路徑。[多集製作目錄及命令](plugin/shared/workflow/project-layout.md)

工作台附件 `EPxx-workbench.json` 走附件校驗。草稿用 `--partial` 另存到 `out/drafts/<集數>/`。新版製作清單的逐鏡影片在登記後須執行 `review-clip` 採用，才可交付或接續使用。見[製作流程](plugin/shared/production/media-production.md)。

## 安裝

本倉庫將五個技能、腳本、hook 與[按需閱讀的片段](plugin/patterns/README.md)放在 `plugin/`。市場只安裝這個子目錄。[創作主示例](plugin/patterns/master-example.md)可在插件內離線閱讀。[完整專案與範例導覽](examples/README.md)及測試留在開發倉庫。從原始碼執行開發命令時以倉庫根目錄為準。在已安裝的插件目錄內，腳本路徑從 `shared/scripts/` 開始。

以下命令安裝市場來源提供的版本。若使用尚未發佈的原始碼，先核對本機插件版本；七個停點及審核指令從 2.15.0 開始提供。

分鏡編製與 hook 需要 Node.js 16 以上。媒體製作依目標使用已連接的生成工具及可用的剪輯工具，詳見[製作流程](plugin/shared/production/media-production.md)。

```
codex plugin marketplace add tszhungwong/novel-to-storyboard
codex plugin add novel-to-storyboard@novel-to-storyboard
```

裝好後重開 Codex，開 `/hooks` 檢視並信任這個 plugin 的 hook；Codex 不會自動信任 plugin 帶來的 hook。審查角色在 Codex 裡是一般的子代理，不用另外安裝。

## 資料夾結構

```
.agents/plugins/      Codex 市場清單
plugin/               發佈目錄
  .codex-plugin/      插件設定
  skills/             五個技能入口及各自專項規則
  shared/             共用流程、導演、審查、規格、媒體製作與腳本
  patterns/           創作主示例與六份專項
  hooks/              codex-hooks.json、check-storyboard.cjs
examples/             完整劇本、表演稿、分鏡來源及預期輸出
tests/                腳本的測試（node --test）
.github/workflows/    GitHub Actions：每個 PR 自動跑測試
```

五個技能共用同一套腳本。從倉庫根目錄使用 `plugin/shared/scripts/`，從安裝目錄使用 `shared/scripts/`。先前直接呼叫 `skills/novel-to-storyboard/scripts/` 的自訂命令請一併更新；製作專案的 `storyboard/shared/` 不用搬。

從一句話到影片的順序：`story-to-script`（劇本）→ `script-to-treatment`（導演闡述）→ `script-to-performance`（表演稿）→ `novel-to-storyboard`（分鏡與媒體）→ `storyboard-fix`（返修）。從哪一步進來都可以：已有劇本就接導演闡述。已有採用的闡述則直接帶進表演稿。

## 空間與關鍵幀連戲

正式九宮格或多機位背景的製作範圍獲准後，助手會自動讀取場景定稿和分鏡，補齊俯視圖，建立或沿用一套共用三維白模，再呼叫插件腳本渲染九個機位。無須另下建模指令。助手逐格疊圖核對地標、透視和遮擋，通過後再拼版。若只需快速勘景，可明確指定。機位引用格號，讓同一視角在不同鏡頭沿用。[場景定稿與九宮格](plugin/shared/production/scene-grid.md)。逐鏡保留[左右、承重、持物與比例](plugin/skills/novel-to-storyboard/references/physical-continuity.md)，需要修手勢或背景時按[選圖與局部返修](plugin/shared/production/continuity-references.md)處理。

## 自己跑檢查腳本

[導演統籌](plugin/shared/directing/director-supervision.md)列出選填欄位與最小範例。[全片文字預演](plugin/shared/review/paper-edit.md)說明觀眾、畫面、聲音、連續動作與製作可行性的讀法。以下範例把 P 和 OLD 分別換成同集新版與舊版的完整製作清單，兩版均須含導演統籌資料。只讀輸出，不啟動媒體。

```sh
# 內部清稿，核對後將 reviewed 寫回來源並重建，才執行第二行
node plugin/shared/scripts/export_director_review.mjs P --view screen-check
node plugin/shared/scripts/export_director_review.mjs P --view reader
node plugin/shared/scripts/export_director_review.mjs P --compare OLD
```

```
node plugin/shared/scripts/build_storyboard.mjs <bible.json> [<EPxx.json> | <series.json> | <EPxx-script.md>] [--out <資料夾>]
```

## 範例與維護

從[範例導覽](examples/README.md)選擇《午夜當鋪》標準專案、雙人對話技術基礎例或專項。插件安裝後可直接查閱[完整創作示例](plugin/patterns/master-example.md)。

修改插件時先看[開發導覽](PROJECT_MAP.md)，再按範圍[重建範例](PROJECT_MAP.md#重建範例)、[執行測試](PROJECT_MAP.md#測試)或[安排盲審](PROJECT_MAP.md#分鏡盲審)。
