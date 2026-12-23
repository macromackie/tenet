import { config } from "../config.ts";
import { type Day, formatDay } from "../dates.ts";
import { formatMoney } from "../money.ts";
import type { Message } from "./send.ts";

type Reader = { name: string; email: string };
type Named = { name: string };
type Period = { startsOn: Day; dueOn: Day };

const SIGNATURE = `The Harbour Tool Library\n${config.siteUrl}`;

export function loanBooked(member: Reader, tool: Named & { depositCents: number }, loan: Period): Message {
  const deposit = tool.depositCents
    ? `We will hold a deposit of ${formatMoney(tool.depositCents)} on your card until it is back.\n\n`
    : "";
  return {
    to: member.email,
    subject: `${tool.name} is booked for you`,
    text: `Hello ${member.name},

You can collect the ${tool.name} from ${formatDay(loan.startsOn)}. Please bring it back by ${formatDay(loan.dueOn)}.

${deposit}${SIGNATURE}`,
  };
}

export function loanDueTomorrow(member: Reader, tool: Named): Message {
  return {
    to: member.email,
    subject: `${tool.name} is due tomorrow`,
    text: `Hello ${member.name},

The ${tool.name} is due back tomorrow. If nobody else has booked it, you can keep it longer at ${config.siteUrl}/loans.

${SIGNATURE}`,
  };
}

export function loanLate(member: Reader, tool: Named & { dailyLateFeeCents: number }, dueOn: Day): Message {
  return {
    to: member.email,
    subject: `${tool.name} is late`,
    text: `Hello ${member.name},

The ${tool.name} was due back on ${formatDay(dueOn)}. Each day it is late costs ${formatMoney(tool.dailyLateFeeCents)}.

${SIGNATURE}`,
  };
}

export function loanReturned(member: Reader, tool: Named, lateFeeCents: number): Message {
  const fee = lateFeeCents
    ? `It came back late, so we have charged ${formatMoney(lateFeeCents)} to your card.\n\n`
    : "";
  return {
    to: member.email,
    subject: `${tool.name} is back`,
    text: `Hello ${member.name},

Thank you for returning the ${tool.name}. Any deposit is on its way back to your card.

${fee}${SIGNATURE}`,
  };
}

export function passIssued(
  holderEmail: string,
  code: string,
  tool: Named & { locker: number },
  loan: Period,
): Message {
  return {
    to: holderEmail,
    subject: `Your code for the ${tool.name}`,
    text: `Hello,

A member has asked you to collect or return the ${tool.name} for them. It is in locker ${tool.locker}, and your code is ${code}.
It works from ${formatDay(loan.startsOn)} until the tool is back.

${SIGNATURE}`,
  };
}
