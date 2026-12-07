# 導演闡述的欄位與匯出

從 [script-to-treatment](../../script-to-treatment/SKILL.md) 讀取寫作與交接流程；此處定義欄位與匯出方式。

## 八項決定

| 欄位 | 寫法 |
| --- | --- |
| `core` 核心命題 | 一句寫清楚觀眾在這段看見什麼改變，以及為何值得看。 |
| `emotion` 觀眾的情緒曲線 | 從開頭到結尾列兩三次轉折。每次指出引發變化的事件或資訊，並寫出角色以什麼表演分寸帶出變化。 |
| `motif` 視覺母題 | 選一個物件、構圖或動作，寫它在哪些時刻回來，意義如何改變。 |
| `rhythm` 節奏與留白 | 寫哪裡加速、哪裡停住，以及這樣剪能讓觀眾讀到什麼。 |
| `camera` 鏡頭語言 | 說明鏡頭跟誰、什麼時候換視點或景別，以及移動要揭露什麼。 |
| `lighting` 光線與色彩 | 寫主要光源、色彩轉折，指出它照亮或遮住哪項資訊。 |
| `sound` 聲音設計 | 選主導環境聲、關鍵音點和留白，交代哪些聲音先於畫面或跨過切點。 |
| `ending` 最後一格 | 用一句可見的構圖與狀態收尾，寫出觀眾帶走的最後一個畫面。 |

視覺母題、剪點或收束畫面若與原稿相牴觸，先在闡述寫清自己的改編提案，交付時說明取捨。每項用一小段，拍法能辨讀即可，逐鏡構圖、參考圖和提示詞留給分鏡文件。沒有原稿支撐的精確秒數與器材參數可省。

## 存檔與匯出

在獨立的 `EP01-director-treatment.json` 填 `title` 和上述八個欄位，值均為文字。改方案時修改這份來源再匯出。若使用者只要可讀的稿件，可以只交 Markdown。

```text
node <novel-to-storyboard 技能資料夾>/scripts/write_director_treatment.mjs storyboard/EP01-director-treatment.json --out storyboard/out
```

省略 `--out` 時用來源檔旁的 `out/`。輸出為 `EP01-director-treatment.md`。此指令只寫闡述，可以在 `bible.json` 和逐鏡資料出現前執行，分鏡、提示詞、資產及媒體任務維持原有流程。沒有 Node 時按同一順序直接交 Markdown。

八個決定改編自 Serge Shima 的 [video · Director treatment](https://github.com/smixs/visual-skills)（CC BY 4.0）。
