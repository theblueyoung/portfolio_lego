/**
 * Static export for GitHub Pages, served from https://theblueyoung.github.io/portfolio_lego/.
 * The /portfolio_lego prefix applies to production builds only, so `npm run dev` still serves from /.
 * Override with PAGES_BASE_PATH (e.g. an empty string for a custom domain).
 */
const isProd = process.env.NODE_ENV === "production";
const basePath = process.env.PAGES_BASE_PATH ?? (isProd ? "/portfolio_lego" : "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  images: { unoptimized: true },
  basePath,
  assetPrefix: basePath || undefined,
};

export default nextConfig;
