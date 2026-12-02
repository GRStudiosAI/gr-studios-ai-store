
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');

  return {
    base:
      process.env.PLATFORM_ASSET_BASE ||
      env.PLATFORM_ASSET_BASE ||
      '/',

    plugins: [react(), tailwindcss() as any],

    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },

    build: {
      target: 'esnext',
      minify: 'esbuild',
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;

            if (
              /\/node_modules\/(react|react-dom|scheduler)\//.test(id)
            ) {
              return 'react-vendor';
            }

            if (id.includes('/node_modules/lucide-react/')) {
              return 'icons';
            }

            if (id.includes('/node_modules/@radix-ui/')) {
              return 'radix-vendor';
            }

            if (id.includes('/node_modules/recharts/')) {
              return 'charts';
            }

            if (id.includes('/node_modules/motion/')) {
              return 'motion-vendor';
            }


            if (id.includes('/node_modules/@firebase/auth/')) {
              return 'firebase-auth';
            }

            if (id.includes('/node_modules/@firebase/')) {
              return 'firebase-core';
            }

            if (id.includes('/node_modules/firebase/')) {
              return 'firebase-vendor';
            }

            if (id.includes('/node_modules/@stripe/')) {
              return 'stripe-vendor';
            }
          },
        },
      },
    },

    server: {
      hmr: false,
      watch: null,
    },
  };
});
