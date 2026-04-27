import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mongodb"],
  webpack: (config, { isServer, nextRuntime }) => {
    // Prevent Node built-ins from being resolved in client/edge bundles.
    if (!isServer || nextRuntime === "edge") {
      config.resolve ??= {};
      config.resolve.fallback = {
        ...(config.resolve.fallback ?? {}),
        net: false,
        tls: false,
        dns: false,
        os: false,
        fs: false,
        child_process: false
      };
    }

    return config;
  }
};

export default nextConfig;
