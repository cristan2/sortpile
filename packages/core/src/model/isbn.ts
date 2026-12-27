// ISBNs (SPEC §5.5.4): both forms of one number, as the ISBN-13 that queries and cache keys use.

const ISBN_10 = /^\d{9}[\dX]$/;
const ISBN_13 = /^97[89]\d{10}$/;
/** What turns an ISBN-10 into an ISBN-13, before its new check digit. */
const ISBN_10_PREFIX = "978";
/** The check digit that stands for 10 in an ISBN-10. */
const ISBN_10_TEN = "X";
const ISBN_10_MODULUS = 11;
const ISBN_13_MODULUS = 10;
/** The weight of every second digit of an ISBN-13. */
const ISBN_13_WEIGHT = 3;

/**
 * An ISBN-10 or ISBN-13 as an ISBN-13 with no hyphens or spaces, or undefined when it isn't one or its
 * check digit is wrong: Open Library holds invalid ISBNs, and answers a real book for them.
 */
export function isbn13Of(text: string): string | undefined {
  const isbn = text.replace(/[\s-]/g, "").toUpperCase();
  if (ISBN_13.test(isbn))
    return checkDigit13(isbn) === isbn.at(-1) ? isbn : undefined;
  if (!ISBN_10.test(isbn) || !isIsbn10(isbn)) return undefined;
  const digits = ISBN_10_PREFIX + isbn.slice(0, -1);
  return digits + checkDigit13(digits);
}

/** The check digit of an ISBN-13's first twelve digits; a thirteenth is ignored. */
function checkDigit13(isbn: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++)
    sum += Number(isbn[i]) * (i % 2 === 0 ? 1 : ISBN_13_WEIGHT);
  return String((ISBN_13_MODULUS - (sum % ISBN_13_MODULUS)) % ISBN_13_MODULUS);
}

function isIsbn10(isbn: string): boolean {
  let sum = 0;
  for (let i = 0; i < isbn.length; i++) {
    const digit = isbn[i] === ISBN_10_TEN ? 10 : Number(isbn[i]);
    sum += digit * (isbn.length - i);
  }
  return sum % ISBN_10_MODULUS === 0;
}
