# Privacy

This notice covers PhoneAgent, an unofficial fork of PocketPal AI, as built from https://github.com/utkarshq/phoneagent. The App Info screen links here.

PhoneAgent runs language models on your device. Your chats, models, and settings stay on the device, except when you use a feature below that connects to a service you choose, and except for the Android backup described below. PhoneAgent contains no analytics, advertising, or crash-reporting service, and its maintainer receives no data from the app.

## Network connections

| Feature | What is sent | Where |
|---|---|---|
| Model search and downloads | Search terms, file requests, and the User-Agent `PocketPal/<version> (ai.pocketpal)`, which names PocketPal AI, not PhoneAgent; your Hugging Face token, if you add one | Hugging Face (huggingface.co) |
| Device rules | A request for the published rules file, which the app makes by itself when it sets up its model list | cdn.jsdelivr.net, which serves rules that PocketPal AI publishes |
| Web search by Pals | Your search query, and your API key if the provider needs one (You.com can search without a key) | The search provider you select |
| Web pages read by Pals | The page address. Exa and Firecrawl also receive your API key. The provider or reader sends the page content back | Exa or Firecrawl if you selected one of them; otherwise r.jina.ai, which gets no key |
| Remote models | Your messages, any images you attach, and the API key you enter | The server you add |
| Imported Pals | A request for a thumbnail, when the import file gives a web address for it | The site that hosts the thumbnail |
| Local API server | Requests that other apps send it, and its answers from the loaded model. See below | Apps on this phone, and other devices if you allow network access |
| Feedback, benchmark sharing, error and content reports | Only a connection check; these features work only in PocketPal AI's store builds, so nothing else is sent | www.google.com |

PalsHub is not configured in PhoneAgent, so the app sends nothing to it.

The local API server is off by default and is a Plus feature, which PhoneAgent unlocks. When you turn it on, it serves the loaded model to other apps on the phone. If you also turn on "Allow other devices on the network", it listens on every network the phone is on (Wi-Fi, mobile data, hotspot, and VPN), and any device that can reach the phone can use it unless you set an API key. "Allow web apps" lets websites that you open in your browser use it too. Set an API key to limit both.

## Permissions

- Camera: when you take a photo or video for a model to analyze, and when you scan a server's QR code to add a remote model.
- Microphone: for voice input.
- Notifications: for download and speech playback notifications. The app asks for this permission on Android 14 and later; Android 12 and older show notifications without asking.
- Storage: on Android 9 and older only, to save an exported chat to your Downloads folder.

For the camera, the microphone, and storage, Android asks before the app first uses the permission.

## Android backup

PhoneAgent keeps PocketPal AI's backup settings. When backup is on for your device, Android may include PhoneAgent's chats and settings in your Google account backup, and may copy them to a new phone during a device transfer. Android decides what it backs up, within PhoneAgent's rules: downloaded models and speech models are excluded, and Android backs the app up to the cloud only when it can encrypt the backup with your screen lock. Older Android versions back up only the settings and databases, and only with client-side encryption. The backup is stored in your Google account under Google's terms; PhoneAgent's maintainer cannot read it.

To keep PhoneAgent out of backups, turn off backup for the device in Android's settings.

## Your data

Chats, models, and settings are kept in the app's private storage. Deleting a chat or a model in the app removes it from that storage, and uninstalling PhoneAgent deletes all of it. Copies outside the app stay until you delete them yourself:

- Chats you export: Android saves them to your Downloads folder, or hands them to the app you pick in the share sheet.
- The original file of a model you import: the app copies the file and leaves the original where it was.
- An existing Google backup: delete it in your Google account's backup settings.

## Contact

Open an issue at https://github.com/utkarshq/phoneagent/issues.
