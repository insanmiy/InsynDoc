import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function preloadEditorChunks(): Plugin {
  return {
    name: 'preload-editor-chunks',
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        if (!context.bundle) return html;
        const tags: { tag: string; attrs: Record<string, string | boolean>; injectTo: 'head' }[] = [];
        const preloaded = new Set<string>();
        const addPreload = (fileName: string) => {
          if (preloaded.has(fileName) || html.includes(fileName)) return;
          preloaded.add(fileName);
          tags.push({
            tag: 'link',
            attrs: { rel: 'modulepreload', crossorigin: true, href: `/${fileName}` },
            injectTo: 'head'
          });
        };
        for (const item of Object.values(context.bundle)) {
          if (item.type === 'chunk' && /^(EditorWorkspace|docx-)/.test(item.name)) {
            addPreload(item.fileName);
            for (const dep of item.imports) addPreload(dep);
          } else if (item.type === 'asset' && /^assets\/EditorWorkspace-.*\.css$/.test(item.fileName)) {
            tags.push({
              tag: 'link',
              attrs: { rel: 'preload', as: 'style', href: `/${item.fileName}` },
              injectTo: 'head'
            });
          }
        }
        return { html, tags };
      }
    }
  };
}

export default defineConfig({
  plugins: [react(), preloadEditorChunks()],
  resolve: {
    alias: [
      // Strip unused non-English locales while keeping @docx-editor.dev/i18n/en intact.
      { find: /^@docx-editor\.dev\/i18n$/, replacement: path.resolve('src/i18n-en.ts') }
    ]
  },
  clearScreen: false,
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 1420, strictPort: true },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id, meta): string | undefined {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.endsWith('/src/i18n-en.ts')) return 'docx-i18n';
          if (!normalized.includes('node_modules')) return undefined;
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(normalized)) return 'react';
          if (normalized.includes('@docx-editor.dev') && !normalized.endsWith('.css')) {
            // Keep dynamically imported modules like HarfBuzz out of static chunks so top-level await does not block evaluation.
            const info = meta.getModuleInfo(id);
            if (info && info.importers.length === 0 && info.dynamicImporters.length > 0) return undefined;
            if (normalized.includes('@docx-editor.dev/react/')) return 'docx-react';
            if (normalized.includes('@docx-editor.dev/i18n/')) return 'docx-i18n';
            if (normalized.includes('@docx-editor.dev/core/dist/chunk-6MF5PN2E.js')) return 'docx-core-layout';
            return 'docx-core';
          }
          if (normalized.includes('harper.js') || normalized.includes('nspell') || normalized.includes('dictionary-en')) return 'spelling';
          if (normalized.includes('fflate')) return 'fflate';
          return undefined;
        }
      }
    }
  }
});
