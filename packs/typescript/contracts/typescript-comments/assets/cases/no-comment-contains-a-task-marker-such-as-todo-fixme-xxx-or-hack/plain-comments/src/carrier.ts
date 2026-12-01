// Hackney is the carrier code the warehouse prints on labels.
export const CARRIER = 'HACKNEY';

export function labelFor(code: string): string {
  // Unknown codes fall back to the default carrier so labels still print.
  return code === CARRIER ? code : 'DEFAULT';
}
