import { useAppStore } from '../store/useAppStore';
import { glassPanelClass, subtleTextClass } from './HudGlass';

const CAMERA_PRESETS = [
  { id: 'overview', label: 'Vue 3D', x: 650, y: -40, distance: 5400, pitchDeg: 46, azimuthDeg: 0 },
  { id: 't1', label: 'T1', x: -805, y: -495, distance: 1150, pitchDeg: 38, azimuthDeg: 28 },
  { id: 't2', label: 'T2E/F', x: 1850, y: 50, distance: 1550, pitchDeg: 40, azimuthDeg: -22 },
  { id: 'cargo', label: 'Cargo', x: -180, y: 580, distance: 1200, pitchDeg: 42, azimuthDeg: 15 },
  { id: 'north', label: '27R/L', x: -200, y: -1560, distance: 2200, pitchDeg: 34, azimuthDeg: 62 },
  { id: 'south', label: '26L/R', x: 2250, y: 1520, distance: 2200, pitchDeg: 34, azimuthDeg: -62 },
];

export function CameraPresetsDock() {
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const airport = useAppStore((s) => s.airport);
  const selectConcorde = useAppStore((s) => s.selectConcorde);
  const isNight = useAppStore((s) => s.solar.isNightUi);

  const glass = glassPanelClass(isNight);
  const muted = subtleTextClass(isNight);

  return (
    <div className="pointer-events-auto fixed bottom-3.5 left-3.5 sm:bottom-4 sm:left-4 z-20 flex flex-col gap-1.5">
      <div className={`flex items-center gap-1 rounded-2xl border p-1 ${glass}`}>
        {CAMERA_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() =>
              requestCameraFocus(p.x, p.y, {
                distance: p.distance,
                pitchDeg: p.pitchDeg,
                azimuthDeg: p.azimuthDeg,
              })
            }
            className={`rounded-xl px-2.5 py-1 text-[10.5px] font-mono-num font-semibold transition-colors cursor-pointer ${
              isNight
                ? 'hover:bg-slate-800/90 text-slate-200'
                : 'hover:bg-slate-900/6 text-slate-700'
            }`}
          >
            {p.label}
          </button>
        ))}

        {airport && (
          <button
            type="button"
            onClick={() => {
              const c = airport.landmarks.concorde;
              selectConcorde(true);
              requestCameraFocus(c.x, c.y, { distance: 420, pitchDeg: 30, azimuthDeg: -35 });
            }}
            className={`hidden sm:inline-flex rounded-xl px-2.5 py-1 text-[10.5px] font-mono-num font-semibold transition-colors cursor-pointer ${
              isNight
                ? 'hover:bg-amber-500/20 text-amber-300'
                : 'hover:bg-amber-500/15 text-amber-700'
            }`}
          >
            F-BVFF
          </button>
        )}
      </div>

      <div className={`hidden md:inline-flex w-fit rounded-xl border px-2.5 py-1 font-mono-num text-[10px] ${glass}`}>
        <span className={muted}>Clic droit / Shift+glisser : orbite 3D · Molette : zoom</span>
      </div>
    </div>
  );
}
