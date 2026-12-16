# AquaCart

A water-purifier storefront for Android, a Vercel administration panel, and a daily AI-generated Instagram publishing workflow. Built for the Califnco Software Developer Round 1 assignment.

## Run the local demo

Prerequisites are Node.js 22+ and npm.

```powershell
npm ci
npm run dev
```

Open [the storefront](http://localhost:5173/) and [the admin panel](http://localhost:5173/?admin=1) in separate tabs in the **same browser profile**. Select **Open demo customer account** in the storefront and **Open demo admin account** in the admin tab. For the dealer flow, open a third storefront tab, select **Dealer**, then **Open demo dealer account**.

The demo uses local browser storage. Orders, status updates, service requests and dealer approvals sync across the tabs. Demo payment and notification results are simulated. Firebase and third-party providers require the live setup below. On a clean demo, approve Aqua Supply in **Admin → Dealers**. Return to the dealer tab to see wholesale pricing and add items in multiples of five at first. The quantity can then be adjusted to any number between 5 and 100 per product.

## What is included

| Area | Features |
| --- | --- |
| Customer | 55 SKUs across 25 product families, search and category filters, cart, Razorpay test checkout, order history, profile, service request, map pin, push registration |
| Dealer | Dedicated sign-in and business registration, approval gate, wholesale prices, minimum five units per SKU, order history |
| Admin | Live Firestore order and service subscriptions, order status progression, dealer approval and rejection, service scheduling and notes |
| Automation | Daily n8n schedule at 09:00 IST, AI caption and hashtags, AI image, Cloudinary hosting, Meta publishing, optional WhatsApp Status |
| Polish | Light and dark themes, product-image lightbox and zoom, responsive layout |

Catalog images are bundled WebP files. Each product family has its own studio-style AI image, reused for that family's size or capacity variants. Catalog prices and product descriptions are sample data. The publishing worker generates new imagery using the day's product description.

## Set up Firebase and deploy to Vercel

1. In Firebase, create a project on Spark, enable **Authentication → Email/Password** and create a Firestore database in Native mode. Add a Web app and copy its Firebase configuration object as compact JSON. Add your Vercel domain to the Firebase Auth authorized-domain list if required by your project settings. For local Firebase testing, add `localhost` as needed.
2. Apply the repository's Firestore rules. From the project folder, run `npx firebase-tools login` and `npx firebase-tools deploy --only firestore:rules --project YOUR_PROJECT_ID`. Confirm the Firestore rules now match the repository. All client writes are denied. The API writes after verifying the Firebase ID token and account role.
3. Create a service account key for the Firebase project under **Project settings → Service accounts**. Keep the key private. In Vercel, import this source as a new project with the **Vite** preset. Set `VITE_FIREBASE_CONFIG` to the Web app configuration and `FIREBASE_SERVICE_ACCOUNT_JSON` to the service-account JSON. Leave `VITE_API_ORIGIN` unset in Vercel so the web app uses its same-origin API. Set the Razorpay and notification secrets here too. Deploy, then open `https://YOUR-DEPLOYMENT.vercel.app/?admin=1`.
4. Create your administrator's Email/Password user from the Firebase Authentication console. Copy `.env.example` to `.env.local`, filling `FIREBASE_SERVICE_ACCOUNT_JSON` with the same service-account JSON on one line. Run the command below to provision the Firestore admin profile. An administrator cannot be created through public signup.
5. Open the storefront and use a different email for each customer and dealer. Register the dealer via the **Dealer** tab. The admin can approve or reject the dealer in the live admin panel. Dealer approval changes propagate to the storefront through Firestore.

```powershell
Copy-Item .env.example .env.local
node --env-file=.env.local scripts/promote-admin.js admin@example.com
```

When editing the two JSON values in `.env.local`, use single quotes around compact JSON so the JSON property's double quotes and the service-account private key's literal `\n` sequences are preserved. In Vercel's value field, paste the raw compact JSON.

## Android APK

The native Capacitor Android project is included under `android/`. Install Android Studio, Android SDK Platform 35, the build tools, and JDK 21.

1. In the same Firebase project, add an Android app with package `com.aquacart.store`. Place its `google-services.json` at `android/app/google-services.json`. Keep this environment-specific file out of source control.
2. Set `VITE_FIREBASE_CONFIG` in `.env.local`. Set `VITE_API_ORIGIN=https://YOUR-DEPLOYMENT.vercel.app` for the Android build. The android app runs its embedded storefront and reaches the Vercel API over HTTPS.
3. Build and install from PowerShell. Configure the Android SDK location in Android Studio or via `ANDROID_HOME` first.

```powershell
npm ci
npm run android:sync
cd android
.\gradlew.bat assembleDebug
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

On macOS/Linux use `./gradlew assembleDebug`. You can also open `android/` in Android Studio and run on a physical device or Google APIs emulator. Log in as a customer, open **Profile → Enable push notifications**, and grant Android permissions before testing FCM. A build with no Firebase configuration opens the local demo. Use the configured APK for the assignment recording.

## Payment, map and alerts

- **Razorpay**. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` to test keys. The server calculates totals from the catalog and account role. The native app opens a hosted test payment link. Follow Razorpay's current test-card instructions on its dashboard. Return to AquaCart after paying. The app queries Razorpay via the server and the server writes the order only after verifying a paid INR link with the exact expected amount and reference. **History → Check payment** also verifies a link. Each payment creates at most one order record. Leave the app signed in and return to History if you close it during payment. This build reconciles via the app, so payments made while the app is closed appear after it reconnects and checks.
- **Map**. Enter your delivery address and tap to drop a pin on the OpenStreetMap map. Use the location button to center on the device position, or type coordinates to place the pin. The address and coordinates are attached to the same order or service document. Tiles are fetched online and OpenStreetMap is attributed in the UI.
- **EmailJS**. Connect an email service. Create a template with `{{to_email}}`, `{{order_id}}` and `{{message}}`. Enable private-key authentication for server requests if required by the account. Add the four `EMAILJS_*` environment values to Vercel.
- **TextBee**. Pair a sender Android phone with TextBee and an active SIM. Add `TEXTBEE_API_KEY` and optionally `TEXTBEE_DEVICE_ID` to Vercel. Use your own recipient number in the demo. Carrier rates depend on the SIM plan.
- **FCM**. Add the Android Firebase config before building the APK. After enabling push in the app, sign into the same customer account when placing a test order. The API sends the notification to the user's registered devices. The History view shows provider acceptance where returned. Check the actual inboxes and notification drawer for delivery evidence.

Once checkout is confirmed, the order document ID and mobile/admin order ID are identical. Open **Firestore → orders** before recording. Admin subscribes to changes without a refresh.

## Daily Instagram workflow

1. Create a professional Instagram account and configure a Meta app for the Instagram API with Instagram Login. Add your test account with the appropriate app role, grant `instagram_business_basic` and `instagram_business_content_publishing`, and obtain the Instagram user ID and a valid token. Set `META_GRAPH_VERSION` to a version enabled for your app, including the `v` prefix. Renew the token before expiry.
2. Fill the automation variables in `.env.local`. The worker needs the Firebase service-account JSON for the publishing ledger. Provide Groq and a Hugging Face Inference Providers token, a supported image model/provider, Cloudinary credentials, and the Instagram values. Set a random `AUTOMATION_SECRET` of at least 24 characters. Limit local dotenv access to yourself. These values are for the worker and do not go into the APK.
3. Run `docker compose up --build -d` from the project folder. Open [n8n](http://localhost:5678), set up the local owner account, and import `automation/aquacart-daily.json`. Configure a **Header Auth** credential called for example **AquaCart publisher**. Its name is `Authorization` and its value is `Bearer YOUR_AUTOMATION_SECRET`. Select that credential on the HTTP node. Save and publish the workflow. Its schedule is **09:00 Asia/Kolkata**, daily. Keep the computer and Docker services running.
4. For a credential-free scheduler check, use the same HTTP node with URL `http://publisher:8081/dry-run` and execute it once. It returns today's selected SKU without making provider calls. Restore `http://publisher:8081/daily` before publishing the schedule. An actual run is recorded in n8n Executions and Firestore **dailyPosts**. The worker checks Instagram's media container before it calls publish and stores the resulting post ID. If an execution fails, consult the worker logs with `docker compose logs publisher`. Rerunning a completed date returns its existing media ID.
5. For no paid inference credits, set `OLLAMA_URL=http://host.docker.internal:11434` and `OLLAMA_MODEL=qwen2.5:3b` for captions. Start Ollama and pull the model. For images, use a local Automatic1111-compatible Stable Diffusion WebUI with the API enabled and a loaded checkpoint. Set `LOCAL_SD_URL=http://host.docker.internal:7860`. Both services must accept connections from Docker. Restrict access to your machine's private Docker network. Local inference avoids vendor credits and depends on your machine's memory and GPU. Cloudinary and Instagram still require accounts. The worker chooses local inference whenever the relevant URL is set.

### Optional WhatsApp Status

Set `WAHA_URL=http://waha:3000`, `WAHA_API_KEY` and `WAHA_SESSION=default` in `.env.local`. Start `docker compose --env-file .env.local --profile whatsapp up --build -d`. Open the local WAHA dashboard on port 3000 and pair a secondary number. Confirm your installed WAHA engine and edition support `POST /api/{session}/status/image`. Leave `WAHA_URL` empty if unavailable. The Instagram post is saved before WhatsApp runs. If WhatsApp reports an uncertain result, inspect the paired phone and update the date's `whatsappStatus` to `sent` or `unattempted` in Firestore based on the result.

## Record and submit

Rehearse on the device you will record. Use real provider-backed mode and test payment credentials. Keep the live order-sync segment at normal speed and without cuts.

| Time | Show |
| --- | --- |
| 0:00–0:30 | Phone, live Vercel admin and Firestore together. Customer login, catalog, image zoom and dark mode. |
| 0:30–1:35 | Add a product, enter the address, drop the pin and pay with a Razorpay test card. Return to the app. Hold roughly five seconds per view for the order ID in the app, live admin and Firestore. Show received email, SMS and FCM push. |
| 1:35–2:15 | Approve a dealer, switch to the dealer app, show the wholesale price and submit a bulk test order. Show dealer history. |
| 2:15–2:45 | Show the published n8n schedule, its past scheduled execution and the actual Instagram post. Show the WhatsApp Status if enabled. |

Keep the recording under three minutes. Submit your source repository, live Vercel link, APK, and viewable recording link through the invitation's official form. For Google Drive, set the shared URLs to **Anyone with the link can view**. Keep keys and personal information out of the recording and public repository.

## Checks

```powershell
npm test
npm run build
```

The test suite checks SKU coverage, trusted totals, minimum quantities, malformed orders and addresses, status transitions, daily rotation, and duplicate-post prevention with mocked publishing services. Live provider tests require your accounts and configuration.

For the three-role browser smoke test, install Python Playwright and its Chromium browser, start `npm run dev`, then run `python checks/browser.py`. For authorization checks, start a Firestore emulator on port 8080 with project ID `demo-aquacart` and this project's `firestore.rules`, then run `python checks/firestore.py`. The authorization check seeds sample records in that emulator.

Provider documentation: [Razorpay Payment Links](https://razorpay.com/docs/api/payments/payment-links/), [Instagram API](https://developers.facebook.com/docs/instagram/platform/instagram-api/), [EmailJS API](https://www.emailjs.com/docs/rest-api/send/), [TextBee API](https://textbee.dev/docs/api-reference), [Hugging Face image generation](https://huggingface.co/docs/inference-providers/guides/text-to-image), and [WAHA Status](https://waha.devlike.pro/whatsapp-status/).
