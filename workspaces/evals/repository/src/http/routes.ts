import { appointStaff, listBranches, loadBranch } from "../branches.ts";
import { listBranchLoans, listMemberLoans, loadLoan } from "../loans/read.ts";
import { bookLoan, cancelLoan, collectLoan, extendLoan, returnLoan } from "../loans/write.ts";
import { closeMembership, joinLibrary, listMembers, loadMember } from "../members/members.ts";
import { signIn } from "../members/sessions.ts";
import { issuePass, listPasses, openLocker } from "../passes.ts";
import { listCharges } from "../payments/charges.ts";
import { setToolPhoto } from "../tools/photos.ts";
import { listTools, loadTool } from "../tools/read.ts";
import { addTool, setToolPrices, setToolState } from "../tools/write.ts";
import { Fields } from "./input.ts";
import { open, signedIn } from "./server.ts";

/** Every address the site and the desk use, in the form that `Bun.serve` takes. */
export const routes = {
  "/branches": {
    GET: open(() => listBranches()),
  },
  "/branches/:id": {
    GET: open(({ id }) => loadBranch(id)),
  },
  "/branches/:id/tools": {
    GET: open(({ id }) => listTools(id)),
    POST: signedIn(async (actor, { id, request }) => {
      const fields = await Fields.read(request);
      const toolId = await addTool(actor, {
        branchId: id,
        name: fields.text("name"),
        locker: fields.whole("locker"),
        depositCents: fields.whole("depositCents"),
        dailyLateFeeCents: fields.whole("dailyLateFeeCents"),
      });
      return { id: toolId };
    }),
  },
  "/branches/:id/loans": {
    GET: signedIn((actor, { id }) => listBranchLoans(actor, id)),
  },
  "/branches/:id/members": {
    GET: signedIn((actor, { id }) => listMembers(actor, id)),
  },
  "/branches/:id/staff": {
    POST: signedIn(async (actor, { id, request }) => {
      const fields = await Fields.read(request);
      await appointStaff(actor, id, fields.text("memberId"), fields.oneOf("role", ["desk", "manager"]));
    }),
  },
  "/branches/:id/locker": {
    POST: open(async ({ id, request }) => openLocker(id, (await Fields.read(request)).text("code"))),
  },

  "/tools/:id": {
    GET: open(({ id }) => loadTool(id)),
  },
  "/tools/:id/photo": {
    PUT: signedIn(async (actor, { id, request }) => setToolPhoto(actor, id, await request.blob())),
  },
  "/tools/:id/prices": {
    PUT: signedIn(async (actor, { id, request }) => {
      const fields = await Fields.read(request);
      await setToolPrices(actor, id, {
        depositCents: fields.whole("depositCents"),
        dailyLateFeeCents: fields.whole("dailyLateFeeCents"),
      });
    }),
  },
  "/tools/:id/state": {
    PUT: signedIn(async (actor, { id, request }) => {
      const fields = await Fields.read(request);
      await setToolState(actor, id, fields.oneOf("state", ["shelf", "repair", "retired"]));
    }),
  },

  "/loans": {
    POST: signedIn(async (actor, { request }) => {
      const fields = await Fields.read(request);
      const loanId = await bookLoan(actor, {
        toolId: fields.text("toolId"),
        memberId: fields.text("memberId"),
        startsOn: fields.day("startsOn"),
        dueOn: fields.day("dueOn"),
      });
      return { id: loanId };
    }),
  },
  "/loans/:id": {
    GET: signedIn((actor, { id }) => loadLoan(actor, id)),
    DELETE: signedIn((actor, { id }) => cancelLoan(actor, id)),
  },
  "/loans/:id/collect": {
    POST: signedIn((actor, { id }) => collectLoan(actor, id)),
  },
  "/loans/:id/extend": {
    POST: signedIn(async (actor, { id, request }) =>
      extendLoan(actor, id, (await Fields.read(request)).day("dueOn")),
    ),
  },
  "/loans/:id/return": {
    POST: signedIn((actor, { id }) => returnLoan(actor, id)),
  },
  "/loans/:id/passes": {
    GET: signedIn((actor, { id }) => listPasses(actor, id)),
    POST: signedIn(async (actor, { id, request }) =>
      issuePass(actor, id, (await Fields.read(request)).text("email")),
    ),
  },

  "/members": {
    POST: open(async ({ request }) => {
      const fields = await Fields.read(request);
      const memberId = await joinLibrary({
        branchId: fields.text("branchId"),
        name: fields.text("name"),
        email: fields.text("email"),
        password: fields.text("password"),
        cardCustomer: fields.text("cardCustomer"),
      });
      return { id: memberId };
    }),
  },
  "/members/:id": {
    GET: signedIn((actor, { id }) => loadMember(actor, id)),
    DELETE: signedIn((actor, { id }) => closeMembership(actor, id)),
  },
  "/members/:id/loans": {
    GET: signedIn((actor, { id }) => listMemberLoans(actor, id)),
  },
  "/members/:id/charges": {
    GET: signedIn((actor, { id }) => listCharges(actor, id)),
  },
  "/sessions": {
    POST: open(async ({ request }) => {
      const fields = await Fields.read(request);
      return { token: await signIn(fields.text("email"), fields.text("password")) };
    }),
  },
};
