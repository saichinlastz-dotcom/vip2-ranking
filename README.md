# 同盟ランキング Webアプリ

個人戦力・競技場戦力のランキングと同盟対決（VS）ランキングを、週ごとの推移つきで表示する静的サイトです。GitHub Pages で無料公開します（誰でも閲覧できる設定です）。

## ファイル

| ファイル | 内容 |
|---|---|
| `index.html` / `style.css` / `app.js` | 画面 |
| `data.json` | 表示用データ（`build.mjs` が自動生成。手で編集しない） |
| `build.mjs` | `archive/` のCSVから `data.json` を作るスクリプト。最後に `build-pdf.mjs` も自動で実行する |
| `build-pdf.mjs` | ランキングのPDFを `pdf/` に、シーズン1のページ画像を `../assets/images/` に作るスクリプト（Edge か Chrome を使う） |
| `pdf/` | ランキングのPDF（自動生成。手で編集しない）。`pdf/index.json` にあるものだけ画面に「PDFで保存」ボタンが出る |
| `aliases.csv` | 改名・読み取りゆれの対応表（`別名,正式名`） |
| `departed.csv` | 脱退したメンバーの一覧（`アカウント名`） |
| `mail.html` / `mail.css` / `mail.js` | 同盟メール作成ページ（`mail.html`）。曜日を選び、今週変わる要素を直して件名・本文をコピーする |
| `mail-data.json` | メールのひな形（`build-mail.mjs` が `03_events/alliance-mail-daily.md` から自動生成。手で編集しない） |
| `build-mail.mjs` | `mail-data.json` を作るスクリプト |
| `volcano.html` / `doc.css` | 火山争奪戦の作戦ページ（`volcano.html` は `build-volcano.mjs` が `03_events/volcano-war.md` から自動生成。手で編集しない）。`doc.css` は読み物ページ用の追加スタイル |
| `build-volcano.mjs` | `volcano.html` を作るスクリプト。md の画像（`../assets/images/` のもの）は `img/` にコピーする |
| `img/` | 作戦ページの画像（`build-volcano.mjs` が自動でコピー。手で編集しない） |
| `season1.csv` | シーズン1の盟主（R5）とR4（`役職,アカウント名`）。変えるときはこのファイルを書き換えて `build.mjs` を実行する（画面からは変えられない） |

## 毎週の更新手順（毎週土曜 00:00 UTC / 09:00 JST 時点）

1. 個人戦力のスクショを `archive/personal-power/YYYYMMDD/` に置き、「個人戦力のランキングを作って」と頼む。
   競技場戦力も同じ日付で `archive/arena-power/YYYYMMDD/` に置いて頼む。
2. 同盟対決が終わったら、スクショを `archive/vs-ranking/YYYYMMDD-MMDD/` に置き、「同盟対決の結果をCSVにして」と頼む。
3. `lastz` フォルダで次を実行する。

   ```
   node web/build.mjs
   ```

   最後に `PDF: ○件作成しました` と出れば、PDFもできています（まだないPDFと、各ランキングの最新週だけを作ります）。続けて `画像: シーズン1を○枚作成しました` と出れば、シーズン1の画像もできています。

4. 「確認してほしい点」が出たら対応する。
   - 改名や読み取りゆれ → `aliases.csv` に1行追加して、もう一度実行する。
   - 脱退した人 → `departed.csv` に名前を1行追加して、もう一度実行する。
   - 戦力が急に変わった → CSVの読み取りミスでないか確認する。
5. 公開する（`web` フォルダで実行）。

   ```
   git add -A
   git commit -m "YYYY-MM-DD 更新"
   git push
   ```

   1〜2分でサイトに反映されます。

## 画面

各タブ（同盟全体を除く）の一番上に「自分の名前で探す」欄があり、候補をタップするとその人のページへ移ります。

| タブ | 内容 |
|---|---|
| 個人戦力 / 競技場戦力 | 週ごとのランキング表。その下に「推移をグラフで比べる」（折りたたみ。全員をグレーの点で表示し、選んだ3人まで色付きの線でつなぐ） |
| 同盟対決 | 週ごとのVSランキング表。その下に「推移をグラフで比べる」（同上） |
| 同盟全体 | 合計・平均戦力の推移、VS合計ポイントの推移、伸びたメンバーTOP5 |
| シーズン1 | 決算報酬の区分（盟主・コア・メイン・貢献）。**2026-12-28 確定**（個人戦力 12/26時点、VS集計 11/23週〜12/21週で締め切り。特別賞2件〈Maro167cm→ﾊﾟｲｾﾝ、xoxomm→인천이네〉。コアを譲ったR4は貢献、空いたメイン枠は次点に繰り上げ。締め切り後に脱退した人は `leftAfterClose` で区分の対象外にし、点数は確定時のまま）。総合点＝個人戦力順位点×0.4＋同盟対決順位点×0.6。設定は `build.mjs` の `SEASON1`（`final`・`special`）。データを追加しても区分は変わらない |
| メンバー個別 | 名前をタップすると表示。戦力・順位・VSポイントの推移と、シーズン1の区分（確定）。順位の推移には同盟対決の順位も重ねる（その週の最終日＝土曜の位置）。個人戦力・競技場戦力のグラフには同盟平均（その週のランキングに載っている全員の平均）をグレーの点線で重ねる。同盟対決ポイント（棒）にも同盟平均を点線で重ね、タップすると真ん中の順位の人（中央値）も出る |

