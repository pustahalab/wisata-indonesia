import Link from 'next/link';
import type { ReactNode } from 'react';
import { BrandHeader } from './brand-header';
import { DEMO_DESTINATION_ID } from '@/lib/mock/reviews';
import { previewEnabled } from '@/lib/preview';

// Tautan destinasi memakai ID demo; di produksi halaman destinasi milik Squad 1 yang menautkannya.
const NAV = [
  { key: 'ulasan', href: '/ulasan', label: 'Kunjungan saya' },
  { key: 'destinasi', href: `/destinasi/${DEMO_DESTINATION_ID}`, label: 'Ulasan destinasi' },
  { key: 'poin', href: '/poin', label: 'Poin saya' },
  { key: 'admin', href: '/admin/ulasan', label: 'Moderasi (admin)' },
] as const;

export type NavKey = (typeof NAV)[number]['key'];

type PageShellProps = { active: NavKey; title: string; intro: string; path: string; children: ReactNode };

export function PageShell({ active, title, intro, path, children }: PageShellProps) {
  const label = NAV.find((item) => item.key === active)?.label ?? '';
  return (
    <div className="app-shell">
      <BrandHeader section={`ULASAN / ${label.toUpperCase()}`} />
      <main className="page-wrap">
        <nav className="rv-nav" aria-label="Menu ulasan">
          {NAV.map((item) => (
            <Link key={item.key} href={item.href} aria-current={item.key === active ? 'page' : undefined} className={item.key === active ? 'rv-nav-link active' : 'rv-nav-link'}>
              {item.label}
            </Link>
          ))}
        </nav>
        <h1>{title}</h1>
        <p className="muted">{intro}</p>
        {children}
        {previewEnabled && (
          <div className="status-preview-links">
            <span>Contoh tampilan (development):</span>
            <Link href={path}>Data</Link>
            <Link href={`${path}?state=empty`}>Kosong</Link>
            <Link href={`${path}?state=error`}>Gagal</Link>
          </div>
        )}
      </main>
    </div>
  );
}
