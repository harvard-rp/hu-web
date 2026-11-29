import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Screen } from '@/features/player-characters/character-ui';
import {
  type PlayerSession,
  usePlayerQuery,
} from '@/features/player-characters/player-queries';
import { ApiError } from '@/lib/services/api-error';
import type { BoostDetails } from '@/lib/services/boost-contract';

const observationLabels = {
  boosting: 'Boost observé',
  not_boosting: 'Aucun statut de booster observé',
  absent: 'Membre absent du serveur',
};
const format = new Intl.DateTimeFormat('fr', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
type Access = { session: PlayerSession; grant: AbortSignal };

function RecordEditor({
  access,
  record,
  updated,
  older,
}: {
  access: Access;
  record: BoostDetails;
  updated: () => void;
  older: (before: string) => void;
}) {
  const [count, setCount] = useState(String(record.confirmed));
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const observation = record.observation;
  return (
    <>
      <section className="player-panel" aria-labelledby="boost-current">
        <h2 id="boost-current">Capacité et observation</h2>
        <p>
          Discord ·{' '}
          <time dateTime={observation?.observedAt}>
            {observation
              ? format.format(new Date(observation.observedAt))
              : 'Observation indisponible'}
          </time>
        </p>
        {observation && (
          <p>
            {observationLabels[observation.status]}
            {observation.stale ? ' · observation obsolète' : ''}
          </p>
        )}
        <p>Boosts confirmés : {record.confirmed}</p>
        <p>
          {record.used} utilisés sur {record.total} · {record.available}{' '}
          disponibles
        </p>
        {record.over > 0 && (
          <p role="alert">
            {record.over} emplacement(s) en dépassement. Les fiches sont
            conservées. La création et les réouvertures nécessitant une place
            restent bloquées.
          </p>
        )}
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              request.current ||
              !/^\d{1,10}$/.test(count) ||
              Number(count) > 2147483647 ||
              !reason.trim()
            )
              return;
            const active = new AbortController();
            request.current = active;
            setPending(true);
            setError('');
            const { controller, scope } = access.session;
            try {
              await controller.boostRequest(
                scope,
                access.grant,
                (api, token, signal) =>
                  api.confirm(token, signal, record.playerId, {
                    revision: record.revision,
                    confirmed: Number(count),
                    reason,
                  }),
                active.signal,
              );
              updated();
            } catch (failure) {
              if (!active.signal.aborted)
                setError(
                  failure instanceof ApiError && failure.status === 409
                    ? 'Une autre confirmation a modifié le compteur. Actualisez avant de recommencer.'
                    : 'Résultat indisponible. Actualisez le dossier avant toute nouvelle confirmation.',
                );
            } finally {
              request.current = null;
              if (!active.signal.aborted) setPending(false);
            }
          }}
        >
          <Label htmlFor="boost-count">Nombre de boosts actifs confirmés</Label>
          <Input
            id="boost-count"
            type="number"
            min={0}
            max={2147483647}
            step={1}
            value={count}
            required
            onChange={(e) => setCount(e.target.value)}
          />
          <Label htmlFor="boost-reason">Motif de la confirmation</Label>
          <textarea
            id="boost-reason"
            className="min-h-20 rounded border p-2"
            maxLength={500}
            value={reason}
            required
            onChange={(e) => setReason(e.target.value)}
          />
          {error && <p role="alert">{error}</p>}
          <div className="player-actions">
            <Button
              disabled={
                pending || !!error || Number(count) === record.confirmed
              }
            >
              Confirmer le nombre
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={updated}
              disabled={pending}
            >
              Actualiser
            </Button>
          </div>
        </form>
      </section>
      <section className="player-panel" aria-labelledby="boost-history">
        <h2 id="boost-history">Historique des confirmations</h2>
        {!record.history.length && <p>Aucune confirmation sur cette page.</p>}
        <ol className="grid gap-3">
          {record.history.map((item) => (
            <li key={item.revision}>
              <p>
                {item.previous} → {item.confirmed} ·{' '}
                <time dateTime={item.at}>
                  {format.format(new Date(item.at))}
                </time>
              </p>
              <p>Acteur · {item.actorId}</p>
              <p>{item.reason}</p>
            </li>
          ))}
        </ol>
        {record.history.length === 25 && (
          <Button
            type="button"
            variant="outline"
            onClick={() => older(record.history[24]!.revision)}
          >
            Confirmations précédentes
          </Button>
        )}
      </section>
    </>
  );
}

export default function StaffBoosts({ session, grant }: Access) {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [after, setAfter] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [before, setBefore] = useState<string>();
  const { controller, scope } = session;
  const search = usePlayerQuery(
    useCallback(
      (signal: AbortSignal) =>
        controller.boostRequest(
          scope,
          grant,
          (api, token, signal) => api.search(token, signal, query, after),
          signal,
        ),
      [controller, scope, grant, query, after],
    ),
    !!query,
  );
  const detail = usePlayerQuery(
    useCallback(
      (signal: AbortSignal) =>
        controller.boostRequest(
          scope,
          grant,
          (api, token, signal) => api.details(token, signal, selected!, before),
          signal,
        ),
      [controller, scope, grant, selected, before],
    ),
    !!selected,
  );
  const refresh = () => {
    setBefore(undefined);
    detail.retry();
  };
  return (
    <Screen title="Gestion des boosts">
      <Link to="/account">Retour aux personnages</Link>
      <section className="player-panel">
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setAfter(undefined);
            setQuery(input.trim());
            search.retry();
          }}
        >
          <Label htmlFor="boost-search">
            Identifiant Discord ou identifiant joueur
          </Label>
          <Input
            id="boost-search"
            value={input}
            minLength={3}
            maxLength={36}
            required
            onChange={(e) => setInput(e.target.value)}
          />
          <div>
            <Button>Rechercher</Button>
          </div>
        </form>
        {query && search.state.kind === 'loading' && (
          <p role="status">Recherche…</p>
        )}
        {search.state.kind === 'error' && (
          <p role="alert">
            Recherche impossible. Vérifiez l’identifiant et réessayez.
          </p>
        )}
        {search.state.kind === 'ready' && (
          <ul>
            {search.state.data.data.map((player) => (
              <li key={player.playerId}>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setBefore(undefined);
                    setSelected(player.playerId);
                  }}
                >
                  {player.discordId}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {search.state.kind === 'ready' && !search.state.data.data.length && (
          <p>Aucun compte sur cette page.</p>
        )}
        {search.state.kind === 'ready' &&
          search.state.data.data.length === 25 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (search.state.kind === 'ready')
                  setAfter(search.state.data.data[24]?.playerId);
              }}
            >
              Résultats suivants
            </Button>
          )}
      </section>
      {selected && detail.state.kind === 'loading' && (
        <p role="status">Chargement du dossier…</p>
      )}
      {detail.state.kind === 'error' && (
        <p role="alert">Dossier indisponible.</p>
      )}
      {detail.state.kind === 'ready' && (
        <RecordEditor
          key={
            detail.state.data.data.playerId +
            ':' +
            detail.state.data.data.revision
          }
          access={{ session, grant }}
          record={detail.state.data.data}
          updated={refresh}
          older={setBefore}
        />
      )}
    </Screen>
  );
}
