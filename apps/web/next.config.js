const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@taintzero/ui", "@taintzero/types"],
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
