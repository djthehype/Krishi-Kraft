import { useId } from 'react';

/** Label + control + inline error wired together for screen readers. */
export default function Field({ label, error, hint, children, className = '' }) {
  const id = useId();
  const describedBy = [error && `${id}-err`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;
  const control = children({ id, 'aria-invalid': error ? 'true' : undefined, 'aria-describedby': describedBy });
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {control}
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="field-error" id={`${id}-err`} role="alert">{error}</p>}
    </div>
  );
}
