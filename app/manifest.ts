import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Inhouse",
    short_name: "Inhouse",
    description: "Simple tools for everyday needs. Built for our team.",
    start_url: "/",
    display: "standalone",
    background_color: "#F1F4FA",
    theme_color: "#F1F4FA",
    // The maskable icon lets Android crop the logo to its own shape (circle on the splash screen and
    // most launchers) instead of showing the full square. Its logo sits inside the 80% safe zone.
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
