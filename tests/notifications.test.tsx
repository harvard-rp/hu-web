import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/app';
import { createAuthController } from '@/features/auth/auth-session';
import { createApiClient } from '@/lib/services/api-client';
import type { AuthService } from '@/lib/services/auth-service';
import { notificationKind } from '@/lib/services/notification-contract';

const uuid = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const createdAt = '2026-11-29T14:30:00Z';
const readAt = '2026-11-29T16:00:00+00:00';
const account = '/account';
const route = account + '/notifications';
const path = '/api/v2/notifications';
const countPath = path + '/unread-count';
const origin = 'https://api.example';
const first = { userId: 'owner-a', accessToken: 'session-a' };
const second = { userId: 'owner-b', accessToken: 'session-b' };
const rows = notificationKind.options.map((kind, index) => ({
  id: uuid(index + 10),
  kind,
  audience: 'player' as const,
  createdAt,
  characterId: uuid(8),
  houseId: kind === 'character_approved' ? uuid(9) : null,
  readAt: index === 2 ? readAt : null,
}));
const list = (
  items: Array<
    Omit<(typeof rows)[number], 'audience'> & {
      audience: 'player' | 'staff_review' | 'staff_reopen';
    }
  > = rows,
  nextCursor: string | null = null,
) => Response.json({ items, nextCursor });
const failure = (status: number, code: string) =>
  Response.json(
    { error: { code, message: 'Raw upstream error', requestId: uuid(7) } },
    { status },
  );

