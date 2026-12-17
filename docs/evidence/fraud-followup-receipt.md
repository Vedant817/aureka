# Fraud-report follow-up receipt (I13)

Generated: 2026-12-17 17:00:03 IST · Store: `apps/server/data/aureka.db` · READ_ONLY

```text
AUreka fraud-report follow-up receipt
Issued: 2026-12-17 17:00:03 IST
Case: CASE-••••2676 · Customer: PSE-••••388e · Call: S-••••22e0
Reported: 2026-12-15 05:37:52 IST (starts the liability clock)

What was done:
  - block_perm on •••• 1196 · bank ref BNK-••••C4B5 · verified: yes (2026-12-15 05:37:59 IST)
  - Fraud report handed to cards_disputes · transaction TXN-••••B02

Follow-up status:
  - Callback/handoff: REQUESTED_NOT_ACKNOWLEDGED (requested 2026-12-15 05:38:03 IST)
  - SMS/WhatsApp receipt: NOT_RECORDED
  - Queue ticket: HO-••••1003 · dispute pending since 2026-12-15 04:12:34 IST

Liability window:
  - The report timestamp starts the customer's liability clock (docs/boardroom/ceo-decision.md). Card blocking is immediate protection; formal dispute acceptance and resolution are separate outcomes. AUreka records the report and does not decide liability, refunds or compensation (docs/final/AUreka-idea-doc.md; RBI customer-protection circular is for AU policy/legal review). This receipt is not an acknowledgement that the bank accepted a formal dispute.

Limits:
  - Callback/SMS delivery status is not stored; the receipt reports the request, not a booked callback.
  - Formal dispute acceptance and resolution are not stored; the queue ticket is not acceptance.
  - No liability period, refund or compensation is determined here.
  - All references are masked; no OTP/code digits are read or printed.
```
