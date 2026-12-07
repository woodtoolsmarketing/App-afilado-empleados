// Config de Vite SOLO para la vista previa del rediseño (dev local).
// Sin el plugin de Electron: levanta únicamente el servidor web, así el
// showcase se ve en el navegador sin abrir la app ni tocar Supabase.
// Archivo temporal de trabajo — no se commitea.
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  root: __dirname,
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@woodtools/compartido': path.resolve(__dirname, '../../packages/compartido/src/index.ts'),
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: { port: 5190 },
  build: {
    outDir: 'dist-showcase',
    emptyOutDir: true,
    rollupOptions: { input: path.resolve(__dirname, 'showcase.html') },
  },
})
