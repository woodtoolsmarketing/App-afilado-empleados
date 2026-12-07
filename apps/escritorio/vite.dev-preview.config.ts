// Archivo temporal de trabajo — vista previa del panel REAL en el navegador,
// sin el plugin de Electron (el binario de Electron de node_modules está roto
// y no hace falta para ver el rediseño). NO se commitea.
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'

const RAIZ_MONOREPO = path.resolve(__dirname, '../..')

export default defineConfig(({ mode }) => {
  // Mismas credenciales que el build real: salen del .env de la raíz.
  const env = loadEnv(mode, RAIZ_MONOREPO, '')
  const url = env.VITE_SUPABASE_URL || env.SUPABASE_URL || ''
  const anon = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || ''

  return {
    root: __dirname,
    plugins: [react()],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(anon),
    },
    resolve: {
      alias: {
        '@woodtools/compartido': path.resolve(__dirname, '../../packages/compartido/src/index.ts'),
        '@': path.resolve(__dirname, 'src'),
      },
    },
    server: { port: 5184 },
  }
})
