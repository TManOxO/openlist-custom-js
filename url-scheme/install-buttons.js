/* ============================================================
 * OpenList URL Scheme 多按鈕分類腳本
 * v1.1.0
 * ------------------------------------------------------------
 * 用途：
 *   1. 將 OpenList 原始 itms-services 安裝連結轉成多個
 *      安裝器按鈕（AltStore / SideStore / Feather / Scarlet /
 *      BariStore 等）。
 *   2. 按分類顯示，單獨一粒按鈕自動拉滿整行；尾行落單時跨滿列。
 *   3. 自動搬移頁面殘留的 apple-magnifier 直裝按鈕（IPA），
 *      並處理殘留按鈕延遲渲染的情況。
 *
 * 接入方式（擇一）：
 *   - jsDelivr / raw 連結載入：
 *       <script src="https://cdn.jsdelivr.net/gh/<USER>/<REPO>@<TAG>/url-scheme/install-buttons.js"></script>
 *   - 或使用 base64 內聯 loader（見 loader-base64.txt）。
 *   - 或把本檔全文貼入後台「自訂內容」，外圍包一層 <script>。
 *
 * 設定重點：
 *   - GROUPS：分類、按鈕文字、prefix、source、columns。
 *   - COLORS：original / scheme 兩種按鈕配色。
 *
 * source 模式：
 *   original        = 保留 itms-services 原始連結（plist manifest）
 *   residual        = 用殘留 apple-magnifier 按鈕完整連結（TrollStore 直裝 IPA）
 *   residualUrl     = 由殘留連結抽出「仍然編碼」的 IPA URL，再套自己的 scheme
 *                     （適合 altstore:// sidestore:// 這類 ?url= 收編碼值的 scheme）
 *   residualDecoded = 同上，但先 decodeURIComponent
 *                     （適合要求明文 URL 的 scheme，例如 feather://install/<url>）
 *   encoded         = 解碼 plist URL 後重新 encodeURIComponent
 *   raw             = 解碼 plist URL 後直接拼接
 *
 * 注意：
 *   - Feather 只認 https 明文連結，格式是 feather://install/<https-url>，
 *     所以必須用 residualDecoded；傳 %3A%2F%2F 這類編碼值會沒有反應。
 *   - Scarlet、BariStore 沒有公開 scheme 文件，若真機點落沒反應，
 *     改該項的 prefix / source 組合再試（見各項註解）。
 * ============================================================ */
