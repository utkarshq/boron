# Boron

Boron, formerly called PhoneAgent, is an unofficial fork of [PocketPal AI](https://github.com/a-ghorbani/pocketpal-ai), the app that runs language models privately on your phone. It is not affiliated with or endorsed by the PocketPal AI project. A final icon will come before the first stable release.

Boron keeps most of PocketPal AI's features ([what differs](#how-it-differs-from-pocketpal-ai)) and adds:

- LoyalAI's runtime patch for llama.cpp, which adds the `explicit-post` Hadamard sign mode that models such as [Loyal 6GB](https://huggingface.co/LoyalAI/loyal-6gb) need. The build checks that the patch is in the app; it has not yet been verified with Loyal inference on a device.
- Its own package ID, `io.github.utkarshq.phoneagent`, so it installs beside PocketPal AI.
- Signed APKs for 64-bit ARM Android devices, built from source by GitHub Actions.

Later releases grow it into an on-device phone agent.

## Install

Boron needs Android 8.0 or later on a 64-bit ARM device. All releases are prereleases for now.

1. Download `boron-<version>-arm64-v8a.apk` and `SHA256SUMS.txt` from [Releases](https://github.com/utkarshq/boron/releases). The earlier `v1.25.1-fork.1` release retains its original filename, `phoneagent-1.25.1-fork.1-arm64-v8a.apk`.
2. Check the download: `sha256sum -c SHA256SUMS.txt` must print `OK`.
3. Check the signer with `apksigner verify --print-certs boron-<version>-arm64-v8a.apk` (Android SDK build-tools). For `v1.25.1-fork.1`, use its original filename in this command. The `certificate SHA-256 digest` must be:

   `c315f76c3e113903eaf7e220e57feb38e742f229e65429096a5ada1f47cf2112`

4. Open the APK on your device, and allow your browser or file manager to install apps when Android asks.

The package ID and signing key are unchanged, so installed copies update in place. Android refuses an update signed with another key; such an APK is not a Boron release.

Boron and PocketPal AI do not share models or chats. Download or import your models again in Boron.

## How it differs from PocketPal AI

- Feedback, benchmark sharing, and error and content reports need PocketPal AI's official store builds. In Boron they fail with an error message, and no report is sent.
- PalsHub listings stay empty, and PalsHub sign-in is unavailable.
- PocketPal Plus features are unlocked, as in PocketPal AI's source builds.
- Releases run models on the CPU only, with two CPU builds of llama.cpp. They lack the OpenCL (GPU) and Hexagon (NPU) acceleration that PocketPal AI offers.

Details: [upstream services in fork builds](../fork/docs/maintaining.md#upstream-services-in-fork-builds). Privacy: [fork/docs/privacy.md](../fork/docs/privacy.md).

## Report a problem

Open an issue in [this repository](https://github.com/utkarshq/boron/issues), not in PocketPal AI's, which does not support this fork.

## Build and contribute

- [Building](../fork/docs/building.md)
- [Rules for agents and contributors](../fork/AGENTS.md)
- [Maintenance: upstream sync, patch refresh, and releases](../fork/docs/maintaining.md)
- [Device testing](../fork/docs/device-testing.md)
- [Design decisions](../fork/docs/decisions/)
- [Changelog](../fork/CHANGELOG.md)

## Credits and license

Boron is built on [PocketPal AI](https://github.com/a-ghorbani/pocketpal-ai) by Asghar Ghorbani, under the MIT License ([LICENSE](../LICENSE)). The Loyal runtime patch is by LoyalAI, under the Apache License 2.0. See [fork/NOTICE.md](../fork/NOTICE.md). If you enjoy the app, please support the original project.
