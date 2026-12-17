/**
 * I07 agent-assist console derivation (backlog): from an existing masked
 * handoff packet, derive a human-agent summary (EN/HI), a suggested next
 * step, and the masked references the agent may repeat. Pure derivation over
 * whitelisted, already-masked packet fields only — unknown fields (including
 * any transcript text beyond the packet's own masked summary fields) are
 * never copied, so no OTP/PIN/CVV/full numbers can leak through this path.
 */
export interface AgentAssistSummary {
  summaryEn: string;
  summaryHi: string;
  suggestedNextStep: string;
  maskedRefs: {
    ticket: string | null;
    txn_id: string | null;
    card_ending: string | null;
    loan_ending: string | null;
    loan_emis_left: number | null;
  };
}

type Packet = Record<string, unknown>;

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}
function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

const NEXT_STEP: Record<string, string> = {
  loans:
    'Confirm the closure-fee source before quoting any figure; the packet already carries the masked loan reference and EMIs left — do not invent a fee.',
  cards_disputes:
    'Read back the disputed transaction reference and confirm the block type (temporary vs permanent) with the customer before acting.',
  cards_hotlisting:
    'Priority: confirm the card is blocked, then start replacement-card and dispute intake.',
  deposits:
    'Confirm the deposit question with the customer, then answer only from the approved slab on file.',
  callback:
    'Call back on the registered mobile; the customer was promised a human and should not have to repeat the request.',
};

export function buildAgentAssist(packet: Packet): AgentAssistSummary {
  const dept = str(packet.dept) ?? 'unknown';
  const reason = str(packet.reason) ?? 'transfer_requested';
  const ticket = str(packet.ticket);
  const txnId = str(packet.txn_id);
  const cardEnding = str(packet.card_ending);
  const loanEnding = str(packet.loan_ending);
  const emisLeft = num(packet.loan_emis_left);

  const refs: string[] = [];
  if (txnId) refs.push(`dispute ${txnId}`);
  if (cardEnding) refs.push(`card ending ${cardEnding}`);
  if (loanEnding) refs.push(`loan ending ${loanEnding}${emisLeft != null ? `, ${emisLeft} EMIs left` : ''}`);
  const refText = refs.length ? ` (${refs.join('; ')})` : '';

  return {
    summaryEn: `Customer transferred to ${dept} — reason: ${reason.replace(/_/g, ' ')}${refText}. Verified context is in the masked packet; no code or PIN was shared on voice.`,
    summaryHi: `Graahak ko ${dept} team ko transfer kiya gaya — kaaran: ${reason.replace(/_/g, ' ')}${refText}. Verified jaankaari masked packet mein hai; voice par koi code ya PIN share nahi hua.`,
    suggestedNextStep: NEXT_STEP[dept] ?? 'Open with the masked summary, confirm the request in the customer\u2019s language, then act.',
    maskedRefs: {
      ticket,
      txn_id: txnId,
      card_ending: cardEnding,
      loan_ending: loanEnding,
      loan_emis_left: emisLeft,
    },
  };
}

export const DISPOSITION_CODES = ['accepted', 'in_progress', 'resolved', 'callback_booked', 'rejected'] as const;
export type HandoffDisposition = (typeof DISPOSITION_CODES)[number];
