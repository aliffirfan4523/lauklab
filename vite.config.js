import { readFileSync } from 'node:fs'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { metadata } from './src/content.js'

const ogImagePath = 'assets/og-nasi-goreng.jpg'
const ogImageUrl = metadata.url + ogImagePath

export default defineConfig({
  base: '/',
  publicDir: false,
  build: { outDir: 'public' },
  plugins: [
    vue(),
    {
      name: 'lauklab-metadata',
      transformIndexHtml() {
        return [
          { tag: 'title', children: metadata.title, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'description', content: metadata.description }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:title', content: metadata.title }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:description', content: metadata.description }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:type', content: 'website' }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:url', content: metadata.url }, injectTo: 'head' },
          { tag: 'link', attrs: { rel: 'canonical', href: metadata.url }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:image', content: ogImageUrl }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:image:alt', content: metadata.imageAlt }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:image:height', content: '1200' }, injectTo: 'head' },
          { tag: 'meta', attrs: { property: 'og:image:type', content: 'image/jpeg' }, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'twitter:title', content: metadata.title }, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'twitter:description', content: metadata.description }, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'twitter:image', content: ogImageUrl }, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'twitter:image:alt', content: metadata.imageAlt }, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'theme-color', content: '#214F3D' }, injectTo: 'head' },
        ]
      },
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: ogImagePath,
          source: readFileSync(new URL('./src/assets/social/og-nasi-goreng.jpg', import.meta.url)),
        })
        this.emitFile({ type: 'asset', fileName: 'robots.txt', source: 'User-agent: *\nAllow: /\n' })
      },
    },
  ],
})
