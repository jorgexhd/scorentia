import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

/** En desarrollo sirve /api/* con las mismas funciones que despliega Vercel. */
function apiDev(): Plugin {
  return {
    name: 'scorentia-api-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        // /api/scan es la función; /api/scan.ts es el código fuente que importa la app (lectura directa con Gemini)
        if (!req.url?.startsWith('/api/') || /\.\w+$/.test(req.url.split('?')[0])) return next()
        const name = req.url.slice(5).split('?')[0].replace(/[^a-z0-9-]/gi, '')
        try {
          const mod = await server.ssrLoadModule(`/api/${name}.ts`)
          let raw = ''
          for await (const chunk of req) raw += chunk
          const vres = {
            status(code: number) {
              res.statusCode = code
              return vres
            },
            json(body: unknown) {
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify(body))
            },
            setHeader(n: string, v: string | string[]) {
              res.setHeader(n, v)
            },
            end(chunk?: string) {
              res.end(chunk)
            },
          }
          await mod.default({ method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : undefined }, vres)
        } catch (e) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Variables de .env (también las que no empiezan por VITE_) para las funciones de /api en local
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ''))) process.env[k] ??= v
  return {
    plugins: [react(), tailwindcss(), apiDev()],
    resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
    build: { chunkSizeWarningLimit: 1600 },
    test: { environment: 'node' },
  } as any
})
