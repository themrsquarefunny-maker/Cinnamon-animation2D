import { defineConfig } from 'vite';

// La prueba de humo carga el bundle dentro de jsdom, que no ejecuta módulos ESM
// desde un archivo local; por eso se genera una única salida IIFE.
export default defineConfig({
  build: {
    outDir: 'dist-test',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'bundle.js',
      },
    },
  },
});
