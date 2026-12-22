'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { awardApprovalPoints } from '@/lib/review-client';

export function ApprovalPointsForm() {
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!id.trim()) return setMessage({ ok: false, text: 'Isi ID destinasi.' });
    setBusy(true);
    const result = await awardApprovalPoints(id.trim());
    setBusy(false);
    if (!result.ok) return setMessage({ ok: false, text: result.message });
    setMessage({ ok: true, text: result.data.already_awarded ? 'Poin sudah pernah diberikan.' : `+${result.data.points_awarded} poin diberikan kepada pengaju.` });
  }

  return (
    <form className="panel rv-form" onSubmit={handleSubmit} noValidate>
      <label htmlFor="approval-destination" className="rv-label">Poin persetujuan: ID destinasi yang sudah disetujui</label>
      <input id="approval-destination" className="rv-textarea" value={id} onChange={(e) => setId(e.target.value)} />
      {message && <p className={message.ok ? 'muted' : 'rv-error'} role={message.ok ? 'status' : 'alert'}>{message.text}</p>}
      <div className="rv-actions">
        <button type="submit" className="secondary-button" disabled={busy}>{busy ? 'Memproses…' : 'Berikan poin'}</button>
      </div>
    </form>
  );
}
