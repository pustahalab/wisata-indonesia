import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import './reviews.css';

export const metadata: Metadata = {
  title: 'NusantaraGo | Ulasan & Poin',
  description: 'Ulasan terverifikasi dan poin wisatawan NusantaraGo.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
