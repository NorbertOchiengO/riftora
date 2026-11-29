import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

// Replaces __SITE_URL__ in index.html with VITE_SITE_URL (e.g. the production
// domain, no trailing slash) so social-sharing images get absolute URLs.
// If VITE_SITE_URL is not set the paths stay relative, which still works on the
// site itself but many social networks need the absolute form.
function siteUrl(env) {
  const url = (env.VITE_SITE_URL ?? '').trim().replace(/\/+$/, '')
  return {
    name: 'riftora-site-url',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', url),
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), siteUrl(loadEnv(mode, process.cwd(), 'VITE_'))],
}))
