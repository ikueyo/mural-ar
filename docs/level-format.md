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
  models/*.glb      ← 選用：導覽角色的 3D 模型（含骨架動作）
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
| `guide` | 選用：導覽角色（見下方「導覽角色 guide」） |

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
| `levelDone` | 過關時：蓋完章、回到壁畫後（`target` 填關卡代號，空白＝任何關卡）。可搭配條件 `stars`（這次過關的星星）、`levelsDone`（已完成的關卡數） |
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
| `guideSay` | `text`、`zh`、`motion`、`point`、`audio`、`speak` | 導覽角色跳出來說話：`text` 英文（會唸出來）、`zh` 中文字幕、`motion` 動作（`talk` 說話、`wave` 揮手、`point` 指向、`cheer` 歡呼、`think` 想一想、`nod` 點頭、`jump` 跳躍、`fall` 落下、`spin` 轉一圈）、`point` 說話時指著哪個物件（物件會發光）；`speak: false` 不唸 |
| `guideIn`、`guideOut` | — | 導覽角色跳出來／回到壁畫 |
| `setVar`、`addVar` | `var`、`value` | 設定變數、對變數做加減 |
| `wait` | `ms` | 等待 |
| `completeStep` | — | 完成目前這一步 |

## 導覽角色 guide

壁畫裡的某個角色（例如貓站長）可以「跳出畫面」，站在畫面角落當小幫手：

```json
"guide": {
  "object": "mikan",                         // 哪個物件當導覽角色（要是去背圖物件）
  "name": { "zh": "貓站長", "en": "Station Master Mikan" },
  "dock": "left",                            // 站在左下角 left／右下角 right
  "size": 46,                                // 大小：畫面高度的 %
  "leave": "hide",                           // 跳出後壁畫原位：hide 變空（背景要乾淨）、ghost 留下淡淡的影子
  "returnAfter": 6,                          // 說完幾秒後回壁畫（0 = 不回去）；stay 時＝幾秒後收起泡泡
  "stay": true,                              // 進入壁畫就跳出來，一直站在畫面上（點到牠身體才算點站長，透明處可點到後面的壁畫）
  "autoHint": 2,                             // 關卡中答錯幾次就自動出來說這一步的提示（0 = 關閉）
  "greet": { "text": "Hi! I'm Station Master Mikan.", "zh": "嗨！我是貓站長。", "motion": "wave" },
  "model": "models/mikan.glb",               // 選用：3D 模型
  "modelYaw": 0,                             // 3D 模型轉向（度）
  "look": "normal",                          // 3D 著色：normal 一般、toon 卡通
  "clips": { "wave": "Armature|Hello" }      // 選用：手動指定動作對應；沒填就依名稱自動找
}
```

- 學生點導覽角色（在壁畫裡或跳出來後都可以）：規則裡有「點擊這個物件」的規則就照規則；沒有的話，關卡中會說這一步的 `hint`，地圖上會提醒下一關
- 關卡步驟按「💡 提示」時，導覽角色也會出來說
- 學生開始點壁畫時，導覽角色沒在說話就會先回壁畫，不擋畫面
- 3D 模型的動作名稱只要含有 `idle`、`talk`、`wave`、`point`、`cheer`／`jump`、`think`、`nod` 等字就會自動對應；
  模型高度、位置會自動調整（統一縮放成同樣高度、腳踩在底部）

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

### 關卡裡的導覽角色

- `level.guideHome: true`：這一關導覽角色回到壁畫裡（2D），說話時在壁畫上原位冒泡泡；離開這關後，若 `guide.stay` 就再跳出來。
- 開啟關卡時壁畫不拉近，整面放進面板旁的空間；`guide.stay` 且橫放時壁畫靠上，下方空間留給導覽角色站。

### 地標標籤大小

- `canvas.markerSize`：所有地標標籤的大小（%，預設 100）。
- `landmark.markerSize`：個別地標的標籤大小（%），有設定就優先。
- 學生畫面上標籤是固定的螢幕大小；編輯器會照「螢幕」選單（平板／電腦）換算成實際比例顯示。

### 導覽角色動作預覽

`tools/pose_preview.html`：用瀏覽器開啟（需經由網頁伺服器），會列出每個動作在不同進度的樣子，調整動作時用來檢查有沒有破圖。可加 `?m=jump,fall` 只看部分動作、`?model=...` 換模型。

## 遊戲機制（2026-12 新增）

### 答對／答錯事件

規則的 `when.event` 可以是 `right`（答對時）或 `wrong`（答錯時），`target` 填關卡 id 只在那一關觸發，空白＝任何關卡。
要限定某一步：把規則放在那一步的 `rules`（任何步驟類型都可以有 `rules`，只在那一步有效）。

```json
{ "type": "choice", "prompt": "The bridge can ___.", "options": ["turn", "fly"], "answer": "turn",
  "rules": [{ "when": { "event": "right" }, "do": [{ "do": "effect", "target": "bridge", "preset": "spin" }] }] }
```

連續答對 3 題以上會出現 Combo 飄字與彩帶，答錯歸零。

### 限時

`choice`、`wall`、`drag`、`hotspot`、`order`、`fill`、`memory` 可以加 `"seconds": 10`：畫面上方出現倒數條，時間到算答錯一次，這一步重來。

### 貓站長說話 `guide`

站長（3D）跳出來，依序說完每一句才能按「下一步」；`guideHome` 的關卡，離開這一步時站長自動回到壁畫裡。

```json
{ "type": "guide", "prompt": "",
  "lines": [ { "text": "Welcome to the MRT!", "zh": "歡迎來到捷運站！", "motion": "wave", "point": "", "audio": "audio/L1-01.m4a" } ] }
```

### 聽指令快點 `listenTap`

```json
{ "type": "listenTap", "prompt": "Listen and tap!", "mode": "normal", "seconds": 5, "pass": 4, "speedUp": true,
  "rounds": [ { "text": "Tap the red bus!", "target": "bus", "audio": "audio/32-tap-bus.mp3" }, … ] }
```

- `mode`: `normal`，或 `simon`（Mikan says：一般回合句子以 Mikan says 開頭；`"trap": true` 的回合不能點，時間到才算對）。
- `seconds` 每回合秒數（預設 5）；`speedUp` 每回合少 12%；`pass` 過關要答對幾回合（預設 6 成）；`shuffle: false` 不打亂順序；`showText: true` 同時顯示英文字。
- 遊戲進行中，點壁畫只算作答，不會觸發壁畫上的說話規則。

### 星星、金色車票、挑戰模式

- 星星依這一關答錯次數：0 次 ★★★、1～2 次 ★★、3 次以上 ★（時間到也算答錯）。存在 `progress.stars`；挑戰模式存在 `progress.challenge`。
- 每一關都拿到 ★★★（一般或挑戰都算），集章頁顯示 🎫 金色車票，第一次拿到時有特別的過關動畫。
- 關卡加 `"challenge": { "enabled": true, "seconds": 10, "noZh": true, "noHint": true }`：過關後點地標可選「🔥 挑戰模式」。挑戰模式每題限時 `seconds` 秒、題目只留英文（`noZh`）、不給提示（`noHint`）、選項打亂；`listenTap` 秒數變 7 成並逐回合加速。

## 使用kokoro生成語音（`tts`）

編輯器「導覽」分頁可以把英文句子用 Kokoro（開源 AI 語音，在編輯器的瀏覽器裡執行）或 ElevenLabs（雲端，要金鑰）產生成 mp3，存成 `audio/tts-xxxxxxxx.mp3`，填進該句的 `audio`。學生端只是播放 mp3，離線也能用。

```json
"tts": { "guideVoice": "af_bella", "guideSpeed": 1, "voice": "af_heart", "speed": 0.9, "lexicon": "Shoushan = Show shan" }
```

- `guideVoice`／`guideSpeed`：貓站長說的話（打招呼、導覽角色說話、貓站長說話步驟、聽指令快點的回合）
- `voice`／`speed`：其他（說英文動作、朗讀示範、聽力題）
- `lexicon`：唸法對照，每行「原文 = 唸法」，只影響產生的語音
- `engine`：`kokoro`（預設）或 `eleven`（ElevenLabs）
- ElevenLabs：`elModel`（例如 `eleven_v3`）；貓站長 `elGuideVoice`（聲音 ID）／`elGuideTag`（語氣標籤，例如 `[excited]`，只有 v3／v4 模型會用，畫面上不顯示）／`elGuideStability`（0、0.5、1）／`elGuideSpeed`；其他 `elVoice`／`elTag`／`elStability`／`elSpeed`。**金鑰只暫存在編輯器畫面的記憶體**，不寫進專案、不存進瀏覽器
- ElevenLabs 產生的檔案叫 `audio/tts-el-xxxxxxxx.mp3`；專案裡有這種檔案時，學生端「集章總覽」會顯示出處（免費方案的規定）
- 含 `{變數}` 的句子不能事先產生，播放時用 iPad 的電腦語音

