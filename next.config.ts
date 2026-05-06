import type { NextConfig } from 'next';
const nextConfig: NextConfig = {
  /* config options here */
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${process.env.API_BASE_URL}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
