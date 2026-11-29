import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AccountScope,
  AuthController,
} from '@/features/auth/auth-session';
import type { ApiClient } from '@/lib/services/api-client';
import type { Notification } from '@/lib/services/notification-contract';
import { ApiError } from '@/lib/services/api-error';

const pollInterval = 60_000;
type Count =
  | { kind: 'loading' }
  | { kind: 'ready'; value: number }
  | { kind: 'error'; error: unknown };
type ReadState =
  | { kind: 'pending' }
  | { kind: 'read'; at: string }
  | { kind: 'error'; error: unknown };
type Inbox = {
  count: Count;
  reads: ReadonlyMap<string, ReadState>;
  destinations: Record<Notification['audience'], boolean>;
  load: (
    signal: AbortSignal,
    limit: number,
    before?: string,
  ) => ReturnType<ApiClient['notifications']['list']>;
  refreshCount: () => void;
  markRead: (id: string) => Promise<void>;
};
const InboxContext = createContext<Inbox | null>(null);

export function useNotificationInbox() {
  const inbox = useContext(InboxContext);
  if (!inbox)
    throw new Error('Notification inbox is outside an authenticated account.');
  return inbox;
}

export function NotificationInbox({
  controller,
  scope,
  destinations,
  children,
}: {
  controller: AuthController;
  scope: AccountScope;
  destinations: Record<Notification['audience'], boolean>;
  children: ReactNode;
}) {
  const [count, setCount] = useState<Count>({ kind: 'loading' });
  const [reads, setReads] = useState<ReadonlyMap<string, ReadState>>(
    () => new Map(),
  );
  const lifetime = useRef<AbortController>(null);
  const countRequest = useRef<AbortController>(null);
  const marking = useRef(new Set<string>());
  const refresh = useCallback(
    async (replace = false) => {
      if (
        !lifetime.current ||
        scope.signal.aborted ||
        document.visibilityState === 'hidden'
      )
        return;
      if (countRequest.current && !replace) return;
      countRequest.current?.abort();
      const request = new AbortController();
      countRequest.current = request;
      try {
        const { data } = await controller.notificationRequest(
          scope,
          (client, token, signal) => client.unreadCount(token, signal),
          request.signal,
        );
        if (!request.signal.aborted && !scope.signal.aborted)
          setCount({ kind: 'ready', value: data.unreadCount });
      } catch (error) {
        if (!request.signal.aborted && !scope.signal.aborted)
          setCount({ kind: 'error', error });
      } finally {
        if (countRequest.current === request) countRequest.current = null;
      }
    },
    [controller, scope],
  );

  useEffect(() => {
    const session = new AbortController();
    lifetime.current = session;
    let timer: number | undefined;
    const stop = () => {
      window.clearInterval(timer);
      timer = undefined;
      countRequest.current?.abort();
      countRequest.current = null;
    };
    const synchronizeVisibility = () => {
      if (document.visibilityState === 'hidden' || scope.signal.aborted) {
        stop();
        return;
      }
      void refresh();
      timer ??= window.setInterval(() => void refresh(), pollInterval);
    };
    synchronizeVisibility();
    document.addEventListener('visibilitychange', synchronizeVisibility);
    window.addEventListener('focus', synchronizeVisibility);
    window.addEventListener('pageshow', synchronizeVisibility);
    scope.signal.addEventListener('abort', stop, { once: true });
    return () => {
      stop();
      session.abort();
      lifetime.current = null;
      document.removeEventListener('visibilitychange', synchronizeVisibility);
      window.removeEventListener('focus', synchronizeVisibility);
      window.removeEventListener('pageshow', synchronizeVisibility);
      scope.signal.removeEventListener('abort', stop);
    };
  }, [refresh, scope]);

  const load = useCallback(
    (signal: AbortSignal, limit: number, before?: string) =>
      controller.notificationRequest(
        scope,
        (client, token, signal) => client.list(token, signal, limit, before),
        signal,
      ),
    [controller, scope],
  );

  function setRead(id: string, status: ReadState) {
    setReads((current) => new Map(current).set(id, status));
  }

  async function markRead(id: string) {
    const session = lifetime.current;
    if (!session || marking.current.has(id) || scope.signal.aborted) return;
    marking.current.add(id);
    setRead(id, { kind: 'pending' });
    try {
      const { data } = await controller.notificationRequest(
        scope,
        (client, token, signal) => client.markRead(token, signal, id),
        session.signal,
      );
      if (!session.signal.aborted && !scope.signal.aborted) {
        setRead(id, { kind: 'read', at: data.readAt });
        void refresh(true);
      }
    } catch (error) {
      if (!session.signal.aborted && !scope.signal.aborted) {
        setRead(id, { kind: 'error', error });
        // A lost response can leave an already recorded receipt on the server.
        if (
          !(error instanceof ApiError) ||
          error.status === undefined ||
          error.status >= 500 ||
          error.kind === 'response'
        )
          void refresh(true);
      }
    } finally {
      marking.current.delete(id);
    }
  }

  return (
    <InboxContext.Provider
      value={{
        count,
        reads,
        destinations,
        load,
        refreshCount: () => void refresh(),
        markRead,
      }}
    >
      {children}
    </InboxContext.Provider>
  );
}
