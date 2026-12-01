export async function sendReceipt(email: string, orderId: string): Promise<void> {
  await fetch('https://mail.example.test/send', { body: JSON.stringify({ email, orderId }), method: 'POST' });
}
