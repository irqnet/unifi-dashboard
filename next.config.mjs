/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  // Published with syntax newer than Chromium 68, the browser of the LG TV app (webOS 5):
  // compile these for the same targets as our own code
  transpilePackages: ['recharts', 'immer', '@reduxjs/toolkit', 'react-redux', 'reselect', 'es-toolkit', 'lucide-react'],
  // Do not bundle native modules; load them from node_modules at runtime
  serverExternalPackages: ['better-sqlite3', 'undici'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
