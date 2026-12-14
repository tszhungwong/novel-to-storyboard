---
name: script-to-treatment
description: 從劇本寫成導演闡述，定下觀眾的視點與情緒走向，以及表演分寸、節奏、鏡頭、光色、聲音和收尾。使用者說「寫導演闡述」「提拍法」「比較幾種拍法」時可獨立交付，也用於劇本到表演稿之間的交接。已有正式闡述時沿用已採用的方向。只補逐場反應或台詞拍點時用 script-to-performance，已進到逐鏡設計時用 novel-to-storyboard。
---

# 劇本轉導演闡述

**導演闡述入口**　先按[電影創作流程](../novel-to-storyboard/references/film-workflow.md)界定範圍，依[製作前確認](../novel-to-storyboard/references/intake.md)核對兩個模型。全自動也依[使用者分階段審核](../novel-to-storyboard/references/user-review.md)逐站等本版批准。文字委託不啟動媒體。

新資產先確認外觀、比例與材質，交美術落實。八項決定交表演稿後，依[場面調度與導演取捨](../novel-to-storyboard/references/previsualization.md)解決逐場拍法衝突。未定案的改戲提議不進正式分鏡。

需要比較拍法時，參照[聽者在不在畫面內](../novel-to-storyboard/patterns/acting.md)及[移動機位會洩露什麼](../novel-to-storyboard/patterns/space.md)。以本場的資訊揭示順序決定取捨。

讀上游開發結論、指定的劇本段落、已定的專案設定及同一範圍的既有闡述。單獨做提案時，也可從場景梗概或既有分鏡開始，說明拍法依據。做單集時，定這一集的情緒變化與收尾，沿用既定的全劇基調。

[因果反查](../novel-to-storyboard/references/editorial-review.md)　對照場地尺度與機位實圖，把未採取的退路和選擇的代價落在看得見的畫面。場地影響選擇時再查[空間與視線](../novel-to-storyboard/references/world-space.md)。先定兩側空間、通行限制、鏡頭視線與遮擋，再決定揭露順序。

準備拆鏡時，先找到本劇已採用的影片導演方案。缺少時用可識別的劇本事件、觀眾視點、視聽選擇及節奏寫成短稿，登記在 `project.director_plan`。每集依本劇方案寫一份獨立闡述，引用已定的畫幅、平台和風格。[AI 影片導演規則](../novel-to-storyboard/references/director-rules.md#導演闡述)

按[全片導演統籌](../novel-to-storyboard/references/directing-film.md)把全片藍圖放進已有導演方案。比較開場、轉折、高潮與收尾的注意力、焦段、光色、主題聲及剪輯密度，交代哪一處有意打破基準。保留闡述原有八項格式，跨場決定由後續統籌記錄引用。

1. 用一句話寫觀眾先以為什麼、最後看懂什麼，再找出原稿裡使理解改變的事件。以情緒釋放為主時，寫觀眾等的是什麼、在哪一刻釋放。定清楚等待時看著誰、第一個反應留給誰。
2. 寫八項決定，讓每項取捨在原文找到落點。交代高點前後的景別與剪輯密度，有目標片長時標出預估時間區間，未定時先對到具體事件或台詞。[闡述欄位與匯出](../novel-to-storyboard/references/director-treatment.md)
3. 保留原稿事件及台詞。若牽涉改戲，把原稿、提案、理由和影響場次列為待採用提案。只在關鍵分歧或受託比選時，用同一段戲試排能拍成的版本，指出各自讓觀眾看見及失去什麼、採用理由與驗證方式。已有採用版本時繼續以該版交接。
4. 單交闡述時輸出可獨立閱讀的 Markdown。接續製作時，把 `EPxx-director-treatment.json` 放在本集的 `source/`，可讀版匯出到本集的 `out/`。既有專案有固定位置時沿用。標明所用的劇本版本，把兩份資料交給表演稿和分鏡。表演稿將取捨落在場次和節拍，動作密集段在表演稿後依[動作指導](../novel-to-storyboard/references/action-direction.md)排出角色風格與回合，分鏡再定構圖、時長和提示詞。[劇本轉表演稿](../script-to-performance/SKILL.md)
