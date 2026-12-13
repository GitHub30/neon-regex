import { defineConfig } from 'vite';

/**
 * Tiny zero-dependency Vite plugin that inlines the small compiled stylesheet (~9 KB gzipped)
 * into dist/index.html to eliminate the render-blocking CSS request on throttled mobile networks.
 */
function inlineSmallCssPlugin() {
  return {
    name: 'inline-small-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const htmlAsset = bundle['index.html'];
      if (!htmlAsset || htmlAsset.type !== 'asset') return;
      let html = String(htmlAsset.source);
      const i18nMap = {};
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (fileName.endsWith('.css') && chunk.type === 'asset') {
          const css = String(chunk.source).replace(/<\/style>/gi, '<\\/style>');
          const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const linkRe = new RegExp(`<link\\s+[^>]*href="[^"]*${escaped}"[^>]*>`, 'i');
          if (linkRe.test(html)) {
            html = html.replace(linkRe, `<style>${css}</style>`);
            delete bundle[fileName];
          }
        } else if (chunk.type === 'chunk') {
          const m = fileName.match(/i18n-(ja|en|zh|ko|vi)-[^/]+\.js$/);
          if (m) i18nMap[m[1]] = fileName;
        }
      }
      if (Object.keys(i18nMap).length) {
        html = html.replace('/*__NEON_I18N_MAP__*/null', JSON.stringify(i18nMap));
      }
      htmlAsset.source = html;
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/neon-regex/' : '/',
  plugins: [inlineSmallCssPlugin()],
  build: {
    outDir: 'dist',
    target: 'es2022',
    minify: 'esbuild',
    cssMinify: 'esbuild',
    sourcemap: false,
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/src/i18n/') && !id.includes('index.js')) {
            const match = id.match(/\/src\/i18n\/([a-z]{2})\.js$/);
            if (match) return `i18n-${match[1]}`;
          }
        },
      },
    },
  },
  worker: {
    format: 'es',
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
}));
