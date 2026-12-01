/**
 * The declared verb list of the naming contract: the words a function name may start with, besides
 * a predicate prefix, `new`, `into`, `from` and `as`. `to`, `try` and `with` join it for Rust's own
 * conversion and builder names. The rest is the house list of
 * `.config/lint/code-clarity/ast-grep/verbs.txt`, which leaves out `get`, `fetch` and `load` because the clause
 * on reading values names `read` as the one verb for it.
 */
export const VERBS = new Set(`
abort accept acquire add admit advance aggregate allocate allow answer append apply approve archive arm assert assess assign attach audit authenticate authorize await
backfill begin bind block build bump
calculate call can cancel capture change check choose claim classify clean clear clip close collect combine commit compare compile complete compose compress compute configure confirm connect consume continue convert copy count create
decide declare decode decrypt deduplicate define delete deliver deny deploy derive describe detach detect diagnose diff disable discard discover dismiss dispatch dispose download drain draw drop
edit emit enable encode encrypt end enforce enqueue enroll ensure enter escape estimate evaluate exchange exclude execute exit expand expect expire explain export expose extend extract
fail feed fill filter find finish flush focus fold follow force format forward freeze generate grade grant group guard handle has hash hide hold
identify ignore import include increment index infer ingest initialize insert inspect install invoke is issue join judge keep kill
label launch lease leave limit link list listen lock log look make map mark mask match measure merge migrate mint mock mount move
name navigate needs normalize notify observe obtain on open order
pack page paginate parse patch pause pick pin place plan poll post prepare present preserve print probe process produce promote prompt protect provide provision prune publish pull push put
qualify query queue quote
raise rank read reap rebuild receive recheck reconcile record recover redact redeem redirect reduce refresh refund refuse register reject release reload remember remove rename render renew reopen repair repeat replace replay reply report request require reserve reset resolve respond restart restore resume retain retry return reveal review revoke rotate route run
sample save scale scan schedule score seal search seed select send serialize serve set settle share ship should show sign signal simulate skip sleep slice sort spawn split start stop store stream strip submit subscribe sum summarize supply suspend sync
tag take terminate test throw to toggle touch trace track transform translate trigger trim truncate try
unlabel unlock unpack unregister unset unsubscribe unwrap update upgrade upload upsert use validate vend verify view visit
wait wake walk warn was watch with wrap write yield
`.split(/\s+/u).filter((word) => word !== ''));
