import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // No dev badge over the corner of the screen (it showed up in recordings).
  devIndicators: false,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
