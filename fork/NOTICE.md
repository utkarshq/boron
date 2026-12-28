# Notices

PhoneAgent is an unofficial fork of PocketPal AI. It is not affiliated with or endorsed by the PocketPal AI project.

## PocketPal AI

- Project: https://github.com/a-ghorbani/pocketpal-ai
- Author: Asghar Ghorbani (a-ghorbani)
- License: MIT. The full text is the repository's root [LICENSE](../LICENSE), which the fork leaves unchanged.

PhoneAgent's application code is PocketPal AI's, except the fork-owned files (`fork/`, `.github/README.md`, and `.github/workflows/fork-*.yml`) and the hooks listed in [DELTA.md](DELTA.md).

## Loyal runtime patch

- Source: `runtime/llama-cpp-explicit-post.patch` in https://huggingface.co/LoyalAI/loyal-6gb at commit `5a1e0aadca6e25468146e0ef18e1f191102de693`
- Author: LoyalAI. The LICENSE file of that repository carries the notice "Copyright 2026 Alibaba Cloud".
- License: Apache License 2.0 ([licenses/apache-2.0.txt](licenses/apache-2.0.txt))
- Changes: PhoneAgent uses only the patch's changes to `src/llama-context.cpp`, `src/llama-graph.cpp`, `src/llama-model.cpp`, and `src/llama-model.h`, adapted to the llama.cpp sources vendored by `llama.rn` 0.13.0-rc.11, and leaves out its changes to the model conversion script and the CUDA backend. The adapted patch is [patches/llama.rn+0.13.0-rc.11.patch](patches/llama.rn+0.13.0-rc.11.patch).

## In the app

The open-source notices on the App Info screen start with a fork notice, PocketPal AI's MIT license, and the Loyal patch's Apache-2.0 notice ([licenses/](licenses/)), followed by PocketPal AI's notices for the Phonon voice components.

## The fork's own files

The fork's own files are distributed under the same MIT License as PocketPal AI.
