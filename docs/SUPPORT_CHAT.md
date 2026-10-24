# Support chat

Bot operating principles and rollout: [SUPPORT_BOTS_PLAN.md](SUPPORT_BOTS_PLAN.md).
Reviewed product workflows and freshness checks:
[support knowledge](../support/knowledge/README.md). The knowledge foundation
does not enable live bot replies or authenticated account lookups.

Web and native use Crisp workspace `a176dee2-7cfc-4d59-875e-a63e3d226d0e`.
The floating chat bubble stays visible throughout the app; there is no toolbar
icon. Web initializes Crisp's own collapsed launcher after authentication has
resolved. Native renders an app-owned bubble above the bottom safe area and only
loads Crisp when chat is opened. Static rendering does not load Crisp.

Web uses `crisp-sdk-web`, wrapping the supplied loader snippet. iOS and Android
use the official `crisp-sdk-react-native` Expo module (autolinked). Expo SDK 57's
OS minimums already exceed the SDK requirements; no OS overrides are needed.
Rebuild the development/release app after installing dependencies. Expo Go and
older development builds still start; opening chat displays an unavailable message.
The native adapter probes `ExpoCrispSdk` with `requireOptionalNativeModule` before
importing the SDK, avoiding Expo's error overlay in builds that lack the module.
Native chat uses the device language; web uses the app language at first open.

Chat is anonymous initially: the integration sends no profile email, phone,
authentication token, or cross-device continuity token. Users may supply contact
details in Crisp. Sessions persist on the same device for the same app account;
sign-out/account switches reset them. A missing ownership marker resets an old
session before first use. Crisp's own cookie/privacy behavior still applies.

In Crisp, disable **Lock the chatbox to website domain** for the mobile SDK
(Settings → Website Settings → Chatbox & Email Settings → Chatbox Security).
See the [official native setup](https://docs.crisp.chat/guides/chatbox-sdks/react-native-sdk/).

Chat push notifications are not enabled. They require separate APNs/Firebase
credentials in Crisp and coordination with the existing Expo notification flow.
Before release, verify on iOS and Android: open/close chat, offline retry, send a
message to the expected inbox, reopen conversation, and switch/sign out accounts.
No test message is sent automatically.
