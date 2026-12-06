// Import the functions you need from the Firebase SDKs
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js";
import {
  getDatabase,
  ref,
  push,
  set,
  onValue,
  remove,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

// Firebase configuration loaded from window.ENV (defined in config.js)
const env = window.ENV || {};
const firebaseConfig = {
  apiKey: env.FIREBASE_API_KEY,
  authDomain: env.FIREBASE_AUTH_DOMAIN,
  databaseURL: env.FIREBASE_DATABASE_URL,
  projectId: env.FIREBASE_PROJECT_ID,
  storageBucket: env.FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID,
  appId: env.FIREBASE_APP_ID,
  measurementId: env.FIREBASE_MEASUREMENT_ID
};

const hasFirebaseConfig = Boolean(
  firebaseConfig.apiKey && firebaseConfig.databaseURL && firebaseConfig.projectId
);

// Initialize Firebase App, Analytics & Realtime Database
let db = null;
let linksRef = null;

if (hasFirebaseConfig) {
  try {
    const app = initializeApp(firebaseConfig);
    try {
      getAnalytics(app);
    } catch (err) {
      console.warn("Firebase Analytics initialization skipped:", err);
    }
    db = getDatabase(app);
    linksRef = ref(db, "Link");
  } catch (err) {
    console.error("Firebase initialization failed:", err);
  }
} else {
  console.error(
    "缺少 Firebase 設定，請確認已建立 config.js 並正確設定 window.ENV。"
  );
}

// Correction level display labels
const CORRECTION_LABELS = {
  L: "等級 L (低 7%)",
  M: "等級 M (中 15%)",
  Q: "等級 Q (高 25%)",
  H: "等級 H (最高 30%)"
};

// State management
const state = {
  text: "https://www.google.com",
  size: 260,
  colorDark: "#000000",
  colorLight: "#ffffff",
  correctLevel: QRCode.CorrectLevel.H,
  logoType: null, // 'image' | 'emoji' | null
  logoImg: null,
  logoEmoji: null
};

// DOM Elements
const qrInput = document.getElementById("qrInput");
const clearBtn = document.getElementById("clearBtn");
const saveLinkBtn = document.getElementById("saveLinkBtn");
const fgColor = document.getElementById("fgColor");
const fgColorCode = document.getElementById("fgColorCode");
const bgColor = document.getElementById("bgColor");
const bgColorCode = document.getElementById("bgColorCode");
const sizeRange = document.getElementById("sizeRange");
const sizeValue = document.getElementById("sizeValue");
const correctionLevel = document.getElementById("correctionLevel");
const correctionText = document.getElementById("correctionText");
const rawQrcodeDiv = document.getElementById("rawQrcode");
const finalCanvas = document.getElementById("finalCanvas");
const emptyPlaceholder = document.getElementById("emptyPlaceholder");
const downloadBtn = document.getElementById("downloadBtn");
const copyBtn = document.getElementById("copyBtn");
const resetOptionsBtn = document.getElementById("resetOptionsBtn");
const logoUpload = document.getElementById("logoUpload");
const uploadLabel = document.getElementById("uploadLabel");
const clearLogoBtn = document.getElementById("clearLogoBtn");
const toast = document.getElementById("toast");
const toastMsg = document.getElementById("toastMsg");
const toastIcon = document.getElementById("toastIcon");
const presetBtns = document.querySelectorAll(".preset-btn");
const emojiBtns = document.querySelectorAll(".emoji-btn");
const linkListContainer = document.getElementById("linkListContainer");
const dbStatusBadge = document.getElementById("dbStatusBadge");
const navHistoryLink = document.getElementById("navHistoryLink");
const navAboutLink = document.getElementById("navAboutLink");

let toastTimer = null;
let renderTimer = null;

/** Show toast notification */
function showToast(message, isError = false) {
  toastMsg.textContent = message;
  if (isError) {
    toastIcon.className = "fa-solid fa-circle-exclamation text-rose-400 text-sm";
  } else {
    toastIcon.className = "fa-solid fa-circle-check text-emerald-400 text-sm";
  }
  toast.classList.remove("translate-y-16", "opacity-0", "pointer-events-none");
  toast.classList.add("translate-y-0", "opacity-100");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add("translate-y-16", "opacity-0", "pointer-events-none");
    toast.classList.remove("translate-y-0", "opacity-100");
  }, 2500);
}

