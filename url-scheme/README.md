# URL Scheme 安裝按鈕

把 OpenList 檔案頁上的 `itms-services://` 安裝連結，改成按分類排列的多個
安裝器按鈕，並把頁面上殘留的 `apple-magnifier://` IPA 直裝按鈕搬進「原始安裝」
那一組，而不是另外多出一顆。

主檔：[`install-buttons.js`](./install-buttons.js) · 版本 v1.0.0

## 效果

- **原始安裝**：`安裝`（原本的 plist manifest）、`TrollStore 直裝`（IPA 直連）
- **Apple 安裝**：`AltStore`、`SideStore`、`Scarlet`
- **其他安裝**：`BariStore`

排版規則：每組 `columns` 是「每行最多幾格」，實際格數取
`min(columns, 按鈕數)`。所以只有一顆按鈕時自動佔滿整行；三顆按鈕的組
最後一顆落單時，會跨欄拉成整行。

## 安裝

### 方式一：jsDelivr

```html
<script src="https://cdn.jsdelivr.net/gh/TManOxO/openlist-custom-js@url-scheme-v1.0.0/url-scheme/install-buttons.js"></script>
```

### 方式二：GitHub raw

```html
<script src="https://raw.githubusercontent.com/TManOxO/openlist-custom-js/main/url-scheme/install-buttons.js"></script>
```

### 方式三：base64 內聯

把 [`loader-base64.txt`](./loader-base64.txt) 全文貼進「自訂內容」。
適合 CSP 較嚴、或不想依賴外部網域的環境。

### 方式四：直接貼原始碼

把 `install-buttons.js` 全文貼進「自訂內容」，外面包一層 `<script>`。

貼好後存檔，開一個有 iOS 安裝連結的檔案頁，強制重新整理
（Ctrl / Cmd + Shift + R）。

## 為什麼 plist 不能直接餵給這些 scheme

OpenList 給的 `itms-services://?action=download-manifest&url=...` 指向的是
manifest plist，不是 IPA。TrollStore、AltStore、SideStore、Scarlet、BariStore
要的是 `.ipa` 直連位址。OpenList 的 `/i/<base64>.plist` 內含
`/p/...ipa?sign=...`，所以腳本會從頁面殘留的 `apple-magnifier://` 按鈕
抽出已編碼的 IPA 位址，再套上各自的 scheme。

| 按鈕 | 需要的檔案 | 來源 |
| --- | --- | --- |
| 安裝 | plist manifest | `original`（原始連結） |
| TrollStore 直裝 | `.ipa` | `residual`（殘留完整連結） |
| AltStore / SideStore / Scarlet | `.ipa` | `residualUrl`（抽編碼後的 IPA） |
| BariStore | `.ipa` | `residualUrl`；實測不吃 `%20` 就改 `residualDecoded` |

## 設定

所有分類與按鈕都在檔案頂部的 `GROUPS`：

```js
const GROUPS = [
  {
    title: "原始安裝",
    columns: 2,          // 每行最多幾格
    // fill: false,      // 加這行：落單按鈕不拉長，維持 columns 格數
    schemes: [
      { label: "安裝", source: "original", color: "original" },
      { label: "TrollStore 直裝", source: "residual", color: "original" }
    ]
  }
];
```

`source` 可選值：

| 值 | 意思 |
| --- | --- |
| `original` | 保留原本 `itms-services://` 連結 |
| `residual` | 用殘留 `apple-magnifier://` 的完整連結 |
| `residualUrl` | 抽出已編碼 IPA 位址，再套自己的 prefix |
| `residualDecoded` | 同上，但先解碼（給需要明文網址的 scheme） |
| `encoded` | 解碼 plist 位址後再 `encodeURIComponent` |
| `raw` | 解碼 plist 位址後直接拼接 |

顏色在 `COLORS`，分 `original` 與 `scheme` 兩套。

## 實作重點

- **防重入**：`WeakSet` 記錄已處理的連結，wrapper 上掛
  `data-scheme-multi-wrap`，不會重複生成或誤殺同層其他元素。
- **截斷順序**：`getRawUrl` 與 `getResidualEncodedUrl` 都在
  `decodeURIComponent` **之前**截斷外層 `&`，manifest 或 IPA 自身的
  `?sign=...&token=...` 不會被拆散。
- **遲到的殘留按鈕**：`syncResiduals()` 會依序用 wrapper 父層、
  `wrapper.parentElement`、最近祖先、全頁唯一候選來配對；配到就整組
  重繪並移除舊節點。
- **渲染節流**：`MutationObserver` + `requestAnimationFrame`，SPA 切換
  檔案或預覽頁時不會卡。
- **事件隔離**：非 `original` 的按鈕會清掉 `onclick` 與 `download`。

## 已知限制

- 依賴 OpenList 前端的 class 與 DOM 層級；若上游大改版，可能要調整
  `RESIDUAL_SELECTOR` 或 wrapper 的插入位置。
- 殘留按鈕若被渲染在完全不同的容器且全頁有多組 wrapper，配對可能落到
  錯誤的卡片；這種情況需要在該頁確認 `findWrapperNear` 的結果。
- 只改前端顯示，不動檔案內容與簽名。

## 變更紀錄

- **v1.0.0**：初版。分類顯示、單顆自動拉滿、尾行落單跨欄、殘留
  `apple-magnifier` 按鈕搬移、遲渲染補配對、`&` 截斷修正。
