import type { APIRoute } from 'astro';

const base = import.meta.env.BASE_URL.replace(/\/*$/, '/');
const icon = (name: string, size: number, purpose = 'any') => ({
  src: `${base}icons/${name}.png`,
  sizes: `${size}x${size}`,
  type: 'image/png',
  purpose,
});

export const GET: APIRoute = () =>
  new Response(
    JSON.stringify({
      id: base,
      name: 'Pipped: daily backgammon',
      short_name: 'Pipped',
      description: 'Daily backgammon challenges to share with friends.',
      start_url: `${base}on-a-roll`,
      scope: base,
      display: 'standalone',
      background_color: '#0b3c47',
      theme_color: '#0b3c47',
      categories: ['games'],
      icons: [icon('icon-192', 192), icon('icon-512', 512), icon('maskable-512', 512, 'maskable')],
    }),
  );
