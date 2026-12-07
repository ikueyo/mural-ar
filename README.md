# 行健萬里路｜壁畫互動學習網站

博愛國小英語彈性課程「行健萬里路」的互動教材。
學生先掃描穿堂的高雄地標交通壁畫進入網站，接著在平板上的「數位壁畫」選地標闖關；
有些題目一定要走到真實壁畫前觀察才答得出來。平板大部分時間放在桌上操作，不必一直舉著。

- 純靜態網站（GitHub Pages），可離線使用的 PWA
- 進度與錄音只存在該台 iPad（IndexedDB），沒有後端
- 關卡內容全部寫在 `projects/boai/project.json`，格式說明見 [`docs/level-format.md`](docs/level-format.md)

## 上課流程

1. 在教室連網，Safari 打開網址 → 分享 → **加入主畫面**
2. 選組別 →「① 下載任務包」→ 看到 ✅
3. 到穿堂（可以沒網路）→「② 掃描壁畫，進入任務」→ 對準壁畫
4. 在數位壁畫上點 📍 選地標闖關；也可以先點畫裡的東西玩（會動、會說英文）
5. 每關由幾個步驟組成：點點看、單選、**到牆前觀察**、拖拉英文單字到物件上、朗讀錄音
6. 過關蓋章並拿到一個英文單字；「集章 📖」給老師看進度、播放錄音

老師測試時，首頁可以按「略過掃描」直接進入。

## 目前內容（測試版）

| 地標 | 關卡 | 步驟 |
|---|---|---|
| 龍虎塔 | 龍虎塔的吼聲 | 點龍和虎 → The tiger is ___ → 到牆前數屋簷 → 朗讀 |
| 輕軌與高鐵 | 搭車去旅行 | 點三種交通工具 → 拖英文名稱到車上 → 到牆前看巴士顏色 → 朗讀 |
| 躲貓貓的獼猴 | 找找台灣獼猴（前兩關完成才解鎖） | 到牆前數獼猴 → How many monkeys? → 朗讀 |

**素材是測試用的**：用 Gemini 重繪圖自動切出來，背景補洞處會糊，細節也和真實牆面不同。
正式版請換成老師自己去背的素材（規格見下）。部分「到牆前觀察」的答案還沒設定，要等正式素材確認。

## 換上正式素材

放進 `projects/boai/`：

- `bg.jpg`（或 png）：乾淨的背景圖
- `objects/*.png`：每個物件一張，**和背景同尺寸的透明 PNG，物件留在原位**，其他地方全透明。
  播放器會自動裁掉透明邊，並用透明度判斷點擊範圍
- 在 `project.json` 的 `objects` 列出每個物件（順序 = 前後疊放順序，越後面越上層），
  再到 `landmarks`、`levels` 設定地標和關卡

改了任何程式或素材，把 `js/app.js` 和 `sw.js` 裡的 `CACHE` 版本號一起加 1，iPad 才會重新下載任務包。

## 掃描進入用的辨識圖

`projects/boai/scan/` 放辨識圖（`station.png`、`pagoda.png`、`tram.png`），用以下指令編譯成 `targets.mind`：

```bash
npm install            # 只有第一次需要
npm run targets        # 需要 Python Playwright + Chrome
```

辨識圖要用**牆面實拍照片**裁切，才辨識得到真實壁畫。電腦打開 `targets.html` 可以顯示辨識圖，做桌面測試。

## 檔案結構

```
index.html / style.css       畫面
js/app.js                    流程：首頁、掃描、地圖、關卡、集章、任務包
js/project.js                讀 project.json、裁切透明邊、點擊判定
js/mural.js                  數位壁畫：縮放拖曳、點擊、地標標記、預設動畫
js/steps.js                  五種步驟
js/scan.js                   掃描進入（MindAR）
js/db.js / js/sfx.js         IndexedDB、音效與語音
projects/boai/               這面壁畫的內容與素材
docs/level-format.md         關卡資料格式
tools/                       辨識檔編譯、測試素材切割
```

AR 疊圖版的原型保留在 git 歷史紀錄中（commit `dae1fa4` 之前）。
