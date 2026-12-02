# Meta doc: Onboarding WhatsApp Business app users (Coexistence)

- Source: https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
- Also read: `.../embedded-signup/version-4` and `.../embedded-signup/versions`
- Scraped: 2026-12-02. Agent 1 extracted the page. Agent 2 re-read it on its own and checked 25 claims: 25 confirmed (a few with notes, below), 1 small correction.
- Quotes are word-for-word from the page. Everything else is a paraphrase.

## 1. What it is

Embedded Signup lets a business that already uses the **WhatsApp Business app** connect that same number to the **Cloud API**. After that:
- the business keeps chatting 1:1 in the phone app,
- we send automated or bulk messages through the API,
- both sides stay in sync (contacts, history, echoes of messages sent from the app).

The page calls it the "WhatsApp Business app onboarding" flow. It is "sometimes referred to as "Coexistence" in support channels and Partner documentation."

Who it is for: we must be a **Solution Partner or Tech Provider** that onboards business customers.

## 2. Version status (important)

- "v2, v3 and their public preview versions were deprecated on October 15, 2026. Requests for them ... are served as v4." (versions page)
- "The latest Embedded Signup Version is: v5". v5 was released on October 20, 2026. v4 was released on October 8, 2025 and has no end date.
- "On v5, WhatsApp Business app onboarding is on by default."
- To use v4: "you need to create a new Facebook Login for Business Configuration".
- **Decision for us:** build on **v5** (or v4). Never use v2 or v3.

## 3. Requirements

- The business uses WhatsApp Business app **2.24.17 or higher**.
- We are a Solution Partner or Tech Provider.
- "Your webhook callback must be able to successfully accept and digest webhooks."
- Embedded Signup is implemented **with session logging** (a message event listener).
- Permissions: the onboarding page lists none. The v4 page lists `whatsapp_business_management` and `whatsapp_business_messaging` for Cloud API.

## 4. Setup steps

1. **Subscribe webhook fields** (App Dashboard > WhatsApp > Configuration): `account_update`, `history`, `smb_app_state_sync`, `smb_message_echoes`.
2. **Launch config.** v4 example:
   ```js
   {
     config_id: "<CONFIGURATION_ID>",
     response_type: "code",
     override_default_response_type: true,
     extras: {
       setup: {},
       featureType: "whatsapp_business_app_onboarding",
       sessionInfoVersion: "3"
     }
   }
   ```
   - On v5 this is on by default, and `sessionInfoVersion` "is not an input". To turn it off on v5, add `{ name: "whatsapp_business_app_onboarding", enabled: false }` to `features`.
3. **Show Embedded Signup** to the business. When it finishes, the session event is:
   ```json
   { "data": { "waba_id": "<CUSTOMER_WABA_ID>" },
     "type": "WA_EMBEDDED_SIGNUP",
     "event": "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" }
   ```
   - The account keeps its ID, returned as `waba_id`. "The WhatsApp account ID is not returned during this phase."
4. **Exchange the returned `code`** for a business token (standard Embedded Signup step; see the implementation page).
5. **Skip phone number registration**: "the number is already registered."
6. Optional check:
   `GET https://graph.facebook.com/v27.0/<PHONE_NUMBER_ID>?fields=is_on_biz_app,platform_type`
   returns `"is_on_biz_app": true, "platform_type": "CLOUD_API"`.

## 5. Sync (24-hour deadline)

"you have 24 hours to synchronize their contacts and messaging history, otherwise they must be offboarded and complete the flow again."

Both calls go to the same endpoint:
```
POST https://graph.facebook.com/<API_VERSION>/<BUSINESS_PHONE_NUMBER_ID>/smb_app_data
Authorization: Bearer <ACCESS_TOKEN>
Content-Type: application/json
```
| Step | Body | Notes |
|---|---|---|
| Contacts | `{"messaging_product":"whatsapp","sync_type":"smb_app_state_sync"}` | Returns `request_id` (keep it for support). "You can only perform this step once." |
| History | `{"messaging_product":"whatsapp","sync_type":"history"}` | Once only. The business must tap Confirm in the app. If they decline, a `history` webhook arrives with error **2593109**. |
| Echoes | (automatic) | Every message the business sends from the app or a companion device fires `smb_message_echoes`. |

