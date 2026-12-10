import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export function RecordDrawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog ref={dialog} className="record-drawer" aria-labelledby={heading} onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="drawer-header"><h2 id={heading}>{title}</h2>
      <button type="button" className="icon-button" aria-label="Close details" onClick={onClose}><X size={18} /></button></div>
    {children}
  </dialog>;
}
