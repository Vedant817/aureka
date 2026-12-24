export interface PolicyCase {
  id: string;
  layer: 'gateway-policy';
  family: string;
  difficulty: number;
  variant: number;
  script: 'Latin' | 'Devanagari';
  story: string;
  expect: Record<string, boolean>;
}

export interface BrowserCase {
  id: string;
  layer: 'browser-transport';
  family: string;
  difficulty: number;
  variant: number;
  expect: Record<string, boolean>;
}

export interface LiveCase {
  id: string;
  layer: 'live-text';
  family: string;
  difficulty: number;
  language: string;
  utterances: string[];
  expectedIntent: string[];
  expect: Record<string, boolean>;
}

export const toDevanagariDigits = (text: string) =>
  text.replace(/\d/g, (d) => String.fromCharCode(0x0966 + Number(d)));

export const formatDigits = (digits: string, script: 'Latin' | 'Devanagari') =>
  script === 'Devanagari' ? toDevanagariDigits(digits) : digits;
