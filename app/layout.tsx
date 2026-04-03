import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "CREWI Receipt Claim Portal",
  description: "Search deposit records and submit receipt details"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
