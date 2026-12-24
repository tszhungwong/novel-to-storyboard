# 分鏡、工具與生成結果返修

只問診斷、改戲建議或拍法時，直接讀已有材料，不要求模型、不重建。正式改分鏡、換工具或重出素材時依[製作前確認](intake.md)核對兩個模型。依[交接流程](film-workflow.md#製片與交接)保留原稿與採用版本，實際製作按[審核範圍](user-review.md)進行。文字委託不啟動媒體。

若問題是轉向或持物跳接，按空間交接找出第一個不連續的畫面。若是反應重演，核對跨鏡切點。

已委託返修時保留原稿，從最早的錯因改起。依[版本比對](../directing/director-supervision.md#版本比對)判斷能否比對新舊清單。查受影響的鏡頭、合併段、依賴素材與相鄰切點，逐鏡詞與合併詞都要驗收。分列必改與可沿用項，保留未變的成果。一次完成文字稿可自行修到一致，不要求使用者逐鏡重置，不代送生成。

**改設定檔或分鏡檔的欄位，再重跑腳本。** 不要只改組合好的提示詞，也不要改 CSV 裡的提示詞欄位，下次重跑都會被蓋掉。

回覆語言跟隨使用者，預設繁體中文。

## 返修依據

- 腳本：[build_storyboard.mjs](../scripts/build_storyboard.mjs)
- 欄位定義：[fields-bible.md](../specifications/fields-bible.md)（設定檔，含工具欄位）、[fields-shots.md](../specifications/fields-shots.md)（分鏡檔）、[vocab.md](../specifications/vocab.md)（用詞）
- 各工具的能力與怎麼填工具欄位：[tool-capabilities.md](../specifications/tool-capabilities.md)
- 驗收標準、症狀與改法：[generation-qa.md](../production/generation-qa.md)
- 續作受影響的素材、鏡頭與整集：[媒體製作流程](../production/media-production.md)。
- 片段的寫法：[prompt-writing.md](../production/prompt-writing.md)
- 換拍法：[anti-ai-rules.md](../production/anti-ai-rules.md) 的「替代拍法」

執行命令時，將 `<插件安裝目錄>` 換成實際路徑。

修正左右手腳、身高、固定背景漂移或動作切點時，先對照[逐鏡狀態](../../skills/novel-to-storyboard/references/physical-continuity.md)與[相鄰實圖](../production/keyframe-review.md)。只需改取景、局部手勢或人物位置時，按[取景裁切、固定底板與參考圖](../production/continuity-references.md)選擇返修範圍。

## 先讀現況

先查[創作取捨與退回](film-workflow.md#創作取捨與退回)。若人物在原稿就不可能得知消息，改眼神或提示詞不能補因果。依[敘事接續](../../skills/story-to-script/references/episodes.md#跨集要記住的事)指出漏掉的傳遞與受影響場次；未獲准改戲就停在診斷。以下步驟用於已委託的實際返修。

1. 找到 `storyboard/shared/bible.json`（舊專案為 `storyboard/bible.json`）和要改的那幾集 `EPxx.json`。多集專案的分鏡檔在 `episodes/EPxx/source/`。找不到就問使用者放在哪裡。使用者只貼了提示詞時，照 [generation-qa.md](../production/generation-qa.md) 給改法，並說明有分鏡檔才能一起改、重跑。
2. 依[接續專案](intake.md#接續專案)讀回版本、鎖定項及本次授權。保留舊清單、輸出與人工紀錄，先用 `--check-only` 記下原有錯誤和警告，供改後對照。

```bash
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json storyboard/episodes/EP01/source/EP01.json --check-only
```

3. 參數不重問。形式、媒材、聲音方案都在 `project` 裡；這次要改的正是其中一項時，才照使用者說的改。
   已有定稿圖或工具畫布時，逐鏡核對 `video_inputs` 記錄與實際掛圖。採用新的首尾幀或其他影片參考圖時，回寫圖檔、順序和用途，再重跑分鏡與製作清單。建置報「提示詞沒有指到第 N 張素材」時，替那張圖寫出用途（`ref_roles`、`video_inputs.references` 的 `use`），或把不需要的圖拿掉，不要只掛不提。
4. 只委託診斷就交診斷與影響範圍。調整分鏡或提示詞時，在工作稿修訂並[重建受影響的輸出](project-layout.md#建置與重建)，保留已送審版本。製作仍在進行或明確要求重出媒體時，沿用獲准的目標、集／鏡號、工具及用量限制。

## 工具定了之後

使用者選定（或換了）圖像、影片工具時，做一次適配。設定檔的外貌、場景、風格和分鏡的走位都不用動，改的是工具欄位和少數鏡頭的拍法。

**跨集換工具。** 沿用使用者指定的集界。保留 `bible.json.project` 作原有集數的預設，在改用新工具的 `EPxx.json` 寫完整的 `tool_profile`（欄位見 [fields-shots.md](../specifications/fields-shots.md)）。同一工具的後續集複用該份設定。舊集已有快照時沿用快照，所有集數都能在同一共用角色設定上獨立重建。舊專案若曾直接覆寫 `project`，先用保存的設定或產出核實舊參數，缺少的參數標為待確認。

1. 按[工具能力表](../specifications/tool-capabilities.md)的查證期限、離線和未查證規則，核對實際平台、帳戶及版本。將適用設定寫回 `project` 或本集完整的 `tool_profile`。
   - 核對 `image_tool`、`video_tool`、`prompt_langs`、`use_last_frame`、`clip_range` 或 `clip_lengths`、`prompt_limits`、`tool_limits` 和各種提示詞後綴（`image_suffix`、`asset_suffix`、`video_suffix`、`audio_suffix`）。沒有負面詞欄位就清空 `negative_global` 和 `negative_video`。
   - `video_mode` 在全能參考等只吃文字加參考素材的模式用 `t2v`，不收圖的端點用 `text`。核對 `ref_mode`、`ref_syntax`、`ref_max`，另掛影音時核對 `video_ref_video_syntax`、`video_ref_audio_syntax` 及各類上限。
   - 原生音訊的台詞語言和提示詞語言不同時才填 `speech_lang`。工具生成聲音但台詞由使用者後配時，`audio_plan` 選「原生音效」。
2. 重建受換工具影響的集數。依 [tool-capabilities.md](../specifications/tool-capabilities.md)「秒數與裁頭尾」核對生成檔位及受保護的首尾、動作與台詞。目標超過工具上限才因超長拆鏡。若較長檔位留不出可調停頓，也要重排動作。提示詞超過長度上限時照 [prompt-writing.md](../production/prompt-writing.md) 縮減，參考圖超過張數時減少引用。
3. `tool_limits` 裡是 `false` 的項目，照 [anti-ai-rules.md](../production/anti-ai-rules.md) 的「替代拍法」換拍法：快速動作先簡化運鏡，保留可辨的起因與結果；字改成後製；甩鏡改成轉場、環繞改成推近。`risk` 寫了備案的鏡頭，先看備案是不是就是答案。
4. 提示詞語言變了（中文改英文），片段要重寫成新語言，不是逐字翻譯，見 [prompt-writing.md](../production/prompt-writing.md) 的「英文片段」。
5. 量產前按[測試回合](../production/generation-qa.md#量產前的測試回合)挑兩三鏡。取得本次試製授權才固定參數跑基線，每個變體只改一件事，定案後寫回分鏡檔或設定檔。未授權時交測試方案，未知能力保持待核。
6. 依 [prompt-writing.md](../production/prompt-writing.md)「生成前審稿」對照將要上傳的實圖與組合提示詞。改為只掛首幀時，按[單首幀的修改方式](../specifications/fields-shots.md#從首尾幀改用單首幀)調整 `video_inputs` 或舊鏡頭的 `last_frame`，重組後確認影片正文含關鍵 `end`。換聲音方案時核對動作觸發與字尾分工。交付時列出改了哪些鏡頭及原因。

選定或更換工具後，逐場依 [merges](../specifications/fields-shots.md#merges) 重查每個切點。核對新模式的可選秒數、組內總時長、附件類別與上限，保留原 `shots`，更新本集組別、理由和掛圖用途後重建。成片漏切、兩種構圖混在同一格或收尾動作太晚時，先查時間碼、參考圖及用途。需要單獨重拍時，按[合併驗收與逐鏡替補](../production/media-production.md#合併生成驗收與逐鏡替補)用原鏡號、逐鏡詞及實際可用區間接回去。

## 修改既有分鏡

1. 依[決定歸屬](film-workflow.md#決定寫在哪裡)查最早受影響的來源。核對本場 `plan[].director_choice`、[調度](../directing/previsualization.md)和[全片意圖](../directing/directing-film.md)。未採用方案不覆寫設定。
2. [因果反查](../review/editorial-review.md#從分歧倒查第一拍)　從原答第一處分歧回到最後可靠的證據，分清事實、動機或注意力問題。一次試改一個原因，再用新讀者檢驗。　復查上游原因、相鄰畫面和完整合併詞。保留已確認的 review_points，有意改詞先核對戲意。場地影響選擇時再查[空間與視線](../../skills/novel-to-storyboard/references/world-space.md)。從場景功能回查舊圖、背景、視線和遠景，改動後重建所有受影響的輸出。
3. 追到人物弧線、觀眾知情、視聽母題、聲橋及後續回收。插刪、重排或改秒數時重核鏡號、拍點、取捨與待驗事項。改實際鏡頭、素材和聲音後，同步既有 `director_supervision` 摘要，重建正式表、最終稿、清單、相交合併段和工作台。從「项目概览 → 场次拍板」回跳高點。
4. 新舊清單符合[版本比對](../directing/director-supervision.md#版本比對)條件時執行比對。查舊聲畫摘錄、[事件指紋及時間線](../review/film-review.md)、附件及實圖，列出影響和重審範圍。核心揭示變更重做[全片預演](../review/paper-edit.md)，需要首次反應才重新隔離材料。比較觀眾理解才用[雙版試剪](../directing/director-supervision.md#雙版試剪)，一般版本差異不等於創作效果，也不授權重做。

- **改角色、場景、道具或風格**：改 `bible.json`，把每一集重跑一次。已經定稿的資產圖受影響時，提醒使用者重新生成那張資產圖，以及用到它的鏡頭。
  - 已有的描述只改使用者要改的那一處，其餘一個字都不要動：改寫舊描述，前後集的角色會長得不一樣。使用者沒有要改、是你或審查角色覺得該改的既有描述（外貌、造型、場景、光線、色彩、風格鎖定句），能在鏡頭層修就在鏡頭層修，否則先問使用者。
  - 只是某一集起換裝、受傷、變髒：新開一個造型變體，從那一集起引用它，不要改原本的造型。
- **改某幾鏡**：改對應的 `EPxx.json` 後重跑。插入鏡頭時用 `EP01-004a` 這種鏡號，不要重編後面的號碼：使用者可能已經用舊鏡號生成了素材，CSV 的手填紀錄也是按鏡號對回去的。刪掉的鏡頭，紀錄會移到 `EPxx-shots-removed.csv` 或沿用已有的舊紀錄表。
- **改動牽動前後鏡**。從人物、門或持物上次入畫的 `end` 核對到改後的起點和下一次入畫，涵蓋中間的插鏡與刻意省略。改了節拍或高點時一併檢查 `plan`。拍法見 [shot-craft.md](../../skills/novel-to-storyboard/references/shot-craft.md)。
- **改動多到等於重拆一場戲**：照 `novel-to-storyboard` 的「拆鏡」「寫分鏡檔、跑腳本」「檢查與審查」重做那一場，包含常設審查，動作密集時另加動作審查。重查對全片剪輯與聲音的影響。

## 動作段返修

換工具、修單鏡或重拆時，先從表演稿對照[動作指導](../../skills/novel-to-storyboard/references/action-direction.md)和本集 `action_direction`。舊稿缺索引就從實際鏡頭辨認回合，一般文戲跳過。確認問題出在角色風格、回合重複、重心、持物、遮擋、切點還是特效。從 `shots` 修正起幅、`video_beats` 或 `motion`、可見末態與聲音。插刪或調序後核對回合首尾、主導者、結果、呼應與合併組。保留無關鏡號。

重建後依[動作審查](../review/review-action.md)重審逐鏡、相交的完整合併段與工作台，連同前後鏡確認動勢和聲響。仍待返修的意見留在該回合的 `note`，已驗證解決的才移除並重新匯出。

改台詞、分句或剪點時回查[卡字和事件時序](../review/film-review.md)，逐鏡補拍與整段都要保住對應動作。換條後重驗[原片與後期交接](../production/editorial-handoff.md)，舊版看片紀錄不可沿用。

## 生成結果不對

1. **先弄清楚是哪一鏡、哪個階段、什麼症狀**：資產圖、首幀、尾幀還是影片；使用者貼了圖就看圖。說不清楚時問一句，不要猜著改。
2. **照 [generation-qa.md](../production/generation-qa.md) 的「症狀、原因與改法」找原因**，先看那一鏡在分鏡表裡的「驗收重點」。原因常常在上游：資產圖沒定稿、參考圖掛錯張、首幀就已經錯了。上游錯的先修上游，再往下重做。
3. **改欄位、重跑，界定要重新生成的部分。** 改了資產圖，沿製作清單重建實際使用它的鏡頭或關鍵幀；只改了 `motion`，首幀可以留著，只需重跑影片。改提示詞的原則見 [generation-qa.md](../production/generation-qa.md) 的「改提示詞的原則」：一次改一件事，才知道是哪一處有效。
4. 若幾個鏡頭都有問題，先比對它們的素材、版本、模式與成功樣本；確認可重現的能力限制後再調整受影響的鏡頭。
5. 提醒使用者在 CSV 的「驗收結果」「備註」記下這次的結果。重跑腳本不會清掉這些手填欄位。

## 交付

1. 改了哪些欄位、為什麼改，以及對原文或劇情有沒有影響。
2. 要重新生成的清單，分開列：只列受影響的資產、關鍵幀或影片及其鏡號。
3. 重跑後的檢查結果：錯誤與警告修完了沒有，保留未修的說明原因。
4. 改了設定（外貌、場景、風格）時，`pending` 裡對應的那一條和分集表裡的描述也一起改了。
5. 承接媒體製作時，依受影響範圍重新匯出製作計畫，從受影響的工序接著做，交付本次已核對的媒體檔案。若要求的是整集，還要重新檢查採用新鏡頭的整集輸出。
