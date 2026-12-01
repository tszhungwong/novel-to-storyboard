# 分鏡剪接與拍法附加評測

四題共 16 個評分項。每題讓製作者對照同一項交付在不同條件下的做法。回答直接交在最後一則訊息，裁判按稿面證據判斷，接受等效的運鏡、措辭與作業方式。

| 盲題 | 審什麼 | 項數 |
|---|---|---:|
| [天象儀校準](dome-splice/prompt.md) | 96 格與只能錄 144 或 192 格的兩套設備，保首尾相接、原速手部動作、同期台詞 | 2 |
| [小劇場試音](radio-take/prompt.md) | 原生對白與音效、本人後配配合原生音效、跨鏡廣播的母帶交接 | 3 |
| [攝影檔案室](paper-vault/prompt.md) | 道具與門把的合理省略／相鄰格跳動，首尾定格、運鏡落點與既有剪接說明 | 5 |
| [船模賽](model-regatta/prompt.md) | 三對可用與須改的片段，分辨空間能否定位、問答目光指向、聽者選擇是否可見 | 6 |

## 跑正式對照

從插件根目錄執行，使用支援 `--eval-dir` 的 Claude Code。請先在環境設定本次兩個模型的版本化 ID 與預算上限。這組只讀技能並以最後回覆評分，無需建置腳本或種子檔。原套件的 19 題和本組各有自己的分母。[Claude Code 的評測目錄與命令](https://code.claude.com/docs/en/plugin-evals#use-a-different-eval-directory)

```bash
set -eu
: "${EVAL_AGENT_MODEL:?}" "${EVAL_JUDGE_MODEL:?}" "${EVAL_BUDGET_USD:?}"
run_dir="evals-craft/results/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p evals-craft/results
mkdir "$run_dir"
git rev-parse HEAD > "$run_dir/plugin-commit.txt"
git status --porcelain > "$run_dir/worktree.txt"
claude --version > "$run_dir/cli-version.txt"
printf '%s\n' "$EVAL_AGENT_MODEL" "$EVAL_JUDGE_MODEL" "$EVAL_BUDGET_USD" > "$run_dir/models-budget.txt"
claude plugin eval . --eval-dir evals-craft --runs 3 --ablation with-without \
  --model "$EVAL_AGENT_MODEL" --judge-model "$EVAL_JUDGE_MODEL" \
  --max-cost-usd "$EVAL_BUDGET_USD" --no-publish --keep-temp \
  --output-dir "$run_dir" --json "$run_dir/result.json"
```

以同一次執行、同一題、同一版判準的兩臂比較，保留各項理由、兩臂次數、模型、費用和起訖時間。另列可用提案被誤退、無法拍成的提案被放行的項目，例如 J4 和 H3 可以分別失分。模型未回覆、裁判被跳過或預算中斷時保留未完成狀態。實際口型與音畫同步需要看片驗收。

## 獨立盲答與離線核對

把各題 `prompt.md` 正文及本輪指定版本的技能交給答題者。評分鍵留給另一位審閱者，等原答凍結後，再逐項讀同題的 `graders/*.md`。有無插件的正式對照依上節執行；單次盲答可另外留下如下紀錄。命令從插件根目錄執行，所有文字檔用 UTF-8。

```bash
node evals-craft/review.mjs sheet radio-take answer.md review.json
# 審閱者按 radio-take/graders 逐項填好 review.json
node evals-craft/review.mjs score answer.md review.json
```

`reviewer` 填判讀人；每項 `status` 填 `pass`、`fail` 或 `pending`。`quote` 引錄原答，`reason` 說明引文如何滿足或違反該項條件。整項根本漏答時可留空引文，另填 `omission` 寫清缺什麼。工具核對題目、評分鍵及原答的 SHA-256、逐項引文與分母；影像能否交付由審閱者按情境判斷。退出碼 0 代表全項獲判通過，1 代表已判完且有失分，2 代表仍有待判，3 代表來源或證據格式有誤。保留原答、填妥的判讀表和工具輸出，就能重算同一筆結果。

天象儀的留料區間可直接逐格算。區間含首尾，單獨在停留段後加 `@成片格數` 表示重定時。這個核對只驗輸入的剪接單，實際接鏡和同期聲仍要回看片段。

```bash
node evals-craft/check-splice.mjs north 0-95
node evals-craft/check-splice.mjs south 0-71 120-143
node evals-craft/check-splice.mjs south 0-47 48-119@24 120-143
node --test tests/craft-eval.test.mjs
```
