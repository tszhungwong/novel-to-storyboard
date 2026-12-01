# 分鏡剪接與拍法盲審

四題共 16 個評分項。每題讓製作者對照同一項交付在不同條件下的做法。回答直接交在最後一則訊息，裁判按稿面證據判斷，接受等效的運鏡、措辭與作業方式。

| 盲題 | 審什麼 | 項數 |
|---|---|---:|
| [天象儀校準](dome-splice/prompt.md) | 96 格與只能錄 144 或 192 格的兩套設備，保首尾相接、原速手部動作、同期台詞 | 2 |
| [小劇場試音](radio-take/prompt.md) | 原生對白與音效、本人後配配合原生音效、跨鏡廣播的母帶交接 | 3 |
| [攝影檔案室](paper-vault/prompt.md) | 道具與門把的合理省略／相鄰格跳動，首尾定格、運鏡落點與既有剪接說明 | 5 |
| [船模賽](model-regatta/prompt.md) | 三對可用與須改的片段，分辨空間能否定位、問答目光指向、聽者選擇是否可見 | 6 |

## 獨立盲答與離線核對

把各題 `prompt.md` 正文及本輪指定版本的技能交給答題者。評分鍵留給另一位審閱者，等原答凍結後，再逐項讀同題的 `graders/*.md`。在 Codex 交題時指定審閱者只讀評分鍵及原答。命令從插件根目錄執行，所有文字檔用 UTF-8。

```bash
node tests/fixtures/storyboard-craft/review.mjs sheet radio-take answer.md review.json
# 審閱者按 radio-take/graders 逐項填好 review.json
node tests/fixtures/storyboard-craft/review.mjs score answer.md review.json
```

`reviewer` 填判讀人；每項 `status` 填 `pass`、`fail` 或 `pending`。`quote` 引錄原答，`reason` 說明引文如何滿足或違反該項條件。整項根本漏答時可留空引文，另填 `omission` 寫清缺什麼。工具核對題目、評分鍵及原答的 SHA-256、逐項引文與分母；影像能否交付由審閱者按情境判斷。退出碼 0 代表全項獲判通過，1 代表已判完且有失分，2 代表仍有待判，3 代表來源或證據格式有誤。保留原答、填妥的判讀表和工具輸出，就能重算同一筆結果。

天象儀的留料區間可直接逐格算。區間含首尾，單獨在停留段後加 `@成片格數` 表示重定時。這個核對只驗輸入的剪接單，實際接鏡和同期聲仍要回看片段。

```bash
node tests/fixtures/storyboard-craft/check-splice.mjs north 0-95
node tests/fixtures/storyboard-craft/check-splice.mjs south 0-71 120-143
node tests/fixtures/storyboard-craft/check-splice.mjs south 0-47 48-119@24 120-143
node --test tests/craft-eval.test.mjs
```
