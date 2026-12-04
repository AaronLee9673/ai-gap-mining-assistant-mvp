import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdfjs-dist uses a Node-native legacy build; keep it external to the bundler.
  serverExternalPackages: ["pdfjs-dist", "@napi-rs/canvas"],
  // pdfjs loads its worker, CMaps and standard fonts dynamically; include them
  // in the serverless function package even though pdfjs-dist is external.
  outputFileTracingIncludes: {
    "/api/analyze": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "./node_modules/pdfjs-dist/cmaps/**/*",
      "./node_modules/pdfjs-dist/standard_fonts/**/*",
      "./node_modules/@napi-rs/canvas/**/*",
    ],
  },
};

export default nextConfig;
