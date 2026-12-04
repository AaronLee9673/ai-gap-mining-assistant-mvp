import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdfjs-dist uses a Node-native legacy build; keep it external to the bundler.
  serverExternalPackages: ["pdfjs-dist", "@napi-rs/canvas"],
};

export default nextConfig;
