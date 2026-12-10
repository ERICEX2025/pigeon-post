import type { Metadata, Viewport } from "next";
import { Press_Start_2P, VT323 } from "next/font/google";
import "./globals.css";

const pixel = Press_Start_2P({ weight: "400", subsets: ["latin"], variable: "--font-pixel" });
const term = VT323({ weight: "400", subsets: ["latin"], variable: "--font-term" });

export const metadata: Metadata = {
  title: "Pigeon Post · Send a holiday card to a stranger in New York",
  description:
    "Tap any building in a snowy pixel New York and leave a holiday card for a stranger. A pigeon carries it off and brings one back, written for someone like you.",
  openGraph: {
    title: "Pigeon Post",
    description: "Send a holiday card to a stranger in New York. A pigeon brings one back.",
  },
};
export const viewport: Viewport = { themeColor: "#0b1230", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${pixel.variable} ${term.variable}`}>
      <body>{children}</body>
    </html>
  );
}
