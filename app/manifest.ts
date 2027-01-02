import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "Finnri — Track money. Save money.",
        short_name: "Finnri",
        description: "Track your money in and out, find where it leaks, and save more. Made for India.",
        // The icon on a phone's Home Screen opens the app, not the public front
        // page: Home when signed in, and Home sends a signed-out visitor to Sign in.
        start_url: "/dashboard",
        display: "standalone",
        // The app's ground colour, shown while it loads from the icon.
        background_color: "#F6EDE8",
        theme_color: "#FF8865",
        icons: [
            { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
            { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
    };
}
