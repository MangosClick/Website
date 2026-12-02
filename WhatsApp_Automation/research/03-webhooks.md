# 03: WhatsApp Cloud API webhooks

Read 2026-12-02 by agent 1 (web-fetch, sonnet). Fact-checked by agent 2 (independent re-read): claims 1-5, 8, 10 CONFIRMED; 6, 7, 9 mostly confirmed (details below); 11 NOT FOUND.

## Sources

- OVERVIEW: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview
- CREATE ENDPOINT: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
- MESSAGES REF: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages
- STATUS REF: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status
- OVERRIDE: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override
- SUBSCRIBED APPS: https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-account/subscribed-apps-api

## 1. Verification (GET), verified

- Meta sends `GET <CALLBACK_URL>?hub.mode=subscribe&hub.challenge=<HUB.CHALLENGE>&hub.verify_token=<HUB.VERIFY_TOKEN>` "Anytime you set or edit the Callback URL field or the Verify token field in the App Dashboard" (CREATE ENDPOINT).
- "If the request is valid, respond with HTTP status `200` and the `hub.challenge` value. If the request is invalid, respond with a 400-level HTTP status code, or anything other than status `200`." (CREATE ENDPOINT)
- If verification fails, "webhooks will not be sent to your endpoint".

## 2. Notifications (POST) and signature, verified

- Headers: `Content-Type: application/json`, `X-Hub-Signature-256: sha256=<SHA256_PAYLOAD_HASH>` (CREATE ENDPOINT).
- "HMAC-SHA256 hash, calculated using the post body payload and your app secret as the secret key." Compare with "everything after `sha256=`". "If they do not match, consider the payload invalid."
- **Unverified (my inference):** hash the raw request bytes, not re-serialised JSON. The docs don't say "raw" (checker: NOT FOUND). Constant-time comparison is standard practice, not stated by Meta.

## 3. Response, retries, duplicates, verified

- Respond 200 to valid requests (CREATE ENDPOINT).
- "Meta retries delivery with decreasing frequency until the request succeeds, for up to 7 days." (OVERVIEW) "Unacknowledged responses will be dropped after 7 days."
- "These retries can result in duplicate webhook notifications." "Your server should handle deduplication in these cases."
- "There are no APIs for fetching historical webhook data, so capture and store webhook payloads accordingly."
- No response time limit is stated (NOT FOUND). No ordering guarantee (NOT FOUND). "delivered" is skipped when a message is delivered and read at once (STATUS REF).

## 4. Payload, verified

- "Webhook payloads can be up to 3 MB." (OVERVIEW)
- "POST requests are aggregated and sent in a batch with a maximum of 1000 updates. However, batching cannot be guaranteed" (CREATE ENDPOINT). Loop over every `entry[]`, `changes[]`, `messages[]` and `statuses[]`.
- Shape: `object: "whatsapp_business_account"`, `entry[].id` = WABA ID, `entry[].changes[].field` (e.g. `"messages"`), `value.messaging_product: "whatsapp"`, `value.metadata {display_phone_number, phone_number_id}`, then:
  - incoming: `contacts[]` + `messages[]` (`from`, `from_user_id`, `id` "wamid...", `timestamp` as a string of Unix seconds, `type`, e.g. `text.body`);
  - outgoing status: `statuses[]` (`id`, `status`, `timestamp`, `recipient_id`, `recipient_user_id`, optional `conversation`, `pricing`, `errors`); "Failed status webhooks omit the `contacts` array";
  - system/app/account errors: `value.errors[]`.
- Status values: sent, delivered, read, failed (+ `played`, per agent 1 from STATUS REF; the checker didn't open that page).
- **Business-scoped user IDs (BSUID):** "If the user has adopted a username, phone number fields such as `wa_id` and `from` may be omitted, so use the BSUID to identify users." Use `contacts[].user_id`, `messages[].from_user_id`, `statuses[].recipient_user_id`.

## 5. Endpoint requirements, verified

- "must have a valid TLS or SSL digital security certificate ... Self-signed certificates are not supported." "Always use HTTPS endpoints for webhook callbacks." (SUBSCRIBED APPS)
- mTLS is optional (per app). Meta's IPs change, so the docs recommend mTLS over IP allowlisting.
- "Make sure your app is in **Live** mode; some webhooks will not be sent if your app is in **Dev** mode." (OVERVIEW)
- Permission: `whatsapp_business_messaging` for messages webhooks.

## 6. Subscribing, verified

- Dashboard: "App Dashboard > WhatsApp > Configuration panel": Callback URL + Verify token, then subscribe to fields (we need `messages`). For "Connect with customers through WhatsApp" use-case apps: App Dashboard > Use cases > Customize > Configuration.
- The dashboard has a "Send a test payload" option.
- Subscribe the app to the WABA: `POST /{Version}/{WABA-ID}/subscribed_apps` with `Authorization: Bearer <token>`; response schema `success: boolean`. `GET` lists subscriptions; `DELETE` "will immediately stop all webhook deliveries for this WABA".
- Overrides: phone number > WABA > app default callback. Optional, not needed now.