/** Smooth scroll helper */
function scrollToSection(id) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: "smooth" });
}

/** Check if text is a valid http/https URL */
function isHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Format timestamp for display */
function formatTimestamp(item) {
  if (typeof item.createdAt === "number") {
    return new Date(item.createdAt).toLocaleString("zh-TW", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }
  return item.createdAtText || "";
}

/** Update Firebase DB status badge */
function setDbStatus(status, count = 0) {
  if (status === "connected") {
    dbStatusBadge.className =
      "text-[11px] bg-emerald-500/15 text-emerald-300 font-medium px-2.5 py-0.5 rounded-full border border-emerald-500/30 flex items-center gap-1.5";
    dbStatusBadge.innerHTML = `<span class="status-dot bg-emerald-400"></span>已同步 (${count} 筆)`;
  } else if (status === "error") {
    dbStatusBadge.className =
      "text-[11px] bg-rose-500/15 text-rose-300 font-medium px-2.5 py-0.5 rounded-full border border-rose-500/30 flex items-center gap-1.5";
    dbStatusBadge.innerHTML = `<span class="status-dot bg-rose-400"></span>連線失敗`;
  } else {
    dbStatusBadge.className =
      "text-[11px] bg-slate-800 text-slate-400 font-medium px-2.5 py-0.5 rounded-full border border-slate-700 flex items-center gap-1.5";
    dbStatusBadge.innerHTML = `<span class="status-dot bg-slate-400"></span>連線中...`;
  }
}

/** Save current URL/text to Firebase Realtime Database under "Link" branch */
async function saveUrlToDatabase(rawContent, silentIfEmpty = false) {
  if (!db || !linksRef) {
    showToast("尚未載入 Firebase 設定，無法儲存至資料庫", true);
    return false;
  }

  const trimmed = rawContent.trim();
  if (!trimmed) {
    if (!silentIfEmpty) {
      showToast("請先輸入要儲存的網址或內容", true);
    }
    return false;
  }

  saveLinkBtn.disabled = true;
  const originalHtml = saveLinkBtn.innerHTML;
  saveLinkBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>儲存中...</span>`;

  try {
    const newLinkRef = push(linksRef);
    await set(newLinkRef, {
      url: trimmed,
      createdAt: serverTimestamp(),
      createdAtText: new Date().toLocaleString("zh-TW")
    });
    showToast("網址已儲存至資料庫 (Link)");
    return true;
  } catch (err) {
    console.error("Failed to save URL to Firebase:", err);
    showToast("儲存失敗，請檢查網路或資料庫權限", true);
    return false;
  } finally {
    saveLinkBtn.disabled = false;
    saveLinkBtn.innerHTML = originalHtml;
  }
}

/** Delete a saved link entry from Firebase "Link" branch */
async function deleteLinkFromDatabase(key) {
  if (!db) {
    showToast("尚未載入 Firebase 設定，無法刪除紀錄", true);
    return;
  }

  try {
    await remove(ref(db, `Link/${key}`));
    showToast("已從資料庫移除該筆紀錄");
  } catch (err) {
    console.error("Failed to delete link from Firebase:", err);
    showToast("刪除失敗，請稍後再試", true);
  }
}

/** Render list of saved URLs from Firebase "Link" branch */
function renderLinkHistory(data) {
  linkListContainer.innerHTML = "";

  if (!data || Object.keys(data).length === 0) {
    setDbStatus("connected", 0);
    linkListContainer.innerHTML = `
      <div class="text-center py-8 px-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/50 text-xs text-slate-400">
        <i class="fa-regular fa-folder-open text-2xl text-slate-600 mb-2 block"></i>
        目前尚無已儲存的網址，請在上方輸入後點擊「儲存網址至資料庫」。
      </div>
    `;
    return;
  }

  // Convert object to array and sort newest first
  const entries = Object.entries(data)
    .map(([key, value]) => ({
      key,
      url: typeof value === "string" ? value : (value?.url ?? ""),
      createdAt: typeof value === "object" ? value?.createdAt : null,
      createdAtText: typeof value === "object" ? value?.createdAtText : ""
    }))
    .filter((item) => item.url)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  setDbStatus("connected", entries.length);

  if (entries.length === 0) {
    linkListContainer.innerHTML = `
      <div class="text-center py-8 px-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/50 text-xs text-slate-400">
        目前尚無有效網址紀錄。
      </div>
    `;
    return;
  }

  entries.forEach((item) => {
    const row = document.createElement("div");
    row.className =
      "link-item flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-800 bg-slate-950/60";

    // Left: URL text & timestamp
    const infoDiv = document.createElement("div");
    infoDiv.className = "min-w-0 flex-1";

    const urlText = document.createElement("p");
    urlText.className = "text-xs font-medium text-slate-200 truncate";
    urlText.title = item.url;
    urlText.textContent = item.url;

    const timeText = document.createElement("p");
    timeText.className = "text-[11px] text-slate-400 mt-0.5";
    timeText.textContent = formatTimestamp(item) || "已儲存";

    infoDiv.appendChild(urlText);
    infoDiv.appendChild(timeText);

    // Right: Action buttons
    const actionsDiv = document.createElement("div");
    actionsDiv.className = "flex items-center gap-1 shrink-0";

    // Load into QR input button
    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className =
      "px-2.5 py-1.5 text-[11px] font-medium bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/25 rounded-lg transition-colors flex items-center gap-1";
    loadBtn.title = "套用並重新生成 QR Code";
    loadBtn.innerHTML = `<i class="fa-solid fa-qrcode"></i><span>套用</span>`;
    loadBtn.addEventListener("click", () => {
      qrInput.value = item.url;
      state.text = item.url;
      renderCompositeQRCode();
      showToast("已載入該網址並更新 QR Code");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    actionsDiv.appendChild(loadBtn);

    // Open external URL button if http/https
    if (isHttpUrl(item.url)) {
      const openLink = document.createElement("a");
      openLink.href = item.url;
      openLink.target = "_blank";
      openLink.rel = "noopener noreferrer";
      openLink.className =
        "p-1.5 text-slate-400 hover:text-indigo-300 hover:bg-slate-800 rounded-lg transition-colors text-xs";
      openLink.title = "在新分頁開啟網址";
      openLink.innerHTML = `<i class="fa-solid fa-arrow-up-right-from-square"></i>`;
      actionsDiv.appendChild(openLink);
    }

    // Delete button
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className =
      "p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 rounded-lg transition-colors text-xs";
    delBtn.title = "刪除此筆紀錄";
    delBtn.innerHTML = `<i class="fa-solid fa-trash-can"></i>`;
    delBtn.addEventListener("click", () => {
      deleteLinkFromDatabase(item.key);
    });
    actionsDiv.appendChild(delBtn);

    row.appendChild(infoDiv);
    row.appendChild(actionsDiv);
    linkListContainer.appendChild(row);
  });
}

/** Subscribe to Firebase Realtime Database "Link" branch */
function initDatabaseListener() {
  if (!db || !linksRef) {
    setDbStatus("error");
    linkListContainer.innerHTML = `
      <div class="text-center py-6 px-4 rounded-xl border border-rose-500/30 bg-rose-950/40 text-xs text-rose-300">
        <i class="fa-solid fa-triangle-exclamation text-lg mb-1.5 block"></i>
        尚未載入 Firebase 設定，請確認 config.js 或環境變數是否已正確設定。
      </div>
    `;
    return;
  }

  onValue(
    linksRef,
    (snapshot) => {
      renderLinkHistory(snapshot.val());
    },
    (error) => {
      console.error("Firebase Realtime Database read error:", error);
      setDbStatus("error");
      linkListContainer.innerHTML = `
        <div class="text-center py-6 px-4 rounded-xl border border-rose-500/30 bg-rose-950/40 text-xs text-rose-300">
          <i class="fa-solid fa-triangle-exclamation text-lg mb-1.5 block"></i>
          無法讀取雲端資料庫，請確認網路連線與 Firebase 資料庫讀寫規則。
        </div>
      `;
    }
  );
}

/** Redraw and merge QRCode with center logo or emoji */
function renderCompositeQRCode() {
  const trimmed = state.text.trim();

  if (!trimmed) {
    finalCanvas.classList.add("hidden");
    emptyPlaceholder.classList.remove("hidden");
    return;
  }

  emptyPlaceholder.classList.add("hidden");
  finalCanvas.classList.remove("hidden");

  // Clear internal container
  rawQrcodeDiv.innerHTML = "";

  try {
    // Generate base QR Code into raw div
    new QRCode(rawQrcodeDiv, {
      text: state.text,
      width: state.size,
      height: state.size,
      colorDark: state.colorDark,
      colorLight: state.colorLight,
      correctLevel: state.correctLevel
    });
  } catch (err) {
    console.error("QRCode generation error:", err);
    showToast("內容過長，請縮短文字或調低容錯等級", true);
    return;
  }

  clearTimeout(renderTimer);
  // Small delay to allow qrcode.js to generate the canvas or img tag
  renderTimer = setTimeout(() => {
    try {
      const rawCanvas = rawQrcodeDiv.querySelector("canvas");
      const rawImg = rawQrcodeDiv.querySelector("img");

      finalCanvas.width = state.size;
      finalCanvas.height = state.size;
      const ctx = finalCanvas.getContext("2d");
      ctx.clearRect(0, 0, state.size, state.size);

      const drawFinal = (drawableSource) => {
        // Draw QR code
        ctx.drawImage(drawableSource, 0, 0, state.size, state.size);

        // If center logo is present
        if (state.logoType === "image" && state.logoImg) {
          const iconSize = state.size * 0.22;
          const x = (state.size - iconSize) / 2;
          const y = (state.size - iconSize) / 2;
          const pad = 4;

          // Draw rounded white background pill behind logo
          ctx.fillStyle = state.colorLight;
          ctx.beginPath();
          ctx.roundRect(x - pad, y - pad, iconSize + pad * 2, iconSize + pad * 2, 8);
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = "rgba(0,0,0,0.08)";
          ctx.stroke();

          // Draw image clipped in rounded rect
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(x, y, iconSize, iconSize, 6);
          ctx.clip();
          ctx.drawImage(state.logoImg, x, y, iconSize, iconSize);
          ctx.restore();
        } else if (state.logoType === "emoji" && state.logoEmoji) {
          const iconSize = state.size * 0.22;
          const cx = state.size / 2;
          const cy = state.size / 2;
          const radius = iconSize / 1.7;

          // Draw circular badge
          ctx.fillStyle = state.colorLight;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = "rgba(0,0,0,0.1)";
          ctx.stroke();

          // Draw Emoji
          ctx.font = `${Math.floor(iconSize * 0.65)}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(state.logoEmoji, cx, cy + 2);
        }
      };

      if (rawCanvas) {
        drawFinal(rawCanvas);
      } else if (rawImg && rawImg.src) {
        const temp = new Image();
        temp.onload = () => drawFinal(temp);
        temp.src = rawImg.src;
      }
    } catch (err) {
      console.error("Rendering QR Code failed: ", err);
    }
  }, 50);
}

