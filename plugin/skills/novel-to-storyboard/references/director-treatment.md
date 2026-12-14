# 導演闡述的欄位與匯出

每集的闡述記錄從這版劇本做出的拍法決定。全片的製作基準與各階段共用要求見導演規則。[寫作與交接流程](../../script-to-treatment/SKILL.md) · [AI 影片導演規則](director-rules.md)

## 八項決定

| 欄位 | 寫法 |
| --- | --- |
| `core` 核心命題 | 一句寫清楚觀眾起初以為什麼、原稿哪個事件改變理解、最後看懂什麼。以情緒釋放為主的戲，寫觀眾等的是什麼、在哪一刻釋放。 |
| `emotion` 觀眾的情緒曲線 | 從開頭到結尾寫關鍵轉折，指出原稿事件、誰先察覺、等待多久、等待時看著誰、反應留給誰。有目標片長時標預估成片時間區間，未定時標台詞或動作，再以臨時聲軌或粗剪校準。 |
| `motif` 視覺母題 | 選一個物件、構圖或動作，寫首次出現與哪些時刻回來，意義如何改變。 |
| `rhythm` 節奏與留白 | 寫高點前後的景別、剪輯密度與停頓，尤其在固定鏡頭中，交代哪個動作、聲音或停頓讓觀眾讀到轉折。 |
| `camera` 鏡頭語言 | 說明鏡頭跟誰、什麼時候換視點、機位或景別，以及移動要揭露什麼。 |
| `lighting` 光線與色彩 | 寫主要光源、色彩轉折，指出它照亮或遮住哪項資訊。 |
| `sound` 聲音設計 | 選主導環境聲、關鍵音點和留白，交代哪些聲音先於畫面或跨過切點。 |
| `ending` 最後一格 | 寫出成片最後的構圖與可見狀態，有關鍵餘音時一併交代。 |

每項用一小段交代拍法。牽涉改戲時，記明原稿、提案、理由和影響場次，採用後再傳入分鏡。逐鏡構圖、參考圖及提示詞在分鏡文件裡定。

## 存檔與匯出

在獨立的 `EP01-director-treatment.json` 填 `title` 和上述八個欄位，值均為文字。可在 `core` 的段末標明所用的劇本版本及專案設定的來源。改方案時修改這份來源再匯出。若使用者只要可讀的稿件，可以只交 Markdown。

```text
node <novel-to-storyboard 技能資料夾>/scripts/write_director_treatment.mjs storyboard/episodes/EP01/source/EP01-director-treatment.json
```

省略 `--out` 時優先寫到分集目錄的 `out/`，平面目錄則寫到來源檔旁的 `out/`。輸出為 `EP01-director-treatment.md`。可在 `bible.json` 和逐鏡資料出現前執行。沒有 Node 時按同一順序直接交 Markdown。

八個決定改編自 Serge Shima 的 [video · Director treatment](https://github.com/smixs/visual-skills)（CC BY 4.0）。
