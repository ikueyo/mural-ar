# 關卡資料格式 v0（草案）

互動學習網站和之後的編輯器共用這一份格式。播放器讀 `project.json` 就能跑，編輯器產生的也是同一份檔案。

## 檔案結構

```
project/
  project.json          ← 全部設定都在這裡
  bg.jpg                ← 乾淨的背景圖（JPG 或 PNG 都可以）
  objects/*.png         ← 物件：和背景同尺寸的透明 PNG，物件留在原位
  audio/*.mp3           ← 選用：真人錄音，沒有就用 iPad 內建語音
  scan/targets.mind     ← 掃描進入用的辨識檔（scan/*.png 是辨識圖）
```

## project.json 的五個區塊

| 區塊 | 用途 |
|---|---|
| `canvas` | 背景圖與尺寸（像素） |
| `objects` | 數位壁畫上每個可互動的物件：圖檔、中英名稱、平常的小動作、點下去的反應 |
| `landmarks` | 把物件分組成地標，是開放地圖上可以選的「站」 |
| `levels` | 每個地標的關卡，由一連串「步驟」組成 |
| `entry` | 進入方式（v0：掃描壁畫一次就進入）：`targets` 辨識檔、`targetCount` 辨識圖張數 |

## 物件 objects

```json
{ "id": "dragon", "image": "objects/dragon.png",
  "label": { "zh": "龍", "en": "dragon" },
  "idle": "breathe",
  "onTap": [
    { "do": "animate", "preset": "roar" },
    { "do": "say", "text": "Roar! I am a dragon.", "audio": "audio/dragon.mp3" }
  ] }
```

- **點擊判定**：用 PNG 的透明度判斷，點到物件「有顏色的地方」才算點到，不必另外畫範圍。
- **`idle` 平常的小動作**：`none`、`breathe` 呼吸、`sway` 搖擺、`float` 漂浮、`twinkle` 閃爍。
- **`onTap` 點擊反應**，可以串好幾個：
  - `animate`：預設動作 `roar`、`bounce`、`wiggle`、`spin`、`drive`（沿 `path` 移動）、`glow`
  - `say`：說一句英文
  - `card`：跳出資訊卡（標題、說明、圖片）
  - `sound`：音效

## 地標 landmarks

```json
{ "id": "pagoda", "name": { "zh": "龍虎塔", "en": "Dragon and Tiger Pagodas" },
  "objects": ["dragon", "tiger", "pagoda_left", "pagoda_right"],
  "level": "lv_pagoda" }
```

點地標時，畫面會自動放大到這些物件所在的範圍，接著開始關卡。

- `marker`（選用）：`[x, y]` 像素座標，自訂地圖上標記的位置；沒寫就放在物件範圍的正上方。

## 關卡 levels

```json
{ "id": "lv_pagoda", "landmark": "pagoda",
  "title": { "zh": "龍虎塔的吼聲", "en": "Roar at the Pagodas" },
  "unlock": [],
  "reward": { "stamp": true, "word": "dragon" },
  "steps": [ ... ] }
```

- `unlock`：要先完成哪些關卡才會開放。空的代表一開始就能玩。
- `reward.word`：v0 只用來蓋章；之後做「密室逃脫」時，就是組成通關密語的單字。

### v0 的五種步驟

| type | 學生要做的事 | 完成條件 |
|---|---|---|
| `explore` | 在數位壁畫上點點看 | 點過 `require` 列出的物件 |
| `choice` | 單選題（文字或圖片選項） | 選到 `answer` |
| `wall` | **走到真實壁畫前觀察**，回來輸入答案 | 輸入的數字或文字符合 `answer` |
| `drag` | 把物件拖到對應的單字上 | 每一組 `pairs` 都配對正確 |
| `speak` | 跟著唸英文並錄音 | 錄完音（不自動評分） |

每個步驟都可以加上 `hint`（提示）和 `feedback`（答對、答錯時顯示的話）。

## 完整範例

見 `projects/boai/project.json`：龍虎塔、輕軌、找獼猴三關。

## 刻意不做的（v0）

- 動畫時間軸編輯：只用預設動作
- 複雜條件流程：只有「完成 A 才解鎖 B」
- 自動語音評分：iPad 離線時無法使用
- 掃描當答題動作：等 v0 穩定後再加（`type: "scan"`）