type Call = { path: string; search: URLSearchParams; options: RequestInit };
function setup({
  url = route,
  enabled = true,
  signedIn = true,
  charactersEnabled = false,
  staffReviewsEnabled = false,
  reopeningEnabled = false,
}: {
  url?: string;
  enabled?: boolean;
  signedIn?: boolean;
  charactersEnabled?: boolean;
  staffReviewsEnabled?: boolean;
  reopeningEnabled?: boolean;
} = {}) {
  const calls: Call[] = [];
  let notify: Parameters<AuthService['subscribe']>[0] = () => undefined;
  const override =
    vi.fn<(call: Call) => Response | Promise<Response> | undefined>();
  const transport = vi.fn<typeof fetch>(async (input, options = {}) => {
    const url = new URL(String(input));
    expect(url.origin).toEqual(origin);
    const call = { path: url.pathname, search: url.searchParams, options };
    calls.push(call);
    const response = await override(call);
    if (response) return response;
    if (url.pathname === '/api/v1/me')
      return Response.json({
        playerId: uuid(1),
        capabilities: [],
        characters: [],
        canAccessCampus: false,
      });
    if (url.pathname === countPath) return Response.json({ unreadCount: 7 });
    if (url.pathname === path) return list();
    return failure(404, 'NOTIFICATION_NOT_FOUND');
  });
  const auth = createAuthController('enabled', {
    service: () => ({
      signIn: vi.fn(),
      exchange: vi.fn(),
      signOut: vi.fn(),
      getSession: async () => (signedIn ? first : null),
      subscribe: (subscriber) => {
        notify = subscriber;
      },
    }),
    api: createApiClient(
      { kind: 'ready', baseUrl: origin + '/', timeoutMs: 8000 },
      transport,
    ),
    callback: { kind: 'none' },
    redirectTo: 'https://web.example/auth/callback',
  });
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <App
            auth={auth}
            notificationsEnabled={enabled}
            charactersEnabled={charactersEnabled}
            staffReviewsEnabled={staffReviewsEnabled}
            reopeningEnabled={reopeningEnabled}
          />
        ),
      },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
  return {
    calls,
    override,
    auth,
    router,
    user: userEvent.setup(),
    emit: (...args: Parameters<typeof notify>) => act(() => notify(...args)),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('notification inbox', () => {
  it('renders all eight historical events, dates, and read states', async () => {
    const f = setup({ charactersEnabled: true });
    const names = [
      'Une fiche a été soumise à la validation.',
      'Le staff a demandé des corrections sur une fiche.',
      'Une fiche a été validée et une House a été attribuée.',
      'Une fiche a été refusée.',
      'Une fiche a été archivée.',
      'Une demande de réouverture a été déposée.',
      'Une demande de réouverture a été acceptée.',
      'Une demande de réouverture a été refusée.',
    ];
    for (const label of names)
      expect(await screen.findByText(label)).toBeVisible();
    expect(await screen.findByText('7 notifications non lues')).toBeVisible();
    expect(screen.getAllByText('Non lue')).toHaveLength(7);
    expect(screen.getByText('Lue')).toBeVisible();
    const links = screen.getAllByRole('link', { name: 'Consulter la fiche' });
    for (const link of links)
      expect(link).toHaveAttribute('href', `${account}/characters/${uuid(8)}`);
    expect(
      screen.getAllByText('29 nov. 2026', { exact: false })[0],
    ).toHaveAttribute('datetime', createdAt);
    expect(
      f.calls.every(
        ({ path }) =>
          path === '/api/v1/me' || path.startsWith('/api/v2/notifications'),
      ),
    ).toBe(true);
  });

  it('opens a keyboard-accessible recent preview with a link to the full inbox', async () => {
    const f = setup({ url: account });
    const bell = await screen.findByRole('button', { name: /7 non lues/ });
    bell.focus();
    await f.user.keyboard('{Enter}');
    const preview = await screen.findByRole('dialog', {
      name: 'Dernières notifications',
    });
    expect(
      await within(preview).findByText(/soumise à la validation/),
    ).toBeVisible();
    expect(
      f.calls.find(({ search }) => search.get('limit') === '5'),
    ).toBeDefined();
    await f.user.keyboard('{Escape}');
    expect(bell).toHaveFocus();
    await f.user.click(bell);
    await f.user.click(
      screen.getByRole('link', { name: 'Toutes les notifications' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Notifications' }),
    ).toBeVisible();
    expect(f.router.state.location.pathname).toBe(route);
    expect(
      screen.queryByRole('link', { name: 'Consulter la fiche' }),
    ).not.toBeInTheDocument();
  });

  it('uses the server cursor, returns to the latest page and handles an empty list', async () => {
    const f = setup();
    f.override.mockImplementation(({ path: requested, search }) =>
      requested === path
        ? search.has('before')
          ? list([rows[4]!])
          : list([rows[0]!], rows[0]!.id)
        : undefined,
    );
    await screen.findByText(/soumise à la validation/);
    await f.user.click(screen.getByRole('button', { name: 'Plus anciennes' }));
    expect(await screen.findByText('Une fiche a été archivée.')).toBeVisible();
    expect(
      f.calls.find(({ search }) => search.has('before'))?.search.get('before'),
    ).toBe(rows[0]!.id);
    expect(
      screen.getByRole('button', { name: 'Plus anciennes' }),
    ).toBeDisabled();
    f.override.mockImplementation(({ path: requested }) =>
      requested === path ? list([]) : undefined,
    );
    await f.user.click(screen.getByRole('button', { name: 'Actualiser' }));
    expect(
      await screen.findByText('Vous n’avez aucune notification.'),
    ).toBeVisible();
    expect(
      f.calls
        .filter((call) => call.path === path)
        .at(-1)
        ?.search.has('before'),
    ).toBe(false);
  });

  it('marks one item with a bodyless PATCH, suppresses double sends and reconciles the count', async () => {
    const f = setup();
    let complete: (value: Response) => void = () => undefined;
    let updated = false;
    f.override.mockImplementation(({ options, path }) =>
      options.method === 'PATCH'
        ? new Promise((resolve) => {
            complete = resolve;
          })
        : updated && path === countPath
          ? Response.json({ unreadCount: 6 })
          : undefined,
    );
    const button = await screen.findByRole('button', {
      name: /Marquer comme lue · Une fiche a été soumise/,
    });
    act(() => {
      button.click();
      button.click();
    });
    const writes = f.calls.filter(({ options }) => options.method === 'PATCH');
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      path: `${path}/${rows[0]!.id}/read`,
      options: {
        body: undefined,
        cache: 'no-store',
        redirect: 'error',
        headers: {
          Authorization: 'Bearer session-a',
          Accept: 'application/json',
        },
      },
    });
    expect(writes[0]!.options.headers).not.toHaveProperty('Content-Type');
    updated = true;
    await act(() => complete(Response.json({ id: rows[0]!.id, readAt })));
    expect(await screen.findByText('6 notifications non lues')).toBeVisible();
    expect(screen.getAllByText('Non lue')).toHaveLength(6);
  });

  it('does not let a count requested before a receipt overwrite the updated count', async () => {
    const f = setup();
    let stale: (value: Response) => void = () => undefined;
    let receipt = false;
    f.override.mockImplementation(({ path, options }) => {
      if (options.method === 'PATCH') {
        receipt = true;
        return Response.json({ id: rows[0]!.id, readAt });
      }
      if (path === countPath) {
        return receipt
          ? Response.json({ unreadCount: 6 })
          : new Promise((resolve) => {
              stale = resolve;
            });
      }
    });
    await f.user.click(
      await screen.findByRole('button', {
        name: /Marquer comme lue · Une fiche a été soumise/,
      }),
    );
    expect(await screen.findByText('6 notifications non lues')).toBeVisible();
    const older = f.calls.filter(({ path }) => path === countPath)[0];
    expect(older?.options.signal?.aborted).toBe(true);
    await act(() => stale(Response.json({ unreadCount: 7 })));
    expect(screen.getByText('6 notifications non lues')).toBeVisible();
  });

  it.each([
    [
      403,
      'CHARACTER_RECETTE_FORBIDDEN',
      'Les notifications ne sont pas accessibles à ce compte.',
    ],
    [
      503,
      'SERVICE_UNAVAILABLE',
      'Les notifications sont temporairement indisponibles.',
    ],
  ] as const)(
    'reports a list failure %i without exposing server text',
    async (status, code, message) => {
      const f = setup();
      f.override.mockImplementation(({ path: requested }) =>
        requested === path ? failure(status, code) : undefined,
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(screen.getByRole('alert')).toHaveTextContent(uuid(7));
      expect(screen.queryByText('Raw upstream error')).not.toBeInTheDocument();
    },
  );

  it('keeps a failed write unread in read-only staging', async () => {
    const f = setup();
    f.override.mockImplementation(({ options }) =>
      options.method === 'PATCH'
        ? failure(503, 'SERVICE_UNAVAILABLE')
        : undefined,
    );
    await f.user.click(
      await screen.findByRole('button', {
        name: /Marquer comme lue · Une fiche a été soumise/,
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Le marquage est temporairement indisponible.',
    );
    expect(screen.getAllByText('Non lue')).toHaveLength(7);
  });

  it('retries network errors on request', async () => {
    const f = setup();
    f.override.mockImplementation(({ path: requested }) => {
      if (requested === path) throw new Error('Synthetic connection loss');
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Impossible de joindre le service.',
    );
    f.override.mockReset();
    await f.user.click(screen.getByRole('button', { name: 'Actualiser' }));
    expect(await screen.findByText(/soumise à la validation/)).toBeVisible();
  });

  it('clears private UI when an expired notification request returns 401', async () => {
    const f = setup();
    f.override.mockImplementation(({ path: requested }) =>
      requested === path ? failure(401, 'UNAUTHENTICATED') : undefined,
    );
    expect(await screen.findByText(/Votre session a expiré/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /^Notifications/ }),
    ).not.toBeInTheDocument();
  });

  it('aborts pending account A reads and rejects their late responses after a switch', async () => {
    const f = setup();
    let finish: (value: Response) => void = () => undefined;
    f.override.mockImplementation(({ path: requested, options }) => {
      if (requested !== path) return;
      return (options.headers as Record<string, string>).Authorization ===
        'Bearer session-a'
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : list([]);
    });
    await waitFor(() =>
      expect(f.calls.some((call) => call.path === path)).toBe(true),
    );
    const old = f.calls.find((call) => call.path === path);
    await f.emit('SIGNED_IN', second);
    expect(
      await screen.findByText('Vous n’avez aucune notification.'),
    ).toBeVisible();
    expect(old?.options.signal?.aborted).toBe(true);
    await act(() => finish(list()));
    expect(
      screen.queryByText(/soumise à la validation/),
    ).not.toBeInTheDocument();
  });

  it('polls only while visible, refreshes on return and stops on logout', async () => {
    let visibility: DocumentVisibilityState = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
      () => visibility,
    );
    const interval = vi.spyOn(window, 'setInterval');
    const clear = vi.spyOn(window, 'clearInterval');
    const f = setup({ url: account });
    await screen.findByRole('button', { name: /7 non lues/ });
    const countCalls = () =>
      f.calls.filter((call) => call.path === countPath).length;
    const [poll] = interval.mock.calls.find(([, delay]) => delay === 60_000)!;
    await act(() => {
      (poll as () => void)();
    });
    expect(countCalls()).toBe(2);
    visibility = 'hidden';
    fireEvent(document, new Event('visibilitychange'));
    expect(clear).toHaveBeenCalled();
    await act(() => {
      (poll as () => void)();
    });
    expect(countCalls()).toBe(2);
    visibility = 'visible';
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(countCalls()).toBe(3));
    await act(() => f.auth.signOut());
    fireEvent(window, new Event('focus'));
    expect(countCalls()).toBe(3);
  });

  it.each([{ enabled: false }, { signedIn: false }])(
    'makes no notification request without an enabled authenticated surface %j',
    async (options) => {
      const f = setup(options);
      expect(
        await screen.findByRole('heading', {
          name: options.enabled === false ? 'Page introuvable' : 'Connexion',
        }),
      ).toBeVisible();
      expect(f.calls.some((call) => call.path.startsWith(path))).toBe(false);
    },
  );
});

it('labels staff alerts and links to their separate protected destinations', async () => {
  const { override } = setup({
    charactersEnabled: true,
    staffReviewsEnabled: true,
    reopeningEnabled: true,
  });
  override.mockImplementation(({ path: target }) =>
    target === path
      ? list([
          { ...rows[0]!, audience: 'staff_review' },
          { ...rows[5]!, audience: 'staff_reopen' },
        ])
      : undefined,
  );
  expect(await screen.findAllByText('Alerte staff')).toHaveLength(2);
  expect(
    screen.getByRole('link', { name: 'Examiner la fiche' }),
  ).toHaveAttribute('href', '/account/staff/characters/' + uuid(8));
  expect(
    screen.getByRole('link', { name: 'Examiner la demande' }),
  ).toHaveAttribute('href', '/account/reopening/' + uuid(8));
});