## 同盟メール作成ページ

- URL: https://saichinlastz-dotcom.github.io/vip2-ranking/mail.html
- 曜日を指定して開くこともできます（例: `mail.html#土`）。指定しないと、11:00 JST より前ならその日、11:00 以降なら翌日のメールが開きます。
- 今週変わる要素（冒頭のお知らせ、同盟イベントの曜日・時刻・追加・なし、土曜の大統領府の攻守、追加の連絡）だけを直して、件名と本文をコピーします。
- 同盟イベントの基本の予定は、ひな形の「同盟イベントの基本の予定」の表です。ページで直した週ごとの予定は、その端末のブラウザ（localStorage）に週単位で保存されます。ほかの端末とは共有されず、過ぎた週の分は自動で消えます。
- 文面は `03_events/alliance-mail-daily.md` が元です。ひな形を直したら、`lastz` フォルダで次を実行してから公開します（公開の手順は上と同じ）。

  ```
  node web/build-mail.mjs
  ```

## 火山争奪戦の作戦ページ

- URL: https://saichinlastz-dotcom.github.io/vip2-ranking/volcano.html （ランキングのタブ「火山争奪戦」からも開けます）
- 文面は `03_events/volcano-war.md` が元です。md を直したら、`lastz` フォルダで次を実行してから公開します（公開の手順は上と同じ）。

  ```
  node web/build-volcano.mjs
  ```

- md の `TODO:` はページでは「未確定」の目印になります。「未確認事項」の章（TODO の一覧）はページに載せません。

## ランキングのPDF

- 個人戦力・競技場戦力・同盟対決は週ごと、シーズン1はその時点の区分を、それぞれ1ファイルずつ `pdf/` に作ります（例: `power-2026-12-05.pdf`、`vs-2026-11-30.pdf`、`season1-2026-12-05.pdf`）。
- シーズン1のPDFは3ページです（1ページ目＝基準と盟主・R4、2ページ目＝R3〜R1の1〜50位、3ページ目＝51位〜）。
- シーズン1は各ページのPNG画像も `assets/images/season1-ranking-日付-p1.png`〜`p3.png` に作ります（A4縦・2倍の解像度。Discordなどに貼る用）。画像は公開サイトには載りません。
- 画面の各ランキングの「PDFで保存」から、選んでいる週のPDFを落とせます。
- 過去の週のPDFは一度作ったら作り直しません。改名・脱退の修正を過去のPDFにも反映したいときは、次を実行します。

  ```
  node web/build-pdf.mjs --all
  ```

- PDFの見た目は、印刷用ページ（`index.html#/print/power/2026-12-05` など）と `style.css` の「印刷ページ」の部分で決まります。
- Edge / Chrome が見つからないときはPDFを作らずに終わります（ほかの更新には影響しません）。

## 名前の寄せ方

- 大文字と小文字、全角と半角、空白、アクセント記号の違いは自動で同じ人として扱います（例: `HaRu` と `H a R u`）。
- それ以外の違い（改名、`ERUNA` と `ERUMA` のような読み取りミス）は `aliases.csv` に書きます。

  ```
  別名,正式名
  ERUNA,ERUMA
  ```

- `aliases.csv` の別名は、空白の有無を区別して照合します（大文字小文字・全角半角・アクセント記号は区別しません）。たとえば `ERUM A,eru2` と書いても、空白のない `ERUMA` は別の人のままです。

- サイトに表示する名前は、最新の個人戦力データでの名前です。
- 同じ表に同じ名前が2人いるときは別人として扱います。上の行（順位が高い方）が本人で、2人目は「名前（2）」と表示します。
- 脱退した人は `departed.csv` に書きます。過去の記録は残り、その人のページに「脱退済み」と表示されます。番号付きの名前（例: `オリゴ糖（2）`）もそのまま書けます。

## 最初の公開手順（1回だけ）

1. 同盟用のGitHubアカウントを新しく作る。
2. GitHubで **Public** のリポジトリを作る（例: `vip2-ranking`）。READMEなどは追加しない。
3. `web` フォルダで次を実行する。

   ```
   git init -b main
   git add -A
   git commit -m "初回公開"
   git remote add origin https://github.com/saichinlastz-dotcom/vip2-ranking.git
   git push -u origin main
   ```

4. GitHubのリポジトリで **Settings → Pages** を開き、Source を「Deploy from a branch」、Branch を `main` / `/ (root)` にして保存する。
5. 数分後に `https://saichinlastz-dotcom.github.io/vip2-ranking/` で見られるようになります。

> Gitで管理するのは `web` フォルダだけです。`06_meetings/` や `07_members/`、スクショは公開されません。

## 手元で確認する（Docker）

Docker Desktop を起動し、`web` フォルダで実行します（`data.json` を読み込むため、`index.html` をダブルクリックで開いても表示されません）。

```
docker compose up -d   # 起動 → http://localhost:8080/
docker compose down    # 停止
```

ファイルを直したら、ブラウザを再読み込みするだけで反映されます。
