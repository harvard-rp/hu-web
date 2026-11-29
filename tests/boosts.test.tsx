import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it, vi } from 'vitest';
import { App } from '@/app/app';
import { createAuthController } from '@/features/auth/auth-session';
import { createApiClient } from '@/lib/services/api-client';

const playerId = '10000000-0000-4000-8000-000000000001';
const discordId = '990000000000000021';
const origin = 'https://api.example';
const path = '/api/v1/staff/boosts';

function setup(manage: boolean) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/v1/me')
      return Response.json({
        playerId,
        capabilities: manage ? ['boosts.manage'] : ['characters.review'],
        characters: [],
        canAccessCampus: false,
      });
    if (url.pathname === path) return Response.json([{ playerId, discordId }]);
    if (url.pathname === path + '/' + playerId && options?.method === 'POST')
      return Response.json(
        { error: { code: 'CHARACTER_REVISION_CONFLICT' } },
        { status: 409 },
      );
    if (url.pathname === path + '/' + playerId)
      return Response.json({
        playerId,
        discordId,
        revision: '5',
        confirmed: 1,
        total: 6,
        used: 7,
        available: 0,
        over: 1,
        observation: {
          status: 'boosting',
          observedAt: '2026-11-29T12:00:00Z',
          stale: true,
        },
        history: [],
      });
    throw new Error('Unexpected URL');
  });
  const auth = createAuthController('enabled', {
    service: () => ({
      signIn: vi.fn(),
      exchange: vi.fn(),
      signOut: vi.fn(),
      getSession: async () => ({ userId: 'staff', accessToken: 'token' }),
      subscribe: vi.fn(),
    }),
    api: createApiClient(
      { kind: 'ready', baseUrl: origin + '/', timeoutMs: 8000 },
      fetch,
    ),
    callback: { kind: 'none' },
    redirectTo: 'https://web.example/auth/callback',
  });
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: <App auth={auth} charactersEnabled boostsEnabled />,
      },
    ],
    { initialEntries: ['/account/boosts'] },
  );
  render(<RouterProvider router={router} />);
  return fetch;
}

it('displays stale observation, overflow and a conflict without replaying a mutation', async () => {
  const fetch = setup(true);
  const user = userEvent.setup();
  await user.type(
    await screen.findByLabelText('Identifiant Discord ou identifiant joueur'),
    discordId,
  );
  await user.click(screen.getByRole('button', { name: 'Rechercher' }));
  await user.click(await screen.findByRole('button', { name: discordId }));
  expect(await screen.findByText(/observation obsolète/)).toBeVisible();
  expect(screen.getByText(/emplacement\(s\) en dépassement/)).toBeVisible();
  const count = screen.getByLabelText('Nombre de boosts actifs confirmés');
  await user.clear(count);
  await user.type(count, '2');
  await user.type(
    screen.getByLabelText('Motif de la confirmation'),
    'Contrôle explicite',
  );
  await user.click(screen.getByRole('button', { name: 'Confirmer le nombre' }));
  expect(await screen.findByText(/Une autre confirmation/)).toBeVisible();
  expect(
    fetch.mock.calls.filter(([, init]) => init?.method === 'POST'),
  ).toHaveLength(1);
});

it('does not show a boost management route to reviewers without the dedicated capability', async () => {
  const fetch = setup(false);
  expect(
    await screen.findByText('La capacité de gestion des boosts est requise.'),
  ).toBeVisible();
  await waitFor(() =>
    expect(
      fetch.mock.calls.some(([input]) =>
        String(input).startsWith(origin + path),
      ),
    ).toBe(false),
  );
});
