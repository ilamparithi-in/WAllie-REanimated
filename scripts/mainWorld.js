/**
 * WAllie - REanimated: Main World Injected Script
 * Full reverse-engineered GIF integration for WhatsApp Web:
 * 1. Composer GIF URL detection with live progress attachment
 * 2. Drag & drop animated GIF ingestion via WebCodecs H.264 transcoding
 * 3. Media drawer VIDEO / GIF toggle ribbon with reactive mediaData sync
 */

(() => {
  if (window.__wallie_reanimated_initialized) {
    console.log("[WAllie - REanimated] Already initialized, re-running hooks.");
    if (typeof window.__wallie_rehook === "function") {
      window.__wallie_rehook();
    }
    return;
  }
  window.__wallie_reanimated_initialized = true;

  console.log("[WAllie - REanimated] Main world script initialized.");

  // Toast UI notification helper
  function showToast(text, duration = 3500) {
    let toast = document.getElementById("wallie-gif-selector-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "wallie-gif-selector-toast";
      toast.style.cssText = [
        "position: fixed",
        "top: 24px",
        "left: 50%",
        "transform: translateX(-50%)",
        "background: #111b21",
        "color: #e9edef",
        "padding: 10px 20px",
        "border-radius: 8px",
        "font-family: inherit",
        "font-size: 14px",
        "font-weight: 500",
        "box-shadow: 0 4px 16px rgba(0,0,0,0.5)",
        "z-index: 9999999",
        "transition: opacity 0.2s ease",
        "border: 1px solid rgba(255,255,255,0.1)",
        "pointer-events: none"
      ].join(";");
      const targetParent = document.body || document.documentElement;
      targetParent.appendChild(toast);
    }
    toast.textContent = text;
    toast.style.opacity = "1";
    toast.style.display = "block";
    clearTimeout(toast.__timer);
    toast.__timer = setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => { toast.style.display = "none"; }, 200);
    }, duration);
  }

  // Cleanup helper for WhatsApp / WAllie drop overlay
  function cleanupDropOverlay() {
    try {
      if (document.body) {
        document.body.classList.remove("wallie-file-dragging");
      }

      // Close the empty media drawer ONLY if WhatsApp opened it on dragenter with no active media
      const chat = window.require ? window.require("WAWebChatCollection")?.ChatCollection?.getActive() : null;
      const hasActiveMedia = Boolean(chat?.attachMediaContents?.getActive?.());
      if (!hasActiveMedia) {
        const dm = window.require ? window.require("WAWebDrawerManager")?.DrawerManager : null;
        if (dm && typeof dm.closeDrawerMid === "function") {
          dm.closeDrawerMid();
        }
      }
    } catch (err) {}
  }

  // Bridge helper: Fetch external media via extension background service worker (bypasses CSP & CORS)
  function fetchMediaViaBridge(url) {
    return new Promise((resolve, reject) => {
      const requestId = "req_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);

      const handler = (event) => {
        if (!event.data || event.data.type !== "WA_GIF_FETCH_RES" || event.data.requestId !== requestId) return;
        window.removeEventListener("message", handler);

        const res = event.data.response;
        if (!res || !res.success) {
          reject(new Error(res?.error || "Failed to fetch media via extension background worker"));
          return;
        }

        try {
          const binary = atob(res.base64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          const blob = new Blob([bytes], { type: res.contentType || "image/gif" });
          resolve({ blob, contentType: res.contentType });
        } catch (err) {
          reject(err);
        }
      };

      window.addEventListener("message", handler);
      window.postMessage({ type: "WA_GIF_FETCH_REQ", requestId, url }, "*");

      // 30-second timeout
      setTimeout(() => {
        window.removeEventListener("message", handler);
        reject(new Error("Timeout fetching media URL from background worker"));
      }, 30000);
    });
  }

  // Pure JS WebCodecs GIF -> MP4 transcoder with real-time frame progress callback
  async function gifToMp4(gifBlob, onProgress = null) {
    if (!("ImageDecoder" in window) || !("VideoEncoder" in window)) {
      throw new Error("WebCodecs (ImageDecoder / VideoEncoder) is not supported in this browser.");
    }
    if (typeof Mp4Muxer === "undefined") {
      throw new Error("Mp4Muxer is not loaded.");
    }

    // Load full arrayBuffer synchronously to guarantee complete frameCount
    const arrayBuffer = await gifBlob.arrayBuffer();
    const decoder = new ImageDecoder({ data: arrayBuffer, type: "image/gif" });
    await decoder.tracks.ready;

    const track = decoder.tracks.selectedTrack;
    if (!track) throw new Error("No image tracks found in GIF file.");

    const frameCount = track.frameCount;
    if (frameCount === 0) throw new Error("GIF contains 0 frames.");

    // Decode first frame to get natural dimensions
    const firstFrameResult = await decoder.decode({ frameIndex: 0 });
    let w = firstFrameResult.image.displayWidth;
    let h = firstFrameResult.image.displayHeight;
    firstFrameResult.image.close();

    // H.264 Baseline requires even dimensions
    if (w % 2 !== 0) w -= 1;
    if (h % 2 !== 0) h -= 1;
    if (w <= 0 || h <= 0) throw new Error("Invalid GIF dimensions: " + w + "x" + h);

    const muxer = new Mp4Muxer.Muxer({
      target: new Mp4Muxer.ArrayBufferTarget(),
      video: {
        codec: "avc",
        width: w,
        height: h
      },
      fastStart: "in-memory"
    });

    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => console.error("[REanimated] VideoEncoder error:", e)
    });

    encoder.configure({
      codec: "avc1.42001E", // Baseline profile
      width: w,
      height: h,
      bitrate: 2_000_000,
      framerate: 25,
      avc: { format: "avc" }
    });

    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");

    let timestamp = 0; // microseconds
    for (let i = 0; i < frameCount; i++) {
      const frameResult = await decoder.decode({ frameIndex: i });
      const img = frameResult.image;
      const duration = img.duration || 100000; // default 100ms (10 fps) if missing

      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      const videoFrame = new VideoFrame(canvas, {
        timestamp: timestamp,
        duration: duration
      });
      img.close();

      encoder.encode(videoFrame, { keyFrame: i === 0 || i % 30 === 0 });
      videoFrame.close();

      timestamp += duration;

      if (onProgress && (i % 2 === 0 || i === frameCount - 1)) {
        onProgress(i + 1, frameCount);
      }
    }

    await encoder.flush();
    encoder.close();
    muxer.finalize();

    return new Blob([muxer.target.buffer], { type: "video/mp4" });
  }

  // Attach an MP4 blob to the active chat as a WhatsApp looping GIF
  async function attachMp4AsGif(mp4Blob, filename = "animation.mp4", label = "GIF") {
    try {
      const chatCol = window.require("WAWebChatCollection")?.ChatCollection;
      const chat = chatCol?.getActive ? chatCol.getActive() : null;
      if (!chat) {
        showToast("Please open a chat in WhatsApp first!");
        return false;
      }

      // Ensure any existing empty mid drawer (from dragenter) is closed before opening
      cleanupDropOverlay();

      const utils = window.require("WAWebComposeBoxUtils");
      const cmd = window.require("WAWebCmd")?.Cmd;
      const pickerOrigin = window.require("WAWebWamEnumMediaPickerOriginType")?.MEDIA_PICKER_ORIGIN_TYPE;

      const blobUrl = URL.createObjectURL(mp4Blob);
      const gifPromise = utils.fetchGif({
        accessibilityLabel: label,
        attribution: 0,
        filename: filename,
        gifUrl: blobUrl
      });

      // Small tick delay to allow existsDrawer() to reset if an empty drawer was just closed
      setTimeout(() => {
        try {
          cmd.attachMediaDrawer({
            chat: chat,
            attachments: [gifPromise],
            bot3pMediaInputAuthorized: false,
            fileOrigin: (pickerOrigin && pickerOrigin.CHAT_GIF_INAPP) || 7
          });
        } catch (innerErr) {
          console.error("[REanimated] attachMediaDrawer error:", innerErr);
        }
      }, 50);

      return true;
    } catch (e) {
      console.error("[REanimated] attach error:", e);
      showToast("Error attaching GIF: " + e.message);
      return false;
    }
  }

  // 1. CAPTURE-PHASE DROP INTERCEPTOR
  // Runs before any other listener (including WAllie desktop preload and WhatsApp default handlers)
  window.addEventListener("drop", async (e) => {
    const dt = e.dataTransfer;
    const files = dt?.files;
    if (!files || files.length === 0) return;

    let gifFile = null;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.name.toLowerCase().endsWith(".gif") || f.type === "image/gif") {
        gifFile = f;
        break;
      }
    }

    if (!gifFile) return;

    // We have a dropped GIF! Intercept and prevent default handling as a static image
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    cleanupDropOverlay();
    console.log("[REanimated] Intercepted dropped GIF in window capture:", gifFile.name);
    showToast("Converting dropped GIF to native WhatsApp GIF...");

    try {
      const mp4Blob = await gifToMp4(gifFile, (current, total) => {
        showToast("Converting frames (" + current + "/" + total + ")...");
      });
      const filename = gifFile.name.replace(/\.gif$/i, ".mp4");
      await attachMp4AsGif(mp4Blob, filename, gifFile.name);
      showToast("GIF attached successfully!");
    } catch (err) {
      console.error("[REanimated] Conversion failed:", err);
      showToast("Failed to convert GIF: " + err.message);
    }
  }, true); // Use CAPTURE phase so this fires before WAllie's bubble drop handler!

  // 2. WEBPACK MODULE HOOKS WITH RESILIENT RETRY POLLING
  function initWebpackHooks() {
    function tryHook() {
      try {
        if (typeof window.require !== "function") return false;

        let allHooked = true;

        // Hook AttachMedia.prototype.sendToChat
        try {
          const AttachMedia = window.require("WAWebAttachMediaModel")?.AttachMedia;
          if (AttachMedia && !AttachMedia.prototype.__wallieHooked) {
            const origSendToChat = AttachMedia.prototype.sendToChat;
            AttachMedia.prototype.sendToChat = function (args) {
              if (this.isGif) {
                if (this.mediaPrep && this.mediaPrep.mediaData) {
                  this.mediaPrep.mediaData.set({
                    isGif: true,
                    gifAttribution: this.gifAttribution || 0
                  });
                }
                if (args && args.options) {
                  args.options.isGif = true;
                  if (args.options.placeholderProps) {
                    args.options.placeholderProps.isGif = true;
                    args.options.placeholderProps.gifAttribution = this.gifAttribution || 0;
                  }
                }
              }
              return origSendToChat.apply(this, arguments);
            };
            AttachMedia.prototype.__wallieHooked = true;
            console.log("[REanimated] AttachMedia hooked successfully!");
          }
        } catch (amErr) {
          allHooked = false;
        }

        // Hook MediaPrep.prototype.sendToChat
        try {
          const MediaPrep = window.require("WAWebMediaPrep");
          if (MediaPrep && !MediaPrep.prototype.__wallieHooked) {
            const origPrepSend = MediaPrep.prototype.sendToChat;
            MediaPrep.prototype.sendToChat = function (args) {
              if (this.mediaData && this.mediaData.isGif) {
                this.mediaData.set({
                  isGif: true,
                  gifAttribution: this.mediaData.gifAttribution || 0
                });
                if (args && args.options) {
                  args.options.isGif = true;
                  if (args.options.placeholderProps) {
                    args.options.placeholderProps.isGif = true;
                    args.options.placeholderProps.gifAttribution = this.mediaData.gifAttribution || 0;
                  }
                }
              }
              return origPrepSend.apply(this, arguments);
            };
            MediaPrep.prototype.__wallieHooked = true;
            console.log("[REanimated] MediaPrep hooked successfully!");
          }
        } catch (mpErr) {
          allHooked = false;
        }

        return allHooked;
      } catch (err) {
        return false;
      }
    }

    window.__wallie_rehook = tryHook;

    if (!tryHook()) {
      const interval = setInterval(() => {
        if (tryHook()) clearInterval(interval);
      }, 300);
      setTimeout(() => clearInterval(interval), 60000);
    }
  }

  initWebpackHooks();

  // 3. VIDEO / GIF TOOLBAR ICON IN MEDIA EDITOR STRIP
  const GIF_ICON_PATH = 'M 21.86 48.93 L 25.44 48.93 L 16.95 76.05 L 13.39 76.05 Z M 40.49 57.58 L 40.49 47.91 L 46.28 47.91 L 46.28 72.99 L 40.49 72.99 L 40.49 70.38 C 39.69 71.44 38.82 72.22 37.86 72.72 C 36.90 73.21 35.80 73.46 34.55 73.46 C 32.32 73.46 30.49 72.58 29.07 70.82 C 27.64 69.05 26.92 66.77 26.92 63.99 C 26.92 61.20 27.64 58.92 29.07 57.16 C 30.49 55.39 32.32 54.51 34.55 54.51 C 35.79 54.51 36.89 54.76 37.85 55.26 C 38.81 55.76 39.69 56.53 40.49 57.58 Z M 36.69 69.27 C 37.92 69.27 38.85 68.83 39.50 67.93 C 40.16 67.02 40.49 65.71 40.49 63.99 C 40.49 62.27 40.16 60.96 39.50 60.05 C 38.85 59.15 37.92 58.69 36.69 58.69 C 35.46 58.69 34.52 59.15 33.86 60.05 C 33.21 60.96 32.89 62.27 32.89 63.99 C 32.89 65.71 33.21 67.02 33.86 67.93 C 34.52 68.83 35.46 69.27 36.69 69.27 Z M 54.09 65.27 L 60.04 59.07 L 50.95 59.07 L 50.95 54.94 L 66.69 54.94 L 66.69 58.97 L 59.95 65.96 C 61.69 66.06 63.02 66.24 63.95 66.47 C 65.30 66.83 66.44 67.61 67.37 68.83 C 68.20 69.93 68.62 71.25 68.62 72.79 C 68.62 75.17 67.71 76.98 65.89 78.21 C 64.05 79.46 61.39 80.08 57.89 80.08 C 56.66 80.08 55.42 79.98 54.19 79.79 C 52.94 79.59 51.70 79.29 50.50 78.88 L 50.50 74.10 C 51.65 74.68 52.81 75.12 53.97 75.41 C 55.10 75.71 56.22 75.86 57.33 75.86 C 58.97 75.86 60.23 75.58 61.11 75.01 C 61.98 74.43 62.42 73.61 62.42 72.55 C 62.42 71.46 61.97 70.63 61.08 70.05 C 60.18 69.50 58.86 69.22 57.11 69.22 L 54.09 69.22 Z M 85.43 69.21 L 85.43 72.99 L 72.97 72.99 L 72.97 69.21 L 76.43 69.21 L 76.43 58.72 L 72.97 58.72 L 72.97 54.94 L 85.43 54.94 L 85.43 58.72 L 82.20 58.72 L 82.20 69.21 Z M 102.84 47.91 L 102.84 51.71 L 99.65 51.71 C 98.84 51.71 98.27 51.86 97.95 52.15 C 97.63 52.44 97.47 52.95 97.47 53.69 L 97.47 54.94 L 102.40 54.94 L 102.40 59.07 L 97.47 59.07 L 97.47 72.99 L 91.70 72.99 L 91.70 59.07 L 88.83 59.07 L 88.83 54.94 L 91.70 54.94 L 91.70 53.69 C 91.70 51.72 92.25 50.27 93.34 49.33 C 94.43 48.39 96.13 47.91 98.43 47.91 Z M 111.03 48.93 L 114.61 48.93 L 106.12 76.05 L 102.56 76.05 Z';

  function isMediaDrawerOpen() {
    try {
      const mid = window.require("WAWebDrawerManagerGlobalContext")?.getGlobalDrawerManager?.("mid");
      if (mid && typeof mid.existsDrawer === "function" && mid.existsDrawer()) return true;
      const chat = window.require("WAWebChatCollection")?.ChatCollection?.getActive?.();
      if (chat?.attachMediaContents?.getActive?.()) return true;
    } catch {}
    return false;
  }

  function updateToggleUI(container, model) {
    const isGifStr = String(!!model.isGif);
    if (container.dataset.isGif === isGifStr && container.childElementCount > 0) {
      return;
    }
    container.dataset.isGif = isGifStr;
    const isGif = !!model.isGif;
    const btn = container.querySelector("button") || container;
    btn.title = isGif ? "GIF mode active (click to send as video)" : "Video mode (click to send as looping GIF)";
    btn.setAttribute("aria-label", btn.title);
    btn.setAttribute("aria-pressed", isGifStr);
    btn.style.color = isGif ? "#00a884" : "rgba(255, 255, 255, 0.6)";
    btn.style.backgroundColor = isGif ? "rgba(0, 168, 132, 0.18)" : "transparent";
  }

  function findMediaToolbarStrip() {
    // 1. If picture tools strip exists (image or future video tools), use it directly
    const toolAnchor = document.querySelector('[data-testid="wds-ic-hd-settings"], [data-testid="crop-rotate-button"]');
    if (toolAnchor && toolAnchor.parentElement) {
      return toolAnchor.parentElement;
    }

    // 2. Video media editor top bar: [Close button, center strip container]
    const closeBtns = document.querySelectorAll('[role="button"][aria-label="Close"], button[aria-label="Close"]');
    for (let i = 0; i < closeBtns.length; i++) {
      const closeBtn = closeBtns[i];
      const topBar = closeBtn.parentElement;
      if (topBar && topBar.children.length >= 2 && closeBtn.getBoundingClientRect().x > 300) {
        const centerSlot = topBar.children[1];
        if (centerSlot) return centerSlot;
      }
    }
    return null;
  }

  function getPreviewVideos(active) {
    const videos = Array.from(document.querySelectorAll("[data-animate-attach-media] video"));
    if (active?.fullPreview) {
      const matching = videos.filter((v) => v.src === active.fullPreview);
      if (matching.length > 0) return matching;
    }
    return videos;
  }

  function syncPreviewVideoMute(active) {
    if (!active || active.type !== "video") return;
    const isGif = !!active.isGif;
    const videos = getPreviewVideos(active);

    for (const video of videos) {
      if (!video.__wallieMuteGuardAttached) {
        video.__wallieMuteGuardAttached = true;
        const enforceIfGif = () => {
          const currentChat = window.require?.("WAWebChatCollection")?.ChatCollection?.getActive?.();
          const currentActive = currentChat?.attachMediaContents?.getActive?.();
          if (currentActive?.type === "video" && currentActive?.isGif && !video.muted) {
            video.muted = true;
          }
        };
        video.addEventListener("volumechange", enforceIfGif);
        video.addEventListener("play", enforceIfGif);
        video.addEventListener("loadeddata", enforceIfGif);
      }

      if (isGif) {
        if (!video.muted) {
          video.muted = true;
        }
        video.__wallieGifMuted = true;
      } else if (video.__wallieGifMuted) {
        video.__wallieGifMuted = false;
        video.muted = false;
      }
    }
  }

  function checkMediaEditorVideo() {
    try {
      if (typeof window.require !== "function") return;
      const chat = window.require("WAWebChatCollection")?.ChatCollection?.getActive();
      const c = chat?.attachMediaContents;
      const active = c?.getActive?.();
      const existingToggle = document.getElementById("wallie-gif-video-toggle");

      // Keep composer URL bubble hidden while media drawer is open
      const badge = document.getElementById("wallie-gif-selector-badge");
      if (badge && !badge.__isLoading && isMediaDrawerOpen()) {
        badge.style.display = "none";
      }

      if (!active || active.type !== "video") {
        if (existingToggle) existingToggle.remove();
        return;
      }

      syncPreviewVideoMute(active);

      // Ensure lazy media modules are hooked once the drawer is active
      if (!window.__wallie_all_hooked && typeof window.__wallie_rehook === "function") {
        window.__wallie_all_hooked = window.__wallie_rehook();
      }

      if (existingToggle && document.contains(existingToggle)) {
        updateToggleUI(existingToggle, active);
        return;
      }

      const strip = findMediaToolbarStrip();
      if (!strip) return;

      const wrapper = document.createElement("div");
      wrapper.id = "wallie-gif-video-toggle";
      wrapper.style.cssText = [
        "display: inline-flex",
        "align-items: center",
        "justify-content: center",
        "flex: none"
      ].join(";");

      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "button");
      btn.tabIndex = 0;
      btn.style.cssText = [
        "min-width: 52px",
        "height: 36px",
        "border-radius: 18px",
        "border: none",
        "background: transparent",
        "display: inline-flex",
        "align-items: center",
        "justify-content: center",
        "cursor: pointer",
        "padding: 0 8px",
        "outline: none",
        "transition: background-color 0.15s ease, color 0.15s ease"
      ].join(";");

      btn.innerHTML = '<span aria-hidden="true" style="display:flex;align-items:center;justify-content:center;"><svg viewBox="12 46 104 36" width="40" height="15" fill="currentColor"><path d="' + GIF_ICON_PATH + '"/></svg></span>';

      btn.onmouseenter = () => {
        const isGif = wrapper.dataset.isGif === "true";
        btn.style.backgroundColor = isGif ? "rgba(0, 168, 132, 0.28)" : "rgba(255, 255, 255, 0.1)";
      };
      btn.onmouseleave = () => {
        const isGif = wrapper.dataset.isGif === "true";
        btn.style.backgroundColor = isGif ? "rgba(0, 168, 132, 0.18)" : "transparent";
      };

      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const currentChat = window.require("WAWebChatCollection")?.ChatCollection?.getActive();
        const currentActive = currentChat?.attachMediaContents?.getActive?.();
        if (!currentActive) return;

        const nextState = !currentActive.isGif;

        currentActive.set({
          isGif: nextState,
          gifAttribution: nextState ? 0 : undefined,
          isVideoMuted: nextState
        });

        if (currentActive.mediaPrep && currentActive.mediaPrep.mediaData) {
          currentActive.mediaPrep.mediaData.set({
            isGif: nextState,
            gifAttribution: nextState ? 0 : undefined
          });
        }

        updateToggleUI(wrapper, currentActive);
        syncPreviewVideoMute(currentActive);
        showToast(nextState ? "Sending as looping GIF (no audio)" : "Sending as standard video");
      };

      wrapper.appendChild(btn);
      updateToggleUI(wrapper, active);
      strip.appendChild(wrapper);
    } catch (e) {
      console.warn("[REanimated] checkMediaEditorVideo error:", e);
    }
  }

  // 4. COMPOSER URL DETECTION + FLOATING TEXT-TOOLS BUBBLE
  const SPINNER_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="animation: wallie-spin 0.8s linear infinite;"><style>@keyframes wallie-spin { 100% { transform: rotate(360deg); } }</style><circle cx="12" cy="12" r="10" stroke-opacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10"/></svg>';
  const GIF_ICON_SVG = '<svg width="34" height="13" viewBox="12 46 104 36" fill="currentColor"><path d="' + GIF_ICON_PATH + '"/></svg>';

  function checkComposerText() {
    const composer = document.querySelector('footer [contenteditable="true"]');
    let badge = document.getElementById("wallie-gif-selector-badge");
    if (!composer || isMediaDrawerOpen()) {
      if (badge && !badge.__isLoading) badge.style.display = "none";
      return;
    }

    const text = (composer.innerText || "").trim();
    const urlMatch = text.match(/https?:\/\/[^\s]+(?:\.gif|\.mp4|[^\s]*giphy\.com\/[^\s]+|[^\s]*tenor\.com\/[^\s]+)/i);

    if (urlMatch) {
      const detectedUrl = urlMatch[0];
      if (!badge) {
        badge = document.createElement("div");
        badge.id = "wallie-gif-selector-badge";
        badge.setAttribute("role", "menu");
        badge.style.cssText = [
          "position: fixed",
          "z-index: 300",
          "background: rgb(22, 23, 23)",
          "color: rgb(250, 250, 250)",
          "padding: 4px",
          "border-radius: 9999px",
          "border: 1px solid rgba(255, 255, 255, 0.1)",
          "box-shadow: 0 12px 16px -4px rgba(10, 10, 10, 0.1), 0 2px 8px rgba(0, 0, 0, 0.35)",
          "font-family: inherit",
          "display: flex",
          "align-items: center"
        ].join(";");

        const innerBtn = document.createElement("button");
        innerBtn.type = "button";
        innerBtn.style.cssText = [
          "height: 32px",
          "padding: 0 12px",
          "border-radius: 9999px",
          "border: none",
          "background: transparent",
          "color: rgb(250, 250, 250)",
          "font-family: inherit",
          "font-size: 13px",
          "font-weight: 500",
          "cursor: pointer",
          "display: inline-flex",
          "align-items: center",
          "gap: 6px",
          "transition: background-color 0.15s ease"
        ].join(";");
        innerBtn.innerHTML = GIF_ICON_SVG + '<span>Attach as GIF</span>';
        innerBtn.onmouseenter = () => { if (!badge.__isLoading) innerBtn.style.backgroundColor = "rgba(255, 255, 255, 0.1)"; };
        innerBtn.onmouseleave = () => { innerBtn.style.backgroundColor = "transparent"; };
        badge.appendChild(innerBtn);

        const targetParent = document.body || document.documentElement;
        targetParent.appendChild(badge);
      }

      const compRect = composer.getBoundingClientRect();
      if (compRect.width > 0 && compRect.height > 0) {
        badge.style.top = Math.max(8, Math.round(compRect.top - 48)) + "px";
        badge.style.right = Math.max(16, Math.round(window.innerWidth - compRect.right)) + "px";
        badge.style.bottom = "auto";
      }

      badge.style.display = "flex";
      const innerBtn = badge.querySelector("button") || badge;
      innerBtn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (badge.__isLoading) return;

        badge.__isLoading = true;
        innerBtn.style.pointerEvents = "none";
        innerBtn.style.opacity = "0.85";
        innerBtn.style.backgroundColor = "transparent";

        function setButtonState(icon, label) {
          innerBtn.innerHTML = icon + '<span>' + label + '</span>';
        }

        setButtonState(SPINNER_SVG, "Downloading GIF...");

        try {
          const { blob, contentType } = await fetchMediaViaBridge(detectedUrl);

          let mp4Blob = blob;
          if (contentType.includes("gif") || detectedUrl.toLowerCase().endsWith(".gif")) {
            setButtonState(SPINNER_SVG, "Converting frames...");
            mp4Blob = await gifToMp4(blob, (current, total) => {
              setButtonState(SPINNER_SVG, "Converting (" + current + "/" + total + ")...");
            });
          }

          setButtonState(SPINNER_SVG, "Opening drawer...");
          await attachMp4AsGif(mp4Blob, "animation.mp4", "Custom GIF");
          showToast("GIF attached successfully!");
        } catch (fetchErr) {
          console.error("[REanimated] Direct URL fetch failed:", fetchErr);
          showToast("Failed to attach GIF from URL: " + fetchErr.message);
        } finally {
          badge.__isLoading = false;
          innerBtn.style.pointerEvents = "auto";
          innerBtn.style.opacity = "1";
          setButtonState(GIF_ICON_SVG, "Attach as GIF");
          if (isMediaDrawerOpen()) {
            badge.style.display = "none";
          }
        }
      };
    } else {
      if (badge && !badge.__isLoading) badge.style.display = "none";
    }
  }

  document.addEventListener("input", checkComposerText, true);
  document.addEventListener("keyup", checkComposerText, true);

  // 5. OBSERVER FOR MEDIA DRAWER & DOM MUTATIONS
  // Safely observes document.documentElement (never null at document_start)
  let drawerRafPending = false;
  const drawerObserver = new MutationObserver(() => {
    if (drawerRafPending) return;
    drawerRafPending = true;
    requestAnimationFrame(() => {
      drawerRafPending = false;
      checkMediaEditorVideo();
    });
  });
  const rootTarget = document.documentElement || document.body;
  if (rootTarget) {
    drawerObserver.observe(rootTarget, { childList: true, subtree: true });
  }

  console.log("[WAllie - REanimated] Engine fully loaded and active.");
})();
