export function Stars({ value }: { value: number }) {
  const filled = Math.min(5, Math.max(0, Math.round(value)));
  return (
    <span className="stars" role="img" aria-label={`Rating ${filled} dari 5`}>
      {'★'.repeat(filled)}
      <span className="stars-off">{'★'.repeat(5 - filled)}</span>
    </span>
  );
}
