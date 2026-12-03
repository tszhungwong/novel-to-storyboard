# 夜市鐵盒　設定表

## 本次參數

| 項目 | 內容 |
|---|---|
| 形式 | 動畫 |
| 媒材 | 2D 動畫 |
| 畫幅 | 16:9（在生成工具裡選，提示詞不含畫幅） |
| 圖像工具 | FLUX 3 |
| 影片工具 | Gemini Omni 1.2 Flash |
| 工具限制 | 單次秒數 3 到 10；圖像參考圖最多 10 張；影片加掛參考圖最多 6 張；工具做不好：快速動作、負面詞欄位；做得到：參考圖多鏡頭生成；還沒填：畫面文字、複雜運鏡（不限制） |
| 影片生成方式 | 圖生影片（先出首幀圖） |
| 首尾幀 | 使用 |
| 聲音方案 | 原生音訊（台詞、環境音與音效都由影片工具生成） |
| 提示詞語言 | English |
| 參考圖模式 | 參考圖（提示詞用「image 1」這類編號指向參考圖，每一鏡依分鏡表列的順序上傳，一次最多 10 張） |
| 影片提示詞的參考圖模式 | 文字（外貌與造型完整寫進每一鏡的提示詞，參考圖是加強） |
| 單次可生成秒數 | 3 到 10 |
| 影片提示詞最後的短指令 | a single continuous shot with no scene cuts（Gemini Omni 1.2 Flash 會自己切鏡頭，預設加上；不要就填 "video_suffix": ""） |
| 聲音的短指令 | no subtitles, no background music（預設加上，配樂剪接時統一鋪；不要就填 "audio_suffix": ""） |
| 一致性提醒 | 每一鏡的影片提示詞都會加上「apart from the changes described, faces, outfits and the background stay as in the first frame」（沒有人入鏡時改成畫面裡的東西） |

## 待確認設定

以下是原文沒寫、先補上的暫定值。要改請直接說，改一處所有鏡頭會一起更新。

- C01 小滿的髮型與服裝：原文沒寫，暫定黑色齊下巴短髮、磚紅色連帽衫
- C02 雨衣男的長相：原文只寫穿雨衣，暫定四十多歲、方下巴、灰白鬍渣、深綠色雨衣
- P01 鐵盒的外觀：原文只寫鐵盒，暫定淺藍色方形餅乾鐵盒
- 風格：依題材暫定手繪動畫電影風
- 工具：使用者選定圖像用 FLUX 3、影片用 Gemini Omni 1.2 Flash，提示詞用英文、台詞說普通話。tool_limits 的 negative 照工具文件填；fast_motion 是 EP01 生成測試做壞之後才填的（見 EP01 的 changes）；text 與 complex_camera 還沒測過，先不填

## 角色

| 編號 | 名稱 | 短稱 | 固定外貌 | 辨識特徵 | 造型變體 | 聲線 |
|---|---|---|---|---|---|---|
| C01 | 小滿 | the girl with the short black bob | a girl of about sixteen, round face, chin-length black bob with blunt bangs, large dark eyes, small slim build | a small adhesive bandage on her left cheek | C01-a（逃跑中）：an oversized brick-red hooded sweatshirt, dark denim shorts, white canvas sneakers；hair and shoulders damp from rain<br>C01-b（袖子裂開後）：an oversized brick-red hooded sweatshirt, dark denim shorts, white canvas sneakers；hair and shoulders wet from rain, the right sleeve torn open along the shoulder seam |  |
| C02 | 雨衣男 | the tall man in the green raincoat | a man in his forties, square jaw, short grey-flecked stubble, heavy brows, tall build with broad shoulders |  | C02-a（雨衣）：a long dark green rubber raincoat with the hood up, black work boots；rain beading on the raincoat | a low, gravelly male voice |

## 色票

從外貌與服裝的描述挑出寫了顏色的句子。設定圖定稿後拿它比對每一鏡：髮色、膚色和服裝的顏色最容易一鏡一個樣。只給人看，不畫進設定圖（設定圖會掛成每一鏡的參考圖，圖上的色塊和標籤可能被畫進鏡頭）。「—」表示描述裡沒寫顏色，每次生成會不一樣，要固定就補進 look、detail 或 outfit。

