import { remindBorrowers } from "../loans/reminders.ts";
import { sendMail } from "../mail/send.ts";
import { giveRefund, takePayment } from "../payments/charges.ts";
import { sweepPhotos } from "../tools/photos.ts";
import type { JobKind, Jobs } from "./jobs.ts";

/** What each kind of job does. A handler makes one attempt, and throws when it fails. */
export const handlers: { [Kind in JobKind]: (payload: Jobs[Kind]) => Promise<void> } = {
  "cards.charge": takePayment,
  "cards.refund": giveRefund,
  "loans.remind": remindBorrowers,
  "mail.send": sendMail,
  "photos.sweep": sweepPhotos,
};
