import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import { inspectAttr } from 'kimi-plugin-inspect-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // A Vercel deployment serves only the frontend; /api must point to the PC's
  // public HTTPS endpoint instead of silently requesting static HTML from Vercel.
  if (process.env.VERCEL === '1') {
    const env = loadEnv(mode, process.cwd(), 'VITE_');
    let backend: URL;
    try {
      backend = new URL((process.env.VITE_API_URL || env.VITE_API_URL || '').trim());
    } catch {
      throw new Error('Set VITE_API_URL to the public HTTPS backend URL before deploying to Vercel.');
    }
    if (backend.protocol !== 'https:' || backend.username || backend.password || backend.search || backend.hash ||
        ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(backend.hostname)) {
      throw new Error('VITE_API_URL must be a public HTTPS backend URL without credentials or query parameters.');
    }
  }
  return {
    // Use absolute asset URLs so the app works when FastAPI serves it on nested routes
    base: '/',
    plugins: [inspectAttr(), react()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      // Make frontend dev work without requiring `VITE_API_URL`.
      proxy: {
        '/api': 'http://127.0.0.1:8000',
      },
    },
  };
});
