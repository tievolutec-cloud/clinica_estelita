import type { Metadata, Viewport } from "next";
import "@fontsource-variable/figtree/wght.css";
import "./globals.css";

export const metadata: Metadata = { title: "Clínica Estelita", description: "Sistema de gestão da Clínica Estelita", robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ffffff" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
