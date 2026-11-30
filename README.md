# WAllie - REanimated

> **Bring-your-own GIFs for WhatsApp Web without third-party API keys.**  
> *Reverse-engineered client-side GIF transcode and media ingestion engine built as a Chromium Manifest V3 extension.*

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue.svg)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Target: WhatsApp Web](https://img.shields.io/badge/Target-WhatsApp%20Web-25D366.svg)](https://web.whatsapp.com)


## The Problem

WhatsApp Web restricts GIF sharing exclusively to its built-in Tenor GIF search drawer. Unlike the mobile apps:
- Dragging and dropping an animated `.gif` file from your desktop file manager sends it as an unsupported file or a motionless, static single-frame picture.
- Entering a direct GIF or video URL gives no option to attach the media as a native looping GIF.
- Attaching a short video does not allow you to toggle "Send as GIF" (mute and continuous loop) directly in the media editor drawer.

Furthermore, integrating custom GIF providers into third-party extensions typically requires registering developer accounts, managing rate-limited API keys, or routing media through untrusted external proxy servers.

## The Solution: Reverse Engineered

**WAllie - REanimated** unlocks full GIF freedom by reverse-engineering WhatsApp Web's internal media ingestion pipelines (`WAWebComposeBoxUtils.fetchGif`, `WAWebCmd.attachMediaDrawer`, and `WAWebEventFiles.getFiles`).

1. **Hardware-Accelerated WebCodecs**: Uses Chromium's native `ImageDecoder` and `VideoEncoder` (H.264 Baseline Profile) combined with in-browser MP4 multiplexing (`mp4-muxer`) to transcode animated GIFs directly on your local CPU/GPU within milliseconds.
2. **Zero External API Keys**: Paste any direct media URL (Tenor, Giphy, Imgur, or self-hosted) and attach it instantly.
3. **Native Media Pipeline Integration**: Feeds transcoded silent looping MP4s directly into WhatsApp Web's media drawer as native `MEDIA_PICKER_ORIGIN_TYPE.CHAT_GIF_INAPP` items.
4. **100% Client-Side & Private**: All fetching and transcoding happens entirely inside your local browser. No analytics, tracking, or proxy relays.


## Features

- ⚡ **Direct URL Ingestion**: Type or paste any `.gif`, `.mp4`, Giphy, or Tenor link in the chat composer to pop up an interactive **"Attach as GIF"** button with live download & frame conversion progress.
- 🔄 **Drag & Drop Animated GIFs**: Drop any local `.gif` file directly into your chat. Automatically transcodes and attaches it as a native looping WhatsApp GIF.
- 🎥 **VIDEO / GIF Drawer Ribbon**: Switch seamlessly between standard video and silent looping GIF modes in the media drawer header before sending.
- 🔒 **Zero API Keys**: No developer accounts or Giphy/Tenor tokens required.


## How It Works

1. **Content Script Bridge (`scripts/contentBridge.js`)**: Injects `mp4-muxer.js` and `mainWorld.js` into WhatsApp Web's execution realm and bridges cross-origin fetches to the background worker.
2. **Background Service Worker (`scripts/background.js`)**: Handles cross-origin media fetches with `<all_urls>` host permissions, bypassing WhatsApp Web's strict Content Security Policy (CSP) and CORS restrictions.
3. **Main-World Hook (`scripts/mainWorld.js`)**: Intercepts `WAWebEventFiles.getFiles`, monitors the composer input for media URLs, and injects the VIDEO / GIF switcher ribbon into the media drawer.


## Installation

### Method A: Install in Google Chrome / Chromium / Brave / Edge (Unpacked)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/ilamparithi-in/WAllie-REanimated.git
   ```
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the cloned `WAllie-REanimated` directory.
5. Open [WhatsApp Web](https://web.whatsapp.com) and start sending GIFs!

### Method B: Built into WAllie Desktop

If you use [WAllie (Unofficial Electron-based WhatsApp Client for Linux with Multi-account and Extensions Support)](https://github.com/ilamparithi-in/WAllie), this extension is bundled natively as an integrated built-in extension under **Settings &rarr; Extensions**.


## Technical Disclaimers

- **Network Exposure**: Fetching media from direct external URLs causes your browser's background service worker to make direct HTTP/HTTPS requests to the host server, exposing your IP address to that host before sending.
- **Hardware Acceleration**: WebCodecs utilizes your device's GPU/hardware video acceleration where available. On low-end systems or very large GIF files (e.g. 50MB+), conversion time scales with frame count and resolution.


## Donate
Like my work? Consider buying me a Biriyani! [Donate](https://pseudosmp.github.io/donate)
