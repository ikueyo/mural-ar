# Mural Quest 關卡資料格式 v1

互動學習網站（`index.html`）和編輯器（`editor.html`）共用這份格式。播放器讀 `project.json` 就能跑。
v0 的 `onTap` 仍然支援；編輯器開啟時會自動轉成 v1 的規則。

## 檔案結構

```
projects/boai/
  project.json      ← 全部設定
  bg.jpg            ← 乾淨的背景圖（決定畫布尺寸）
  objects/*.png     ← 物件圖（建議：跟背景同尺寸的透明 PNG，物件留在原位）
  anims/*.webp      ← 去背動畫（GIF／APNG／動態 WebP）
  audio/*.mp3       ← 選用：真人錄音
  scan/             ← 掃描進入用的辨識圖與 targets.mind
```

## project.json 的區塊

| 區塊 | 用途 |
|---|---|
| `canvas` | 背景圖與尺寸 |
| `objects` | 壁畫上的物件與按鈕（陣列順序＝前後疊放，越後面越上層） |
| `variables` | 變數：`{ "name": "找到的猴子", "initial": 0, "show": true, "icon": "🐒", "label": "猴子" }`（`show` 會顯示在畫面上方的計分欄） |
| `rules` | 整面壁畫隨時有效的互動規則 |
| `landmarks` | 地標（地圖上的「站」） |
| `levels` | 關卡與步驟 |
| `entry` | 進入方式：`targets` 辨識檔、`targetCount` 辨識圖張數 |

## 物件 objects

```json
{ "id": "monkey_1", "kind": "image", "image": "objects/monkey_1.png",
  "label": { "zh": "台灣獼猴", "en": "monkey" },
  "x": 840, "y": 798, "w": 84, "h": 109,
  "visible": true, "locked": false, "idle": "wiggle",
  "costumes": [{ "name": "揮手", "image": "objects/monkey_1_2.png" }],
  "anim": { "image": "anims/monkey_1.webp", "duration": 1600, "loop": false } }
```

- **圖片位置**：圖片跟背景同尺寸時，會自動裁掉透明邊並放回原位；`x, y, w, h` 會覆蓋位置與大小（編輯器拖曳後會寫入）。
- **`idle`**：平常的小動作，可選 `breathe` 呼吸、`sway` 搖擺、`float` 漂浮、`twinkle` 閃爍、`wiggle` 偶爾扭一下。
- **`costumes`**：同一個物件的其他樣子，用動作「換造型」切換。
- **`anim`**：去背動畫。按下去之後從第一格播放，`duration` 毫秒後換回靜止圖；`loop: true` 則一直循環。

熱點物件（不需要圖片，直接在壁畫上畫一塊可點的區域）：

```json
{ "id": "hot_85", "kind": "hotspot", "x": 1442, "y": 197, "w": 130, "h": 300,
  "shape": "rect", "look": "none", "label": { "zh": "85 大樓", "en": "85 Sky Tower" } }
```

`shape`：`ellipse` 圓形、`rect` 方形；`look`：`none` 隱形、`pulse` 閃爍的點、`outline` 虛線外框。

按鈕物件：

```json
{ "id": "btn_mikan", "kind": "button", "x": 150, "y": 1080, "w": 330, "h": 110,
  "button": { "text": "🔊 聽站長說", "bg": "#1b2440", "color": "#ffffff", "size": 44, "radius": 30 } }
```

## 文字裡插入變數

訊息、說英文、題目、按鈕文字、填空句子裡寫 `{變數名稱}`，就會顯示目前的數值，變數改變時畫面會即時更新。
例如：`"已經找到 {找到的猴子} 隻猴子！"`。

## 互動規則 rules

每條規則都是「**當**（事件）**，如果**（條件全部成立）**，就**（依序做動作）」：

```json
{ "name": "找到第一隻猴子",
  "when": { "event": "tap", "target": "monkey_1" },
  "if":   [ { "kind": "taps", "target": "monkey_1", "op": "==", "value": 1 } ],
  "do":   [ { "do": "effect", "target": "monkey_1", "preset": "bounce", "parallel": true },
            { "do": "addVar", "var": "找到的猴子", "value": 1 },
            { "do": "message", "text": "找到一隻猴子！" } ] }
```

**事件 `when.event`**

| 事件 | 說明 |
|---|---|
| `tap` | 點了某個物件或按鈕（`target` 填物件代號） |
| `enter` | 進入壁畫時 |
| `levelStart` | 開始某一關時（`target` 填關卡代號） |
| `stepStart` | 這一步開始時（只用在步驟的規則裡） |
| `varChange` | 某個變數改變時（`target` 填變數名稱） |

**條件 `if`**：全部成立才執行，沒有條件就一定執行。

| kind | 欄位 | 說明 |
|---|---|---|
| `var` | `var`、`op`、`value` | 比較變數 |
| `visible` | `target`、`value`（true / false） | 物件正在顯示，或已經隱藏 |
| `taps` | `target`、`op`、`value` | 物件被點過幾次（這一次也算進去） |
| `costume` | `target`、`value` | 物件目前的造型（`default` 是原本的樣子） |

