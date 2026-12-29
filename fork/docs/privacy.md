# Privacy

This notice covers PhoneAgent, an unofficial fork of PocketPal AI, as built from https://github.com/utkarshq/phoneagent. The App Info screen links here.

PhoneAgent runs language models on your device. Your chats, models, and settings stay on the device, except when a feature below connects to a service, and except for the Android backup described below. PhoneAgent contains no analytics, advertising, or crash-reporting service, and its maintainer receives no data from the app.

## Network connections

| Feature | What is sent | Where |
|---|---|---|
| Model search and downloads | Search terms, file requests, and the User-Agent `PocketPal/<version> (ai.pocketpal)`, which names PocketPal AI, not PhoneAgent; your Hugging Face token, if you add one | Hugging Face (huggingface.co) |
| Device rules | A request for the published rules file, which the app makes by itself when it sets up its model list | cdn.jsdelivr.net, which serves rules that PocketPal AI publishes |
| Web search by Pals | Your search query, and the API key you configured for the provider, if any. A You.com key is sent with each You.com request while a key is configured, although You.com works without one; a search that the app answers from its cache sends nothing | The search provider you select |
| Web pages read by Pals | The page address. Exa and Firecrawl also receive your API key. The provider or reader sends the page content back | Exa or Firecrawl if you selected one of them; otherwise r.jina.ai, which gets no key |
| Remote models | Your messages and any images you attach, and the API key you enter. While you set up a server, before you save it, the app contacts the address you type or scan to list its models, sends the key you entered, and asks again when you leave the key field. An http:// address sends the key unencrypted | The server you add, and any address you type or scan in the setup sheet, even if you never save it |
| Purchase check | A request for this app's earlier purchases, which the app makes by itself at each start and each return to the foreground | Google Play, through the Play Store app on the device |
| Plus product details | A request that asks Google Play for missing Plus product details, which the app makes by itself when Google Play billing becomes ready. This and the purchase check are attempts: on a device without usable Play billing they fail without a message | Google Play, through the Play Store app on the device |
| Imported Pals | A request for a thumbnail, when the import file gives a web address for it | The site that hosts the thumbnail |
| Local API server | Requests that other apps send it, and its answers from the loaded model. See below | Apps on this phone, and other devices if you allow network access |
| Speech with a system voice | The text that is read aloud, which the app hands to Android's speech engine. For a voice marked "Needs internet", the engine may send the text to its own service. The voices that the app downloads run on the device | Android's speech engine on the device; for a voice marked "Needs internet", possibly the engine's own service |
| Images in chat messages | When a message holds a Markdown image with a web address, the app downloads the image to show it. That sends the address, including any query in it, to the host. A model's reply can contain such an address, for example after a web search or from pasted text. No setting turns this off in this version | The host in the image address |
| Feedback, benchmark sharing, error and content reports | Only a connection check; these features work only in PocketPal AI's store builds, so nothing else is sent | www.google.com |

PalsHub is not configured in PhoneAgent, so the app sends nothing to it.

Search keys: the app keeps each key you enter on the device. After you revoke consent for search, the key screen is disabled, and Revoke does not remove stored keys. Clear each key that you do not want kept before you revoke.

The local API server is off by default and is a Plus feature, which PhoneAgent unlocks. When you turn it on, it serves the model loaded on the phone to other apps on the phone. If you also turn on "Allow other devices on the network", it listens on every network the phone is on (Wi-Fi, mobile data, hotspot, and VPN), and any device that can reach the phone can use it unless you set an API key. "Allow web apps" lets websites that you open in your browser use it too. Set an API key to limit both. The server uses plain HTTP: an API key limits who can use it but does not encrypt the traffic, so allow network access only on networks you trust.

## Permissions

- Camera: when you take a photo or video for a model to analyze, and when you scan a server's QR code to add a remote model.
- Microphone: for voice input.
- Notifications: for download and speech playback notifications. The app asks for this permission on Android 14 and later. On Android 13 the app never asks, so notifications stay off until you allow them in Android's settings. Android 12 and older show notifications without asking.
- Storage: on Android 9 and older only, to save an exported chat or Pal to your Downloads folder.

For the camera, the microphone, and storage, Android asks before the app first uses the permission.

## Android backup

PhoneAgent keeps PocketPal AI's backup settings. When backup is on for your device, Android may include PhoneAgent's chats and settings in your Google account backup, and may copy them to a new phone during a device transfer. Android decides what it backs up, within PhoneAgent's rules:

- Android 12 and later: downloaded models and speech models are excluded, and Android backs the app up to the cloud only when it can encrypt the backup with your screen lock.
- Android 9 to 11: Android backs up only the app's settings, its databases, and two small app-state files, and only when it can encrypt the backup with your screen lock.
- Android 8.0 and 8.1: Android does not back up PhoneAgent's data.

The app keeps a record of each model download in a database, and a record can keep your Hugging Face token when you downloaded with one. Clearing the token in the app does not clear existing records. Unlike the model files, that database is not excluded from backup, so a backup may contain the token. Clearing PhoneAgent's storage in Android's settings, or uninstalling, removes the download records on the phone, but not a backup that was made earlier. If an earlier backup contains the token, delete that backup in your Google account's backup settings to remove that copy.

The backup is stored in your Google account under Google's terms; PhoneAgent's maintainer cannot read it.

To keep PhoneAgent out of backups, turn off backup for the device in Android's settings.

## Your data

Chats, models, and settings are kept in the app's private storage. Deleting a chat removes it from the app's chat database. Deleting a model tries to remove its file, and the app shows no error when that fails. For a model that you imported, the app removes it from the list first, so a file that could not be deleted can remain, unlisted, until you uninstall PhoneAgent or clear its storage in Android's settings. For a model that you downloaded, a failed deletion leaves it listed as downloaded, and you can delete it again. An export first writes a temporary copy into the app's cache, which can remain there until Android clears the cache. Uninstalling PhoneAgent deletes all of its private storage, including the cache. Copies outside the app can remain until you delete them yourself:

- Chats and Pals you export: Android saves them to your Downloads folder, or hands them to the app you pick in the share sheet.
- The original file of a model you import: the app copies the file and leaves the original where it was.
- An existing Google backup: delete it in your Google account's backup settings.

## Contact

Open an issue at https://github.com/utkarshq/phoneagent/issues.
