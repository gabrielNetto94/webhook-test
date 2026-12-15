import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@libsql/client', 'libsql'],
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: '/hook/:slug*',
          destination: '/api/hook/:slug*',
        },
      ],
    };
  },
};

export default nextConfig;
