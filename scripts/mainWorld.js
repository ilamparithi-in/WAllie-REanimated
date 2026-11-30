/**
 * WAllie - REanimated: Main World Injected Script
 * Full reverse-engineered GIF integration for WhatsApp Web:
 * 1. Composer GIF URL detection with live progress attachment
 * 2. Drag & drop animated GIF ingestion via WebCodecs H.264 transcoding
 * 3. Media drawer VIDEO / GIF toggle ribbon with reactive mediaData sync
 */

(() => {
  if (window.__wallie_reanimated_initialized) return;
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
      document.body.appendChild(toast);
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
      document.body.classList.remove("wallie-file-dragging");

      // Dispatch dragleave so React component resets isDragging state
      const leaveEvt = new DragEvent("dragleave", { bubbles: true, cancelable: true });
      const chatPanel = document.querySelector("#main") || document.body;
      chatPanel.dispatchEvent(leaveEvt);
      document.dispatchEvent(leaveEvt);
      window.dispatchEvent(leaveEvt);

      // Hide any lingering overlay elements
      const overlayCandidates = document.querySelectorAll('[data-testid*="drop"], [data-testid*="drag"], [data-testid*="overlay"]');
      overlayCandidates.forEach((el) => {
        if ((el.textContent || "").includes("Drop files here")) {
          el.style.display = "none";
        }
      });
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
    const frameCount = track.frameCount;
    if (!frameCount || frameCount <= 0) {
      throw new Error("GIF contains no decodable frames.");
    }

    // Decode first frame to inspect natural dimensions
    const firstFrame = await decoder.decode({ frameIndex: 0 });
    let w = firstFrame.image.displayWidth;
    let h = firstFrame.image.displayHeight;
    firstFrame.image.close();

    // H.264 profile requires even width and height
    w = (w % 2 !== 0) ? w + 1 : w;
    h = (h % 2 !== 0) ? h + 1 : h;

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

      cleanupDropOverlay();

      cmd.attachMediaDrawer({
        chat: chat,
        attachments: [gifPromise],
        bot3pMediaInputAuthorized: false,
        fileOrigin: (pickerOrigin && pickerOrigin.CHAT_GIF_INAPP) || 7
      });

      setTimeout(cleanupDropOverlay, 50);
      return true;
    } catch (e) {
      console.error("[REanimated] attach error:", e);
      showToast("Error attaching GIF: " + e.message);
      return false;
    }
  }

  // 1. Drag & Drop Interceptor via WAWebEventFiles.getFiles
  try {
    const EventFiles = window.require("WAWebEventFiles");
    if (EventFiles && !EventFiles.__wallieHooked) {
      const origGetFiles = EventFiles.getFiles;
      EventFiles.getFiles = async function(event, r) {
        const dt = event?.dataTransfer;
        const files = dt?.files;
        if (files && files.length > 0) {
          let gifFile = null;
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            if (f.name.toLowerCase().endsWith(".gif") || f.type === "image/gif") {
              gifFile = f;
              break;
            }
          }

          if (gifFile) {
            console.log("[REanimated] Intercepted GIF in EventFiles.getFiles:", gifFile.name);
            showToast("Converting dropped GIF to native WhatsApp GIF...");

            (async () => {
              try {
                cleanupDropOverlay();
                const mp4Blob = await gifToMp4(gifFile, (current, total) => {
                  showToast("Converting frames (" + current + "/" + total + ")...");
                });
                const filename = gifFile.name.replace(/\.gif$/i, ".mp4");
                await attachMp4AsGif(mp4Blob, filename, gifFile.name);
                showToast("GIF attached successfully!");
                setTimeout(cleanupDropOverlay, 100);
              } catch (err) {
                console.error("[REanimated] Conversion failed:", err);
                showToast("Failed to convert GIF: " + err.message);
              }
            })();

            // Return empty array to WhatsApp so it does not attach as static image
            return [];
          }
        }
        return origGetFiles.apply(this, arguments);
      };
      EventFiles.__wallieHooked = true;
      console.log("[REanimated] WAWebEventFiles.getFiles hooked successfully!");
    }
  } catch (err) {
    console.warn("[REanimated] Failed to hook WAWebEventFiles:", err);
  }

  // Bubble-phase drop listener for overlay cleanup
  window.addEventListener("drop", () => {
    setTimeout(cleanupDropOverlay, 30);
  }, false);

  // 2. Video to GIF Toggle Ribbon + Hook sendToChat
  try {
    const AttachMedia = window.require("WAWebAttachMediaModel")?.AttachMedia;
    if (AttachMedia && !AttachMedia.prototype.__wallieHooked) {
      const origSendToChat = AttachMedia.prototype.sendToChat;
      AttachMedia.prototype.sendToChat = function(args) {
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
    }

    const MediaPrep = window.require("WAWebMediaPrep");
    if (MediaPrep && !MediaPrep.prototype.__wallieHooked) {
      const origPrepSend = MediaPrep.prototype.sendToChat;
      MediaPrep.prototype.sendToChat = function(args) {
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
    }
  } catch (hookErr) {
    console.warn("[REanimated] Error hooking sendToChat:", hookErr);
  }

  function checkMediaEditorVideo() {
    const chat = window.require("WAWebChatCollection")?.ChatCollection?.getActive();
    const c = chat?.attachMediaContents;
    const active = c?.getActive?.();
    const toggle = document.getElementById("wallie-gif-video-toggle");

    if (!active || active.type !== "video") {
      if (toggle) toggle.remove();
      return;
    }

    // Find the header controls area in the media drawer
    const closeBtn = document.querySelector('[data-animate-attach-media]')?.parentElement?.querySelector('[aria-label="Close"]');
    const header = closeBtn ? closeBtn.parentElement : null;
    if (header && !document.getElementById("wallie-gif-video-toggle")) {
      const toggleContainer = document.createElement("div");
      toggleContainer.id = "wallie-gif-video-toggle";
      toggleContainer.style.cssText = [
        "display: flex",
        "align-items: center",
        "gap: 6px",
        "margin-left: 16px",
        "background: rgba(255, 255, 255, 0.12)",
        "padding: 5px 14px",
        "border-radius: 16px",
        "cursor: pointer",
        "user-select: none",
        "font-size: 13px",
        "font-weight: 700",
        "letter-spacing: 0.5px",
        "border: 1px solid rgba(255,255,255,0.2)",
        "transition: all 0.2s ease"
      ].join(";");

      function updateToggleUI() {
        const isGif = !!active.isGif;
        toggleContainer.innerHTML =
          '<span style="color: ' + (!isGif ? '#00a884' : '#8696a0') + ';">VIDEO</span>' +
          '<span style="color: #667781;">/</span>' +
          '<span style="color: ' + (isGif ? '#00a884' : '#8696a0') + ';">GIF</span>';
      }

      toggleContainer.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const nextState = !active.isGif;

        active.set({
          isGif: nextState,
          gifAttribution: nextState ? 0 : undefined,
          isVideoMuted: nextState
        });

        if (active.mediaPrep && active.mediaPrep.mediaData) {
          active.mediaPrep.mediaData.set({
            isGif: nextState,
            gifAttribution: nextState ? 0 : undefined
          });
        }

        updateToggleUI();
        showToast(nextState ? "Sending as looping GIF (no audio)" : "Sending as standard video");
      };

      updateToggleUI();
      header.appendChild(toggleContainer);
    }
  }

  // 3. Composer URL detection + Interactive Progress Button
  const SPINNER_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="animation: wallie-spin 0.8s linear infinite;"><style>@keyframes wallie-spin { 100% { transform: rotate(360deg); } }</style><circle cx="12" cy="12" r="10" stroke-opacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10"/></svg>';
  const GIF_ICON_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M19 4H5c-1.11 0-2 .9-2 2v12c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-7.5 11h-1.5v-6h1.5v6zm4-3.5h-2.5v-1h2.5v-1.5h-4v6h4v-1.5h-2.5v-1h2.5v-1zM9.5 13.5v-3H7v5h4v-2H9.5z"/></svg>';

  function checkComposerText() {
    const composer = document.querySelector('footer [contenteditable="true"]');
    let badge = document.getElementById("wallie-gif-selector-badge");
    if (!composer) {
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
        badge.style.cssText = [
          "position: fixed",
          "bottom: 84px",
          "right: 28px",
          "z-index: 999999",
          "background: #00a884",
          "color: #ffffff",
          "padding: 8px 18px",
          "border-radius: 20px",
          "font-family: inherit",
          "font-size: 14px",
          "font-weight: 600",
          "cursor: pointer",
          "box-shadow: 0 4px 14px rgba(0,0,0,0.3)",
          "display: flex",
          "align-items: center",
          "gap: 8px",
          "transition: all 0.2s ease"
        ].join(";");

        badge.innerHTML = GIF_ICON_SVG + '<span>Attach as GIF</span>';
        badge.onmouseenter = () => { if (!badge.__isLoading) badge.style.transform = "scale(1.05)"; };
        badge.onmouseleave = () => { if (!badge.__isLoading) badge.style.transform = "scale(1.0)"; };
        document.body.appendChild(badge);
      }

      badge.style.display = "flex";
      badge.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (badge.__isLoading) return;

        badge.__isLoading = true;
        badge.style.pointerEvents = "none";
        badge.style.opacity = "0.9";
        badge.style.transform = "scale(1.0)";

        function setButtonState(icon, text) {
          badge.innerHTML = icon + '<span>' + text + '</span>';
        }

        setButtonState(SPINNER_SVG, "Downloading GIF...");

        try {
          // Fetch via extension background service worker (immune to webpage CSP & CORS)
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
          badge.style.pointerEvents = "auto";
          badge.style.opacity = "1";
          setButtonState(GIF_ICON_SVG, "Attach as GIF");
        }
      };
    } else {
      if (badge && !badge.__isLoading) badge.style.display = "none";
    }
  }

  document.addEventListener("input", checkComposerText, true);
  document.addEventListener("keyup", checkComposerText, true);

  // Observer for media drawer UI (VIDEO/GIF toggle)
  const drawerObserver = new MutationObserver(() => {
    checkMediaEditorVideo();
  });
  drawerObserver.observe(document.body, { childList: true, subtree: true });

  console.log("[WAllie - REanimated] Engine fully loaded and active.");
})();
