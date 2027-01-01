# M3E Rounded

在 Sunbird → Themes → Import an icon pack 貼上下方連結，匯入後在 Icon packs 啟用 M3E Rounded。點選已啟用的圖標包可切回原版。

```text
https://onichan0923.github.io/sunbird/icons/m3e/manifest.json?v=1.0.0
```

![淺色與深色配色示意](preview.png)

這份 JSON 內嵌 96 × 96 透明 PNG，可單獨使用，無需啟用主題插件。預覽使用兩組示例配色。實際顏色由客戶端各個按鈕的 tint 決定，沒有指定顏色時使用中性灰。圖標包替換介面圖標，保留品牌標誌、用戶頭像、聊天表情和未映射的圖標。

## 重建

使用 Python 3 和支援 FreeType 的 Pillow。在這個資料夾執行以下指令。產生器會檢查字體和碼位表的 SHA-256。

```sh
src=https://raw.githubusercontent.com/google/material-design-icons/10ecc14790612ca8fd164e3f4ffe9c16fc50d5b7/variablefont/MaterialSymbolsRounded%5BFILL%2CGRAD%2Copsz%2Cwght%5D
curl -fL "$src.ttf" -o symbols.ttf
curl -fL "$src.codepoints" -o symbols.codepoints
python3 build.py
```

每行映射以 Material Symbols 名稱開頭，後面是火鳥的資源名稱。`*` 表示實心，`!` 表示加粗，`/` 表示停用斜線，`+` 後接右下角的狀態圖標。重建時會自動產生圓形雙色圖標的第二層。

## 授權

圖形來源為 Google [Material Symbols Rounded](https://github.com/google/material-design-icons/tree/10ecc14790612ca8fd164e3f4ffe9c16fc50d5b7)，採用 [Apache License 2.0](LICENSE.txt)。此版本調整字重與填充，另行繪製角標、斜線與雙色圖層並轉為 PNG。授權全文也包含於圖標包內。
