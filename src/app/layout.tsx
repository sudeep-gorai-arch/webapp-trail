import "./globals.css";

export const metadata = {
  title: "FlexiWalls - Free 4K Wallpapers",

  description: "Discover free wallpapers",

  icons: {
    icon: "/favicon.ico",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
