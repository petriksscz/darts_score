import type { ListenMode } from '../voice/speechRecognizer';
import type { VoiceControl } from '../voice/useVoiceControl';
import './HelpDialog.css';

const MODES: { id: ListenMode; label: string; hint: string }[] = [
  { id: 'ptt', label: 'Držet', hint: 'Držíte tlačítko (nebo mezerník), řeknete skóre, pustíte. Nejspolehlivější.' },
  { id: 'single', label: 'Klepnout', hint: 'Klepnete, řeknete skóre, mikrofon se sám vypne.' },
  { id: 'continuous', label: 'Stálý poslech', hint: 'Mikrofon běží pořád. Zapíše se jen věta začínající „zapiš“ nebo „skóre“.' },
];

const COMMANDS: [string, string][] = [
  ['„65“ · „šedesát pět“ · „pětašedesát“', 'zapíše nához'],
  ['„sto čtyřicet“ · „sto osmdesát“', 'zapíše nához'],
  ['„spočítej triple čtrnáct a sedmnáct a pět“', 'sečte jednotlivé šipky (T14 + 17 + 5 = 64) a zapíše'],
  ['„spočítej dvacet pět a sedmnáct a dvacet“', '„a“ vždy odděluje šipky: 25 + 17 + 20 = 62'],
  ['„T20 T20 D20“ · „triple dvacet, pět, jedna“', 's double/triple/bull se sčítá i bez „spočítej“'],
  ['„nula“ · „nic“', '0 bodů'],
  ['„konec“', 'zavření legu – pak „jedna“, „dvě“ nebo „tři“ (šipky)'],
  ['„přes“ · „bust“', 'přehozeno, skóre zůstává'],
  ['„zpět“', 'vrátí poslední zápis'],
  ['„zrušit“', 'zavře dotaz na zavření legu'],
];

export function HelpDialog({ voice, onClose }: { voice: VoiceControl; onClose: () => void }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="help-title" onClick={onClose}>
      <div className="modal help" onClick={(e) => e.stopPropagation()}>
        <h2 id="help-title">Co říkat</h2>
        <table className="help__cmds">
          <tbody>
            {COMMANDS.map(([say, what]) => (
              <tr key={say}>
                <th scope="row">{say}</th>
                <td>{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="help__note">
          Řekněte jen samotné číslo nebo příkaz. Věty z hovoru („dal jsem šedesát“) se ignorují a skóre se nezmění. Když hráč
          nahlásí přesně svůj zbytek, aplikace se zeptá, jestli zavřel.
        </p>
        <p className="help__note">
          <b>Sčítání šipek:</b> šipky oddělujte slovem <b>„a“</b> – mezi dvěma „a“ je vždy jedna šipka, takže „dvacet pět a
          pět“ = 25 + 5. Bez „a“ je každé číselné slovo samostatná šipka („dvacet pět“ = 20 + 5). „bull“ = 50, „vedle“ = 0. Po třetí šipce se součet zapíše hned. Po jedné nebo dvou šipkách se zapíše
          po krátké pauze – nebo můžete další šipku říct v dalším stisku. Když hráč zavře doublem nebo přehodí, zapíše se to
          okamžitě (aplikace se už neptá na počet šipek). „Zpět“ rozpracovaný součet zruší.
        </p>

        <h2>Mikrofon</h2>
        <div className="help__modes" role="radiogroup" aria-label="Režim mikrofonu">
          {MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={voice.mode === m.id} className={`help__mode ${voice.mode === m.id ? 'is-on' : ''}`} onClick={() => voice.setMode(m.id)}>
              <b>{m.label}</b>
              <span>{m.hint}</span>
            </button>
          ))}
        </div>

        <h2>Klávesnice počítače</h2>
        <p className="help__note">
          Číslo + Enter = zápis · Z = zpět · Esc = zrušit · mezerník (držet) = mluvit
        </p>

        <button className="btn btn--primary help__close" onClick={onClose}>
          Zavřít
        </button>
      </div>
    </div>
  );
}
