# 小說轉分鏡開發導覽

修改前先讀[倉庫維護規則](AGENTS.md)，查明規則歸屬與改動範圍。

- [人物選擇](plugin/skills/story-to-script/references/development.md#各人先走一遍)由 [story_choices.mjs](plugin/skills/novel-to-storyboard/scripts/story_choices.mjs) 核對故事原文及事件區間，review_stages.mjs 可選擇在故事送審前執行。故事與選擇原稿由 connectStory 連結鏡號及字幕，導演總覽按人物和證據狀態呈現。測試見 tests/story-choices.test.mjs 和 tests/creative-decisions.test.mjs。

- [影片複核](plugin/skills/novel-to-storyboard/references/film-review.md)以 [film_review.mjs](plugin/skills/novel-to-storyboard/scripts/film_review.mjs) 串起事件、任務、時序和證據。初讀與試片分別見 tests/audience-isolation.test.mjs 和 tests/motion-timing.test.mjs，整合測試見 tests/film-review.test.mjs。

- [創作決定歸屬](plugin/skills/novel-to-storyboard/references/film-workflow.md#決定寫在哪裡)、[專業審查分工](plugin/skills/novel-to-storyboard/references/paper-edit.md#專業審查分工)與[八項闡述](plugin/skills/novel-to-storyboard/references/director-treatment.md#八項決定)各自維護一份。共用規則和雙 README 由 [一致性測試](tests/editorial-contract.test.mjs) 核對。
- [全片統籌](plugin/skills/novel-to-storyboard/references/director-supervision.md)由 [director_supervision.mjs](plugin/skills/novel-to-storyboard/scripts/director_supervision.mjs)從鏡頭和合併段產生，供正式表、最終稿、製作清單與離線工作台共用。[預演與版本比對](plugin/skills/novel-to-storyboard/scripts/export_director_review.mjs)只讀清單。創作驗證用[八組新題](tests/fixtures/director-craft/README.md)。
- [市場清單](.agents/plugins/marketplace.json) 指向 [plugin/](plugin/)。發佈時保留兩者的相對位置，核對 [plugin.json](plugin/.codex-plugin/plugin.json) 版號相同。安裝後的根目錄就是 `plugin/` 內的內容。
- [技能入口](plugin/README.md) 沿用同一套相對路徑。[創作片段](plugin/skills/novel-to-storyboard/patterns/README.md) 按需讀取，欄位與流程由 [核心技能](plugin/skills/novel-to-storyboard/SKILL.md) 及其 references 定義。
- [建置](plugin/skills/novel-to-storyboard/scripts/build_storyboard.mjs)、[媒體製作](plugin/skills/novel-to-storyboard/scripts/run_production.mjs)、[檢查 hook](plugin/hooks/check-storyboard.cjs) 都從插件內載入依賴。
- [電影創作流程](plugin/skills/novel-to-storyboard/references/film-workflow.md) 連接五個技能。[場次拍板](plugin/skills/novel-to-storyboard/scripts/scene_direction.mjs) 供文字、清單和工作台共用。[分階段審核](plugin/skills/novel-to-storyboard/references/user-review.md) 由 [review_stages.mjs](plugin/skills/novel-to-storyboard/scripts/review_stages.mjs) 記錄並供執行器查核。
- [分鏡案例](examples/novel-to-storyboard/README.md)、[劇本](examples/story-to-script/)和[表演稿](examples/script-to-performance/)供教學與測試。案例來源和預期輸出留在倉庫。
- [發佈邊界](tests/distribution.test.mjs)和[案例重建](tests/examples.test.mjs)可單獨執行。共用變更執行 `node tests/coverage-gate.mjs`。[創作盲題](tests/fixtures/storyboard-craft/README.md)與[審稿驗證](README.md)另行核對。
- [創作反查](plugin/skills/novel-to-storyboard/references/editorial-review.md) 由 [文字校驗](plugin/skills/novel-to-storyboard/scripts/editorial_review.mjs) 與 [白模距離](plugin/skills/novel-to-storyboard/scripts/landmark_distance.mjs) 輔助，合併尾量由建置器計算。
- [場景功能與視線](plugin/skills/novel-to-storyboard/references/world-space.md)由場次拍板輸出，review_points 分開核對起幅、節拍、落幅與聲音。