`op` 可以是 `==`、`!=`、`>`、`>=`、`<`、`<=`。

**動作 `do`**：依序執行，每個動作都會等前一個做完；加上 `"parallel": true` 的動作則跟下一個同時進行。`ms` 是毫秒。

| do | 欄位 | 說明 |
|---|---|---|
| `move` | `target`、`x`、`y`、`ms` | 移動到某個位置（物件左上角） |
| `moveBy` | `target`、`dx`、`dy`、`ms` | 往某個方向移動 |
| `path` | `target`、`points`、`ms` | 沿著路徑移動（`points` 是相對起點的偏移 `[[0,0],[-100,30],[0,0]]`） |
| `hide`、`show`、`toggle` | `target`、`ms` | 消失、出現、切換（`ms` 是淡入淡出的時間） |
| `effect` | `target`、`preset`、`ms` | 特效：`shake` 晃動、`bounce` 彈跳、`wiggle` 扭動、`spin` 旋轉、`flip` 翻轉、`pulse` 放大縮小、`glow` 發光、`roar` 吼叫 |
| `anim`、`stopAnim` | `target`、`loop` | 播放或停止去背動畫 |
| `costume` | `target`、`name` | 換造型 |
| `reset` | `target` | 回到原位、原本的顯示狀態與造型 |
| `say` | `text`、`audio` | 說英文（有錄音檔就播錄音，沒有就用 iPad 內建語音） |
| `sound` | `name` | 音效：`ding`、`buzz`、`bell`、`chime`、`roar`、`stamp` |
| `message` | `text` | 跳出一段訊息 |
| `setVar`、`addVar` | `var`、`value` | 設定變數、對變數做加減 |
| `wait` | `ms` | 等待 |
| `completeStep` | — | 完成目前這一步 |

## 地標 landmarks

```json
{ "id": "pagoda", "name": { "zh": "龍虎塔", "en": "Dragon and Tiger Pagodas" },
  "objects": ["dragon", "tiger", "pagoda_left", "pagoda_right"], "level": "lv_pagoda", "marker": [880, 790] }
```

點地標時，畫面會放大到這些物件所在的範圍。`marker`（選填）用來自訂地圖上標記的位置。

## 關卡 levels

```json
{ "id": "lv_monkeys", "landmark": "monkeys", "title": { "zh": "找找台灣獼猴", "en": "Find the Monkeys" },
  "unlock": ["lv_pagoda", "lv_rail"], "reward": { "stamp": true, "word": "Kaohsiung" }, "steps": [ ... ] }
```

`unlock` 列出要先完成的關卡；過關後會得到 `reward.word` 這個單字。

### 步驟種類

| type | 學生要做的事 | 完成條件 |
|---|---|---|
| `explore` | 在數位壁畫上點點看 | 點過 `require` 列出的物件 |
| `choice` | 單選題 | 選到 `answer` |
| `wall` | 走到真實壁畫前觀察，回來作答（`input`：`number`、`choice`、`text`） | 符合 `answer`；`answer` 是 null 時任何答案都算對 |
| `drag` | 把英文單字拖到壁畫裡對應的物件上 | `pairs` 全部配對正確 |
| `speak` | 跟著唸並錄音 | 錄完音 |
| `hotspot` | 在數位壁畫上找出 `targets` 列出的物件或熱點（點錯會提示，錯 3 次顯示 `hint`） | `mode: "all"` 全部找到；`"any"` 找到一個 |
| `order` | 把 `items` 排成正確順序（`items` 的原本順序就是答案，學生看到的是打亂的） | 順序全對 |
| `fill` | 用字卡填完 `text` 裡的 `___` 空格（`answers` 照空格順序；`bank` 是字卡，空白就用答案） | 全部填對 |
| `memory` | 記憶翻牌：`pairs` 每一對是 `[物件代號, 英文字卡]` | 全部配對 |
| `photo` | 走到牆前用 iPad 拍照（照片存在那台 iPad，集章頁看得到） | 拍好照片 |
| `scan` | 走到牆前掃描第 `target` 張辨識圖（從 0 開始） | 掃到指定的圖 |
| `custom` | 由這一步的 `rules` 決定互動 | `done` 條件全部成立，或執行動作 `completeStep` |

每一步都可以加上 `hint`（提示）和 `feedback`（答對、答錯時說的話）。`custom` 步驟還可以用 `highlight` 讓指定的物件發光提示。

## 關卡包（.zip）

編輯器的「⬇ 關卡包」會把一關打包，給其他專案匯入：

```
levelpack.json   ← { format: "mural-levelpack/1", canvas, level, landmark, objects, rules, variables }
objects/…        ← 用到的物件圖
anims/…          ← 用到的去背動畫
```

匯入時，代號和現有專案重複的物件會自動改名，關卡裡的參照也會一起改。
