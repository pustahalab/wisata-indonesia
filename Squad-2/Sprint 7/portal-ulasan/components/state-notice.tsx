import Link from 'next/link';

export function ErrorNotice({ code, message, retryHref }: { code: 'not_connected' | 'failed'; message: string; retryHref: string }) {
  return (
    <section className="panel rv-state" role="alert">
      <h2>{code === 'not_connected' ? 'Data ulasan belum terhubung' : 'Data gagal dimuat'}</h2>
      <p>{message}</p>
      <Link className="secondary-button inline-button" href={retryHref}>Muat ulang</Link>
    </section>
  );
}

export function EmptyNotice({ title, text }: { title: string; text: string }) {
  return (
    <section className="panel rv-state">
      <h2>{title}</h2>
      <p>{text}</p>
    </section>
  );
}
