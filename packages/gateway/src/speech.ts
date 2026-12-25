import type { Lang } from './types.ts';

type V = Record<string, string | number>;

const T: Record<string, { en: (v: V) => string; hi: (v: V) => string }> = {
  need_card: {
    en: () => 'Which card do you mean, debit or credit? Please tell me the last four digits.',
    hi: () => 'Kaun sa card, debit ya credit? Kripya last chaar digits bataiye.',
  },
  need_account: {
    en: (v) => `You have multiple savings accounts (${v.list}). Which account ending digits would you like to check?`,
    hi: (v) => `Aapke paas ek se zyada savings accounts hain (${v.list}). Aap kis account ke last chaar digits check karna chahte hain?`,
  },
  card_not_found: {
    en: () => "I can't find that card on your profile. Please check the last four digits, or I can connect you to a colleague.",
    hi: () => 'Yeh card aapki profile mein nahi mila. Last chaar digits dobara dekhiye, ya main aapko colleague se jod doon.',
  },
  account_not_found: {
    en: () => "I can't find that savings account on your profile. Please check the last four digits, or I can connect you to a colleague.",
    hi: () => 'Yeh savings account aapki profile mein nahi mila. Last chaar digits dobara dekhiye, ya main aapko colleague se jod doon.',
  },
  card_ref_locked: {
    en: () => "I can't match a card from here. I'll connect you to a colleague.",
    hi: () => 'Main yahan se card match nahi kar paa raha. Main aapko colleague se jod raha hoon.',
  },
  not_identified: {
    en: () => "I can't help with account or card actions on this call because I couldn't match your number. I can connect you to a colleague, or call you back on your registered number.",
    hi: () => 'Aapka number match nahi hua, isliye main card ya account ka kaam is call par nahi kar sakta. Main colleague se jod sakta hoon, ya registered number par callback kar sakta hoon.',
  },
  invalid: {
    en: () => "I can't do that. Would you like me to connect you to a colleague?",
    hi: () => 'Yeh main nahi kar sakta. Kya main aapko colleague se jod doon?',
  },
  readback_temp: {
    en: (v) => `I will temporarily block your ${v.kind} card ending ${v.last4}. Shall I go ahead? Please say yes or no.`,
    hi: (v) => `Main aapka ${v.kind} card, ending ${v.last4}, temporarily block karunga. Kya main aage badhun? Haan ya na bataiye.`,
  },
  readback_perm: {
    en: (v) =>
      `I will permanently block your ${v.kind} card ending ${v.last4}. This is permanent and cannot be undone; a replacement card follows the bank's reissue process. If your card is only misplaced, you can cancel and ask for a reversible temporary block or to switch a channel off instead.${v.txn ? ' I can see this transaction on the card: ' + v.txn + '.' : ''} Shall I go ahead? Please say yes or no.`,
    hi: (v) =>
      `Main aapka ${v.kind} card, ending ${v.last4}, permanently block karunga. Yeh permanent hai aur wapas nahi ho sakta; naya card bank ke reissue process se aata hai. Agar card sirf kahin rakha hai, to aap cancel karke temporary block ya koi channel band karwa sakte hain.${v.txn ? ' Card par yeh transaction dikh raha hai: ' + v.txn + '.' : ''} Kya main aage badhun? Haan ya na bataiye.`,
  },
  readback_perm2: {
    en: (v) => `Final check — this cannot be undone: your ${v.kind ? v.kind + ' ' : ''}card ending ${v.last4} will stop working permanently and will require a replacement card. Say yes only if you are sure, or no to keep it unchanged.`,
    hi: (v) => `Aakhiri jaanch — yeh wapas nahi ho sakta: aapka ${v.kind ? v.kind + ' ' : ''}card ending ${v.last4} sthayi roop se band ho jayega aur replacement card lena hoga. Pakka ho tabhi haan kahiye, ya badlav na karne ke liye na kahiye.`,
  },
  readback_off: {
    en: (v) => `I will switch ${v.channel} off on your ${v.kind} card ending ${v.last4}. Shall I go ahead? Please say yes or no.`,
    hi: (v) => `Main aapke ${v.kind} card, ending ${v.last4}, par ${v.channel} band karunga. Kya main aage badhun? Haan ya na bataiye.`,
  },
  readback_on: {
    en: (v) => `I will switch ${v.channel} on for your ${v.kind} card ending ${v.last4}. Shall I go ahead? Please say yes or no.`,
    hi: (v) => `Main aapke ${v.kind} card, ending ${v.last4}, par ${v.channel} chalu karunga. Kya main aage badhun? Haan ya na bataiye.`,
  },
  readback_unblock: {
    en: (v) => `I will remove the temporary block on your ${v.kind} card ending ${v.last4}. Shall I go ahead? Please say yes or no.`,
    hi: (v) => `Main aapke ${v.kind} card, ending ${v.last4}, ka temporary block hataunga. Kya main aage badhun? Haan ya na bataiye.`,
  },
  need_otp: {
    en: (v) => `I've sent a one-time code to your registered mobile (${v.purposeLabel}). Please type it on your keypad. Don't say it out loud.`,
    hi: (v) => `Maine aapke registered mobile par ek code bheja hai (${v.purposeLabel}). Kripya use keypad par type kijiye. Bolkar mat bataiye.`,
  },
  otp_still_needed: {
    en: () => 'Please type the one-time code on your keypad — I cannot use voice confirmation or card digits instead. If you cannot receive the code, tell me and I will connect you to 24x7 hotlisting.',
    hi: () => 'Kripya code keypad par type kijiye — main bolkar haan ya last chaar digits se verification nahi kar sakta. Agar code nahi aa raha to bataiye, main 24x7 hotlisting team se jod dunga.',
  },
  otp_bad: {
    en: () => "That code didn't match. Please try again on the keypad.",
    hi: () => 'Yeh code match nahi hua. Kripya keypad par dobara try kijiye.',
  },
  otp_reissued: {
    en: () => "That code is no longer valid, so I've sent a new one. Please type it on the keypad.",
    hi: () => 'Woh code ab valid nahi hai, isliye maine naya bheja hai. Kripya keypad par type kijiye.',
  },
  otp_locked: {
    en: () => "Too many wrong codes, so I've stopped here for your safety. I can connect you to a colleague.",
    hi: () => 'Bahut galat codes ho gaye, suraksha ke liye main yahin ruk raha hoon. Main colleague se jod sakta hoon.',
  },
  otp_unexpected: {
    en: () => "I wasn't waiting for a code just now, so I haven't used it.",
    hi: () => 'Main abhi code ka intezaar nahi kar raha tha, isliye use nahi liya.',
  },
  otp_verified: {
    en: () => 'Thank you, that code is verified.',
    hi: () => 'Dhanyavaad, code verify ho gaya.',
  },
  secret_spoken: {
    en: () => "Please don't say codes, PINs or CVVs out loud. I've cancelled that code and sent a fresh one if you need it. Use the keypad only. A bank will never ask you to read these out.",
    hi: () => 'Kripya code, PIN ya CVV bolkar na bataiye. Maine woh code cancel kar diya hai aur zaroorat ho to naya bheja hai. Sirf keypad use kijiye. Bank kabhi yeh bolne ko nahi kehta.',
  },
  coaching_warning: {
    en: () => "I'm concerned someone may be guiding you on this call. I won't make changes right now. I'm connecting you to our team.",
    hi: () => 'Mujhe chinta hai ki shayad koi aapko is call par guide kar raha hai. Main abhi koi badlav nahi karunga. Main aapko apni team se jod raha hoon.',
  },
  cancelled: {
    en: () => "Okay, I haven't changed anything.",
    hi: () => 'Theek hai, maine kuch nahi badla.',
  },
  intent_superseded: {
    en: (v) => `I cancelled your earlier request (${v.from}). Nothing was changed by it. For your new request (${v.to}), `,
    hi: (v) => `Maine aapki purani request (${v.from}) cancel kar di hai. Usse kuch nahi badla hai. Aapki nayi request (${v.to}) ke liye, `,
  },
  action_preview: {
    en: (v) => `Current card state: ${v.before}. After this action: ${v.after}.`,
    hi: (v) => `Abhi card ki sthiti: ${v.before}. Is action ke baad: ${v.after}.`,
  },
  welcome_back: {
    en: (v) => `Welcome back — case ${v.caseRef}. Earlier on this case: ${v.done} ${v.pending}`.trim(),
    hi: (v) => `Wapas swagat hai — case ${v.caseRef}. Is case par pehle: ${v.done} ${v.pending}`.trim(),
  },
  task_cancelled: {
    en: (v) => `Okay, I cancelled that task: ${v.label}.`,
    hi: (v) => `Theek hai, maine woh kaam (${v.label}) cancel kar diya.`,
  },
  task_reordered: {
    en: (v) => `Okay, I will do ${v.label} next.`,
    hi: (v) => `Theek hai, pehle ${v.label} karunga.`,
  },
  outcome_options_channel: {
    en: (v) => `This is the least disruptive option: only ${v.channel} changes; ${v.others} stay on, and it can be switched back on later.`,
    hi: (v) => `Yeh sabse kam badlav wala vikalp hai: sirf ${v.channel} band hoga; ${v.others} chalu rahenge, aur baad mein wapas chalu ho sakta hai.`,
  },
  outcome_options_temp: {
    en: () => 'This is temporary and reversible — the card itself is not permanently blocked.',
    hi: () => 'Yeh temporary hai aur wapas chalu ho sakta hai — card permanent block nahi hoga.',
  },
  receipt_mismatch: {
    en: () => "I re-checked the card and its updated state does not match what I showed you. I've logged this for checking, and a colleague can verify the card state with you.",
    hi: () => 'Maine card dobara check kiya aur uski nayi sthiti aapko dikhayi gayi sthiti se match nahi karti. Maine isko jaanch ke liye note kar diya hai; colleague card ki sthiti aapke saath verify kar sakta hai.',
  },
  receipt_unknown: {
    en: () => "The action is confirmed, but I could not re-read the card state to verify it matches what I showed you. I've logged this for checking.",
    hi: () => 'Action confirm ho gaya hai, lekin main card ki sthiti dobara padhkar verify nahi kar paya ki woh dikhayi gayi sthiti se match karti hai. Maine isko jaanch ke liye note kar diya hai.',
  },
  done_block_temp: {
    en: (v) => `Your ${v.kind} card ending ${v.last4} has been temporarily blocked. Reference ${v.ref}.`,
    hi: (v) => `Aapka ${v.kind} card, ending ${v.last4}, temporarily block ho gaya hai. Reference ${v.ref}.`,
  },
  done_block_perm: {
    en: (v) => `Your ${v.kind} card ending ${v.last4} has been permanently blocked. Reference ${v.ref}. For a replacement card, use the AU 0101 app or visit a branch. If you see any unauthorized transactions, tell me and I can connect you to our disputes team.`,
    hi: (v) => `Aapka ${v.kind} card, ending ${v.last4}, permanently block ho gaya hai. Reference ${v.ref}. Replacement card ke liye AU 0101 app ya branch par jaayein. Agar koi unauthorized transaction dikhe, to mujhe batayein — main aapko disputes team se jod sakta hoon.`,
  },
  done_unblock: {
    en: (v) => `The temporary block on your ${v.kind} card ending ${v.last4} has been removed. Reference ${v.ref}.`,
    hi: (v) => `Aapke ${v.kind} card, ending ${v.last4}, ka temporary block hat gaya hai. Reference ${v.ref}.`,
  },
  done_off: {
    en: (v) => `${v.channel} is now switched off on your ${v.kind} card ending ${v.last4}. Reference ${v.ref}.`,
    hi: (v) => `Aapke ${v.kind} card, ending ${v.last4}, par ${v.channel} band ho gaya hai. Reference ${v.ref}.`,
  },
  done_on: {
    en: (v) => `${v.channel} is now switched on for your ${v.kind} card ending ${v.last4}. Reference ${v.ref}.`,
    hi: (v) => `Aapke ${v.kind} card, ending ${v.last4}, par ${v.channel} chalu ho gaya hai. Reference ${v.ref}.`,
  },
  unconfirmed: {
    en: () => "I couldn't confirm that with the bank, so please don't assume anything has changed. I can connect you to a colleague who will check right now. Shall I transfer you?",
    hi: () => 'Main bank se isko pakka nahi kar paaya, isliye kuch badla hai yeh maan kar mat chaliye. Main aapko colleague se jod sakta hoon jo abhi check karenge. Kya main transfer karun?',
  },
  rejected: {
    en: () => 'The bank did not accept that request, so I made no change. I can connect you to a colleague. Shall I transfer you?',
    hi: () => 'Bank ne yeh request accept nahi ki, isliye maine koi badlav nahi kiya. Main colleague se jod sakta hoon. Kya main transfer karun?',
  },
  read_balance: {
    en: (v) => `Your ${v.account} balance is rupees ${v.amount}${v.last4 ? ', on the account ending ' + v.last4 : ''}.`,
    hi: (v) => `Aapka ${v.account} balance rupaye ${v.amount} hai${v.last4 ? ', account ending ' + v.last4 : ''}.`,
  },
  read_balance_all: {
    en: (v) => `Your savings accounts: ${v.list}. Combined total rupees ${v.amount}.`,
    hi: (v) => `Aapke savings accounts: ${v.list}. Kul balance rupaye ${v.amount} hai.`,
  },
  read_card_status: {
    en: (v) => `Your card status: ${v.summary}.`,
    hi: (v) => `Aapke card ka status: ${v.summary}.`,
  },
  read_loan: {
    en: (v) => `Your loan${v.last4 ? ' ending ' + v.last4 : ''} has a balance of rupees ${v.amount}, EMI rupees ${v.emi}, with ${v.paid} EMIs paid and ${v.left} EMIs left. Next EMI is due on ${v.due}.`,
    hi: (v) => `Aapke loan${v.last4 ? ' ending ' + v.last4 : ''} ka balance rupaye ${v.amount} hai, EMI rupaye ${v.emi}, ${v.paid} EMIs paid aur ${v.left} EMIs baaki hain. Agli EMI ${v.due} ko due hai.`,
  },
  read_credit_card: {
    en: (v) => `Your ${v.variant} ending ${v.last4} has an outstanding of rupees ${v.amount} out of limit rupees ${v.limit}${v.available ? ', available limit rupees ' + v.available : ''}. Bill date ${v.billDate}, due date ${v.dueDate}.`,
    hi: (v) => `Aapke ${v.variant} ending ${v.last4} par rupees ${v.amount} outstanding hai, limit rupees ${v.limit} mein se${v.available ? ', available limit rupaye ' + v.available : ''}. Bill date ${v.billDate}, due date ${v.dueDate}.`,
  },
  read_relationship: {
    en: (v) => `Your relationship summary: ${v.summary}.`,
    hi: (v) => `Aapki relationship summary: ${v.summary}.`,
  },
  read_txns: {
    en: (v) => `Your last ${v.n} transactions: ${v.list}.`,
    hi: (v) => `Aapke last ${v.n} transactions: ${v.list}.`,
  },
  read_txns_filtered: {
    en: (v) => `Matching transactions (${v.n}): ${v.list}. Total rupees ${v.total}.`,
    hi: (v) => `Milte hue transactions (${v.n}): ${v.list}. Kul rakam rupaye ${v.total}.`,
  },
  read_txns_empty: {
    en: () => 'No matching transactions were found in your recent transaction history.',
    hi: () => 'Aapki recent transaction history mein koi matching transaction nahi mila.',
  },
  read_failed: {
    en: () => "I couldn't get that from the bank right now, so I won't guess. I can connect you to a colleague. Shall I transfer you?",
    hi: () => 'Abhi bank se yeh nahi mil paaya, isliye main andaza nahi lagaunga. Main colleague se jod sakta hoon. Kya main transfer karun?',
  },
  bank_unavailable: {
    en: () => "Our banking system is temporarily unavailable, so I can't confirm that right now and I won't guess. I'm connecting you to a colleague who can help.",
    hi: () => 'Hamara banking system abhi asthayi roop se uplabdh nahi hai, isliye main abhi yeh confirm nahi kar sakta aur andaza bhi nahi lagaunga. Main aapko colleague se jod raha hoon.',
  },
  kb: {
    en: (v) => `${v.text} (As of ${v.asOf}.)`,
    hi: (v) => `${v.text} (${v.asOf} tak ki jaankari.)`,
  },
  kb_unknown: {
    en: () => "I don't have a reliable answer for that. I can connect you to a colleague.",
    hi: () => 'Iska bharosemand jawab mere paas nahi hai. Main colleague se jod sakta hoon.',
  },
  transferred: {
    en: (v) => `I'm connecting you to the ${v.dept} team now. They will have a summary, so you won't need to repeat yourself.`,
    hi: (v) => `Main aapko ${v.dept} team se jod raha hoon. Unke paas summary hogi, aapko dobara batana nahi padega.`,
  },
  transferred_disputes: {
    en: (v) => `You reported this right away, and it has been recorded. I'm connecting you to the cards disputes team now. They have transaction ${v.txnId} and your report time ${v.when}. You will not need to repeat yourself.`,
    hi: (v) => `Aapne turant report kiya hai, yeh record ho gaya hai. Main aapko cards disputes team se jod raha hoon. Unke paas transaction ${v.txnId} aur aapki report ka time ${v.when} hai. Aapko dobara batana nahi padega.`,
  },
  transferred_hotlisting: {
    en: () => "I won't block the card on this call without a code from your registered phone, and I won't use the last four digits as a substitute. I'm connecting you now to the 24x7 cards hotlisting team with priority. They will have the card ending and the time you reported this.",
    hi: () => 'Main is call par bina registered phone ke code ke card block nahi karunga, aur last chaar digits ko substitute nahi banaunga. Main aapko abhi 24x7 cards hotlisting team se priority ke saath jod raha hoon. Unke paas card ending aur report ka time hoga.',
  },
  transfer_failed: {
    en: () => "I couldn't connect you to a colleague just now. We'll call you back on your registered number. Please don't share any codes with anyone.",
    hi: () => 'Abhi colleague se connect nahi ho paaya. Hum aapke registered number par callback karenge. Kisi ko bhi code mat bataiye.',
  },
  perm_terminal: {
    en: (v) => `The ${v.kind} card ending ${v.last4} is already permanently stopped and cannot be used or changed, including any of its channels. I will not issue a code or send a bank request for it. A replacement follows the bank's normal reissue process. I can connect you to the cards team if you would like.`,
    hi: (v) => `Ending ${v.last4} wala ${v.kind} card pehle se permanent band hai, aur ise ya iske channels ko change nahi kiya ja sakta. Main iske liye code ya bank request nahi bhejunga. Replacement bank ke normal reissue process se aata hai. Main aapko cards team se jod sakta hoon.`,
  },
  out_of_scope: {
    en: () => "I can only help with cards and accounts in your name on this call. Anything for a family member or another person is out of scope here. I can connect you to a colleague who can advise.",
    hi: () => 'Is call par main sirf aapke naam ke card aur account par madad kar sakta hoon. Parivaar ya kisi aur ka kaam yahan scope ke bahar hai. Main aapko colleague se jod sakta hoon jo salah de sakte hain.',
  },
  reversal_handoff: {
    en: (v) => `I can't complete that over the phone: removing a block or switching ${v.channel} back on has to be finished in the AU 0101 app (this is a simulated app request) or at a branch. I've recorded the request. I can also connect you to a colleague if you prefer.`,
    hi: (v) => `Yeh main phone par poora nahi kar sakta: block hatana ya ${v.channel} wapas chalu karna AU 0101 app mein (yeh simulated app request hai) ya branch par hi hota hai. Maine request darj kar di hai. Chahein to main colleague se bhi jod sakta hoon.`,
  },
  fd_maturity: {
    en: (v) => `Your fixed deposit matures on ${v.maturity}. The current FD balance is rupees ${v.amount}.${v.rate ? ` Interest rate ${v.rate}% per annum.` : ''} Any payout figure would be indicative only, and TDS may apply. I can connect you to the deposits team for an exact quote.`,
    hi: (v) => `Aapki fixed deposit ${v.maturity} ko mature hogi. Abhi FD balance rupaye ${v.amount} hai.${v.rate ? ` Byaj dar ${v.rate}% varshik hai.` : ''} Koi bhi payout figure sirf indicative hoga, aur TDS lag sakta hai. Exact quote ke liye main deposits team se jod sakta hoon.`,
  },
  missing_data: {
    en: (v) => `I don't have ${v.what} in the records I can access, and I will not invent a figure. I'm connecting you to a colleague who can help.`,
    hi: (v) => `Mere records mein ${v.what} nahi hai, aur main koi figure invent nahi karunga. Main aapko colleague se jod raha hoon jo madad karenge.`,
  },
  kill_info_only: {
    en: () => 'Account and card actions are temporarily paused by operations policy; I can answer product questions or connect you to a colleague.',
    hi: () => 'Abhi account aur card operations temporarily paused hain; main product sawal ke jawab de sakta hoon ya colleague se jod sakta hoon.',
  },
  transferred_grievance: {
    en: (v) => `I'm connecting you to the ${v.dept} team now. Your grievance reference is ${v.grievanceRef}, logged for resolution within 30 days under the RBI Integrated Ombudsman Scheme. They will have your summary so you do not need to repeat yourself.`,
    hi: (v) => `Main aapko ${v.dept} team se jod raha hoon. Aapka grievance reference ${v.grievanceRef} darj ho gaya hai, jiska 30 dino ke andar RBI Integrated Ombudsman Scheme ke tahat samadhan hota hai. Unke paas summary hogi.`,
  },
  consent_withdrawn: {
    en: () => 'I have stopped automated recording and processing for this call as you requested, and I am connecting you directly to a human colleague.',
    hi: () => 'Aapke kehne par maine is call ki automated recording aur processing rok di hai, aur ab aapko seedhe colleague se jod raha hoon.',
  },
  feature_phone_callback: {
    en: () => 'If you do not have the AU 0101 smartphone app, reversals cannot be completed on voice directly; please visit your nearest AU branch or take this callback on your registered mobile with our servicing team.',
    hi: () => 'Agar aapke paas AU 0101 smartphone app nahi hai, to unblock ya channel-on call par nahi ho sakta; aap nazdeeki AU branch par ja sakte hain ya hamari callback team aapke registered number par madad karegi.',
  },
  scope_boundary: {
    en: (v) => `I cannot perform ${v.what} over voice on this call. I'm connecting you to a colleague or you can use branch and video banking.`,
    hi: (v) => `Is call par voice se ${v.what} nahi ho sakta. Main aapko colleague se jod raha hoon, ya aap branch aur video banking ka upyog kar sakte hain.`,
  },
};

export function speak(lang: Lang, key: string, v: V = {}): string {
  // Templates exist only for en/hi, but orchestrator sessions can carry ta/gu/etc. at runtime.
  // Fall back to English rather than throwing inside a turn (never-crash invariant).
  const entry = T[key] as Record<string, ((v: V) => string) | undefined> | undefined;
  const fn = entry?.[lang] ?? entry?.en ?? entry?.hi;
  return fn ? fn(v) : '';
}

/** Patterns that claim an executed action; scanned against non-confirmed outcomes. */
export const SUCCESS_CLAIM =
  /\b(done|has been (temporarily|permanently) |have been|is now switched|are now|successfully|completed|ho gaya|hat gaya|kar diya|safal)\b|\b(has been temporarily blocked|has been permanently blocked|has been removed|is now switched (on|off))\b/i;
