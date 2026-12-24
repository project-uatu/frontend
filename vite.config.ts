import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// The BFF serves these copies directly instead of compressing on every request.
function precompress(): Plugin {
  return {
    name: 'precompress',
    apply: 'build',
    writeBundle({ dir }) {
      const assets = resolve(dir ?? 'dist', 'assets')
      for (const file of readdirSync(assets).filter(name => /\.(?:js|css|svg)$/.test(name))) {
        const content = readFileSync(resolve(assets, file))
        writeFileSync(resolve(assets, `${file}.br`), brotliCompressSync(content))
        writeFileSync(resolve(assets, `${file}.gz`), gzipSync(content, { level: 9 }))
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), precompress()],
  test: {
    projects: [
      {
        test: {
          name: 'client',
          include: ['src/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['./src/test-setup.ts'],
          globals: true,
        },
      },
      {
        test: {
          name: 'server',
          include: ['server/**/*.test.ts'],
          environment: 'node',
        },
      },
    ],
  },
})
