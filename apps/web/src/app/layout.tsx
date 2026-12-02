import type { Metadata } from "next";
import { Inter, Source_Serif_4 } from "next/font/google";
import { ServiceWake } from "@/components/ServiceWake";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const displaySerif = Source_Serif_4({
  variable: "--font-display-serif",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "CommerceHub",
    template: "%s · CommerceHub",
  },
  description: "Thoughtfully selected essentials for your home, work and everyday life.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${displaySerif.variable}`}>
      <body>
        {children}
        <ServiceWake />
      </body>
    </html>
  );
}
