import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, Press_Start_2P, VT323 } from "next/font/google";
import "./globals.css";

const serif = Fraunces({ subsets: ["latin"], variable: "--font-serif" });
const sans = Inter({ subsets: ["latin"], variable: "--font-sans" });
const pixel = Press_Start_2P({ weight: "400", subsets: ["latin"], variable: "--font-pixel" });
const term = VT323({ weight: "400", subsets: ["latin"], variable: "--font-term" });

export const metadata: Metadata = {
  title: "December in New York · Every holiday thing happening in the city",
  description:
    "Trees, ice rinks, markets, light displays and neighbourhood tree lightings across all five boroughs, with dates, on one page.",
  openGraph: {
    title: "December in New York",
    description: "Every tree, rink, market and light display in the five boroughs, with dates.",
  },
};
export const viewport: Viewport = { themeColor: "#f6f2ea", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${pixel.variable} ${term.variable}`}>
      <body>{children}</body>
    </html>
  );
}
