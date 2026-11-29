import { z } from 'zod';

const timestamp = z.iso.datetime({ offset: true });
export const notificationId = z.uuid();
export const notificationKind = z.enum([
  'character_submitted',
  'character_changes_requested',
  'character_approved',
  'character_rejected',
  'character_archived',
  'character_reopening_requested',
  'character_reopening_accepted',
  'character_reopening_declined',
]);

const notification = z.strictObject({
  id: notificationId,
  kind: notificationKind,
  audience: z.enum(['player', 'staff_review', 'staff_reopen']),
  characterId: z.uuid(),
  houseId: z.uuid().nullable(),
  createdAt: timestamp,
  readAt: timestamp.nullable(),
});

export const notificationPage = z.strictObject({
  items: z.array(notification).max(50),
  nextCursor: notificationId.nullable(),
});
export const unreadNotifications = z.strictObject({
  unreadCount: z.int().nonnegative(),
});
export const notificationReceipt = z.strictObject({
  id: notificationId,
  readAt: timestamp,
});

export type Notification = z.infer<typeof notification>;
