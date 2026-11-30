/**
 * WAllie - REanimated: Background Service Worker (MV3)
 * Fetches cross-origin GIF / MP4 media bypassing WhatsApp Web's strict page CSP and CORS.
 */

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "PING") {
    sendResponse({ success: true, pong: true });
    return false;
  }

  if (request.action === "FETCH_MEDIA") {
    const { url } = request;
    if (!url || typeof url !== "string") {
      sendResponse({ success: false, error: "Missing or invalid URL" });
      return false;
    }

    (async () => {
      try {
        console.log("[REanimated-bg] Fetching media URL:", url);
        const res = await fetch(url, {
          headers: {
            "Accept": "video/mp4,image/gif,image/*,*/*"
          }
        });

        if (!res.ok) {
          throw new Error("HTTP error " + res.status + " " + res.statusText);
        }

        const contentType = res.headers.get("content-type") || "";
        const arrayBuffer = await res.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        const len = bytes.byteLength;

        // Convert in chunks to base64
        let binary = "";
        const chunkSize = 8192;
        for (let i = 0; i < len; i += chunkSize) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunkSize, len)));
        }
        const base64 = btoa(binary);

        console.log("[REanimated-bg] Media fetched successfully. Bytes:", len, "Content-Type:", contentType);
        sendResponse({
          success: true,
          base64,
          contentType,
          byteLength: len
        });
      } catch (err) {
        console.error("[REanimated-bg] Fetch error for URL " + url + ":", err);
        sendResponse({
          success: false,
          error: err.message || "Failed to fetch media"
        });
      }
    })();

    return true; // Keep channel open for async sendResponse
  }

  return false;
});

console.log("[REanimated-bg] Background service worker initialized.");
