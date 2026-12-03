# 行健萬里路｜壁畫 AR 任務（原型）

博愛國小英語彈性課程「行健萬里路」使用的壁畫 AR 互動教材。
學生分組拿 iPad 掃描穿堂的高雄地標交通壁畫，讓畫面動起來，再依序完成「聽、唸、答」三個步驟並集章。

- 技術：MindAR.js（圖像辨識）+ Three.js，靜態網站放在 GitHub Pages
- 離線：教室有網路時先按「下載任務包」，到穿堂就能完全離線使用
- 資料：組別進度和錄音都只存在該台 iPad 的 IndexedDB 裡，沒有後端

## 原型範圍

| 站 | 動畫 | 驗證項目 |
|---|---|---|
| 高雄車站 | 屋頂浮起並波動、站徽飛出旋轉 | 2.5D 切層與視差 |
| 高雄輕軌 | 列車跳出牆面往前開，再倒回原位 | 跨出辨識範圍的動畫 + 補洞 |
| 龍虎塔 | 龍頭、虎頭依序張口怒吼 | 局部放大動畫（之後換成 Wan2.2 影片） |

英文台詞與題目在 `js/stops.js`，都是暫定內容，等課程計畫確定後再替換。

## 上課流程（iPad）

1. 在教室連上網路，用 Safari 打開網址，**分享 → 加入主畫面**（加入主畫面後，快取不會被 Safari 自動清掉）
2. 選組別 → 按「① 下載任務包」→ 看到 ✅
3. 到穿堂（可以沒有網路）→「② 刷卡上車」→「開始掃描壁畫」
4. 對準地標 → 看動畫 → 站長說話 → 朗讀員錄音 → 記錄員答題 → 蓋章
5. 結束後按「集章總覽」給老師看，也能播放各站錄音

各組會從不同站出發（第 1 組從車站、第 2 組從輕軌、第 3 組從龍虎塔，依此類推），避免全擠在同一個地方。

## 桌面測試

壁畫還沒完成前，用電腦打開 `targets.html`，拿 iPad 對著螢幕上的辨識圖掃描即可。

## 壁畫完成後更新素材

```bash
npm install                      # 取得 mind-ar、three（只有更新 vendor/ 時需要）
cp 你的正射照片.jpg tools/mural.jpg
# 打開 tools/make_layers.py，依新照片修改 BOXES（原圖像素座標）
npm run layers                   # 重新裁切辨識圖與動畫切層
npm run targets                  # 用 headless Chrome 重新編譯 assets/targets/targets.mind
```

切層的多邊形和橢圓座標都是「裁切圖的相對比例」，換照片時通常只要改 `BOXES`。
`tools/compile_targets.py` 需要 Python Playwright 和 Chrome。

**每次改完素材**，都要把 `app.js` 和 `sw.js` 裡的 `CACHE` 版本號一起加 1（例如 `mural-ar-v2`），iPad 才會重新下載任務包。

## 換成真人錄音

把 mp3 放到 `assets/audio/station.mp3`、`tram.mp3`、`pagoda.mp3`，並加進 `app.js` 的 `PACK` 清單。
有音檔時就播放音檔，沒有就用 iPad 內建的英文語音（離線也能用）。

## 檔案結構

```
index.html / style.css / app.js   主程式（畫面、AR、錄音、測驗、集章）
js/stops.js                        站點資料與英文內容
js/scenes.js                       各站 Three.js 動畫
js/sfx.js                          合成音效與語音
js/db.js                           IndexedDB
sw.js                              離線快取
assets/targets/                    辨識圖與 targets.mind
assets/layers/                     動畫切層
tools/                             切層、編譯辨識檔的工具
vendor/                            MindAR 1.2.5、Three.js 0.160（離線用，不走 CDN）
```

## 已知限制

- 現在的辨識圖和切層是用壁畫施工中的照片做的，解析度偏低，正式版要換成完成後的高解析照片
- 需要 iPadOS 16.4 以上（import map 支援）
- 不做自動語音辨識（iPad Safari 的語音辨識要連網）
