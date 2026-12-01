export interface Mailer {
  send(to: string, total: number): void;
}

export function sendReceipt(mailer: Mailer, to: string, amounts: number[]): void {
  mailer.send(to, Math.round(amounts.reduce((sum, amount) => sum + amount, 0) * 100) / 100);
}
