export function send({ msg }: { msg: string }): string {
  try {
    return msg.trim();
  } catch (err) {
    throw new Error('send failed', { cause: err });
  }
}