// Smooth navigation links
navHistoryLink?.addEventListener("click", (e) => {
  e.preventDefault();
  scrollToSection("historySection");
});

navAboutLink?.addEventListener("click", (e) => {
  e.preventDefault();
  scrollToSection("about");
});

// Text Input Listener
qrInput.value = state.text;
qrInput.addEventListener("input", (e) => {
  state.text = e.target.value;
  renderCompositeQRCode();
});

// Save URL button listener
saveLinkBtn.addEventListener("click", () => {
  saveUrlToDatabase(state.text);
});

// Clear Text button
clearBtn.addEventListener("click", () => {
  qrInput.value = "";
  state.text = "";
  renderCompositeQRCode();
  qrInput.focus();
});

// Preset buttons
presetBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const text = btn.getAttribute("data-content");
    qrInput.value = text;
    state.text = text;
    renderCompositeQRCode();
    showToast("已載入範例內容");
  });
});

// Color pickers
fgColor.addEventListener("input", (e) => {
  state.colorDark = e.target.value;
  fgColorCode.textContent = e.target.value;
  renderCompositeQRCode();
});

bgColor.addEventListener("input", (e) => {
  state.colorLight = e.target.value;
  bgColorCode.textContent = e.target.value;
  renderCompositeQRCode();
});

