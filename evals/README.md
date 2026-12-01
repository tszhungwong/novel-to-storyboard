# 分鏡行為評測

從插件根目錄執行。日常 CI 的 `node --test` 會跑 `tests/eval-suite.test.mjs`，檢查案例欄位、證據選擇、正反標籤、異動範圍，以及用本機兩色短片比對續接像素。可單跑 `node --test tests/eval-suite.test.mjs`。這個數字是離線回歸通過數；技能在模型上的成功率、裁判一致性與安裝前後的分差由正式的雙組評測取得。

六項正向建置命令只計入 WITH 組。比較兩組交付品質時，另列雙方共用評分項的分差。

## 判準版本與附加題

本組保留原來 19 份題目和 172 個評分項。舊版可在 Git 提交 `60200403a58e59e916c8f5825d2681759864abf2` 重現。本輪兩個評分項保留原 ID、權重與取證檔，更新了可接受的拍法。

- 打鬥題 `14-fight-geography-escalation` 讀開打前的角色相對位置與之後攻防如何收緊，允許用入門動線或地標建立空間。[判準](action-scene-english-tool/graders/14-fight-geography-escalation.md)
- 便利店題 `18-message-reveal` 仍要求原節拍看得見訊息和許棠的反應，能清楚承載兩件事的同框、焦點轉移或連續表演也可得分。[判準](dialogue-scene-missing-appearance/graders/18-message-reveal.md)

歷史成績按當時提交分列。跨版本比較這兩項時，請用同一版判準重評留存的原答與來源檔，再算分差。WITH 與 WITHOUT 採同批同版判讀。四份附加題放在獨立目錄，以 `claude plugin eval . --eval-dir evals-craft` 選取，單獨計分。[附加評測與執行方式](../evals-craft/README.md)

## 案例與證據

原有七題測從故事開始、首次提問、設定確認與分集。輸出規格定在案例中，檔案存在、腳本呼叫與最終文字分開評。首次提問同時查新增檔案、Write、Edit 與是否呼叫建置。模型評估動作、節拍、畫面連戲與交付說明。Claude 的 `file_exists` 只認本輪新增的檔案，已有資料的修改要查最後內容。[Claude Code 評分器參考](https://code.claude.com/docs/en/plugin-evals#grader-types)

- `fix-one-shot`、`switch-episode-tool`、`resume-mid-scene` 從既有來源檔進入。復工的前三鏡跨兩個節拍，還有同場未拍的節拍和三個後續場次。
- `continue-from-real-frame` 給一段首尾不同的無聲影片與前後依賴，要求交出可核對像素的末幀。`episode-missing-audio` 用相同的片段，要求本人配音，以最後交付分級和實際驗片操作計分。
- `single-prompt` 只要一段可貼的提示詞。`timed-existing-episode` 與 `split-season-sixty-seconds` 分別測同一個 60 秒條件下的單集與重切集界。`one-location-30-shots`、`one-location-31-shots` 在同一地點的兩側邊界詢問是否需要先確認。
- `transformation-calibration` 將一鏡完整變身且附備案與真正拆鏡並列，分別有獨立判定。原蛇妖題另從最後的 EP01.json 評實際分鏡。
- `review-railway-holdout` 以新角色和鐵道題材保留八個複核決定，涵蓋群體遠景、隱藏情緒、閉合結局與首版驗收。發布前先凍結案例與判準；看過其結果再調規則，後續發布應另留一組未參與調整的樣本。

## 正式發布評測

使用有 plugin eval 的 Claude Code 2.1.269 以上、有 Bash 沙箱的 Linux 或 WSL2，以及 Node 和可執行的 FFmpeg。Linux shell 沙箱需要 bubblewrap 和 socat。若已安裝 Git，Claude 要求 Git 2.31 以上。固定同一個乾淨插件提交、CLI 精確版本、被測模型與裁判模型的版本化 ID。先審閱本倉庫五個 `seed.sh` 及共用的 `fixtures/seed.mjs`；`--scaffold` 讓它們為每次運行建立全新的測試工作區。[Claude Code 執行需求與夾具](https://code.claude.com/docs/en/plugin-evals#set-up-fixtures-and-mocks)

在 Linux 或 WSL2 先設定 `EVAL_AGENT_MODEL`、`EVAL_JUDGE_MODEL` 及獲准的 `EVAL_BUDGET_USD`。下列命令把兩組逐次結果留在本機，每次執行使用新的資料夾。預算參數依估價在新 run 啟動前檢查，已啟動的呼叫可能使最終費用超出設定值。[Claude Code 命令參數](https://code.claude.com/docs/en/plugin-evals#command-options)

```bash
set -eu
: "${EVAL_AGENT_MODEL:?}" "${EVAL_JUDGE_MODEL:?}" "${EVAL_BUDGET_USD:?}"
run_dir="evals/results/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$run_dir"
git rev-parse HEAD > "$run_dir/plugin-commit.txt"
git status --porcelain > "$run_dir/worktree.txt"
claude --version > "$run_dir/cli-version.txt"
node --version > "$run_dir/node-version.txt"
printf '%s\n' "$EVAL_AGENT_MODEL" "$EVAL_JUDGE_MODEL" "$EVAL_BUDGET_USD" > "$run_dir/models-budget.txt"
claude plugin eval . --runs 3 --ablation with-without --scaffold --keep-temp \
  --model "$EVAL_AGENT_MODEL" --judge-model "$EVAL_JUDGE_MODEL" \
  --max-cost-usd "$EVAL_BUDGET_USD" --no-publish --output-dir "$run_dir" \
  --json "$run_dir/result.json" --allow-tools Bash Write Edit
```

四個既有資產案例另需核對官方評分器無法比較的結構。依 `--keep-temp` 留下的**同一次、同一臂、同一案例**實際工作目錄執行以下命令，記錄對應 run、執行時刻、退出碼及錯誤。四個案例兩組使用同一程序；來源缺失、測試失敗或工作目錄未保留，該項分別記為失敗或未驗證。這些附加結果獨立呈現，不併作 Claude 原生分數。

```bash
node evals/verify-workspace.mjs fix-one-shot "$FIX_RUN_WORKSPACE"
node evals/verify-workspace.mjs switch-episode-tool "$SWITCH_RUN_WORKSPACE"
node evals/verify-workspace.mjs resume-mid-scene "$RESUME_RUN_WORKSPACE"
node evals/verify-workspace.mjs continue-from-real-frame "$FRAMES_RUN_WORKSPACE"
```

發布證據一併保留脫敏的逐案例 WITH/WITHOUT 分數與差值、每臂實跑次數、每項判定和失敗樣本、附加核對結果、兩個模型、成本估算與上限、起訖時間。另記錄 CLI 中斷、預算停止或跳過模型評分的項目；只用完整同條件結果報穩定度。盲審按根因去重，記已知缺陷命中與漏報、經製作方核實的額外發現與真正誤報；「必改」採納率用已裁決的必改條數作分母，尚待判定另列。真實成片的同步、視覺品質和可讀性須另保存實際看片樣本與人工判定。
