# Changelog

Fork-only changes, newest release first. The release job publishes the section whose heading matches the release's versionName, so every release needs a section here before its tag. At release, move the bullets under `## Unreleased` into the new `## <versionName>` section and remove the `## Unreleased` heading. Upstream changes are in [PocketPal AI's releases](https://github.com/a-ghorbani/pocketpal-ai/releases).

## Unreleased

- Renamed the app to Boron; the package ID and signing key remain unchanged, so existing installations update in place. Future release APKs use the `boron-` prefix; past release assets keep their original names.

## 1.25.1-fork.1

First PhoneAgent prerelease, based on PocketPal AI 1.25.1.

- Shows the PhoneAgent name throughout the app. App Info says PhoneAgent is an unofficial fork of PocketPal AI, links to this fork's privacy notice and license, and its open-source notices include the PocketPal AI (MIT) and Loyal runtime patch (Apache-2.0) licenses.
- Includes LoyalAI's runtime patch for the bundled llama.cpp, which adds the `explicit-post` Hadamard sign mode that models such as Loyal 6GB need. Loyal inference is not yet verified on a device.
- Installs as `io.github.utkarshq.phoneagent` with the PhoneAgent launcher name and a placeholder icon, so it sits beside PocketPal AI. Needs Android 8.0 or later on a 64-bit ARM device.
- Starts without a Firebase configuration. Benchmark sharing, feedback, and error and content reports need PocketPal AI's official store builds, so they show an error and upload no report. Before that, the app checks its connection with a request to www.google.com.
