# Optional NVIDIA prototype endpoint, 6 December 2026 IST

Vedant supplied a local NVIDIA key and authorised its use **if needed**. Only the environment variable name `NVIDIA_KEY` and presence were checked; its value was not displayed. Groq is already working as the selected model, so no NVIDIA HTTP inference request, model comparison, paid deployment or automatic fallback was started. NVIDIA usage in this project is **zero calls**. A key alone does not prove account-specific quotas or a billing boundary.

Official sources read today:

- [NIM FAQ](https://docs.api.nvidia.com/nim/docs/product) and [NVIDIA staff FAQ](https://forums.developer.nvidia.com/t/nvidia-nim-faq/300317): Developer Program API access is for free prototyping/research/testing; production enterprise use has different licensing. Model/load-specific limits must be checked in the account; no universal credit allowance or RPM is assumed.
- [Mistral Large 4](https://build.nvidia.com/mistralai/mistral-large-4-1t-a52b): the catalog exposes a free prototype endpoint with structured output and tool-calling capabilities. This is a plausible high-capacity multilingual proposer candidate, **not a measured best model for AUreka**.
- [Nemotron 3.5 Super](https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b): free endpoint available, structured output supported, early-access model. No quality comparison was run.

Exact account credits, rate limits, retention period and no-overage status were not established. A future NVIDIA implementation must remain off by default, use only `https://integrate.api.nvidia.com/v1/chat/completions`, obtain account free/no-overage evidence, add service-specific persistent request/token caps and quota stopping, and preserve the same untrusted typed-proposer/gateway boundary. Until then it is **NOT CONFIGURED / NOT CALLED**, not a live adapter. No third-party paid endpoint is authorised. Groq's evaluation is recorded separately and never mixes providers silently.