// Size Slider
sizeRange.addEventListener("input", (e) => {
  const val = parseInt(e.target.value, 10);
  state.size = val;
  sizeValue.textContent = `${val} px`;
  renderCompositeQRCode();
});

// Correction Level Select
correctionLevel.addEventListener("change", (e) => {
  const val = e.target.value;
  if (val === "L") state.correctLevel = QRCode.CorrectLevel.L;
  if (val === "M") state.correctLevel = QRCode.CorrectLevel.M;
  if (val === "Q") state.correctLevel = QRCode.CorrectLevel.Q;
  if (val === "H") state.correctLevel = QRCode.CorrectLevel.H;
  correctionText.textContent = CORRECTION_LABELS[val] || "";
  renderCompositeQRCode();
});

// Reset options
resetOptionsBtn.addEventListener("click", () => {
  state.colorDark = "#000000";
  state.colorLight = "#ffffff";
  state.size = 260;
  state.correctLevel = QRCode.CorrectLevel.H;
  state.logoType = null;
  state.logoImg = null;
  state.logoEmoji = null;

  fgColor.value = "#000000";
  fgColorCode.textContent = "#000000";
  bgColor.value = "#ffffff";
  bgColorCode.textContent = "#ffffff";
  sizeRange.value = 260;
  sizeValue.textContent = "260 px";
  correctionLevel.value = "H";
  correctionText.textContent = CORRECTION_LABELS.H;
  uploadLabel.textContent = "上傳自訂圖檔 (PNG/JPG)";
  logoUpload.value = "";
  clearLogoBtn.classList.add("hidden");

  renderCompositeQRCode();
  showToast("已恢復外觀預設值");
});

