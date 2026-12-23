# EZTools

**[Open EZTools](https://extolls.amar333me.workers.dev)** and use it in your browser. Nothing to install.

Basic file tools that run entirely in the browser. No accounts, and files are never uploaded.

| Tool | What it does |
| --- | --- |
| File Converter | Detects pictures, PDFs, video and sound, and offers the formats each can become |
| Image to PDF | Several pictures (and PDFs) into one PDF: reorder, turn, page size, border |
| Image Editor | Crop to passport, postcard, polaroid, print and screen sizes; enhance; text; print sheets |
| File Compressor | Any file, by feel or under a size limit |
| Video Converter | Container, video and audio codec, frame rate, size, trim, with a real preview |

## Run it

The tools are a static site with no build step, but browsers block modules on `file://`, so serve the folder:

    npx serve .        # or: python3 -m http.server

## Put it online

Set up for Cloudflare's free plan (`wrangler.jsonc`): import this repository under Workers & Pages, and every push to `main` updates the site. Any other static host works too: serve the folder as it is.

The video engine is stored packed (`vendor/ffmpeg-core.wasm.gz`, 10 MB) because Cloudflare refuses files over 25 MiB. If a host refuses `.gz` files, unpack it next to the original (`gunzip -k`); the site falls back to `ffmpeg-core.wasm`.

## Suggestions

The "Suggest a tool" form posts to `worker/index.js`, the only server code here. It keeps the words people type and the time, nothing else, in a Cloudflare KV store that is created on the first deploy. To read them: Cloudflare dashboard, Storage & Databases, KV, the store ending in `suggestions`, KV Pairs. On any other host the form offers a GitHub issue instead.

## How it works

- `js/main.js` routes and runs the home page, side panel and dark mode; each tool is one file in `js/tools/`.
- `js/media.js` tries the browser's own video encoder first (WebCodecs, through mediabunny), then falls back to ffmpeg in WebAssembly (`js/engine.js`), which is much slower.
- H.265, VP9 and Opus are offered only where the browser itself can write them: this ffmpeg build hangs or crashes on all three.
- `js/pdf.js` shrinks the pictures inside PDFs and Office files, and leaves the text alone.
- Every library and font is in `vendor/` and `fonts/`. On its own address the page also sets a security policy that blocks connections to any other site.

## Limits

- Files are held in memory while they are processed. Expect trouble with results above roughly 1–2 GB.
- WebAssembly ffmpeg uses one core. A long video the browser cannot decode itself can take longer than it plays.
- Needs a browser from 2023 or later.

## Licences

`vendor/ffmpeg-core` 0.12.6 is **GPL-2.0-or-later** (it includes x264). The site's `licences.html` tells visitors where its source is; keep that page: https://github.com/ffmpegwasm/ffmpeg.wasm. Others: mediabunny 1.66.5 (MPL-2.0), pdf.js 4.10.38 (Apache-2.0), pdf-lib 1.17.1 (MIT), fflate 0.8.2 (MIT), heic2any 0.0.4 (MIT, includes libheif, LGPL). Fonts: Instrument Sans, Gabarito, Atkinson Hyperlegible Next (OFL).
