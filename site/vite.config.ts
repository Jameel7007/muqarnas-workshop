import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // relative, so the built site works under any address: a repository page,
  // a domain of its own, or `npm run preview`
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        inspect: fileURLToPath(new URL('./inspect.html', import.meta.url)),
        render: fileURLToPath(new URL('./render.html', import.meta.url)),
        about: fileURLToPath(new URL('./about.html', import.meta.url)),
      },
    },
  },
});
