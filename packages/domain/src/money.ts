/** Amounts are stored as integer paise to avoid floating-point rounding errors. */
export type Paise = number & { readonly __brand: 'Paise' };

const AMOUNT_PATTERN = /^-?\d+(\.\d{1,2})?$/;

export function paise(value: number): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Paise must be a safe integer, received ${value}`);
  }
  return value as Paise;
}

/** Parses a rupee amount such as "1500", "1500.5" or "-25.75" into paise. */
export function parseRupees(input: string): Paise {
  const text = input.trim().replaceAll(',', '');
  if (!AMOUNT_PATTERN.test(text)) {
    throw new RangeError(`Invalid rupee amount: "${input}"`);
  }
  const negative = text.startsWith('-');
  const [whole = '0', fraction = ''] = text.replace('-', '').split('.');
  const value = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return paise(negative ? -value : value);
}

export function addPaise(...amounts: Paise[]): Paise {
  return paise(amounts.reduce<number>((total, amount) => total + amount, 0));
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});

export function formatINR(amount: Paise): string {
  return inrFormatter.format(amount / 100);
}

/** Formats a plain paise number, e.g. an amount received from the API. */
export function formatPaise(amount: number): string {
  return inrFormatter.format(amount / 100);
}

/** Parses rupees typed by a user; blank is zero, anything unparseable is NaN. */
export function rupeesToPaise(input: string): number {
  if (!input.trim()) return 0;
  try {
    return parseRupees(input);
  } catch {
    return Number.NaN;
  }
}
