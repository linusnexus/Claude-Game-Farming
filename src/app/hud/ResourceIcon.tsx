// Kleine Rohstoff-Zeichen: Taler, Holz und Stein gezeichnet, alles andere als farbiger Stein mit Glanzpunkt.
import { RESOURCES } from '../../data';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export function ResourceIcon({ id, size = 22 }: { id: string; size?: number }) {
  const color = hex(RESOURCES[id]?.color ?? 0xcccccc);
  if (id === 'coins')
    return (
      <svg className="res-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" fill="#f5c542" stroke="#b9821b" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="5.6" fill="none" stroke="#d99a22" strokeWidth="1.4" />
        <path d="M8.5 7.5a6 6 0 0 1 4-1.6" stroke="#fff5c8" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </svg>
    );
  if (id === 'wood')
    return (
      <svg className="res-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="8" width="15" height="8.5" rx="2" fill="#9a6a3c" stroke="#5e3b1c" strokeWidth="1.4" />
        <ellipse cx="18" cy="12.25" rx="3.4" ry="4.25" fill="#e2b77a" stroke="#5e3b1c" strokeWidth="1.4" />
        <ellipse cx="18" cy="12.25" rx="1.4" ry="1.9" fill="none" stroke="#b3824a" strokeWidth="1" />
        <path d="M6 10.5h7M7.5 14h6" stroke="#7a4f27" strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    );
  if (id === 'stone')
    return (
      <svg className="res-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 16.5l2.5-7 5-3.5 6 2.5 2.5 7.5-5 3.5h-7.5z" fill="#a7aeb5" stroke="#5d646c" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M11.5 6l1 6.5 7.5 3M12.5 12.5l-6 4" stroke="#7d858d" strokeWidth="1.1" fill="none" />
      </svg>
    );
  return (
    <svg className="res-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" fill={color} stroke="rgba(14,18,51,0.55)" strokeWidth="1.4" />
      <circle cx="9.2" cy="9" r="2.2" fill="rgba(255,255,255,0.55)" />
    </svg>
  );
}
