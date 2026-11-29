import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useNotificationInbox } from '@/features/notifications/notification-inbox';
import {
  NotificationError,
  NotificationRow,
  useNotifications,
} from '@/features/notifications/notification-views';

export function NotificationCenter() {
  const [cursors, setCursors] = useState<string[]>([]);
  const before = cursors.at(-1);
  const { count, refreshCount, charactersEnabled } = useNotificationInbox();
  const { state, retry } = useNotifications(20, before);
  const next = state.kind === 'ready' ? state.data.data.nextCursor : null;

  function reload() {
    setCursors([]);
    retry();
    refreshCount();
  }

  return (
    <div className="player-workspace content-shell notification-center">
      <Link className="text-link" to="/account">
        Retour à l’espace personnel
      </Link>
      <header className="player-heading">
        <h1>Notifications</h1>
      </header>
      <div className="player-section-bar">
        <p role="status" className="player-muted">
          {count.kind === 'loading'
            ? 'Chargement du compteur…'
            : count.kind === 'error'
              ? 'Compteur indisponible.'
              : count.value === 0
                ? 'Aucune notification non lue'
                : `${count.value} notification${count.value > 1 ? 's' : ''} non lue${count.value > 1 ? 's' : ''}`}
        </p>
        <Button type="button" variant="outline" onClick={reload}>
          Actualiser
        </Button>
      </div>
      {charactersEnabled && (
        <p className="player-muted">
          Ces événements retracent l’historique. Ouvrez la fiche pour vérifier
          son état actuel si elle est encore accessible.
        </p>
      )}
      <section
        className="player-surface player-panel"
        aria-label="Historique des notifications"
        aria-busy={state.kind === 'loading'}
      >
        {state.kind === 'loading' && (
          <p role="status">Chargement des notifications…</p>
        )}
        {state.kind === 'error' && <NotificationError error={state.error} />}
        {state.kind === 'ready' &&
          (state.data.data.items.length ? (
            <ul className="notification-list">
              {state.data.data.items.map((item) => (
                <NotificationRow key={item.id} item={item} />
              ))}
            </ul>
          ) : (
            <p>
              {before
                ? 'Aucune notification sur cette page.'
                : 'Vous n’avez aucune notification.'}
            </p>
          ))}
      </section>
      <nav
        className="player-actions"
        aria-label="Pages des notifications"
        hidden={!before && !next && state.kind !== 'loading'}
      >
        <Button
          type="button"
          variant="outline"
          disabled={!before || state.kind === 'loading'}
          onClick={() => setCursors(cursors.slice(0, -1))}
        >
          Plus récentes
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!next || cursors.includes(next)}
          onClick={() => {
            if (next) setCursors([...cursors, next]);
          }}
        >
          Plus anciennes
        </Button>
      </nav>
    </div>
  );
}
