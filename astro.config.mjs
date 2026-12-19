import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import netlify from '@astrojs/netlify';
import clerk from '@clerk/astro';

// https://astro.build/config
export default defineConfig({
  site: 'https://ai-dialogos.com',
  output: 'server',
  adapter: netlify(),
  integrations: [
    react(),
    clerk(),
  ],
  // Tailwind 3 now runs through postcss.config.js (@astrojs/tailwind does not support Astro 7).
  // Keep Astro 5's whitespace handling; Astro 7 defaults to 'jsx', which can drop spaces between inline elements.
  compressHTML: true,
  server: { port: 4321 },
});
