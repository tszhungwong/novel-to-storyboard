# 小說轉分鏡

從已有材料接續製作。已有劇本可進入導演闡述，分鏡完成後可單獨返修。以下入口、規則、短片段與腳本都在本機。

[劇本](skills/story-to-script/SKILL.md) → [導演闡述](skills/script-to-treatment/SKILL.md) → [表演](skills/script-to-performance/SKILL.md) → [分鏡與工作台](skills/novel-to-storyboard/SKILL.md) → [返修](skills/storyboard-fix/SKILL.md)

在[創作片段索引](skills/novel-to-storyboard/patterns/README.md)按問題選讀。要查精確欄位，回到[欄位規格](skills/novel-to-storyboard/references/fields.md)。片段用來對照局部決策，完整建置請傳入自己的專案。分鏡與自動檢查使用 Node.js 16 以上。

從插件安裝目錄檢查一集，將兩個路徑換成自己的檔案。

```sh
node skills/novel-to-storyboard/scripts/build_storyboard.mjs "<bible.json>" "<EP01.json>" --check-only
```

完整教學專案、預期輸出和開發測試由[原始碼倉庫](https://github.com/tszhungwong/novel-to-storyboard)管理。查閱時請核對版本。
