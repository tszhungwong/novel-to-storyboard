# 多集製作目錄

```text
script/
  00_script-guide.md
  01_act-1.md
storyboard/
  shared/
    bible.json
    director-plan.md
    series.json
    assets/
    out/
  episodes/
    EP01/
      source/
        EP01.json
        EP01-workbench.json
        EP01-director-treatment.json
        EP01-performance.md
      media/
        frames/
        takes/022/take-02/
        batch-evidence/
      out/
```

- `shared/bible.json` 是全劇設定的來源，選填的 `series.json` 放在同一層。已定案的共用素材記在 `shared/out/assets.csv`。
- 每集的分鏡、闡述來源、表演稿及工作台設定放在 `source/`。附件設定所有相對路徑以這個資料夾為準。劇本在專案根的 `script/`，以 `documents.script.file` 指向該幕原稿。
- `media/` 保存本集實際生成的素材。每一版試片及其送件、驗收資料放在 `takes/<鏡號>/<版本>/`。同一次送件跨多鏡的原始回執放在 `batch-evidence/`。

只有劇本、闡述或表演稿時，保留原稿位置即可，不建立 `storyboard/`。電影以全片原場號寫作；轉入分鏡時，可把每個完整分幕檔對應一個製作單位。`EPxx` 只用於製作目錄與任務編號，`documents.script.file` 指向該幕原檔，`plan[].source_scene` 填原場號（如 `"12"`）。闡述、表演稿和交付範圍標明幕與場，不改電影劇本為分集格式。劇集照實際集數對應，不把 A/B 故事拆成兩集。兩者均可不建短集 `series.json`。

## 建置與重建

需要建立分鏡設定時，從專案根目錄執行下列指令，將 `<插件安裝目錄>` 換成實際路徑。

```bash
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" --init .
```

新專案會建立 `storyboard/shared/bible.json`，並寫入 `project.video_mode: "t2v"`（全能參考）。接著填入專案參數、角色與場景。若已經有共用或平面設定檔，指令會顯示沿用的檔案路徑。

第一次或共用設定變更時，建置共用表；之後按集建置。以下命令假設工作目錄在專案根，腳本可用插件內的完整路徑執行。

```text
node "<插件安裝目錄>/shared/scripts/production_preflight.mjs" storyboard/shared/bible.json
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json
node "<插件安裝目錄>/shared/scripts/write_director_treatment.mjs" storyboard/episodes/EP01/source/EP01-director-treatment.json
node "<插件安裝目錄>/shared/scripts/production_preflight.mjs" storyboard/shared/bible.json EP01
node "<插件安裝目錄>/shared/scripts/build_storyboard.mjs" storyboard/shared/bible.json storyboard/episodes/EP01/source/EP01.json --workbench
```

共用設定表、資產表和全劇工作台寫到 `storyboard/shared/out/`。單集的分鏡表、逐鏡 CSV、字幕和 `production/EP01.json` 寫到該集的 `out/`。單集建置不會改寫共用表。填了 `tool_profile` 時，該集另外匯出自己的設定表與工具資產表。可只給 `shared/bible.json` 並加 `--workbench-only` 刷新全劇工作台。草稿用 `--partial`，放在該集的 `out/drafts/EP01/`。需要核對附件時用 `--check-only --workbench`。

既有平面目錄仍可用原命令建置，像是 `storyboard/bible.json` 與 `storyboard/EP01.json` 同層的專案。搬移既有分鏡時，先把有手填欄的原 CSV 和備份一併帶到對應匯出目錄，更新工作台文件與媒體路徑後再重建。
