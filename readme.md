# Rutvik Bhanderi — 3D Interactive AI Portfolio

An interactive 3D WebGL developer room portfolio built with **Three.js**, custom **GLSL shaders**, **HTML5 Canvas textures**, **Web Audio API** visualizations, **GSAP** camera choreography, automated **GitHub public repository synchronization**, and an in-room **AI Assistant**.

---

## Tech Stack

### 3D Engine, Graphics & Shaders
- **Three.js (`^0.130.1`)** — `WebGLRenderer` with sRGB output encoding, antialiasing, `PerspectiveCamera` with automatic aspect-aware subject framing, and `THREE.Raycaster` for 3D hover/click interaction.
- **GLSL Shaders (`glslify-loader`, `raw-loader`, `glsl-blend`)** —
  - Multi-texture baked room lighting (`Baked.js`) blending Day, Night, and Neutral lightmaps with dynamic RGB-channel emissive light mixing for the TV, desk strip, and monitor glow.
  - Animated Perlin noise shader (`CoffeeSteam.js`, `perlin2d.glsl`) for rising steam.
  - Custom corner-shaded studio walls and atmospheric 360° gradient sky dome (`RoomExtension.js`) using single-sided inward geometry so the room stays visible when orbiting around exterior walls.
- **3D Asset Pipeline** — Compressed `.glb` models decoded at runtime using **Draco** decoders (`static/draco/`) and **Basis** texture transcoding (`static/basis/`).
- **Dynamic `CanvasTexture` Displays** — High-resolution interactive 2D canvases rendered live onto 3D meshes (`PcScreen.js`, `LaptopScreen.js`, `TvPlayer.js`) and framed wall art.

### Interactive Modules, AI & GitHub Sync
- **In-Room AI Assistant (`ChatService.js` & `LaptopScreen.js`)** — Powered by the **Groq Chat Completions API** (`openai/gpt-oss-120b` with `qwen/qwen3.8-27b` fallback), rendered directly inside the 3D MacBook screen with UV raycast input/button hit-testing, rich-text layout, mouse-wheel scrolling, and strict scope guardrails. Automatically awaits live GitHub sync (`waitForGitHubSync()`), subscribes to `projects:updated`, dynamically injects synced repository metadata and README-derived `aiSummary` details into the live system prompt on every request, and uses dynamic project-token matching (`getMatchedProjects()`) so questions about newly published repositories work seamlessly while enforcing hard off-topic boundaries.
- **Automated Public GitHub Sync & Live README Enrichment (`scripts/sync-github.mjs`, `readmeParser.mjs`, `GitHubSync.js`)** — Keeps both the **Projects showcase (`ScrollController.js`, `PcScreen.js`)** and **Rutvik AI (`ChatService.js`)** synchronized with public GitHub repositories using a two-layer pipeline:
  - **Daily Scheduled Sync (`.github/workflows/sync-github.yml` & `scripts/sync-github.mjs`)**: Runs daily via GitHub Actions (and on demand via `npm run sync:github`) to fetch public repositories, parse each repo's `README.md` via `src/utils/readmeParser.mjs` for stack tags, structured descriptions, and AI summaries (`aiSummary`), hide private/removed repos, and regenerate `src/data/githubProjects.json`.
  - **24-Hour Runtime Sync (`GitHubSync.js`)**: Runs `syncPublicReposDaily()` at startup with per-browser 24-hour `localStorage` caching (`rutvik_github_daily_sync_v2`). When brand-new public repositories appear between daily scheduled runs, it fetches their raw `README.md` (`raw.githubusercontent.com` with GitHub REST API fallback), extracts stack and `aiSummary` details on the client, updates `portfolioData.projects`, and emits `projects:updated` across the UI, 3D PC monitor, and chat service.
- **Smart TV Music System (`TvPlayer.js`)** — Live **Web Audio API** (`AudioContext`, `AnalyserNode` FFT spectrum) driving real-time equalizer bars, track progress, adaptive UI CSS accent colors, and room ambient backlight synchronization.
- **3D Workstation Monitor (`PcScreen.js`)** — Desktop environment with synchronized live syntax-highlighted code typing and simulated terminal execution.
- **Camera & Controls (`Navigation.js`, `ScrollController.js`)** — **GSAP (`^3.7.1`)** transitions between room zones, orbit/pan/zoom navigation (`normalize-wheel`), touch gesture support, keyboard shortcuts, and glassmorphic HUD controls.

### Frontend, Tooling & Build
- **Vanilla JavaScript (ES6 Modules)**, **HTML5**, and **CSS3** (custom glassmorphic UI, responsive layouts, *Plus Jakarta Sans* and *JetBrains Mono* typography).
- **Webpack 5 (`^5.113.0`)** & **Babel (`@babel/core`, `@babel/preset-env`)** for bundling, CSS extraction (`mini-css-extract-plugin`), HTML templating (`html-webpack-plugin`), and static asset copying (`copy-webpack-plugin`).
- **Express Middleware + `webpack-dev-server`** — Serves static `.mp3`/`.mp4` media with native HTTP `206` range-request streaming during local development.
- **Debug Utilities** — Optional `#debug` hash mode integrating **Tweakpane** and **Stats.js**.

---

## Architecture Overview

```text
.github/
  workflows/
    sync-github.yml      # Daily GitHub Actions job syncing public repos & README summaries
bundler/
  webpack.common.js      # Entry, Babel, CSS, asset, and GLSL rules
  webpack.dev.js         # Local dev server (localhost:8080) with Express media streaming
  webpack.prod.js        # Optimized production build -> ./dist
scripts/
  sync-github.mjs        # CLI sync script generating src/data/githubProjects.json from public repos
src/
  index.html             # App shell & HUD dock markup
  style.css              # Glassmorphism UI, dock, cards, and responsive styling
  script.js              # Experience bootstrap
  data/
    portfolio.js         # Developer profile, camera targets, and merged project data
    githubProjects.json  # Auto-synced public GitHub repositories, stacks & AI summaries
  utils/
    readmeParser.mjs     # Shared Markdown README & tech-stack extractor (Node & browser)
  Experience/
    Experience.js        # Scene, renderer, resize, animation loop, daily runtime sync trigger
    Baked.js             # Multi-map baked lighting & shader uniforms
    RoomExtension.js     # Extended studio floor, inward walls, wall art, sky dome
    Camera.js & Navigation.js
    GitHubSync.js        # 24h browser sync, runtime README enrichment & projects:updated emitter
    PcScreen.js          # 3D PC monitor code runner (subscribes to projects:updated)
    LaptopScreen.js      # 3D MacBook interactive AI chat screen
    TvPlayer.js          # 3D Smart TV Web Audio music player
    ChatService.js       # Client-side Groq LLM service, live synced repo context & hard guardrails
    ScrollController.js  # Zone transitions, raycasting, Projects HUD & live sync updates
static/                  # Compressed GLB models, baked textures, media, Draco & Basis decoders
```

---

## Running Locally

There is **no separate backend server** to start — all AI requests run client-side over HTTPS and the local frontend/media server runs together via Webpack + Express.

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start the development server & frontend:**
   ```bash
   npm run dev
   ```
   Opens automatically at `http://localhost:8080` (`npm start` runs the same server).

3. **Sync public GitHub repositories manually (optional):**
   ```bash
   npm run sync:github
   ```
   Refreshes `src/data/githubProjects.json` with current public repositories, tech stacks, and README-derived AI summaries.

4. **Build for production:**
   ```bash
   npm run build
   ```
   Outputs the static production bundle to `./dist`.