// File upload handler
logoUpload.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    showToast("請選擇有效的圖檔格式", true);
    return;
  }

  const reader = new FileReader();
  reader.onload = (event) => {
    const img = new Image();
    img.onload = () => {
      state.logoType = "image";
      state.logoImg = img;
      state.logoEmoji = null;
      uploadLabel.textContent =
        file.name.length > 14 ? file.name.substring(0, 11) + "..." : file.name;
      clearLogoBtn.classList.remove("hidden");
      renderCompositeQRCode();
      showToast("已置入中央圖示");
    };
    img.src = event.target.result;
  };
  reader.readAsDataURL(file);
});

// Emoji preset click handler
emojiBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const emoji = btn.getAttribute("data-emoji");
    state.logoType = "emoji";
    state.logoEmoji = emoji;
    state.logoImg = null;
    uploadLabel.textContent = "上傳自訂圖檔 (PNG/JPG)";
    logoUpload.value = "";
    clearLogoBtn.classList.remove("hidden");
    renderCompositeQRCode();
    showToast(`已套用中心圖示 ${emoji}`);
  });
});

// Clear center logo button
clearLogoBtn.addEventListener("click", () => {
  state.logoType = null;
  state.logoImg = null;
  state.logoEmoji = null;
  logoUpload.value = "";
  uploadLabel.textContent = "上傳自訂圖檔 (PNG/JPG)";
  clearLogoBtn.classList.add("hidden");
  renderCompositeQRCode();
  showToast("已移除中心圖示");
});

// Download image
downloadBtn.addEventListener("click", () => {
  if (!state.text.trim()) {
    showToast("請先輸入內容再下載", true);
    return;
  }

  try {
    const link = document.createElement("a");
    link.download = `QRCode_${Date.now()}.png`;
    link.href = finalCanvas.toDataURL("image/png");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast("QR Code 已成功下載");
  } catch (err) {
    console.error(err);
    showToast("下載失敗，請稍後再試", true);
  }
});

// Copy image to clipboard
copyBtn.addEventListener("click", () => {
  if (!state.text.trim()) {
    showToast("請先輸入內容再複製", true);
    return;
  }

  // Check support for ClipboardItem
  if (navigator.clipboard && window.ClipboardItem) {
    finalCanvas.toBlob((blob) => {
      if (!blob) {
        showToast("圖片轉換失敗", true);
        return;
      }
      const item = new ClipboardItem({ "image/png": blob });
      navigator.clipboard
        .write([item])
        .then(() => {
          showToast("QR Code 圖片已複製至剪貼簿！");
        })
        .catch((err) => {
          console.warn("Clipboard API write failed, fallback", err);
          showToast("無法直接複製圖片，建議使用下載按鈕", true);
        });
    }, "image/png");
  } else {
    showToast("您的瀏覽器暫不支援複製圖片，請直接點選下載", true);
  }
});

// Initialize app (ES modules run deferred after HTML parsing)
renderCompositeQRCode();
initDatabaseListener();