| 造型 | 髮色 | 膚色 | 服裝的顏色 |
|---|---|---|---|
| C01-a（逃跑中） | chin-length black bob with blunt bangs | — | an oversized brick-red hooded sweatshirt; white canvas sneakers |
| C01-b（袖子裂開後） | chin-length black bob with blunt bangs | — | an oversized brick-red hooded sweatshirt; white canvas sneakers |
| C02-a（雨衣） | — | weathered skin creased deeply at the eyes | a long dark green rubber raincoat with the hood up; black work boots |

## 場景

| 編號 | 名稱 | 空間 | 光線 | 時間／天氣 | 色彩 | 環境的動態 | 環境聲 |
|---|---|---|---|---|---|---|---|
| S01 | 夜市巷子 | a narrow night-market lane between two rows of wheeled food carts with canvas awnings, strings of bare bulbs hanging overhead along the lane, wet asphalt underfoot, a brick wall closing the far end of the lane | warm bulbs overhead, red and blue neon tubes reflected on the wet ground, deep shadows between the carts | night, steady rain | saturated red and blue neon accents against deep blue-grey shadows | rain falls steadily through the light of the bulbs, water drips from the edges of the canvas awnings, the neon reflections waver on the wet asphalt | steady rain drumming on the canvas awnings |

## 道具

| 編號 | 名稱 | 固定描述 | 狀態 |
|---|---|---|---|
| P01 | 鐵盒 | a battered square pale-blue biscuit tin | 凹痕：a freshly dented battered pale-blue biscuit tin |

## 風格鎖定句

```text
hand-painted anime film style, clean ink outlines, cel shading with a single shadow tone, high saturation with strong contrast, soft film grain
```

## 資產提示詞

按各鏡的清單使用定稿參考圖，後製特效設計圖供合成對照。每張圖旁的驗收重點供定稿時核對。標題後面是建議畫幅，在生成工具裡選：設定圖與組圖要橫幅才放得下幾個角度，道具與特效用方形。近景以內的鏡頭會另外掛角色的頭像，臉才撐得起特寫。標題寫「由 X 改」的圖照這裡的順序做：等 X 定稿之後，拿 X 當底圖做圖像編輯（同一個空間換時段的場景定稿圖、第二個以後的造型），格局、臉和陳設才對得上。

### C01-a　設定圖（畫幅 16:9）

- 驗收重點：各視圖的外貌、辨識記號、造型與比例一致，按指定姿勢和尺度對齊

```text
A girl of about sixteen, round face, chin-length black bob with blunt bangs, large dark eyes, small slim build, about 155 cm tall, an oversized brick-red hooded sweatshirt, dark denim shorts, white canvas sneakers, hair and shoulders damp from rain, a small adhesive bandage on her left cheek, fine strands of hair escaping the bob at the nape, short bitten nails, the sweatshirt pilled at the cuffs, uneven hood drawstrings, frayed hems on the shorts, canvas sneakers greyed at the toes. Character reference sheet, the same character shown as front, three-quarter, side and back full-body views at the same scale, tops of the heads and soles of the feet aligned, orthographic views with no perspective, natural standing pose, calm expression, plain light grey background, soft even lighting. Hand-painted anime film style, clean ink outlines, cel shading with a single shadow tone, high saturation with strong contrast, soft film grain.
```

### C01-b　設定圖（由 C01-a 改）（畫幅 16:9）

- 驗收重點：臉與體型和 C01-a 對得上，服裝與其他部位只改這個造型指定的地方

```text
Edit image 1 (the C01-a character reference sheet): keep the face and build unchanged; change the look to: an oversized brick-red hooded sweatshirt, dark denim shorts, white canvas sneakers, hair and shoulders wet from rain, the right sleeve torn open along the shoulder seam.
```

### C01　頭像（畫幅 3:2）

- 驗收重點：清楚看得出臉型、五官與入畫記號，和 C01-a 設定圖對得上

```text
A girl of about sixteen, round face, chin-length black bob with blunt bangs, large dark eyes, an oversized brick-red hooded sweatshirt, a small adhesive bandage on her left cheek, fine strands of hair escaping the bob at the nape. Head close-up reference of the same character, front and three-quarter views side by side, neutral expression, plain light grey background, soft even lighting. Hand-painted anime film style, clean ink outlines, cel shading with a single shadow tone, high saturation with strong contrast, soft film grain.
```

