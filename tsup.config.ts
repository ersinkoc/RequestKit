import { defineConfig } from 'tsup'

// One build for both entries: `splitting` puts shared code (errors, helpers)
// in a common chunk instead of bundling a private copy into each entry.
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'react/index': 'src/adapters/react/index.ts',
  },
  format: ['cjs', 'esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  minify: true,
  treeshake: true,
  splitting: true,
  outDir: 'dist',
  external: ['react', 'react-dom'],
  esbuildOptions(options) {
    options.jsx = 'automatic'
  },
})
