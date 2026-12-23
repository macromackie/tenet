import { callService } from "../outbound.ts";

export type Message = {
  to: string;
  subject: string;
  text: string;
};

export async function sendMail(message: Message): Promise<void> {
  await callService("mail", "/messages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(message),
  });
}
