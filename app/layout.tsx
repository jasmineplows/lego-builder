import type { Metadata, Viewport } from "next";
import "./globals.css";
import NavBar from "@/components/NavBar";
import FeedbackButton from "@/components/FeedbackButton";

export const metadata: Metadata = {
  title: "Brick Buddy",
  description: "Tell me what you want to build, and I'll show you how with your own bricks!",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffcf00" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <NavBar />
        <main className="flex-1 w-full max-w-5xl mx-auto px-4 pb-10">{children}</main>
        <FeedbackButton />
      </body>
    </html>
  );
}
