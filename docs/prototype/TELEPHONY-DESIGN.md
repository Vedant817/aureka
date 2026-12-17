# Telephony path design (I02 / T01 / S12) — design only, not implemented

Status: **design document**. No SIP/PSTN infra exists in this repo today; queues
are MOCK and the voice path is browser HTTP turns. This note records the target
design so the keypad-only OTP guarantee survives a real phone line, per backlog
I02 (P1 Innovation), T01 (P2 tech debt) and S12 (P2 security).

## Audio path separation (S12)

- Media: RTP (G.711/G.729) terminates at a media gateway co-located with the
  voice service; the gateway emits (a) decoded PCM frames to the ASR adapter and
  (b) a separate RFC 4733 telephone-event stream for DTMF.
- DTMF digits are captured **only** from the RFC 4733 event stream and delivered
  to the existing keypad route (`handleKeypad`), never decoded from the audio the
  ASR vendor receives. In-audio DTMF (in-band tones) is rejected/not decoded;
  providers are configured for out-of-band events only.
- While a keypad/code entry is pending, the ASR stream is muted server-side
  (the same early-mute + server audio-rejection + invalidation mitigations as
  the browser path; see KNOWN-LIMITATIONS "Pre-mute spoken-secret exposure" —
  a spontaneously spoken code before mute can still reach a cloud ASR, and no
  copy may claim otherwise).
- Scrubber runs on any text derived from either path identically; keypad digits
  never enter ASR transcripts, LLM prompts, TTS text, logs, or analytics.

## Warm transfer (I02/T01 completion criteria)

- SIP REFER (or SBC equivalent) to the human-agent queue with the masked packet
  (existing handoff summary shape) attached as a SIP INFO / header data or a
  simultaneous HTTPS packet fetch by ticket id (`HO-<seq>`).
- Transfer is "connected" only on the far-end 200 OK / answered state; until
  then the caller hears hold/IVR, never a false "connected" claim. Mock queues
  in the prototype report `NOT_ACKNOWLEDGED`-style status honestly (see
  `scripts/fraud-followup-receipt.mjs`).
- Callback path for no-app customers: outbound PSTN callback to the registered
  mobile with caller-ID match + scoped keypad OTP (same ladder as voice);
  reversals remain app/branch-initiated only.

## What remains external (not closable in this repo)

PSTN/SIP trunk numbers and SBC config, telco DTMF negotiation, India-region
media hosting, and human-agent queue staffing are deployment/infra items. No
claim of a live phone path is made anywhere in the prototype or film.