(() => {
  const OLD_PREFIX = "itms-services://?action=download-manifest&url=";
  const RESIDUAL_PREFIX = "apple-magnifier://install?url=";
  const WRAPPER_ATTR = "data-scheme-multi-wrap";

  // 頁面上殘留、需要搬入分類嘅原始按鈕
  const RESIDUAL_SELECTOR = `a[href^="${RESIDUAL_PREFIX}"]`;

  const processedAnchors = new WeakSet();
  const claimedResiduals = new WeakSet();

  // wrapper -> { rawUrl, sourceAnchor, parent, residualHref }
  const wrappers = new Map();

  // 可自行微調顏色
  const COLORS = {
    original: {
      background: "#12345f",
      color: "#7fc7ff",
      border: "1px solid rgba(80, 150, 220, 0.25)"
    },
    scheme: {
      background: "#073f46",
      color: "#21c7cf",
      border: "1px solid rgba(30, 200, 210, 0.18)"
    }
  };

  // columns：每行「最多」幾格，實際格數唔會多過按鈕數量；
  //          最後一行只淨返一粒時會自動拉成整行
  // fill: false = 即使得一粒都保持 columns 格數，唔拉長
  const GROUPS = [
    {
      title: "Apple 安裝",
      columns: 2,
      schemes: [
        {
          label: "安裝",
          source: "original",
          color: "original"
        },
        {
          label: "TrollStore 直裝",
          source: "residual",
          color: "original"
        }
      ]
    },
    {
      title: "Sideload",
      columns: 2,
      schemes: [
        {
          label: "AltStore 安裝",
          prefix: "altstore://install?url=",
          source: "residualUrl"
        },
        {
          label: "SideStore 安裝",
          prefix: "sidestore://install?url=",
          source: "residualUrl"
        }
      ]
    },
    {
      title: "APP Signer",
      columns: 2,
      schemes: [
        {
          // Feather 只認 https 明文連結，格式係 feather://install/<https-url>
          // 所以一定要用 residualDecoded，唔可以傳 %3A%2F%2F 呢種編碼值
          label: "Feather 安裝",
          prefix: "feather://install/",
          source: "residualDecoded"
        },
        {
          // Scarlet 未經官方文件確認。若蘋果機上點落冇反應，
          // 先試改 prefix 為 "scarlet://install?url="，並把 source 改 residualUrl
          label: "Scarlet 安裝",
          prefix: "scarlet://install=",
          source: "residualDecoded"
        }
      ]
    },
    {
      title: "Sideloading",
      columns: 1,
      schemes: [
        {
          // 若 BariStore 唔接受 %20 形式，把 source 改 "residualDecoded"
          label: "BariStore 安裝",
          prefix: "ashell://baristore%20open%20ipa%20",
          source: "residualUrl"
        }
      ]
    }
  ];

  const RESIDUAL_SOURCES = ["residual", "residualUrl", "residualDecoded"];

  // 由 itms-services 連結抽出 plist URL
  function getRawUrl(anchor) {
    const rawHref = anchor.getAttribute("href") || "";

    if (!rawHref.startsWith(OLD_PREFIX)) return null;

    let encodedUrl = rawHref.slice(OLD_PREFIX.length);
    if (!encodedUrl) return null;

    // 只喺「未解碼」階段截斷外層額外參數，
    // 保留 manifest 自身嘅 query（token、簽名等）
    const ampIndex = encodedUrl.indexOf("&");
    if (ampIndex !== -1) {
      encodedUrl = encodedUrl.slice(0, ampIndex);
    }

    if (!encodedUrl) return null;

    try {
      return decodeURIComponent(encodedUrl);
    } catch {
      return encodedUrl;
    }
  }

  // 由 apple-magnifier 連結抽出仍保持編碼嘅 IPA URL
  function getResidualEncodedUrl(residualHref) {
    if (!residualHref || !residualHref.startsWith(RESIDUAL_PREFIX)) return null;

    let encoded = residualHref.slice(RESIDUAL_PREFIX.length);

    // 同 getRawUrl 一樣：只喺「未解碼」階段截斷外層多餘參數，
    // 保留 IPA URL 自身嘅 query（sign、token 等）
    const ampIndex = encoded.indexOf("&");
    if (ampIndex !== -1) {
      encoded = encoded.slice(0, ampIndex);
    }

    return encoded || null;
  }

  function applyButtonColor(button, type) {
    const color = COLORS[type] || COLORS.scheme;

    button.style.backgroundColor = color.background;
    button.style.color = color.color;
    button.style.border = color.border;

    button.querySelectorAll("span, div, p").forEach((el) => {
      el.style.color = color.color;
    });
  }

  function createButton(item, ctx, sourceAnchor) {
    // 需要殘留 IPA 連結但頁面上搵唔到，就略過
    if (RESIDUAL_SOURCES.includes(item.source) && !ctx.residualHref) {
      return null;
    }

    const button = sourceAnchor.cloneNode(true);

    if (item.source === "original") {
      // 保留原始 itms-services 連結
    } else if (item.source === "residual") {
      button.setAttribute("href", ctx.residualHref);
    } else if (item.source === "residualUrl") {
      const encoded = getResidualEncodedUrl(ctx.residualHref);
      if (!encoded) return null;
      button.setAttribute("href", (item.prefix || "") + encoded);
    } else if (item.source === "residualDecoded") {
      const encoded = getResidualEncodedUrl(ctx.residualHref);
      if (!encoded) return null;

      let decoded;
      try {
        decoded = decodeURIComponent(encoded);
      } catch {
        return null;
      }

      button.setAttribute("href", (item.prefix || "") + decoded);
    } else if (item.source === "raw") {
      button.setAttribute("href", (item.prefix || "") + ctx.rawUrl);
    } else {
      // 預設 encoded：用 plist URL 重新編碼
      button.setAttribute(
        "href",
        (item.prefix || "") + encodeURIComponent(ctx.rawUrl)
      );
    }

    // 非 original 按鈕避免沿用原始 inline 事件及下載屬性
    if (item.source !== "original") {
      button.removeAttribute("onclick");
      button.removeAttribute("download");
    }

    button.textContent = item.label;
    button.style.display = "flex";
    button.style.width = "100%";
    button.style.justifyContent = "center";
    button.style.alignItems = "center";
    button.style.boxSizing = "border-box";
    button.style.whiteSpace = "nowrap";

    applyButtonColor(button, item.color || "scheme");

    return button;
  }

  function createGroup(group, ctx, sourceAnchor, isFirst) {
    const buttons = [];

    group.schemes.forEach((item) => {
      const button = createButton(item, ctx, sourceAnchor);
      if (button) buttons.push(button);
    });

    // 該分類完全冇可用按鈕就唔顯示
    if (buttons.length === 0) return null;

    const groupEl = document.createElement("div");
    groupEl.style.width = "100%";
    // 第一組唔需要頂部間距，避免同原始卡片之間多一段空位
    groupEl.style.marginTop = isFirst ? "0" : "18px";

    const titleEl = document.createElement("div");
    titleEl.textContent = group.title;
    titleEl.style.width = "100%";
    titleEl.style.textAlign = "center";
    titleEl.style.fontWeight = "700";
    titleEl.style.fontSize = "20px";
    titleEl.style.marginBottom = "12px";
    titleEl.style.color = "inherit";

    const gridEl = document.createElement("div");
    gridEl.style.display = "grid";

    // group.columns 係「最多幾格」，實際格數唔可以多過按鈕數量，
    // 所以單獨一粒時會自動變成全寬。
    // 想某分類固定格數（即使得一粒都唔拉長），加 fill: false。
    const cols =
      group.fill === false
        ? Math.max(1, group.columns || 1)
        : Math.max(1, Math.min(group.columns || 1, buttons.length));

    gridEl.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    gridEl.style.gap = "12px";
    gridEl.style.width = "100%";

    buttons.forEach((button, index) => {
      // 最後一行只淨返一粒時，拉成整行闊度
      if (cols > 1) {
        const isLast = index === buttons.length - 1;
        const isOddRow = buttons.length % cols !== 0;

        if (isLast && isOddRow) {
          button.style.gridColumn = `span ${cols}`;
        }
      }

      gridEl.appendChild(button);
    });

    groupEl.appendChild(titleEl);
    groupEl.appendChild(gridEl);

    return groupEl;
  }

  // 重新渲染整個 wrapper（殘留按鈕遲到時會用到）
  function renderWrapper(wrapper, ctx, sourceAnchor) {
    wrapper.innerHTML = "";

    let rendered = 0;

    GROUPS.forEach((group) => {
      const groupEl = createGroup(group, ctx, sourceAnchor, rendered === 0);
      if (!groupEl) return;

      wrapper.appendChild(groupEl);
      rendered += 1;
    });
  }

  function collectResiduals(scope) {
    const list = [];
    const root = scope || document;

    root.querySelectorAll(RESIDUAL_SELECTOR).forEach((el) => {
      if (!el.isConnected) return;
      if (el.closest(`[${WRAPPER_ATTR}]`)) return;
      if (claimedResiduals.has(el)) return;

      const href = el.getAttribute("href");
      if (href) list.push({ el, href });
    });

    return list;
  }

  // 由殘留按鈕向上搵最近嘅 wrapper
  function findWrapperNear(el) {
    let node = el.parentElement;

    while (node && node !== document.documentElement) {
      const wrapper = node.querySelector(`[${WRAPPER_ATTR}]`);
      if (wrapper) return wrapper;
      node = node.parentElement;
    }

    return null;
  }

  function useResidual(wrapper, picked) {
    const rec = wrappers.get(wrapper);
    if (!rec || rec.residualHref || !picked) return false;

    rec.residualHref = picked.href;

    renderWrapper(
      wrapper,
      { rawUrl: rec.rawUrl, residualHref: picked.href },
      rec.sourceAnchor
    );

    claimedResiduals.add(picked.el);
    picked.el.remove();

    return true;
  }

  function syncResiduals() {
    // 移除已脫離 DOM 嘅 wrapper 記錄
    wrappers.forEach((rec, wrapper) => {
      if (!wrapper.isConnected) wrappers.delete(wrapper);
    });

    // 已建立但未有殘留連結：先喺自己所在範圍搵
    wrappers.forEach((rec, wrapper) => {
      if (rec.residualHref) return;

      // 父層可能已被框架局部換走，改用 wrapper 實際位置
      const scope =
        rec.parent && rec.parent.isConnected
          ? rec.parent
          : wrapper.parentElement;

      if (!scope) return;

      const candidates = collectResiduals(scope);
      if (candidates.length === 0) return;

      useResidual(wrapper, candidates[0]);
    });

    // 仍未歸屬嘅殘留按鈕
    const leftovers = collectResiduals(document);
    if (leftovers.length === 0) return;

    const liveWrappers = Array.from(wrappers.keys()).filter(
      (w) => w.isConnected
    );

    // 全頁只有一組 wrapper + 一粒殘留：直接配對
    if (leftovers.length === 1 && liveWrappers.length === 1) {
      useResidual(liveWrappers[0], leftovers[0]);
      return;
    }

    leftovers.forEach((picked) => {
      const wrapper = findWrapperNear(picked.el);
      if (!wrapper) return;

      useResidual(wrapper, picked);
    });
  }

  function enhanceLink(anchor) {
    if (!anchor || processedAnchors.has(anchor)) return;
    if (anchor.closest(`[${WRAPPER_ATTR}]`)) return;

    const parent = anchor.parentElement;
    if (!parent) return;

    // 同一容器已經生成過，唔再重複
    if (parent.querySelector(`[${WRAPPER_ATTR}]`)) return;

    const rawUrl = getRawUrl(anchor);
    if (!rawUrl || GROUPS.length === 0) return;

    processedAnchors.add(anchor);

    // 生成前先試同一父容器有冇殘留按鈕
    const localCandidates = collectResiduals(parent);
    const picked = localCandidates[0] || null;

    const ctx = {
      rawUrl: rawUrl,
      residualHref: picked ? picked.href : null
    };

    const wrapper = document.createElement("div");
    wrapper.setAttribute(WRAPPER_ATTR, "1");
    wrapper.style.display = "block";
    wrapper.style.width = "100%";

    renderWrapper(wrapper, ctx, anchor);

    anchor.replaceWith(wrapper);

    wrappers.set(wrapper, {
      rawUrl: rawUrl,
      sourceAnchor: anchor,
      parent: parent,
      residualHref: ctx.residualHref
    });

    if (picked) {
      claimedResiduals.add(picked.el);
      picked.el.remove();
    }
  }

  function scan(root = document) {
    if (root && root.querySelectorAll) {
      root
        .querySelectorAll(`a[href^="${OLD_PREFIX}"]`)
        .forEach(enhanceLink);
    }

    syncResiduals();
  }

  let rafId = null;

  function scheduleScan() {
    if (rafId !== null) return;

    rafId = requestAnimationFrame(() => {
      rafId = null;
      scan(document);
    });
  }

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;

        scheduleScan();
        return;
      }
    }
  });

  function start() {
    scan(document);

    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
//(註：內容由 AI 生成)
