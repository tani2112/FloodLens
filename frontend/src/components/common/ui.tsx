import { motion, useReducedMotion } from 'motion/react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, LoaderCircle, X } from 'lucide-react';
import { samples, type Run, type RecordInfo } from '../../data/model';
import { loadRun } from '../../services/api/client';
export const Workspace = createContext<{
  connected: boolean;
  runs: RecordInfo[];
  refresh: () => void;
  error: string;
}>({ connected: false, runs: samples, refresh: () => {}, error: '' });
export const useWorkspace = () => useContext(Workspace);
export const msg = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong. Please try again.';
export function useRun(id: string) {
  const [run, setRun] = useState<Run>();
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    setRun(undefined);
    loadRun(id)
      .then((r) => {
        if (active) setRun(r);
      })
      .catch((e) => {
        if (active) setError(msg(e));
      });
    return () => {
      active = false;
    };
  }, [id, count]);
  const state = error ? (
    <div className="panel empty" role="alert">
      <AlertCircle />
      <h2>Couldn’t open simulation</h2>
      <p>{error}</p>
      <button className="btn" onClick={() => setCount((c) => c + 1)}>
        Try again
      </button>
      <Link to="/simulations">Browse simulations</Link>
    </div>
  ) : (
    <div className="empty" role="status">
      <LoaderCircle className="spin" /> Loading simulation…
    </div>
  );
  return { run: run?.id === id || id === 'TRI-2025-08-26-001' ? run : undefined, state };
}
export function IconButton({
  label,
  children,
  onClick,
  disabled = false,
  className = '',
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={'icon ' + className}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <motion.div
        className="modal-content"
        initial={reduce ? false : { opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14 }}
      >
        <div className="between">
          <h2>{title}</h2>
          <IconButton label="Close" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </motion.div>
    </dialog>
  );
}
export function Source({ run }: { run: RecordInfo }) {
  return (
    <span
      className={'source ' + run.source}
      title={
        run.source === 'Example'
          ? 'Illustrative scenario using sample values'
          : 'Uncalibrated screening simulation'
      }
    >
      {run.source === 'Example' ? 'Demo scenario' : run.source + ' run'}
    </span>
  );
}
export const pathFor = (id: string, section = 'overview') => '/simulations/' + id + '/' + section;
export function useDismiss(close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [close]);
  return ref;
}
