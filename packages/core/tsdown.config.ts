import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'cli/bin': 'src/cli/bin.ts',
    'vite/index': 'src/vite/index.ts',
    'locale/index': 'src/locale/index.ts',
    'huandeng/bin': 'src/pptd/cli.ts',
    'huandeng/dev': 'src/pptd/launch-dev.ts',
  },
  format: 'esm',
  fixedExtension: false,
  target: 'node20',
  platform: 'node',
  clean: true,
  dts: true,
  shims: false,
  deps: {
    alwaysBundle: ['perfect-freehand'],
    neverBundle: ['vite', 'react', 'react-dom', 'react-router-dom'],
  },
});
