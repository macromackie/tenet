export const realClient = {
  send: async (to: string, body: string) => {
    await fetch('https://mail.example.test/send', { body, method: 'POST', headers: { to } });
  },
};
