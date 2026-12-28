# Privacy

This notice covers PhoneAgent, an unofficial fork of PocketPal AI, as built from https://github.com/utkarshq/phoneagent. The App Info screen links here.

PhoneAgent runs language models on your device. Your chats, models, and settings stay on the device, except when you use a feature below that connects to a service you choose, and except for the Android backup described below. PhoneAgent contains no analytics, advertising, or crash-reporting service, and its maintainer receives no data from the app.

## Network connections

| Feature | What is sent | Where |
|---|---|---|
| Model search and downloads | Search terms, file requests, and a User-Agent that names the app; your Hugging Face token, if you add one | Hugging Face (huggingface.co) |
| Device rules | A request for the published rules file | cdn.jsdelivr.net, which serves rules that PocketPal AI publishes |
| Web search by Pals | Your search query and your API key | The search provider you select |
| Web pages read by Pals | The page address, and the page content | The provider you select, or r.jina.ai if it has no reader |
| Remote models | Your messages and the API key you enter | The server you add |
| Local API server | Requests from apps on your device, or on your local network if you allow network access | Stays on your device or local network |
| Feedback, benchmark sharing, error and content reports | Only a connection check; these features work only in PocketPal AI's store builds, so nothing else is sent | www.google.com |

PalsHub is not configured in PhoneAgent, so the app sends nothing to it.

## Permissions

- Camera: when you take a photo or video for a model to analyze.
- Microphone: for voice input.
- Notifications: for download and speech playback notifications.

Android asks before the app first uses each permission.

## Android backup

PhoneAgent keeps PocketPal AI's backup settings. When backup is on for your device, Android includes PhoneAgent's chats and settings in your Google account backup, and copies them to a new phone during a device transfer. Downloaded models and speech models are never included. Android backs the app up to the cloud only when it can encrypt the backup with your screen lock. The backup is stored in your Google account under Google's terms; PhoneAgent's maintainer cannot read it.

To keep PhoneAgent out of backups, turn off backup for the device in Android's settings.

## Your data

Chats, models, and settings stay in the app's private storage. Deleting a chat or a model in the app removes it from the device, and uninstalling PhoneAgent deletes all of its data on the device. Neither deletes copies in an existing Google backup; delete those in your Google account's backup settings.

## Contact

Open an issue at https://github.com/utkarshq/phoneagent/issues.
