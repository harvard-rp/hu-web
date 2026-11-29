# Authenticated notification center

HU-010A.1 follows the [HU-010A API at 69c8564](https://github.com/harvard-rp/hu-api/blob/69c8564ab610d96aba405362c1d1443efd108bbb/docs/NOTIFICATIONS.md). The notification bell appears in the authenticated account header and opens the five most recent notifications. The full inbox at `/account/notifications` displays 20 items per page. Older pages use the API's `nextCursor` as `before`. The refresh action returns to the first page.

| Operation                                           | Use                                                     |
| --------------------------------------------------- | ------------------------------------------------------- |
| `GET /api/v1/notifications`                         | Read the recent preview or a page of the inbox.         |
| `GET /api/v1/notifications/unread-count`            | Fetch the authoritative unread count.                   |
| `PATCH /api/v1/notifications/{notificationId}/read` | Mark one notification read, with an empty request body. |

The counter fetches on entry, on window focus or when the tab becomes visible, every 60 seconds while visible, and after a read receipt. Hidden tabs cancel the counter request and stop its timer. Confirmed read receipts update the affected row in memory. A count request started before a confirmed write is cancelled before obtaining the new count. Requests use the existing authenticated transport. Account changes and logout abort requests and discard the inbox state.

Notifications describe historical events. A refusal can produce both a refusal and an archival notification. A reopened character retains its ID. When character management is enabled, a notification links to the normal owner detail route, where the API checks current access and returns the current sheet or its normal unavailable state. The inbox does not fetch or infer character state, even when the event refers to an archive. The preview and full inbox use only the three notification endpoints.

## Activation

Set `VITE_NOTIFICATIONS_ENABLED=true` in an authenticated standard build after the API contract and browser CORS are available. The flag defaults to false and is forced off on GitHub Pages. The notification center works with character management disabled. It never accesses the fictitious campus data.

Staging read-only mode allows listing and count but can reject a read receipt with 503. A denied or failed write leaves the row unchanged. Users can refresh or retry manually. The API controls ownership and access. The frontend neither sends Discord messages nor uses Realtime.

The automated frontend tests use simulated Auth and API responses. Check both builds, then verify with a separately authorized staging session when the backend rollout is available.

## Staff alerts and API v2

The campus uses the v2 notification API. The `audience` field determines the displayed category and destination.

| Audience       | Destination when enabled                 |
| -------------- | ---------------------------------------- |
| `player`       | `/account/characters/:characterId`       |
| `staff_review` | `/account/staff/characters/:characterId` |
| `staff_reopen` | `/account/reopening/:characterId`        |

The bell, previews, pagination, unread count and read receipts share the same API scope. Existing character, review and reopening feature flags control their respective links. Each destination continues to enforce its own access checks and can report that an already processed item is unavailable. Deploy the compatible SQL and API before this web build. The earlier frontend remains usable on v1.
