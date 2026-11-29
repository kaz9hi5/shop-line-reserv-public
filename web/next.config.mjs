/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'profile.line-scdn.net', // LINEのプロフィール画像ドメイン
      },
      {
        protocol: 'https',
        hostname: 'sprofile.line-scdn.net', // LINEのプロフィール画像ドメイン（別サブドメイン）
      },
    ],
  },
};

export default nextConfig;


