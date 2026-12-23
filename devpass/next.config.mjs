/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: import.meta.dirname,
  reactStrictMode: true,
  // zktls-core-sdk loads a WASM module and worker threads at runtime: do not bundle it.
  serverExternalPackages: ["@primuslabs/zktls-core-sdk", "ws"],
  // Ship the SDK's WASM module and worker files with the serverless functions that run attestations.
  outputFileTracingIncludes: {
    "/api/attestations": ["./node_modules/@primuslabs/zktls-core-sdk/dist/**/*", "./node_modules/@primuslabs/zktls-core-sdk/native/**/*"],
    "/api/primus/runtime": ["./node_modules/@primuslabs/zktls-core-sdk/dist/**/*", "./node_modules/@primuslabs/zktls-core-sdk/native/**/*"],
  },
  poweredByHeader: false,
  // Allow the Arc Studio preview host to load dev assets.
  allowedDevOrigins: ["*.preview.studio.arc.io", "*.e2b.app"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default nextConfig;
