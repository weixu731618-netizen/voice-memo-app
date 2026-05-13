# Voice Memo

Minimal single-screen voice memo web app: tap the mic, speak, text appears and saves locally. Built with **React**, **Vite**, **TypeScript**, and **Tailwind CSS**. Uses the browser **Speech Recognition** API (with `webkit` prefix for Safari); speech logic lives in `src/App.tsx`.

## Run locally

1. Install [Node.js](https://nodejs.org/) (includes npm).
2. In this folder:

```bash
cd voice-memo
npm install
npm run dev
```

3. Open the URL shown (usually `http://localhost:5173`).

For iPhone: use **HTTPS** or **localhost** so the microphone and speech APIs are allowed. After `npm run build`, serve `dist/` over HTTPS (for example with `npm run preview` on your LAN) to test on a real device.

## Scripts

| Command        | Action                    |
| -------------- | ------------------------- |
| `npm run dev`  | Dev server with hot reload |
| `npm run build`| Production build to `dist/` |
| `npm run preview` | Serve the production build |

## PWA and offline

- **`public/manifest.json`** — `name` / `short_name`: **Voice Memo**, `theme_color` / `background_color` `#F2F2F7`, standalone display, PNG icons (`icon-192.png`, `icon-512.png`) plus SVG.
- **`index.html`** — mobile viewport (`viewport-fit=cover`), `theme-color`, `apple-mobile-web-app-*`, `apple-touch-icon` (180×180 PNG), `manifest` link.
- **`public/sw.js`** — precaches shell + icons; **network-first** for navigations (fresh when online), **cached HTML** when offline after at least one online visit; caches same-origin static assets on success.
- Service worker registers **only in production** (`npm run build` / `npm run preview`) so dev HMR is unaffected.
- **iPhone**: open the deployed **HTTPS** URL in Safari → Share → **Add to Home Screen**.
