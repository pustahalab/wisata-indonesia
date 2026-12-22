import type { NextConfig } from 'next';

// Cegah mode campuran: data asli tetapi aksi hanya simulasi (atau sebaliknya).
if ((process.env.REVIEWS_SOURCE === 'api') !== Boolean(process.env.NEXT_PUBLIC_REVIEWS_API_URL)) {
  throw new Error('Mode API butuh REVIEWS_SOURCE=api DAN NEXT_PUBLIC_REVIEWS_API_URL (lihat .env.example).');
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
