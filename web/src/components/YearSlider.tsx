interface Props {
  startYear: number;
  endYear: number;
  qualifyingStations: number;
  trendStations: number;
  onChange: (y0: number, y1: number) => void;
}

const MIN_YR = 1981;
const MAX_YR = 2025;
const MIN_SPAN = 5; // Minimum 5-year climatology window

const PRESETS: { label: string; y0: number; y1: number }[] = [
  { label: '1981–2025', y0: 1981, y1: 2025 },
  { label: '1991–2020', y0: 1991, y1: 2020 },
  { label: '2008–2025', y0: 2008, y1: 2025 },
];

export function YearSlider({
  startYear,
  endYear,
  qualifyingStations,
  trendStations,
  onChange,
}: Props) {
  const span = endYear - startYear + 1;
  const pctLeft = ((startYear - MIN_YR) / (MAX_YR - MIN_YR)) * 100;
  const pctRight = ((endYear - MIN_YR) / (MAX_YR - MIN_YR)) * 100;

  return (
    <div className="year-slider-box">
      <div className="ys-head">
        <span className="ys-range">
          <strong>{startYear}–{endYear}</strong>{' '}
          <span className="ys-span">({span}a)</span>
        </span>
        <span className="ys-count" title="Estações reais com >= 50% de anos completos nesta janela">
          {qualifyingStations} est. · {trendStations} c/ tend.
        </span>
      </div>

      <div className="ys-track-wrap">
        <div className="ys-track-bg" />
        <div
          className="ys-track-fill"
          style={{ left: `${pctLeft}%`, width: `${Math.max(2, pctRight - pctLeft)}%` }}
        />
        <input
          type="range"
          min={MIN_YR}
          max={MAX_YR}
          value={startYear}
          aria-label="Ano inicial"
          className="ys-input ys-input-min"
          onChange={(e) => {
            const v = Math.min(Number(e.target.value), endYear - MIN_SPAN + 1);
            onChange(v, endYear);
          }}
        />
        <input
          type="range"
          min={MIN_YR}
          max={MAX_YR}
          value={endYear}
          aria-label="Ano final"
          className="ys-input ys-input-max"
          onChange={(e) => {
            const v = Math.max(Number(e.target.value), startYear + MIN_SPAN - 1);
            onChange(startYear, v);
          }}
        />
      </div>

      <div className="ys-foot">
        <div className="ys-presets">
          {PRESETS.map((p) => {
            const isAct = startYear === p.y0 && endYear === p.y1;
            return (
              <button
                key={p.label}
                type="button"
                className={`ys-preset ${isAct ? 'active' : ''}`}
                onClick={() => onChange(p.y0, p.y1)}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        {span < 10 ? (
          <span className="ys-warn">Tendências ocultas (&lt; 10 anos)</span>
        ) : span < 15 ? (
          <span className="ys-warn">Janela curta (sensível a ENSO)</span>
        ) : null}
      </div>
    </div>
  );
}
