import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  // The "N" development badge showed up inside the desktop window; owners do not need it.
  devIndicators: false,
  serverExternalPackages: ["@prisma/client", "prisma", "@huggingface/transformers", "onnxruntime-node"],
};

export default nextConfig;
