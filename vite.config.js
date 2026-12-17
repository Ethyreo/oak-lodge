import process from 'node:process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const root = path.dirname(fileURLToPath(import.meta.url))

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/ https://www.recaptcha.net/recaptcha/; frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/ https://www.recaptcha.net/recaptcha/",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "connect-src 'self' https://www.google.com/recaptcha/ https://www.recaptcha.net/recaptcha/ https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com",
  ].join('; '),
}

export default defineConfig({
  server: {
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local/**', '**/.firebase/**',
        '**/release/**', '**/scripts/**', '**/*.dpapi*', '**/*.rules', '**/*.log'],
    },
  },
  publicDir: process.env.NODE_ENV === 'production' ? false : 'public',
  plugins: [
    {
      name: 'public-files',
      apply: 'build',
      buildStart() {
        for (const fileName of ['oak.svg', 'manifest.webmanifest', 'robots.txt', 'sw.js']) {
          this.emitFile({type: 'asset', fileName, source: fs.readFileSync(path.join(root,'public',fileName))})
        }
      },
    },
    react(),
    tailwindcss(),

    {
      name: 'security-headers',
      configurePreviewServer(server) {
        server.middlewares.use((_req, res, next) => {
          for (const [key, value] of Object.entries(securityHeaders)) {
            res.setHeader(key, value)
          }
          next()
        })
      },
    },
  ],
  build: {
    sourcemap: false,
  },
})
