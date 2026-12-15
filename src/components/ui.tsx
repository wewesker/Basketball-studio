import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'ghost' | 'subtle' | 'danger';

export function Button({ variant = 'subtle', className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...rest}
      className={cx(
        'inline-flex min-h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-sm font-semibold transition-colors disabled:opacity-40',
        variant === 'primary' && 'bg-hoop text-ink hover:bg-[#ff8d3b]',
        variant === 'subtle' && 'bg-raised text-chalk hover:bg-edge',
        variant === 'ghost' && 'text-chalk hover:bg-raised',
        variant === 'danger' && 'bg-danger/15 text-[#ff8a8d] hover:bg-danger/25',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function IconButton({
  label,
  active,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cx(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors disabled:opacity-35',
        active ? 'bg-hoop text-ink' : 'text-chalk/85 hover:bg-raised hover:text-chalk',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  className,
  size = 'md',
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div className={cx('flex rounded-lg bg-ink p-0.5 ring-1 ring-edge', className)} role="radiogroup">
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            'flex-1 rounded-md font-semibold transition-colors',
            size === 'sm' ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-sm',
            o.value === value ? 'bg-raised text-chalk shadow-[inset_0_0_0_1px_var(--color-edge2)]' : 'text-mute hover:text-chalk',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm">
      <span>{label}</span>
      <button
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative h-5 w-9 rounded-full transition-colors', checked ? 'bg-hoop' : 'bg-edge2')}
      >
        <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-chalk transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
    </label>
  );
}

export const SWATCHES = ['#F4F2EC', '#FF7A1A', '#FFB273', '#F5C542', '#5FE3A1', '#7FD1FF', '#4F8CFF', '#C59BFF', '#FF8FA3', '#E5484D', '#2E3138'];

export function Swatches({ value, onChange, colors = SWATCHES }: { value: string; onChange: (c: string) => void; colors?: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {colors.map((c) => (
        <button
          key={c}
          aria-label={`Цвет ${c}`}
          onClick={() => onChange(c)}
          className={cx('h-6 w-6 rounded-full ring-2 ring-offset-2 ring-offset-panel transition-transform', value.toLowerCase() === c.toLowerCase() ? 'ring-hoop' : 'ring-transparent hover:scale-110')}
          style={{ background: c, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.18)' }}
        />
      ))}
      <label className="relative h-6 w-6 overflow-hidden rounded-full ring-1 ring-edge2" title="Свой цвет">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute -inset-2 h-10 w-10 cursor-pointer opacity-0" />
        <span className="block h-full w-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" />
      </label>
    </div>
  );
}

export function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span className="font-medium text-mute">{label}</span>
        <span className="font-cond text-sm font-semibold tabular-nums">{format ? format(value) : value}</span>
      </div>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={cx('max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-panel p-5 ring-1 ring-edge scroll-thin sm:rounded-2xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 340 }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-cond text-xl font-bold">{title}</h2>
              <IconButton label="Закрыть" onClick={onClose}>
                <X size={18} />
              </IconButton>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Bottom sheet for phones. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-40 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[70dvh] flex-col rounded-t-2xl bg-panel ring-1 ring-edge"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => info.offset.y > 90 && onClose()}
            role="dialog"
            aria-label={title}
          >
            <div className="flex items-center justify-between px-4 pb-1 pt-2">
              <div className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full bg-edge2" />
              <h2 className="pt-2 font-cond text-lg font-bold">{title}</h2>
              <IconButton label="Закрыть" onClick={onClose} className="mt-1">
                <X size={18} />
              </IconButton>
            </div>
            <div className="overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] scroll-thin">{children}</div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export function useIsMobile(breakpoint = 900) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.innerWidth < breakpoint);
  useEffect(() => {
    const h = () => setM(window.innerWidth < breakpoint);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, [breakpoint]);
  return m;
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-b border-edge px-4 py-3.5 last:border-b-0">
      {(title || right) && (
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-[13px] font-semibold text-chalk/90">{title}</h3>
          {right}
        </div>
      )}
      <div className="space-y-3">{children}</div>
    </section>
  );
}
