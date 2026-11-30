/**
 * WAllie - REanimated: Content Script Bridge (Isolated World)
 * Injects mp4-muxer.js and mainWorld.js sequentially into WhatsApp Web's execution context,
 * and bridges postMessage calls to background service worker for CORS-free fetches.
 */

function injectScript(relPath, id, callback) {
  if (document.getElementById(id)) {
    if (callback) callback();
    return;
  }
  try {
    const script = document.createElement("script");
    script.id = id;
    script.src = chrome.runtime.getURL(relPath);
    script.onload = () => {
      script.remove();
      if (callback) callback();
    };
    (document.head || document.documentElement).appendChild(script);
  } catch (err) {
    console.warn("[REanimated-bridge] Failed to inject " + relPath + ":", err);
  }
}

function initInjection() {
  injectScript("scripts/mp4-muxer.js", "wa-gif-selector-mp4-muxer", () => {
    injectScript("scripts/mainWorld.js", "wa-gif-selector-main-world");
  });
}

initInjection();
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initInjection, { once: true });
}

// Bridge messages between Main World and Background Service Worker
window.addEventListener("message", (event) => {
  if (!event.data || typeof event.data !== "object") return;

  if (event.data.type === "WA_GIF_FETCH_REQ") {
    const { requestId, url } = event.data;
    try {
      chrome.runtime.sendMessage(
        { action: "FETCH_MEDIA", url },
        (response) => {
          window.postMessage(
            {
              type: "WA_GIF_FETCH_RES",
              requestId,
              response: response || { success: false, error: "No response from background worker" }
            },
            "*"
          );
        }
      );
    } catch (err) {
      window.postMessage(
        {
          type: "WA_GIF_FETCH_RES",
          requestId,
          response: { success: false, error: err.message }
        },
        "*"
      );
    }
  }
});
