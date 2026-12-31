import React, { useEffect, useRef, useState } from 'react';

/** Counts up to a number, so progress feels like progress. */
export const CountUp: React.FC<{ to: number }> = ({ to }) => {
  const [x, setX] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    if (from.current === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { from.current = to; setX(to); return; }
    const a = from.current, t0 = performance.now();
    let id = 0;
    const tick = (t: number) => { const p = Math.min(1, (t - t0) / 900); setX(Math.round(a + (to - a) * (1 - (1 - p) ** 3))); if (p < 1) id = requestAnimationFrame(tick); };
    id = requestAnimationFrame(tick); from.current = to;
    return () => { cancelAnimationFrame(id); setX(to); };
  }, [to]);
  return <>{x.toLocaleString('en-US')}</>;
};

export const Bar: React.FC<{ pct: number; className?: string; track?: string; label: string }> = ({ pct, className = 'bg-sky', track = 'bg-[#e4eef3]', label }) => (
  <div role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} className={`h-3.5 overflow-hidden rounded-full ${track}`}>
    <div className={`h-full rounded-full transition-[width] duration-700 ${className}`} style={{ width: `${Math.min(100, Math.max(pct > 0 ? 3 : 0, pct))}%` }} />
  </div>
);

export const Mascot: React.FC<{ className?: string; moving?: boolean }> = ({ className = '', moving = true }) => (
  <img src="/mascot-clear.svg" alt="" className={`${moving ? 'trot' : ''} ${className}`} />
);

const COLORS = ['#ffc72c', '#e8503a', '#25b9ea', '#ffffff', '#132a63'];
export const Confetti: React.FC = () => {
  const [bits] = useState(() => Array.from({ length: 70 }, (_, i) => ({ i, left: Math.random() * 100, delay: Math.random() * 0.8, time: 1.8 + Math.random() * 1.6, size: 7 + Math.random() * 9 })));
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[90] overflow-hidden">
      {bits.map((b) => <i key={b.i} className="confetti absolute top-0" style={{ left: `${b.left}%`, width: b.size, height: b.size * 0.6, background: COLORS[b.i % 5], animationDelay: `${b.delay}s`, animationDuration: `${b.time}s` }} />)}
    </div>
  );
};

/** Safe dial: 12 ticks light up as entries come in. */
export const Dial: React.FC<{ pct: number; open: boolean; emoji: string; size?: number }> = ({ pct, open, emoji, size = 132 }) => (
  <svg viewBox="0 0 140 140" width={size} height={size} role="img" aria-label={open ? 'Vault open' : `Vault ${pct}% open`}>
    <circle cx="70" cy="70" r="66" fill={open ? '#ffc72c' : '#0b1c47'} /><circle cx="70" cy="70" r="45" fill={open ? '#fff6d9' : '#1d3a80'} />
    {Array.from({ length: 12 }, (_, i) => <rect key={i} x="66.5" y="8" width="7" height="14" rx="3" transform={`rotate(${i * 30} 70 70)`} fill={open ? '#fff' : i < Math.floor((pct / 100) * 12) ? '#ffc72c' : '#35529b'} />)}
    {open ? <text x="70" y="88" textAnchor="middle" fontSize="50">{emoji}</text> : (
      <g style={{ transform: `rotate(${pct * 3.3}deg)`, transformOrigin: '70px 70px', transition: 'transform .9s' }}>
        <path d="M70 34V106M34 70H106" stroke="#ffc72c" strokeWidth="9" strokeLinecap="round" /><circle cx="70" cy="70" r="13" fill="#ffc72c" /><circle cx="70" cy="70" r="5" fill="#0b1c47" />
      </g>
    )}
  </svg>
);

export const Dialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', key); document.body.style.overflow = ''; before?.focus(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 sm:items-center sm:p-6" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="pop max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))] outline-none sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-3xl">{title}</h2>
          <button onClick={onClose} className="btn bg-[#eef5f9] text-sm">Close</button>
        </div>
        {children}
      </div>
    </div>
  );
};
