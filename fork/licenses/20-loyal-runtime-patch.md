# Loyal runtime patch (Apache License 2.0)

{{displayName}} applies the Loyal runtime patch by LoyalAI: runtime/llama-cpp-explicit-post.patch from https://huggingface.co/LoyalAI/loyal-6gb at commit 5a1e0aadca6e25468146e0ef18e1f191102de693, licensed under the Apache License, Version 2.0. The LICENSE file of that repository carries the notice "Copyright 2026 Alibaba Cloud".

Changes made by {{displayName}}: it uses only the patch's changes to src/llama-context.cpp, src/llama-graph.cpp, src/llama-model.cpp, and src/llama-model.h, adapted to the llama.cpp sources vendored by llama.rn 0.13.0-rc.11, and leaves out its changes to the model conversion script and the CUDA backend. The adapted patch is fork/patches/llama.rn+0.13.0-rc.11.patch in {{repoUrl}}

{{include:fork/licenses/apache-2.0.txt}}
