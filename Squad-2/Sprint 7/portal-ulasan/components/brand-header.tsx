import Link from 'next/link';

type BrandHeaderProps = {
  section?: string;
  /** Header area internal memakai label "NusantaraGo / Internal" sesuai wireflow. */
  internal?: boolean;
};

export function BrandHeader({ section = 'PORTAL MITRA / PENDAFTARAN', internal = false }: BrandHeaderProps) {
  return (
    <header className="topbar">
      <Link href="/" className="brand">
        <span className="brand-mark">N</span>
        <span>{internal ? 'NusantaraGo / Internal' : 'NusantaraGo'}</span>
      </Link>
      <span className="topbar-label">DEMO • {section}</span>
    </header>
  );
}
