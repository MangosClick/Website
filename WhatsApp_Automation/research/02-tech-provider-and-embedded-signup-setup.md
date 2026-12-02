# Meta docs: Tech Provider setup + Embedded Signup v5 implementation

- Scraped: 2026-12-02. Two research agents read the pages. A third agent re-read all six and checked 15 claims plus one question. Result: 15 confirmed (3 with scope or wording notes), 0 disputed, and no statement found on the question (C16).
- Pages (base `https://developers.facebook.com/documentation/business-messaging/whatsapp/`):
  - p1 `solution-providers/get-started-for-tech-providers`
  - p2 `solution-providers/app-review`
  - p3 `embedded-signup/onboarding-customers-as-a-tech-provider`
  - p4 `embedded-signup/implementation`
  - p5 `embedded-signup/version-5`
  - p6 `embedded-signup/overview`
- Quotes are word-for-word; everything else is a paraphrase.

## A. Can we connect our own number without becoming a Tech Provider?

- p2: "if you are using the API for yourself as a Direct Developer, you do not need Advanced access or app review."
- But p4 (Embedded Signup) says: "You must already be a Solution Partner or Tech Provider." The coexistence page says the same (checked in research/01).
- Checker: no page reconciles the two. The Direct Developer line covers only app review and Advanced access, not Embedded Signup or coexistence.
- **Conclusion (verified from the quotes):** keeping the WhatsApp Business app *and* adding the API (coexistence) goes through Embedded Signup, which needs **Tech Provider** status. That fits MANGOS anyway, since we may later onboard clients.

## B. Becoming a Tech Provider (p1, p2)

1. "A Meta app with the WhatsApp use case and a connected business portfolio." A portfolio can be created during app creation. The app-creation wizard itself was not read.
2. App Dashboard > Use cases > Customize (pencil) > Customize on the WhatsApp use case > "Tech Provider onboarding".
3. **Step 1, business verification**: business name, address, phone, email, website; confirm a contact method; documents may be needed. "Your business must be verified before you can start the app review process." This step is auto-completed if the portfolio is already verified.
4. **Step 2, App Review**:
   - "Your app will need basic settings such as an app icon, privacy policy, and app category."
   - Two videos:
     - a message sent from your app and received in the WhatsApp client;
     - your app creating a message template.
   - Alternative to the videos: screen recordings of the API Setup cURL sending to a test number, and of WhatsApp Manager creating a template.
   - p2: a separate video per permission. "The average turnaround time for App Review is about 24 hours."
5. Permissions: Advanced access to `whatsapp_business_messaging` and `whatsapp_business_management`.
   - Without Advanced access on `whatsapp_business_management`, calls on accounts not owned by us return error 200.
   - `whatsapp_business_manage_events` is auto-approved with `whatsapp_business_messaging` Advanced access.
6. Onboarded clients "must add a credit card"; p6 calls this a "payment method".
7. Limit: "By default, you can onboard up to 10 new WhatsApp accounts in a rolling 7-day window." This rises to 200 after Business Verification, App Review and Access Verification. Access Verification isn't explained on any page read.

## C. Facebook Login for Business (p4)

- App Dashboard > Facebook Login for Business > Settings > Client OAuth settings. Set all six to Yes:
  - Client OAuth login
  - Web OAuth login
  - Enforce HTTPS
  - Embedded Browser OAuth Login
  - use Strict Mode for redirect URIs
  - Login with the JavaScript SDK
- Add every domain (dev too) to "Allowed domains" and "Valid OAuth redirect URIs". "Only domains that have enabled HTTPS are supported."
- Configurations: create from the template "**WhatsApp Embedded Signup Configuration With 60 Expiration Token**", then copy the configuration ID.
- Embedded Signup Builder (also called "Integration Helper"): App Dashboard > WhatsApp > Embedded Signup Builder. It needs FLB and a business that "has accepted the Tech Provider terms or is a Solution Partner". It generates code and test queries.

## D. Frontend code (p4 = v4 code, p5 = v5 changes)

- SDK: `<script async defer crossorigin="anonymous" src="https://connect.facebook.net/en_US/sdk.js"></script>`
- `window.fbAsyncInit = function() { FB.init({ appId: '<APP_ID>', autoLogAppEvents: true, xfbml: true, version: '<GRAPH_API_VERSION>' }); };`. p4 uses v27.0.
- Launch: `FB.login(fbLoginCallback, { config_id: '<CONFIGURATION_ID>', response_type: 'code', override_default_response_type: true, extras: { setup: {} } })`
- **v5:** add `extras.version: "v5"`. "WhatsApp Business app onboarding is on by default". Opt out with `features: [{ name: "whatsapp_business_app_onboarding", enabled: false }]`. `sessionInfoVersion` is ignored (always 5).
  - **Unverified:** p5 gives no full combined example. Our guess is `extras: { version: "v5", setup: {} }`. Confirm it with the Embedded Signup Builder.
- Callback: `const code = response.authResponse.code;`. "The exchangeable token code has a time-to-live of 5 minutes".
- Session listener:
  - `if (!event.origin.endsWith('facebook.com')) return;`
  - `JSON.parse(event.data)`, then check `data.type === 'WA_EMBEDDED_SIGNUP'`.
  - Events:
    - `FINISH` (Cloud API number)
    - `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING` (business app number)
    - `CANCEL` (`current_step`)
    - `ERROR` (`error_message`, `error_code`, `session_id`, `timestamp`)
  - v5 data: `phone_number_id`, `is_on_biz_app`, `messaging_account_ids` (replaces `waba_id`, same values), `primary_waac_ids`, `page_ids`, `catalog_ids`, `dataset_ids`, `business_id`, `instagram_account_ids`.
- The token code is returned only if the user clicks Finish. Closing the popup on the last screen still counts as success.

## E. Server calls after signup (p3). "Perform all of the requests ... server-to-server ... Do not use client-side requests."

1. `GET https://graph.facebook.com/v21.0/oauth/access_token?client_id=<APP_ID>&client_secret=<APP_SECRET>&code=<CODE>` returns `{"access_token":"<BUSINESS_TOKEN>","token_type":"bearer"}`. No page states how long the business token lasts.
2. `POST https://graph.facebook.com/<API_VERSION>/<WABA_ID>/subscribed_apps` (Bearer token) returns `{"success":true}`.
3. `POST .../<PHONE_NUMBER_ID>/register` with `{"messaging_product":"whatsapp","pin":"<6 digits>"}`. **Skip this for coexistence** (research/01).
4. Optional test message: `POST .../<PHONE_NUMBER_ID>/messages`.
5. Calling, only if the client wants it.
6. The customer adds a payment method in WhatsApp Manager. Then they are "fully onboarded".
- Coexistence extras (research/01): webhook fields; `smb_app_data` contacts and history sync within 24 hours.

## F. Gaps (not on any page read)

- App-creation wizard screens
- system user setup
- display name approval
- app mode / go-live switch
- webhook verification handshake and signature check (webhooks pages not read)
- business-token lifetime
- anything India-specific
- what "Access Verification" is

## G. Page contradictions

- All pages still say v2/v3 "will be deprecated on October 15, 2026" (the versions page says "were").
- p3 examples use v21.0 while p4 says v27.0.
- Test roles: p2 says developer or admin; p6 says admin, developer or tester.
- p1 says "credit card ... WhatsApp Business Platform Account"; p6 says "payment method ... Messaging account".
