import type { FlightPhase } from '../types/traffic';

export function glassPanelClass(isNight: boolean): string {
  return isNight
    ? 'bg-slate-950/76 text-slate-100 border-slate-700/50 shadow-[0_8px_32px_rgba(2,6,23,0.55)] backdrop-blur-md'
    : 'bg-white/82 text-slate-900 border-slate-900/10 shadow-[0_8px_30px_rgba(15,23,42,0.09)] backdrop-blur-md';
}

export function subtleTextClass(isNight: boolean): string {
  return isNight ? 'text-slate-400' : 'text-slate-500';
}

export function getPhaseBadgeStyle(phase: FlightPhase, isNight: boolean): {
  label: string;
  cls: string;
} {
  switch (phase) {
    case 'FINAL':
    case 'LANDING':
      return {
        label: phase,
        cls: isNight
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
          : 'bg-emerald-500/12 text-emerald-700 border-emerald-600/25',
      };
    case 'TAKEOFF':
    case 'LINEUP':
      return {
        label: phase === 'LINEUP' ? 'LINE UP' : 'TAKEOFF',
        cls: isNight
          ? 'bg-amber-500/20 text-amber-300 border-amber-400/30'
          : 'bg-amber-500/15 text-amber-700 border-amber-600/25',
      };
    case 'APPROACH':
    case 'CLIMB':
      return {
        label: phase,
        cls: isNight
          ? 'bg-sky-500/20 text-sky-300 border-sky-400/30'
          : 'bg-sky-500/12 text-sky-700 border-sky-600/25',
      };
    case 'OVERFLIGHT':
      return {
        label: 'SURVOL',
        cls: isNight
          ? 'bg-slate-600/30 text-slate-300 border-slate-500/30'
          : 'bg-slate-500/10 text-slate-700 border-slate-500/20',
      };
    case 'TAXI_OUT':
    case 'TAXI_IN':
    case 'PUSHBACK':
      return {
        label: phase.replace('_', ' '),
        cls: isNight
          ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30'
          : 'bg-indigo-500/10 text-indigo-700 border-indigo-600/20',
      };
    default:
      return {
        label: 'PARKED',
        cls: isNight
          ? 'bg-slate-700/40 text-slate-300 border-slate-600/40'
          : 'bg-slate-200/80 text-slate-600 border-slate-300',
      };
  }
}
