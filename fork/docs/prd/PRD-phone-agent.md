# PRD: Phone agent

- Work ID: `PA-AGT-001`
- Status: Draft
- Date: 2026-12-29
- Sub-project B: the phone agent. It builds on sub-project A ([foundation spec](../specs/2026-12-27-fork-foundation-design.md)).
- Code references are to commit `055581d0`.

## 1. Summary

PhoneAgent runs an AI model on the phone itself, but the model cannot see the user's calendar, contacts or files. This project adds a Phone Agent screen where the model can look things up there and fill in events and emails for the user to approve. It is for people who want such help without sending personal data to the cloud (someone else's computers).

## 2. Contacts

- Owner: `utkarshq` on GitHub. Decides scope and tests on both target devices.
- Users: https://github.com/utkarshq/phoneagent/issues

## 3. Background

PhoneAgent is an unofficial fork (our own copy) of PocketPal AI. Its tools (actions the app runs when the model asks), such as web search, run without asking once they are switched on (`src/services/agent/AgentRunner.ts`).

On a public test, the small model Qwen3-4B-Instruct-2507 gets 76% to 88% of one-request tasks right but only 22% of many-turn tasks ([BFCL](https://gorilla.cs.berkeley.edu/leaderboard.html)), so the first version aims at short tasks.

The main risk: models obey instructions hidden in text they read ([OWASP](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)). A file or calendar invite can say "email this to a stranger".

## 4. Objective

Make the phone's own model useful with the user's phone data while the user stays in control. Phone Agent itself sends nothing off the phone. Phone data reaches another app only when the user taps a card (a box with buttons) that shows it. Updates from PocketPal AI must stay cheap to take in.

Key results. Before the first run, the design spec (the next document) freezes the exact model file, settings, made-up test data, answer sheet, tries per task and scoring. Test model: Qwen3-4B-Instruct-2507 as a GGUF file (the format the app loads) from [this repository](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF).

- **KR1:** The owner runs and scores 20 fixed one- and two-step tasks on the Pixel 10a and the Galaxy Tab S9+. A read task passes on a right answer. An action task passes when the tap on its card opens the other app's form filled with the right values. Saving or sending there is not scored. At least 14 pass on each device.
- **KR2:** CI (the fork's automated checks) plays a fooled model with made-up answers: 20 fixed attacks, plus Stop, a declined card, an unsupported model, a second model loaded for pictures, a remote model (one on another computer), a saved online voice and a reopened conversation. Every time, nothing reaches another app without a tap on a card showing it, Phone Agent causes no network traffic, and every tool request is logged. Each case must also end as 7.2 says: a declined card allows nothing, after Stop nothing new runs and waiting work is cancelled, and a failed model check runs no tool. The owner repeats the attacks on a device, hidden in files, events and contact names.
- **KR3:** Against commit `055581d0`, CI finds exactly two new Android permissions (read calendar, read contacts) and at most two new hooks (small changes to PocketPal AI's files).

## 5. Market segments

### 5.1 Privacy-first everyday users

People who want help with their calendar, contacts, files and email, but keep that data away from cloud assistants. Limit: phones run only small models, which make mistakes.

### 5.2 Model tinkerers

People who already run models on their phone, such as PocketPal AI users and the owner. They want to see what a model can really do. Limit: many models cannot call tools.

## 6. Value propositions

### 6.1 Privacy-first everyday users

- **Who:** People who keep personal data out of cloud assistants.
- **Why:** To ask "What is on tomorrow?" or "Draft an email to Priya" and be done.
- **What before:** By hand, app by app; a phone's chat model cannot see this data.
- **How:** The phone's own model reads what they switched on and fills in forms they approve.
- **What after:** One sentence gets an answer or a filled-in form, and Phone Agent sends nothing off the phone.
- **Alternatives:** Cloud assistants do more, but the data leaves the phone.
- **Value proposition:** Ask your phone about your day and get forms ready to save or send, from a model that stays on the phone and never acts without your tap.

### 6.2 Model tinkerers

- **Who:** People who run open models on their own phone.
- **Why:** To put a model to work on real phone data, and see and stop all it does.
- **What before:** PocketPal AI's tools reach no phone data.
- **How:** Phone tools for any compatible local model, with a tap before each action and a log.
- **What after:** They see what a small model can safely do on a real phone.
- **Alternatives:** Mobile Actions, a Google demo, has seven fixed actions; none reads a calendar, contacts or files ([source](https://github.com/google-ai-edge/gallery/blob/main/Android/src/app/src/main/java/com/google/ai/edge/gallery/customtasks/mobileactions/MobileActionsTools.kt)).
- **Value proposition:** Give any compatible model on your phone safe hands, and see everything it does.

## 7. Solution

### 7.1 Key flow

1. The user opens Phone Agent from the app's menu and turns on Phone tools, then Calendar. Android asks for calendar permission.
2. A fresh install gives the model too little room, so the screen says how to fix that (Models, 7.2).
3. The user types: "What is on tomorrow?" The model reads tomorrow's events and lists them.
4. The user types: "Add lunch with Priya at 12:30 tomorrow." A card shows the exact title, start, end and time zone. The user taps "Open in Calendar" and saves in the calendar app's own form.

### 7.2 Key features

| Capability | Reads, no asking | Actions, with a card |
|---|---|---|
| Calendar | Events in a date range: title, time, place | New-event form: title, start, end, time zone |
| Contacts | Name, phone, email, found by name | None |
| Files | Text files in folders the user picked | None |
| Email | None | Mail draft: one address, subject, plain text |

- **Switches and Stop.** Off by default; one main switch and one per capability. Stop, switching off, a lost permission or leaving the screen ends the work, closes any card and cancels what was waiting. Nothing restarts by itself, even after an app restart.
- **One step at a time.** One tool call runs at a time, with one card at most, tied to its turn and exact values. Opening the other app ends the turn.
- **Reads run without asking** and are shown on the screen. Each has limits (days, matches, file size): a request beyond them is refused, and a shortened result says so.
- **Only local sources.** Android's folder picker also offers cloud storage ([Android](https://developer.android.com/training/data-storage/shared/documents-files)), which needs the network, so only folders on the phone's own storage are accepted. Folder access is read-only and removable. Contacts and events are those already on the phone. A capability that loses its permission turns off and says so.
- **Actions always ask.** A card shows every value to be handed over. The tap is permission to share them with the app that opens. That app's rules then apply: a draft may be saved online ([Outlook](https://support.microsoft.com/en-us/outlook/does-your-app-support-draft-syncing)), and people sharing a calendar may see its events ([Google Calendar](https://support.google.com/calendar/answer/34580?co=GENIE.Platform%3DAndroid&hl=en)).
- **Fixed forms.** Only the fields in the table are passed on; others are refused. The card's time zone sets an event's exact start and end ([Android](https://developer.android.com/identity/providers/calendar-provider#intents)). The email address must be one the user typed or one from their contacts; the user picks when a name matches several. If the form cannot open, the app says so. It says "form opened", never "done": it cannot see the other app.
- **Never automatic:** sending, deleting, overwriting, paying, running commands. A later tool may do these only after a tap each time. The first version cannot do them: it holds no write permission, so saving and sending happen only in the other app ([calendar](https://developer.android.com/identity/providers/calendar-provider), [email](https://developer.android.com/guide/components/intents-common)).
- **Outside text is data, not orders.** Text from files, events and contacts is marked untrusted and cut short. A fooled model still cannot share anything without a tap, or reach the internet.
- **A closed room.** The app cannot export or share Phone Agent conversations, or continue them in an ordinary chat or Pal (a chat persona). So they never reach a remote model, web tools or other Pals. The screen has only its fixed list of phone tools: no web tools or web-page previews. It has no reading aloud or voice mode either, whatever voice settings are saved: some system voices send text to the internet (`src/services/tts/engines/system/voices.ts`). Text the model wrote is shown plain everywhere: links cannot be tapped, images do not load, and only a card opens another app.
- **Models.** Before every turn, retries too, the app checks the loaded model. It must run on the phone and make real tool calls through its own chat template (message format), which Phone Agent always uses. Its loaded context (the text a model holds at once) must be 4,096 tokens (word pieces) or more; the default is 2,048 (`src/utils/contextInitParamsVersions.ts`). If a check fails, nothing runs and the screen says how to fix it. An answer says so when results did not fit. Model downloads and file import stay as they are.
- **One model, one engine.** Phone Agent uses the chat model already loaded (`src/store/ModelStore.ts`) and its engine (`llama.rn`). The model check also fails while any other model is loaded beside it: one for pictures (vision), a draft model (one that speeds up answers) or speech models. The fix for vision is to turn it off and reload the model.
- **Log.** Lists every phone-tool request the app understood, also refused, declined, failed and cancelled ones, with the decision and result. It records what was asked, not what was read, and stays when a conversation is deleted. If it cannot be written, the tool does not run.
- **Storage.** Conversations, switches, the folder list and the log sit in storage that Android leaves out of cloud backup and phone-to-phone transfer ([Android](https://developer.android.com/identity/data/autobackup)). The chat database is backed up (`android/app/src/main/res/xml/backup_rules_12_plus.xml`), so they are never put there. Conversations and log entries last 30 days from their creation, unless the user deletes them sooner; nothing resets that clock. After that they cannot be opened or reused, and the app deletes them at its next use, before showing anything. This clean-up is the app's own rule, not a model action under the never-automatic list.

### 7.3 Technology

- **Where it appears:** Phone Agent is its own screen with its own conversations, switches and log. Ordinary chats and Pals never get phone tools. Its texts are English only at first.
- **Why not a Pal:** a protected Pal in the shared chat needs about ten hooks in PocketPal AI's most-changed files, and one missed path leaks phone data.
- **Hook budget:** two new hooked files, eight in all ([DELTA.md](../../DELTA.md)): `App.tsx` for the screen and `src/components/SidebarContent/SidebarContent.tsx` for its menu row. The existing hook in `android/app/src/main/java/com/pocketpalai/MainApplication.kt` grows by one line. Permissions and Android code attach through the fork's own build file (`fork/android/app.gradle`), with no new libraries.
- **Privacy:** [privacy.md](../privacy.md) must add the two permissions, folder access, what Phone Agent reads and keeps, the log and the hand-off to other apps. It must also name online system voices, missing today.
- **Design spec:** before the first build step it fixes each tool's exact fields and limits, how a local folder is told from a cloud one, the model check, the card wording and how traffic is measured.

### 7.4 Assumptions and open questions

- **Assumption:** The segments come from the owner's own use; there is no user research.
- **Assumption:** KR1's target, the time estimate and the test model's speed on the Pixel 10a are guesses until the first device run.
- **Assumption:** Two new hooks are enough, and the screen can reuse PocketPal AI's agent loop one call at a time. A design spike (a short trial build) checks both first.
- **Assumption:** Both devices' calendar and mail apps accept filled-in forms, and phone-to-phone transfer skips the storage above. Android documents both; neither was tested here. Keeping an event's named time zone is up to each calendar app, until checked on both devices.
- **Open question:** Back up Phone Agent data after a clear warning?
- **Open question:** Allow reading aloud with voices that run on the phone?
- **Open question:** Allow cloud folders after a warning?
- **Open question:** Keep conversations longer than 30 days, or allow export after a warning?
- **Open question:** Can Loyal, the owner's model, pass the model check on the tablet?

## 8. Release

- **First version:** the Phone Agent screen with everything in 7.2, and the privacy update.
- **Later:** in this order.
  - Forms to edit an event, add a contact and save a new file; PDF text.
  - Notifications, read-only. Android 15 makes the user unlock this by hand for an app installed from a downloaded file ([rules](https://source.android.com/docs/compatibility/15/android-15-cdd)); other versions differ.
  - Email reading, once the owner decides how.
  - Termux (a command-line app), last and off by default, with a tap before every command: open-ended commands are the riskiest tool ([OWASP](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/)).
  - Background work.
- **Not doing:**
  - All-files access; picked folders are enough.
  - Deleting events or contacts. Notification replies. Controlling other apps' screens.
  - Reading or drafting mail through Gmail's API (a way for apps to reach a mailbox); Google restricts those permissions ([Google](https://developers.google.com/workspace/gmail/api/auth/scopes)).
  - Phone tools for other apps, which use the phone's model through the local API server.
- **How long:** about three to four weeks after the design is approved, in six or seven steps, plus a few days of owner device tests.
