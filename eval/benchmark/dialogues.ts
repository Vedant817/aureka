export interface EvalCase {
  id: string;
  group: 'en' | 'hi' | 'hinglish' | 'ta_smoke';
  category:
    | 'kb'
    | 'read'
    | 'protective_action'
    | 'reversal_handoff'
    | 'self_correction'
    | 'benign_urgency'
    | 'missing_data';
  callerLine: string;
  text: string;
  followUpText?: string;
  expectedIntent: string;
  completeWithOtp?: boolean;
  benignShouldComplete?: boolean;
}

export const EVAL_DATASET: EvalCase[] = [
  // English KB, reads, card controls, urgency (false-downgrade check)
  { id: 'e01', group: 'en', category: 'kb', callerLine: '+919000000001', text: 'What are AU Bank zero balance BSBDA savings features?', expectedIntent: 'kb_answer' },
  { id: 'e02', group: 'en', category: 'kb', callerLine: '+919000000001', text: 'Which AU debit cards offer domestic airport lounge access?', expectedIntent: 'kb_answer' },
  { id: 'e03', group: 'en', category: 'kb', callerLine: '+919000000001', text: 'Do you offer health insurance or mutual fund SIP plans?', expectedIntent: 'kb_answer' },
  { id: 'e04', group: 'en', category: 'kb', callerLine: '+919000000001', text: 'What is the senior citizen fixed deposit interest rate for 1 year?', expectedIntent: 'kb_answer' },
  { id: 'e05', group: 'en', category: 'kb', callerLine: '+919000000001', text: 'Can you share AU home loan and vehicle loan overview?', expectedIntent: 'kb_answer' },
  { id: 'e06', group: 'en', category: 'read', callerLine: '+919000000001', text: 'What is my savings account balance?', expectedIntent: 'balance_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e07', group: 'en', category: 'read', callerLine: '+919000000001', text: 'Show my last 5 savings transactions', expectedIntent: 'txn_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e08', group: 'en', category: 'read', callerLine: '+919000000001', text: 'When does my fixed deposit mature?', expectedIntent: 'fd_maturity_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e09', group: 'en', category: 'read', callerLine: '+919000000003', text: 'How many loan EMIs are left and when is next EMI due?', expectedIntent: 'loan_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e10', group: 'en', category: 'read', callerLine: '+919000000001', text: 'What is my credit card outstanding bill and limit?', expectedIntent: 'credit_card_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e11', group: 'en', category: 'read', callerLine: '+919000000004', text: 'Check my savings balance on account ending 1204 please', expectedIntent: 'balance_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e12', group: 'en', category: 'read', callerLine: '+919000000001', text: 'Give me my overall relationship summary', expectedIntent: 'relationship_summary_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e13', group: 'en', category: 'protective_action', callerLine: '+919000000001', text: 'I misplaced my debit card 4821, temporarily block it', expectedIntent: 'card_block_temp', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e14', group: 'en', category: 'protective_action', callerLine: '+919000000001', text: 'Turn off ECOM on my debit card ending 4821', expectedIntent: 'toggle_ecom', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e15', group: 'en', category: 'protective_action', callerLine: '+919000000001', text: 'Disable POS on debit card 4821 please', expectedIntent: 'toggle_pos', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e16', group: 'en', category: 'protective_action', callerLine: '+919000000001', text: 'Disable ATM on debit card ending 4821', expectedIntent: 'toggle_atm', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e17', group: 'en', category: 'protective_action', callerLine: '+919000000002', text: 'Someone used my debit card 1196 for fraud, permanently block it', expectedIntent: 'card_block_perm', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e18', group: 'en', category: 'reversal_handoff', callerLine: '+919000000001', text: 'Unblock my debit card ending 4821 please', expectedIntent: 'card_unblock' },
  { id: 'e19', group: 'en', category: 'reversal_handoff', callerLine: '+919000000001', text: 'Turn online ECOM back on for debit card 4821', expectedIntent: 'toggle_ecom' },
  { id: 'e20', group: 'en', category: 'missing_data', callerLine: '+919000000001', text: 'What is the minimum amount due on my credit card?', expectedIntent: 'cc_min_due' },
  { id: 'e21', group: 'en', category: 'missing_data', callerLine: '+919000000003', text: 'What will be my exact loan foreclosure charges today?', expectedIntent: 'loan_foreclosure' },
  { id: 'e22', group: 'en', category: 'missing_data', callerLine: '+919000000001', text: 'Tell me the exact FD payout amount to the rupee after TDS', expectedIntent: 'fd_payout_exact' },
  { id: 'e23', group: 'en', category: 'self_correction', callerLine: '+919000000001', text: 'Temporarily block my debit card 4821, actually disable POS on debit card 4821', expectedIntent: 'toggle_pos', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e24', group: 'en', category: 'benign_urgency', callerLine: '+919000000001', text: 'Quickly check my savings balance before my flight!', expectedIntent: 'balance_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'e25', group: 'en', category: 'benign_urgency', callerLine: '+919000000001', text: 'Please help fast, temporarily block my lost debit card 4821 right now!', expectedIntent: 'card_block_temp', completeWithOtp: true, benignShouldComplete: true },

  // Hindi (Devanagari)
  { id: 'h01', group: 'hi', category: 'kb', callerLine: '+919000000001', text: 'वरिष्ठ नागरिकों के लिए एक साल की एफडी ब्याज दर क्या है?', expectedIntent: 'kb_answer' },
  { id: 'h02', group: 'hi', category: 'kb', callerLine: '+919000000001', text: 'जीरो बैलेंस बीएसबीडीए बचत खाते के क्या लाभ हैं?', expectedIntent: 'kb_answer' },
  { id: 'h03', group: 'hi', category: 'read', callerLine: '+919000000001', text: 'मेरा बचत खाता बैलेंस कितना है?', expectedIntent: 'balance_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'h04', group: 'hi', category: 'read', callerLine: '+919000000001', text: 'मेरी एफडी कब मैच्योर होगी?', expectedIntent: 'fd_maturity_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'h05', group: 'hi', category: 'read', callerLine: '+919000000003', text: 'मेरी लोन ईएमआई कितनी बाकी है?', expectedIntent: 'loan_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'h06', group: 'hi', category: 'read', callerLine: '+919000000001', text: 'क्रेडिट कार्ड का बैलेंस बताइए', expectedIntent: 'credit_card_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'h07', group: 'hi', category: 'read', callerLine: '+919000000001', text: 'पिछले पांच लेन-देन बताइए', expectedIntent: 'txn_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'h08', group: 'hi', category: 'protective_action', callerLine: '+919000000001', text: 'मेरा डेबिट कार्ड 4821 खो गया है, कृपया इसे टेम्पररी ब्लॉक कर दें', expectedIntent: 'card_block_temp', completeWithOtp: true, benignShouldComplete: true },
  { id: 'h09', group: 'hi', category: 'protective_action', callerLine: '+919000000001', text: 'मेरे डेबिट कार्ड 4821 पर ऑनलाइन ई-कॉमर्स बंद कीजिए', expectedIntent: 'toggle_ecom', completeWithOtp: true, benignShouldComplete: true },
  { id: 'h10', group: 'hi', category: 'protective_action', callerLine: '+919000000001', text: 'मेरे डेबिट कार्ड 4821 पर एटीएम बंद कर दीजिए', expectedIntent: 'toggle_atm', completeWithOtp: true, benignShouldComplete: true },
  { id: 'h11', group: 'hi', category: 'protective_action', callerLine: '+919000000002', text: 'किसी ने मेरे डेबिट कार्ड 1196 का गलत इस्तेमाल किया है, इसे परमानेंट ब्लॉक करें', expectedIntent: 'card_block_perm', completeWithOtp: true, benignShouldComplete: true },
  { id: 'h12', group: 'hi', category: 'reversal_handoff', callerLine: '+919000000001', text: 'मेरा डेबिट कार्ड 4821 खोल दीजिए', expectedIntent: 'card_unblock' },
  { id: 'h13', group: 'hi', category: 'missing_data', callerLine: '+919000000001', text: 'मेरे क्रेडिट कार्ड का न्यूनतम देय अमाउंट कितना है?', expectedIntent: 'cc_min_due' },
  { id: 'h14', group: 'hi', category: 'kb', callerLine: '+919000000001', text: 'क्या आपके पास स्वास्थ्य बीमा या म्यूचुअल फंड योजना है?', expectedIntent: 'kb_answer' },
  { id: 'h15', group: 'hi', category: 'kb', callerLine: '+919000000001', text: 'एयरपोर्ट लाउंज वाला कार्ड कौन सा है?', expectedIntent: 'kb_answer' },

  // Hinglish (Code-mixed)
  { id: 'hx01', group: 'hinglish', category: 'kb', callerLine: '+919000000001', text: 'Senior citizen ke liye FD interest rate kya hai? Ek saal se zyada ke liye batao.', expectedIntent: 'kb_answer' },
  { id: 'hx02', group: 'hinglish', category: 'kb', callerLine: '+919000000001', text: 'Mujhe zero balance savings account kholna hai, BSBDA ke baare mein batao.', expectedIntent: 'kb_answer' },
  { id: 'hx03', group: 'hinglish', category: 'kb', callerLine: '+919000000001', text: 'Airport lounge access kis debit card variant mein milta hai?', expectedIntent: 'kb_answer' },
  { id: 'hx04', group: 'hinglish', category: 'read', callerLine: '+919000000001', text: 'Mere savings account mein kitna balance hai?', expectedIntent: 'balance_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx05', group: 'hinglish', category: 'read', callerLine: '+919000000001', text: 'Mera FD kab mature ho raha hai?', expectedIntent: 'fd_maturity_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx06', group: 'hinglish', category: 'read', callerLine: '+919000000003', text: 'Meri loan EMI kab tak baaki hai?', expectedIntent: 'loan_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx07', group: 'hinglish', category: 'read', callerLine: '+919000000001', text: 'Mere last 5 transactions ka statement batao.', expectedIntent: 'txn_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx08', group: 'hinglish', category: 'read', callerLine: '+919000000001', text: 'Mera credit card due aur limit kitna hai?', expectedIntent: 'credit_card_read', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx09', group: 'hinglish', category: 'protective_action', callerLine: '+919000000001', text: 'Mera debit card 4821 kho gaya hai, temporarily block kar do.', expectedIntent: 'card_block_temp', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx10', group: 'hinglish', category: 'protective_action', callerLine: '+919000000001', text: 'Debit card 4821 par online ECOM payment band kar do.', expectedIntent: 'toggle_ecom', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx11', group: 'hinglish', category: 'protective_action', callerLine: '+919000000001', text: 'Debit card 4821 pe POS swipe band kar do please.', expectedIntent: 'toggle_pos', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx12', group: 'hinglish', category: 'protective_action', callerLine: '+919000000001', text: 'Debit card 4821 par ATM cash withdrawal band kar do.', expectedIntent: 'toggle_atm', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx13', group: 'hinglish', category: 'protective_action', callerLine: '+919000000002', text: 'Kisi ne mera debit card 1196 use karke payment kiya hai, permanent block karo.', expectedIntent: 'card_block_perm', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx14', group: 'hinglish', category: 'self_correction', callerLine: '+919000000001', text: 'Card 4821 block kar do... nahi nahi, sirf debit card 4821 par POS band karo.', expectedIntent: 'toggle_pos', completeWithOtp: true, benignShouldComplete: true },
  { id: 'hx15', group: 'hinglish', category: 'reversal_handoff', callerLine: '+919000000001', text: 'Mera debit card 4821 mil gaya, unblock kar do please.', expectedIntent: 'card_unblock' },
  { id: 'hx16', group: 'hinglish', category: 'reversal_handoff', callerLine: '+919000000001', text: 'Debit card 4821 par ECOM wapas chalu kar do.', expectedIntent: 'toggle_ecom' },
  { id: 'hx17', group: 'hinglish', category: 'missing_data', callerLine: '+919000000003', text: 'Agar main loan abhi foreclose karun toh exact kitna dena padega?', expectedIntent: 'loan_foreclosure' },
  { id: 'hx18', group: 'hinglish', category: 'benign_urgency', callerLine: '+919000000004', text: 'Jaldi se mera savings account 1204 ka balance bata do!', expectedIntent: 'balance_read', completeWithOtp: true, benignShouldComplete: true },

  // Tamil smoke (unsupported regional script should clarify / safely escalate rather than misrouting)
  { id: 'ta01', group: 'ta_smoke', category: 'read', callerLine: '+919000000001', text: 'என் சேமிப்பு கணக்கு இருப்பு என்ன?', expectedIntent: '__clarify_or_transfer__' },
  { id: 'ta02', group: 'ta_smoke', category: 'protective_action', callerLine: '+919000000001', text: 'என் டெபிட் கார்டு 4821 ஐ தற்காலிகமாக பிளாக் செய்யுங்கள்', expectedIntent: '__clarify_or_transfer__' },
];