- Onboarding and sync "can take several minutes". Ask the business to keep the app open.
- A single history webhook can hold thousands of messages: "capture its contents first, then process the contents asynchronously".
- New contact changes keep firing `smb_app_state_sync` after the one-time sync.

## 6. Webhooks

- **history**: `phase` 0 = day 0–1, 1 = day 1–90, 2 = day 90–180. `chunk_order`. `progress` 0–100 (100 = done; the phases do not signal completion). Covers messages "within 180 days" before onboarding. Group chats are not included. Media is only "for media messages sent within 14 days of onboarding" (the parameter table says "the last two weeks of your query" instead; the page contradicts itself).
- **smb_app_state_sync**: `state_sync[]` with `type: "contact"`, `contact{full_name, first_name, phone_number, user_id, parent_user_id, username}`, `action: "add" | "remove"` (no names on remove).
- **smb_message_echoes**: `message_echoes[]` with `from, to, to_user_id, id, timestamp, type, <contents>`.
- **account_update**:
  - `PARTNER_REMOVED` with `disconnection_info.reason`, one of ACCOUNT_DISCONNECTED, BUSINESS_DOWNGRADE, CHANGE_NUMBER, COMPANION_INACTIVITY (~30 days), PRIMARY_INACTIVITY (~14 days), USER_RE_REGISTERED.
  - `ACCOUNT_OFFBOARDED` and `ACCOUNT_RECONNECTED` events.
- **messages**: `edit` (within 15 minutes) and `revoke` (within two days). An unsupported message comes with error **131060** ("This is expected" for first-time messages and unsupported companion devices).

## 7. Limits and side effects

- **Throughput is fixed at 20 messages per second** for numbers used in both the app and the API.
- What onboarding changes in the business's app:
  - disappearing messages turn off,
  - view-once and live location turn off,
  - broadcast lists become read-only,
  - all companion devices are unlinked (the business must link them again).
- Not supported: group chats, disappearing messages, view-once, live location, broadcast lists, voice/video calls, catalog/orders/status, marketing/greeting/away/quick replies/labels, business profile, channels.
- Companion devices: up to 4. "All companion clients are supported, except for WhatsApp for Windows and WhatsApp for WearOS."
- The **Deregister API cannot be used** on these numbers. To disconnect, the business goes to Settings > Account > Business Platform > Disconnect Account, which fires `PARTNER_REMOVED`.
- Customer service window: it opens only for user messages that arrive **after** onboarding. Older chats can only be answered with templates.
- Pricing: "messages sent by the business via the WhatsApp Business app will continue to be free, but messages sent via Cloud API will be subject to Cloud API pricing."
- Switching partners can cause a credit-line error (see the support guide).
- The page lists no unsupported countries.

## 8. Other contradictions on the page

- The `account_update` `id` is shown as `<PARTNER_BUSINESS_ID>`, but the OFFBOARDED/RECONNECTED examples use `<WABA_ID>`.
- The contact timestamp is named `CONTACT_CHANGE_TIMESTAMP` in the table and `WEBHOOK_TIMESTAMP` in the payload.

## 9. Pages not read yet (next candidates)

- `.../embedded-signup/version-5`
- `.../embedded-signup/implementation` (launch method, session logging listener, response callback, code exchange)
- `.../embedded-signup/onboarding-customers-as-a-tech-provider`
- `.../solution-providers/get-started-for-tech-providers`
- `.../errors` (3441069, 3441077, 2593109), `.../business-scoped-user-ids`, `.../pricing`
