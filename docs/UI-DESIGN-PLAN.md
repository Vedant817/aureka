# UI design plan before implementation

The primary task is a bank call with visible policy decisions. The caller needs a calm phone/transcript workspace; the judge needs to see what the untrusted model proposed, which rule decided, and what the simulated bank confirmed.

Palette: paper white `#ffffff`, cool canvas `#f3f5fa`, ink `#172b42`, AU-inspired purple `#4e2673`, deep orange `#a94000`, success `#166044`. These are application colours, not a claim of an approved AU brand kit. Use the locally available Segoe UI/Aptos sans-serif family, 16px base, generous line spacing and clear heading sizes. No external font dependency.

Two unequal workspaces: caller and transcript on the left, decisions and audit evidence on the right. Controls sit above the workspaces, with responsive wrapping; at 360px the call controls, caller and then evidence read in DOM order. The memorable element is the decision timeline: every turn visibly progresses from proposal to policy to bank result. Quiet surfaces and sectional separators replace the existing dense dark cards.

```text
AUreka   provider/data/budget status
Call controls and scenario launchers
Caller / secure keypad     Policy decision timeline
Live transcript            Untrusted draft / bank result
Agent handoff / state      Audit evidence and inspector tabs
```

The brief requires actual language/state tags, keypad statuses without digit values, accessible focus/keyboard/live announcements, reduced motion, no clipping and a direct audit tamper check. All copy is functional and uses real current state. No decorative metric counts, unsupported live status, lorem ipsum or invented call content. The stage buttons remain labelled offline/synthetic evidence when those providers are selected.

6 Dec 2026 revision: the running stage now uses the official logo purple `#6D276D` and orange `#EC691F`, a phone frame around the caller workspace, and a labelled mock AU 0101 sheet. The earlier `#4e2673` / `#a94000` pair was an approximation, not the logo. Google fonts are optional; Segoe UI remains the fallback. The Paper composition is the video reference, not a second product.

Review against the brief: the original generic dark dashboard concealed the security story. This plan makes the two trust roles structural, uses the bank-inspired purple/orange sparingly, and keeps a real per-turn decision sequence as the visual focus. Before/after screenshots and axe reports will determine whether implementation meets the intended floor; the design plan itself is not acceptance evidence.
