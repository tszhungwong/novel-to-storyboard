---
name: storyboard-fix
description: 已經用 novel-to-storyboard 做好的分鏡（storyboard 資料夾裡的 bible.json 與 EPxx.json）要改的時候使用：選定或換了圖像、影片生成工具，要把提示詞改成那個工具的寫法（可靈、即夢、Seedance、Veo、Sora、Runway、Vidu、Midjourney、FLUX 這類）；照分鏡生成出來的圖或影片不對（臉不像、手壞掉、動作沒做、背景跳、多了一個人、字畫壞、光不對、角色前後長得不一樣），想知道原因與怎麼改；或要改角色、場景、道具、風格，改某幾鏡、插入或刪除鏡頭。使用者貼上生成結果、說「第幾鏡出來怪怪的」「改用可靈了」「這個角色要改成短髮」時都使用，即使沒有提到分鏡；前提是專案裡已經有 storyboard/bible.json，或這個對話裡剛做過分鏡。只是一般地問 AI 圖或影片哪裡怪、手上沒有分鏡專案時，不用這個 skill。還沒有分鏡、要從小說或劇本拆起時，用 novel-to-storyboard。
---

# 分鏡做好之後：換工具、修改、生成結果不對

**返修入口**　先按[電影創作流程](../../shared/workflow/film-workflow.md)界定範圍。只問診斷、改戲建議或拍法時，讀已有材料直接答，不要求模型、不重建。要改正式分鏡、適配工具或重出素材時才依[製作前確認](../../shared/workflow/intake.md)核對兩個模型。全自動可按委託[一次完成文字稿](../../shared/workflow/user-review.md#一次完成文字稿)。分段送審和實際製作另依[使用者分階段審核](../../shared/workflow/user-review.md)取得當版批准。文字委託不啟動媒體。

若問題是轉向或持物跳接，按[空間交接](../../patterns/space.md)找出第一個不連續的畫面。若是反應重演，核對[跨鏡切點](../../patterns/motion.md)。

先保留原稿，從最早的錯因改起，重建當集文件。用 `node shared/scripts/export_director_review.mjs 新清單.json --compare 舊清單.json` 查受影響的鏡頭、合併段、依賴素材與相鄰切點。未變的保留原有成果。另列必改與可沿用項，逐鏡詞與合併詞都對照驗收。一次完成文字稿可自行修到一致，不要求使用者逐鏡重置，不代送生成。

這個技能處理分鏡做好之後的三件事：工具定了之後的適配、修改既有分鏡、生成結果不對時怎麼改。三件事的原則一樣：**改設定檔或分鏡檔的欄位，再重跑腳本。** 不要只改組合好的提示詞，也不要改 CSV 裡的提示詞欄位，下次重跑都會被蓋掉。

回覆語言跟隨使用者，預設繁體中文。

**檔案在哪裡。** 以下連結相對於本文件。插件安裝目錄下的 `skills/` 放各技能，`shared/` 放共用規則和腳本，`patterns/` 放教學。

- 腳本：[build_storyboard.mjs](../../shared/scripts/build_storyboard.mjs)
- 欄位定義：[fields-bible.md](../../shared/specifications/fields-bible.md)（設定檔，含工具欄位）、[fields-shots.md](../../shared/specifications/fields-shots.md)（分鏡檔）、[vocab.md](../../shared/specifications/vocab.md)（用詞）
- 各工具的能力與怎麼填工具欄位：[tool-capabilities.md](../../shared/specifications/tool-capabilities.md)
- 驗收標準、症狀與改法：[generation-qa.md](../../shared/production/generation-qa.md)
- 續作受影響的素材、鏡頭與整集：[媒體製作流程](../../shared/production/media-production.md)。
- 片段的寫法：[prompt-writing.md](../../shared/production/prompt-writing.md)
- 換拍法：[anti-ai-rules.md](../../shared/production/anti-ai-rules.md) 的「替代拍法」

執行命令時，將 `<插件安裝目錄>` 換成實際路徑。

修正左右手腳、身高、固定背景漂移或動作切點時，先對照[逐鏡狀態](../novel-to-storyboard/references/physical-continuity.md)與[相鄰實圖](../../shared/production/keyframe-review.md)。只需改取景、局部手勢或人物位置時，按[取景裁切、固定底板與參考圖](../../shared/production/continuity-references.md)選擇返修範圍。


## 先讀現況

先查[創作取捨與退回](../../shared/workflow/film-workflow.md#創作取捨與退回)。若人物在原稿就不可能得知消息，改眼神或提示詞不能補因果。依[敘事接續](../story-to-script/references/episodes.md#跨集要記住的事)指出漏掉的傳遞與受影響場次；未獲准改戲就停在診斷。以下步驟用於已委託的實際返修。

1. 找到 `storyboard/shared/bible.json`（舊專案為 `storyboard/bible.json`）和要改的那幾集 `EPxx.json`。多集專案的分鏡檔在 `episodes/EPxx/source/`。找不到就問使用者放在哪裡。使用者只貼了提示詞時，照 [generation-qa.md](../../shared/production/generation-qa.md) 給改法，並說明有分鏡檔才能一起改、重跑。
2. 先跑一次腳本，看現在的檢查結果，改完才分得出哪些是新出現的問題：

```bash
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json storyboard/episodes/EP01/source/EP01.json
```

3. 參數不重問。形式、媒材、聲音方案都在 `project` 裡；這次要改的正是其中一項時，才照使用者說的改。
   已有定稿圖或工具畫布時，逐鏡核對 `video_inputs` 記錄與實際掛圖。採用新的首尾幀或其他影片參考圖時，回寫圖檔、順序和用途，再重跑分鏡與製作清單。建置報「提示詞沒有指到第 N 張素材」時，替那張圖寫出用途（`ref_roles`、`video_inputs.references` 的 `use`），或把不需要的圖拿掉，不要只掛不提。
4. 讀取這次返修的交付目標與授權範圍。只要求調整分鏡、提示詞或診斷問題時，交付修訂與影響清單。若製作仍在進行，或使用者明確要求重出媒體，沿用獲准的目標、集／鏡號、工具及用量限制。

## 工具定了之後

使用者選定（或換了）圖像、影片工具時，做一次適配。設定檔的外貌、場景、風格和分鏡的走位都不用動，改的是工具欄位和少數鏡頭的拍法。

**跨集換工具。** 沿用使用者指定的集界。保留 `bible.json.project` 作原有集數的預設，在改用新工具的 `EPxx.json` 寫完整的 `tool_profile`（欄位見 [fields-shots.md](../../shared/specifications/fields-shots.md)）。同一工具的後續集複用該份設定。舊集已有快照時沿用快照，所有集數都能在同一共用角色設定上獨立重建。舊專案若曾直接覆寫 `project`，先用保存的設定或產出核實舊參數，缺少的參數標為待確認。

1. 查 [tool-capabilities.md](../../shared/specifications/tool-capabilities.md)。使用者說的工具或版本不在表裡，或今天距離表上的查證日期超過三個月，而且能上網搜尋：先查那個工具的官方文件。然後照表裡「對應到 `bible.json`」一節填本次適用的 `project` 或 `tool_profile` 工具欄位：`image_tool`、`video_tool`、`prompt_langs`、`use_last_frame`、`clip_range` 或 `clip_lengths`、`prompt_limits`、`ref_mode` 與 `ref_syntax`、`ref_max`、`video_mode`（全能參考這類只吃文字加參考素材的模式填 `t2v`，不收任何圖的端點填 `text`）、加掛參考影片或聲音時的 `video_ref_video_syntax`、`video_ref_audio_syntax` 與張數上限、`speech_lang`（原生音訊時台詞語言和提示詞語言不同才填）、要接在提示詞最後的 `image_suffix`、`asset_suffix`（Midjourney 這類把參數寫在提示詞裡的工具）、`video_suffix`、`audio_suffix`，以及 `tool_limits`（這個工具做不好的事）。工具沒有負面詞欄位就清空 `negative_global` 與 `negative_video`。工具會生成聲音、但使用者要自己配台詞時，`audio_plan` 改成「原生音效」。查不到、或表裡寫「未查證」的項目先不填，照 [generation-qa.md](../../shared/production/generation-qa.md) 的「量產前的測試回合」請使用者測兩三鏡，做壞了再補上；不能上網時照表填，交付時請使用者確認三件事：單次可生成幾秒、有沒有負面詞欄位、支不支援首尾幀。同一個模型在不同平台（官方 API、LibTV、WaveSpeed 這類）可能欄位名稱不同、少了某些功能，照使用者實際送件的平台填。
2. 重建受換工具影響的集數。依 [tool-capabilities.md](../../shared/specifications/tool-capabilities.md)「秒數與裁頭尾」核對生成檔位及受保護的首尾、動作與台詞。目標超過工具上限才因超長拆鏡。若較長檔位留不出可調停頓，也要重排動作。提示詞超過長度上限時照 [prompt-writing.md](../../shared/production/prompt-writing.md) 縮減，參考圖超過張數時減少引用。
3. `tool_limits` 裡是 `false` 的項目，照 [anti-ai-rules.md](../../shared/production/anti-ai-rules.md) 的「替代拍法」換拍法：快速動作先簡化運鏡，保留可辨的起因與結果；字改成後製；甩鏡改成轉場、環繞改成推近。`risk` 寫了備案的鏡頭，先看備案是不是就是答案。
4. 提示詞語言變了（中文改英文），片段要重寫成新語言，不是逐字翻譯，見 [prompt-writing.md](../../shared/production/prompt-writing.md) 的「英文片段」。
5. 整集量產之前，照 [generation-qa.md](../../shared/production/generation-qa.md) 的「量產前的測試回合」挑兩三鏡代表鏡頭，固定參數跑基線，再做每次只改一件事的變體，定案的寫法寫回分鏡檔或設定檔。
6. 依 [prompt-writing.md](../../shared/production/prompt-writing.md)「生成前審稿」對照將要上傳的實圖與組合提示詞。改為只掛首幀時，按[單首幀的修改方式](../../shared/specifications/fields-shots.md#從首尾幀改用單首幀)調整 `video_inputs` 或舊鏡頭的 `last_frame`，重組後確認影片正文含關鍵 `end`。換聲音方案時核對動作觸發與字尾分工。交付時列出改了哪些鏡頭及原因。

選定或更換工具時，逐場依[相鄰鏡頭預設合併規則](../novel-to-storyboard/SKILL.md#5-拆鏡)重查相鄰切點，將符合新工具條件的鏡頭合成一次多參考影片生成，保留每筆 `shots`，把起訖鏡號、理由與掛圖用途寫進本集的 [merges](../../shared/specifications/fields-shots.md#merges)。多參考模式若有獨立張數、秒數限制，在本集工具設定填 `video_ref_max`、`merge_clip_range` 或 `merge_clip_lengths`。換工具後重新核對組內總時長、可選生成秒數、掛圖數量與參考模式。成片若漏切、兩種構圖混在同一格或收尾動作太晚，先對照時間碼、參考圖及用途。需要單獨重拍時，選原鏡號按逐鏡提示詞生成，再用實際可用區間接回去。

## 修改既有分鏡

1. 依[決定歸屬](../../shared/workflow/film-workflow.md#決定寫在哪裡)查最早受影響的來源。核對本場 `plan[].director_choice`、[調度](../../shared/directing/previsualization.md)和[全片意圖](../../shared/directing/directing-film.md)。未採用方案不覆寫設定。
2. [因果反查](../../shared/review/editorial-review.md#從分歧倒查第一拍)　從原答第一處分歧回到最後可靠的證據，分清事實、動機或注意力問題。一次試改一個原因，再用新讀者檢驗。　復查上游原因、相鄰畫面和完整合併詞。保留已確認的 review_points，有意改詞先核對戲意。場地影響選擇時再查[空間與視線](../novel-to-storyboard/references/world-space.md)。從場景功能回查舊圖、背景、視線和遠景，改動後重建所有受影響的輸出。
3. 追到人物弧線、觀眾知情、視聽母題、聲橋及後續回收。插刪、重排或改秒數時重核鏡號、拍點、取捨與待驗事項。改實際鏡頭、素材和聲音後，同步既有 `director_supervision` 摘要，重建正式表、最終稿、清單、相交合併段和工作台。從「项目概览 → 场次拍板」回跳高點。
4. 新舊清單符合[版本比對](../../shared/directing/director-supervision.md#版本比對)條件時執行比對。查舊聲畫摘錄、[事件指紋及時間線](../../shared/review/film-review.md)、附件及實圖，列出影響和重審範圍。核心揭示變更要重新隔離材料做[初讀與全片預演](../../shared/review/paper-edit.md)。比較觀眾理解才用[雙版試剪](../../shared/directing/director-supervision.md#雙版試剪)，一般版本差異不等於創作效果，也不授權重做。

- **改角色、場景、道具或風格**：改 `bible.json`，把每一集重跑一次。已經定稿的資產圖受影響時，提醒使用者重新生成那張資產圖，以及用到它的鏡頭。
  - 已有的描述只改使用者要改的那一處，其餘一個字都不要動：改寫舊描述，前後集的角色會長得不一樣。使用者沒有要改、是你或審查角色覺得該改的既有描述（外貌、造型、場景、光線、色彩、風格鎖定句），能在鏡頭層修就在鏡頭層修，否則先問使用者。
  - 只是某一集起換裝、受傷、變髒：新開一個造型變體，從那一集起引用它，不要改原本的造型。
- **改某幾鏡**：改對應的 `EPxx.json` 後重跑。插入鏡頭時用 `EP01-004a` 這種鏡號，不要重編後面的號碼：使用者可能已經用舊鏡號生成了素材，CSV 的手填紀錄也是按鏡號對回去的。刪掉的鏡頭，紀錄會移到 `EPxx-shots-removed.csv` 或沿用已有的舊紀錄表。
- **改動牽動前後鏡**。從人物、門或持物上次入畫的 `end` 核對到改後的起點和下一次入畫，涵蓋中間的插鏡與刻意省略。改了節拍或高點時一併檢查 `plan`。拍法見 [shot-craft.md](../novel-to-storyboard/references/shot-craft.md)。
- **改動多到等於重拆一場戲**：照 `novel-to-storyboard` 的「拆鏡」「寫分鏡檔、跑腳本」「檢查與審查」重做那一場，包含常設審查，動作密集時另加動作審查。重查對全片剪輯與聲音的影響。

## 動作段返修

換工具、修單鏡或重拆時，先從表演稿對照[動作指導](../novel-to-storyboard/references/action-direction.md)和本集 `action_direction`。舊稿缺索引就從實際鏡頭辨認回合，一般文戲跳過。確認問題出在角色風格、回合重複、重心、持物、遮擋、切點還是特效。從 `shots` 修正起幅、`video_beats` 或 `motion`、可見末態與聲音。插刪或調序後核對回合首尾、主導者、結果、呼應與合併組。保留無關鏡號。

重建後依[動作審查](../../shared/review/review-action.md)重審逐鏡、相交的完整合併段與工作台，連同前後鏡確認動勢和聲響。仍待返修的意見留在該回合的 `note`，已驗證解決的才移除並重新匯出。

改台詞、分句或剪點時回查[卡字和事件時序](../../shared/review/film-review.md)，逐鏡補拍與整段都要保住對應動作。換條後重驗[原片與後期交接](../../shared/production/editorial-handoff.md)，舊版看片紀錄不可沿用。

## 生成結果不對

1. **先弄清楚是哪一鏡、哪個階段、什麼症狀**：資產圖、首幀、尾幀還是影片；使用者貼了圖就看圖。說不清楚時問一句，不要猜著改。
2. **照 [generation-qa.md](../../shared/production/generation-qa.md) 的「症狀、原因與改法」找原因**，先看那一鏡在分鏡表裡的「驗收重點」。原因常常在上游：資產圖沒定稿、參考圖掛錯張、首幀就已經錯了。上游錯的先修上游，再往下重做。
3. **改欄位、重跑，界定要重新生成的部分。** 改了資產圖，沿製作清單重建實際使用它的鏡頭或關鍵幀；只改了 `motion`，首幀可以留著，只需重跑影片。改提示詞的原則見 [generation-qa.md](../../shared/production/generation-qa.md) 的「改提示詞的原則」：一次改一件事，才知道是哪一處有效。
4. 若幾個鏡頭都有問題，先比對它們的素材、版本、模式與成功樣本；確認可重現的能力限制後再調整受影響的鏡頭。
5. 提醒使用者在 CSV 的「驗收結果」「備註」記下這次的結果。重跑腳本不會清掉這些手填欄位。

## 交付

1. 改了哪些欄位、為什麼改，以及對原文或劇情有沒有影響。
2. 要重新生成的清單，分開列：只列受影響的資產、關鍵幀或影片及其鏡號。
3. 重跑後的檢查結果：錯誤與警告修完了沒有，保留未修的說明原因。
4. 改了設定（外貌、場景、風格）時，`pending` 裡對應的那一條和分集表裡的描述也一起改了。
5. 承接媒體製作時，依受影響範圍重新匯出製作計畫，從受影響的工序接著做，交付本次已核對的媒體檔案。若要求的是整集，還要重新檢查採用新鏡頭的整集輸出。
