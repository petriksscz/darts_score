import { useState } from 'react';
import { describeFormat, firstTo, validateFormat } from '../domain/format';
import type { MatchConfig, MatchFormat, PlayerIndex } from '../domain/types';
import { loadJSON, saveJSON } from '../state/persistence';
import './SetupScreen.css';

interface Preset {
  label: string;
  format: MatchFormat;
}

const PRESETS: Preset[] = [
  { label: 'BO3 legs', format: { kind: 'legs', legsToWin: 2 } },
  { label: 'BO5 legs', format: { kind: 'legs', legsToWin: 3 } },
  { label: 'BO7 legs', format: { kind: 'legs', legsToWin: 4 } },
  { label: 'BO11 legs', format: { kind: 'legs', legsToWin: 6 } },
  { label: 'BO3 sets', format: { kind: 'sets', setsToWin: 2, legsToWinSet: 3 } },
  { label: 'BO5 sets', format: { kind: 'sets', setsToWin: 3, legsToWinSet: 3 } },
  { label: 'BO7 sets', format: { kind: 'sets', setsToWin: 4, legsToWinSet: 3 } },
];

interface SetupForm {
  p1: string;
  p2: string;
  startScore: number;
  kind: 'legs' | 'sets';
  bestOfLegs: number;
  bestOfSets: number;
  bestOfLegsInSet: number;
  firstThrower: PlayerIndex;
}

const DEFAULT_FORM: SetupForm = {
  p1: 'Hráč 1',
  p2: 'Hráč 2',
  startScore: 501,
  kind: 'legs',
  bestOfLegs: 5,
  bestOfSets: 5,
  bestOfLegsInSet: 5,
  firstThrower: 0,
};

function toFormat(f: SetupForm): MatchFormat {
  return f.kind === 'legs'
    ? { kind: 'legs', legsToWin: firstTo(f.bestOfLegs) }
    : { kind: 'sets', setsToWin: firstTo(f.bestOfSets), legsToWinSet: firstTo(f.bestOfLegsInSet) };
}

const ODD = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 25, 31];

export function SetupScreen({ onStart }: { onStart: (c: MatchConfig) => void }) {
  const [form, setForm] = useState<SetupForm>(() => loadJSON('setup', DEFAULT_FORM));
  const set = <K extends keyof SetupForm>(k: K, v: SetupForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const format = toFormat(form);
  const error = validateFormat(format);

  const applyPreset = (p: Preset) => {
    if (p.format.kind === 'legs') setForm((f) => ({ ...f, kind: 'legs', bestOfLegs: p.format.kind === 'legs' ? p.format.legsToWin * 2 - 1 : 5 }));
    else {
      const pf = p.format;
      setForm((f) => ({ ...f, kind: 'sets', bestOfSets: pf.setsToWin * 2 - 1, bestOfLegsInSet: pf.legsToWinSet * 2 - 1 }));
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (error) return;
    saveJSON('setup', form);
    onStart({
      players: [form.p1.trim() || 'Hráč 1', form.p2.trim() || 'Hráč 2'],
      startScore: form.startScore,
      format,
      firstThrower: form.firstThrower,
    });
  };

  const isPreset = (p: Preset) => JSON.stringify(p.format) === JSON.stringify(format);

  return (
    <main className="setup">
      <form className="setup__card" onSubmit={submit}>
        <header className="setup__head">
          <span className="setup__logo" aria-hidden>
            ◎
          </span>
          <div>
            <h1>Darts Scorer</h1>
            <p>501 Double Out · hlasové ovládání česky</p>
          </div>
        </header>

        <fieldset className="setup__players">
          <legend>Hráči</legend>
          {(['p1', 'p2'] as const).map((k, i) => (
            <label key={k} className="field">
              <span>Hráč {i + 1}</span>
              <div className="field__row">
                <input value={form[k]} maxLength={24} onChange={(e) => set(k, e.target.value)} autoComplete="off" />
                <button
                  type="button"
                  className={`chip ${form.firstThrower === i ? 'chip--on' : ''}`}
                  onClick={() => set('firstThrower', i as PlayerIndex)}
                  aria-pressed={form.firstThrower === i}
                  title="Hází první"
                >
                  {form.firstThrower === i ? '● Začíná' : 'Začíná'}
                </button>
              </div>
            </label>
          ))}
        </fieldset>

        <fieldset>
          <legend>Výchozí skóre</legend>
          <div className="seg">
            {[501, 301].map((n) => (
              <button type="button" key={n} className={`chip ${form.startScore === n ? 'chip--on' : ''}`} onClick={() => set('startScore', n)}>
                {n}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Formát zápasu</legend>
          <div className="presets">
            {PRESETS.map((p) => (
              <button type="button" key={p.label} className={`chip ${isPreset(p) ? 'chip--on' : ''}`} onClick={() => applyPreset(p)}>
                {p.label}
              </button>
            ))}
          </div>

          <div className="seg">
            <button type="button" className={`chip ${form.kind === 'legs' ? 'chip--on' : ''}`} onClick={() => set('kind', 'legs')}>
              Jen legy
            </button>
            <button type="button" className={`chip ${form.kind === 'sets' ? 'chip--on' : ''}`} onClick={() => set('kind', 'sets')}>
              Sety
            </button>
          </div>

          {form.kind === 'legs' ? (
            <label className="field">
              <span>Best of … legů</span>
              <select value={form.bestOfLegs} onChange={(e) => set('bestOfLegs', +e.target.value)}>
                {ODD.map((n) => (
                  <option key={n} value={n}>
                    Best of {n} (na {firstTo(n)})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="field__grid">
              <label className="field">
                <span>Best of … setů</span>
                <select value={form.bestOfSets} onChange={(e) => set('bestOfSets', +e.target.value)}>
                  {ODD.slice(0, 8).map((n) => (
                    <option key={n} value={n}>
                      Best of {n} (na {firstTo(n)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Legů na set (best of)</span>
                <select value={form.bestOfLegsInSet} onChange={(e) => set('bestOfLegsInSet', +e.target.value)}>
                  {[1, 3, 5, 7].map((n) => (
                    <option key={n} value={n}>
                      Best of {n} (na {firstTo(n)})
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className="setup__summary">{error ?? describeFormat(format)}</p>
        </fieldset>

        <button type="submit" className="btn btn--primary setup__start" disabled={!!error}>
          Začít zápas
        </button>
      </form>
    </main>
  );
}
