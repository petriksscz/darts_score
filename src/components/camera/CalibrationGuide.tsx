import { BOARD_MM, CALIBRATION_POINTS, SECTOR_DEG, SEGMENT_ORDER, polar } from '../../vision/boardGeometry';

const TEXT = [
  'Ťukněte přesně doprostřed terče (Bull).',
  'Vnější okraj double 20 – nahoře, uprostřed výseče 20.',
  'Vnější okraj double 6 – vpravo, uprostřed výseče 6.',
  'Vnější okraj double 3 – dole, uprostřed výseče 3.',
  'Vnější okraj double 11 – vlevo, uprostřed výseče 11.',
];

/** Malý nákres terče se zvýrazněným bodem, který má uživatel zadat. */
export function CalibrationGuide({ step }: { step: number }) {
  const R = 50;
  const k = R / BOARD_MM.doubleOuter;
  const xy = (a: number, r: number) => {
    const p = polar(a, r);
    return { x: p.x * k, y: -p.y * k };
  };
  const target = step < CALIBRATION_POINTS.length ? CALIBRATION_POINTS[step].board : null;
  return (
    <div className="calg">
      {target && (
        <svg viewBox="-64 -64 128 128" width="96" height="96" aria-hidden="true">
          <circle r={R} fill="#1b1b1d" stroke="#888" />
          {[BOARD_MM.doubleInner, BOARD_MM.tripleOuter, BOARD_MM.tripleInner, BOARD_MM.outerBull].map((r) => (
            <circle key={r} r={r * k} fill="none" stroke="#666" strokeWidth={0.8} />
          ))}
          {SEGMENT_ORDER.map((n, i) => {
            const a = xy(i * SECTOR_DEG + SECTOR_DEG / 2, BOARD_MM.doubleOuter);
            const t = xy(i * SECTOR_DEG, BOARD_MM.doubleOuter + 26);
            const strong = n === 20 || n === 6 || n === 3 || n === 11;
            return (
              <g key={n}>
                <line x1={0} y1={0} x2={a.x} y2={a.y} stroke="#555" strokeWidth={0.6} />
                <text
                  x={t.x}
                  y={t.y}
                  fontSize={strong ? 10 : 7}
                  fill={strong ? '#fff' : '#888'}
                  fontWeight={strong ? 700 : 400}
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {n}
                </text>
              </g>
            );
          })}
          {target && <circle cx={target.x * k} cy={-target.y * k} r={6} fill="none" stroke="#ffd60a" strokeWidth={2.5} />}
        </svg>
      )}
      <p>
        {step < TEXT.length ? (
          <>
            <b>Bod {step + 1} z 5:</b> {TEXT[step]}
            {step === 0 && <span className="calg__pre"> Telefon musí být pevně v držáku a celý terč v záběru.</span>}
          </>
        ) : (
          <>Všech 5 bodů je zadáno. Zkontrolujte, že síť sedí na terči. Body můžete tažením doladit, lupa ukáže detail.</>
        )}
      </p>
    </div>
  );
}
