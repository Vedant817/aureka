# DPIA note — prototype only

This note records the privacy design of the hackathon prototype. It is not a completed Data Protection Impact Assessment, not legal advice, and not evidence that AU has approved the processing.

## What the prototype processes

Synthetic caller lines, synthetic account facts, and text or microphone audio the operator chooses to send. Official customer records are not loaded. The mock bank, OTP delivery, caller-ID match and AU 0101 approval are labelled simulated or mock.

## Purpose

Demonstrate a multilingual inbound voice agent whose proposals are checked by a deterministic policy gateway before any simulated bank action or spoken confirmation.

## Minimisation

- Keypad digits go to the gateway and are not written into transcripts, model context, or audit payloads.
- The model sees scrubbed text. It does not see the mock SMS code.
- Handoff packets carry last-4 and a masked summary, not a full card number, PIN, CVV or OTP.
- Raw audio is not stored by the prototype by default. Cloud ASR, when selected, receives the turn's audio before scrubbing can see a spoken secret. That residual risk is why a spoken code is invalidated.

## Consent and erasure

The call opens with a recording disclosure. If the caller withdraws consent or asks to stop recording, automated processing stops and the call is transferred to a person. An authenticated erasure endpoint removes transcript content and pseudonymous analytics. Masked security events needed to show that a refusal happened are kept with the local audit chain.

## What this prototype does not do

- It does not store a voiceprint.
- It does not move money, change KYC, or raise a limit on voice.
- It does not encrypt the local SQLite files at rest.
- It does not pin logs to an India region.
- It does not notify a regulator. A real deployment would need AU's DPO, a vendor DPA, and a residency decision before any customer audio is sent to a speech vendor.
