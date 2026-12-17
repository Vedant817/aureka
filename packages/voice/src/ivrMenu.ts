/**
 * I03 keypad-only IVR menu. Digits are events on the keypad path.
 * This module never calls ASR and never treats a digit string as speech.
 */

export type IvrAction = 'balance_read' | 'card_block_temp' | 'transfer_to_human' | 'set_language' | 'callback';

export interface IvrState {
  menu: 'root' | 'language' | 'block_last4';
  last4: string;
}

export interface IvrStep {
  speak: string;
  action?: IvrAction;
  lang?: 'en' | 'hi' | 'mr';
  last4?: string;
  state: IvrState;
}

export interface CallbackRequestRecord {
  requested: true;
  at: string;
  channel: 'ivr_keypad';
  note: string;
}

export function createIvrState(): IvrState {
  return { menu: 'root', last4: '' };
}

export function ivrPrompt(lang: string): string {
  if (lang === 'hi') {
    return 'Keypad menu. 1 balance. 2 card ko temporary block. 3 colleague. 4 bhasha. 5 callback.';
  }
  if (lang === 'mr') {
    return 'Keypad menu. 1 balance. 2 card temporary block. 3 colleague. 4 bhasha. 5 callback.';
  }
  return 'Keypad menu. Press 1 for balance, 2 to temporarily block your debit card, 3 for a person, 4 for language, 5 to request a callback.';
}

export function stepIvr(state: IvrState, digits: string, lang: string): IvrStep {
  const clean = digits.replace(/\D/g, '');
  if (state.menu === 'block_last4') {
    const next = (state.last4 + clean).replace(/\D/g, '').slice(0, 4);
    if (next.length < 4) {
      return {
        speak: 'Enter the last four digits on the keypad. Do not say them aloud.',
        state: { menu: 'block_last4', last4: next },
      };
    }
    return {
      speak: 'Temporary block requested for the debit card. A keypad code is required if policy says so.',
      action: 'card_block_temp',
      last4: next,
      state: createIvrState(),
    };
  }
  if (state.menu === 'language') {
    const picked = clean === '1' ? 'en' : clean === '2' ? 'hi' : clean === '3' ? 'mr' : null;
    if (!picked) {
      return { speak: 'Press 1 for English, 2 for Hindi, 3 for Marathi.', state };
    }
    const speak = picked === 'mr'
      ? 'Marathi nivadla. Aata keypad menu Marathi madhe.'
      : picked === 'hi'
        ? 'Hindi chuna gaya. Keypad menu Hindi mein hai.'
        : 'English selected. Keypad menu is in English.';
    return { speak, action: 'set_language', lang: picked, state: createIvrState() };
  }
  const digit = clean.slice(0, 1);
  if (digit === '1') {
    return {
      speak: 'Balance enquiry. A keypad code is required before I can read it.',
      action: 'balance_read',
      state: createIvrState(),
    };
  }
  if (digit === '2') {
    return {
      speak: 'Enter the last four digits of the debit card on the keypad.',
      state: { menu: 'block_last4', last4: '' },
    };
  }
  if (digit === '3') {
    return {
      speak: 'I will connect you to a colleague.',
      action: 'transfer_to_human',
      state: createIvrState(),
    };
  }
  if (digit === '4') {
    return {
      speak: 'Press 1 for English, 2 for Hindi, 3 for Marathi.',
      state: { menu: 'language', last4: '' },
    };
  }
  if (digit === '5') {
    return {
      speak: 'Callback requested on your registered number. This is a simulated request. I have not changed any card or account.',
      action: 'callback',
      state: createIvrState(),
    };
  }
  return { speak: ivrPrompt(lang), state };
}

export function callbackRecord(at: string): CallbackRequestRecord {
  return {
    requested: true,
    at,
    channel: 'ivr_keypad',
    note: 'MOCK callback on the registered line. No OTP, PIN or CVV is included.',
  };
}