### C01　表情組圖（畫幅 16:9）

- 驗收重點：共 4 格，各格是同一個主體，情緒或狀態按指定次序有清楚差別

```text
A girl of about sixteen, round face, chin-length black bob with blunt bangs, large dark eyes, an oversized brick-red hooded sweatshirt, a small adhesive bandage on her left cheek, fine strands of hair escaping the bob at the nape. Expression sheet of the same character, bust view, 4 panels in 2 rows of 2, same angle, expressions in order from left to right and top to bottom: calm, frightened, out of breath, relieved, plain light grey background, soft even lighting. Hand-painted anime film style, clean ink outlines, cel shading with a single shadow tone, high saturation with strong contrast, soft film grain.
```

### C02-a　設定圖（畫幅 16:9）

- 驗收重點：各視圖的外貌、辨識記號、造型與比例一致，按指定姿勢和尺度對齊

```text
A man in his forties, square jaw, short grey-flecked stubble, heavy brows, tall build with broad shoulders, about 185 cm tall, a long dark green rubber raincoat with the hood up, black work boots, rain beading on the raincoat, weathered skin creased deeply at the eyes, thick calloused hands, coarse uneven stubble, the rubber dulled and cracked at the elbows, a broken toggle at the front, boots scuffed and caked with dried mud at the soles. Character reference sheet, the same character shown as front, three-quarter, side and back full-body views at the same scale, tops of the heads and soles of the feet aligned, orthographic views with no perspective, natural standing pose, calm expression, plain light grey background, soft even lighting. Hand-painted anime film style, clean ink outlines, cel shading with a single shadow tone, high saturation with strong contrast, soft film grain.
```

### C02　頭像（畫幅 3:2）

- 驗收重點：清楚看得出臉型、五官與入畫記號，和 C02-a 設定圖對得上

```text
A man in his forties, square jaw, short grey-flecked stubble, heavy brows, a long dark green rubber raincoat with the hood up, weathered skin creased deeply at the eyes, coarse uneven stubble. Head close-up reference of the same character, front and three-quarter views side by side, neutral expression, plain light grey background, soft even lighting. Hand-painted anime film style, clean ink outlines, cel shading with a single shadow tone, high saturation with strong contrast, soft film grain.
```

### S01　場景定稿圖（畫幅 16:9）

- 驗收重點：空間格局、材質與主光方向符合場景設定，畫面無人

```text
A narrow night-market lane between two rows of wheeled food carts with canvas awnings, strings of bare bulbs hanging overhead along the lane, wet asphalt underfoot, a brick wall closing the far end of the lane, canvas awnings stained and patched, bulb wires taped to the poles, puddles collecting in the dips of the asphalt, the brick wall streaked with damp. Warm bulbs overhead, red and blue neon tubes reflected on the wet ground, deep shadows between the carts, night, steady rain, saturated red and blue neon accents against deep blue-grey shadows. Scenery only, unoccupied, wide shot, eye level. Hand-painted anime film style, clean ink outlines, cel shading with a single shadow tone, high saturation with strong contrast, soft film grain.
```

### P01　道具圖（畫幅 1:1）

- 驗收重點：形狀、材質、各部位比例與辨識細節符合道具設定

```text
A battered square pale-blue biscuit tin, about twenty centimetres across, dented at one corner, the paint worn through to bare metal along the edges, a little rust at the seams. A single object centred in frame, plain light grey background, soft even lighting. Hand-painted anime film style, clean ink outlines, cel shading with a single shadow tone, high saturation with strong contrast, soft film grain.
```

### P01　道具圖・凹痕（畫幅 1:1）

- 驗收重點：「凹痕」的狀態已到位，其餘部位的形狀、材質與 P01 道具底圖對得上

```text
Edit image 1 (the P01 prop image): change only the parts this description mentions and keep everything else (size, shape, materials, colours and angle) unchanged. Result: a freshly dented battered pale-blue biscuit tin.
```

## 進度紀錄

- EP01 結束時：小滿（C01-b，右袖從肩線裂開）跪在 S01 攤車旁的積水裡，雙手抱著鐵盒；鐵盒蓋上多了一道凹痕；雨衣男已離開；時間是雨夜
