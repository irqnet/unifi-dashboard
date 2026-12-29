import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  // Do not bundle native modules; load them from node_modules at runtime
  serverExternalPackages: ['better-sqlite3', 'undici'],
  // Browsers of older LG TVs (webOS 4 = Chromium 53): see "LG TV app" in the README
  webpack(config, { isServer, dev }) {
    if (isServer || dev) return config;
    config.module.rules.push({ test: /\.(js|mjs|cjs|jsx|ts|tsx)$/, enforce: 'post', use: require.resolve('./legacy-js-loader.cjs') });
    const entry = config.entry;
    config.entry = async () => {
      const entries = await entry();
      // Before anything else, including React
      entries['main-app'].unshift(require.resolve('./src/lib/legacy-polyfills.js'));
      return entries;
    };
    return config;
  },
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
