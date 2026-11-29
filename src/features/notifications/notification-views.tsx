import { useCallback, useId } from 'react';
import { Bell } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Link } from 'react-router';

import { Button } from '@/components/ui/button';
import { usePlayerQuery } from '@/features/player-characters/player-queries';
import { ApiError } from '@/lib/services/api-error';
import type { Notification } from '@/lib/services/notification-contract';
import { useNotificationInbox } from './notification-inbox';

const staffAlert = {
  staff_review: {
    message: 'Une fiche attend votre examen.',
    action: 'Examiner la fiche',
    path: '/account/staff/characters/',
  },
  staff_reopen: {
    message: 'Une demande de réouverture attend votre décision.',
    action: 'Examiner la demande',
    path: '/account/reopening/',
  },
} as const;

const timestamp = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const eventLabels = {
  character_submitted: 'Une fiche a été soumise à la validation.',
  character_changes_requested:
    'Le staff a demandé des corrections sur une fiche.',
  character_approved: 'Une fiche a été validée.',
  character_rejected: 'Une fiche a été refusée.',
  character_archived: 'Une fiche a été archivée.',
  character_reopening_requested: 'Une demande de réouverture a été déposée.',
  character_reopening_accepted: 'Une demande de réouverture a été acceptée.',
  character_reopening_declined: 'Une demande de réouverture a été refusée.',
} satisfies Record<Notification['kind'], string>;

function message(error: unknown, marking: boolean) {
  if (error instanceof ApiError) {
    if (error.status === 403)
      return 'Les notifications ne sont pas accessibles à ce compte.';
    if (error.status === 404 && marking)
      return 'Cette notification n’est plus accessible. Actualisez la liste.';
    if (error.status === 400)
      return 'Cette page de notifications n’est plus accessible. Revenez aux plus récentes.';
    if (error.status === 503)
      return marking
        ? 'Le marquage est temporairement indisponible. Réessayez plus tard.'
        : 'Les notifications sont temporairement indisponibles.';
    if (error.kind === 'network' || error.kind === 'timeout')
      return 'Impossible de joindre le service. Vérifiez votre connexion et réessayez.';
  }
  return marking
    ? 'Impossible de marquer cette notification comme lue.'
    : 'Impossible de charger les notifications.';
}

export function NotificationError({
  error,
  marking = false,
}: {
  error: unknown;
  marking?: boolean;
}) {
  return (
    <p role="alert" className="notification-error">
      {message(error, marking)}
      {error instanceof ApiError && error.requestId && (
        <small>Référence · {error.requestId}</small>
      )}
    </p>
  );
}

export function NotificationRow({
  item,
  compact = false,
}: {
  item: Notification;
  compact?: boolean;
}) {
  const { reads, markRead, destinations } = useNotificationInbox();
  const alert = item.audience === 'player' ? null : staffAlert[item.audience];
  const canNavigate = destinations[item.audience];
  const label =
    alert?.message ??
    (item.kind === 'character_approved' && item.houseId
      ? 'Une fiche a été validée et une House a été attribuée.'
      : eventLabels[item.kind]);
  const read = reads.get(item.id);
  const readAt = item.readAt ?? (read?.kind === 'read' ? read.at : null);
  const pending = read?.kind === 'pending';

  const sheetLink = (
    <Link
      className="text-link"
      to={(alert?.path ?? '/account/characters/') + item.characterId}
    >
      {alert?.action ?? 'Consulter la fiche'}
    </Link>
  );

  return (
    <li className="notification-row" data-unread={!readAt || undefined}>
      <div className="notification-row-body">
        <p>{label}</p>
        <span className="notification-metadata">
          {alert ? 'Alerte staff' : 'Notification personnelle'}
        </span>
        <span className="notification-metadata">
          <time dateTime={item.createdAt}>
            {timestamp.format(new Date(item.createdAt))}
          </time>
          <span>{readAt ? 'Lue' : 'Non lue'}</span>
        </span>
      </div>
      {(!compact || canNavigate) && (
        <div className="notification-row-actions">
          {canNavigate &&
            (compact ? (
              <Popover.Close asChild>{sheetLink}</Popover.Close>
            ) : (
              sheetLink
            ))}
          {!compact && (!readAt || read?.kind === 'read') && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-disabled={pending || !!readAt || undefined}
              aria-label={
                readAt ? 'Notification lue' : `Marquer comme lue · ${label}`
              }
              onClick={() => {
                if (!readAt && !pending) void markRead(item.id);
              }}
            >
              {pending
                ? 'Enregistrement…'
                : readAt
                  ? 'Lue'
                  : 'Marquer comme lue'}
            </Button>
          )}
        </div>
      )}
      {read?.kind === 'error' && !readAt && (
        <NotificationError error={read.error} marking />
      )}
    </li>
  );
}

export function useNotifications(limit: number, before?: string) {
  const { load } = useNotificationInbox();
  return usePlayerQuery(
    useCallback(
      (signal: AbortSignal) => load(signal, limit, before),
      [load, limit, before],
    ),
  );
}

function Preview() {
  const { state, retry } = useNotifications(5);
  const { count, refreshCount } = useNotificationInbox();
  return (
    <>
      {count.kind === 'error' && (
        <p className="player-muted">Compteur indisponible.</p>
      )}
      {state.kind === 'loading' && (
        <p role="status">Chargement des notifications…</p>
      )}
      {state.kind === 'error' && (
        <>
          <NotificationError error={state.error} />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              retry();
              refreshCount();
            }}
          >
            Réessayer
          </Button>
        </>
      )}
      {state.kind === 'ready' &&
        (state.data.data.items.length ? (
          <ul className="notification-list">
            {state.data.data.items.map((item) => (
              <NotificationRow key={item.id} item={item} compact />
            ))}
          </ul>
        ) : (
          <p>Vous n’avez aucune notification.</p>
        ))}
    </>
  );
}

export function NotificationBell() {
  const { count, refreshCount } = useNotificationInbox();
  const title = useId();
  const unread = count.kind === 'ready' ? count.value : undefined;

  return (
    <Popover.Root
      onOpenChange={(open) => {
        if (open) refreshCount();
      }}
    >
      <Popover.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="notification-bell"
          aria-label={
            unread === undefined
              ? 'Notifications'
              : `Notifications · ${unread} non lues`
          }
        >
          <Bell aria-hidden="true" />
          {!!unread && (
            <span className="notification-badge" aria-hidden="true">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="notification-popover"
          aria-labelledby={title}
        >
          <h2 id={title}>Dernières notifications</h2>
          <Preview />
          <Popover.Close asChild>
            <Link className="text-link" to="/account/notifications">
              Toutes les notifications
            </Link>
          </Popover.Close>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
