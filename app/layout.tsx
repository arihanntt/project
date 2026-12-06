import type { Metadata } from "next";
import { headers } from "next/headers";
import { Space_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import NavBar from "@/components/NavBar";
import CommandPalette from "@/components/CommandPalette";
import { VaultProvider } from "@/lib/vault/vault-context";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-grotesk",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "StealthDrop — Client-Side Encryption & Steganography",
  description:
    "Encrypt and conceal information inside ordinary images, audio, text, and documents. AES-256-GCM, ChaCha20-Poly1305, and XChaCha20-Poly1305. Entirely client-side.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading x-nonce opts the App Router into dynamic rendering per request so
  // Next.js attaches the CSP nonce to its hydration scripts.
  await headers();

  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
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
