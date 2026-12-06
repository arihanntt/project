import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";
import NavBar from "@/components/NavBar";
import CommandPalette from "@/components/CommandPalette";
import { VaultProvider } from "@/lib/vault/vault-context";

export const metadata: Metadata = {
  title: "StealthDrop — Visual Steganography Engine",
  description: "Encrypt and conceal information inside ordinary images. AES-256-GCM encryption with PRNG pixel scattering. Entirely client-side.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading x-nonce opts the App Router into dynamic rendering per request so
  // Next.js attaches the CSP nonce to its hydration scripts.
  await headers();

  return (
    <html lang="en">
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Syne:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <VaultProvider>
          <NavBar />
          <CommandPalette />
          <main>{children}</main>
        </VaultProvider>
      </body>
    </html>
  );
}
