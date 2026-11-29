import { z } from 'zod';
const player = z.strictObject({ playerId: z.uuid(), discordId: z.string() });
const count = z.number().int().nonnegative();
const revision = z.string().regex(/^[0-9]{1,19}$/);
const time = z.iso.datetime({ offset: true });
export const boostPlayers = z.array(player).max(25);
export const boostDetails = player.extend({
  revision,
  confirmed: count,
  total: count,
  used: count,
  available: count,
  over: count,
  observation: z
    .strictObject({
      status: z.enum(['boosting', 'not_boosting', 'absent']),
      observedAt: time,
      stale: z.boolean(),
    })
    .nullable(),
  history: z
    .array(
      z.strictObject({
        revision,
        previous: count,
        confirmed: count,
        actorId: z.uuid(),
        at: time,
        reason: z.string(),
      }),
    )
    .max(25),
});
export type BoostDetails = z.output<typeof boostDetails>;
