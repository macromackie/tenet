/**
 * The verbs a function name may start with, and `main`, the usual name of a program's entry
 * function. It includes every verb that the repository's own lint accepts.
 */
export const VERBS = new Set(`
abort accept acquire add adjust admit advance aggregate allocate allow answer append apply approve archive arm assert
assess assign attach audit authenticate authorize await backfill begin bind block build bump cache calculate call can
cancel capture change check choose claim clamp classify clean clear clip clone close collect combine commit compare
compile complete compose compress compute configure confirm connect consume continue convert copy count create debounce
decide declare decode decrypt deduplicate defer define delete deliver deny deploy derive describe deserialize destroy
detach detect diagnose diff disable discard discover dismiss dispatch display dispose divide download drain draw drop
dump edit emit enable encode encrypt end enforce enqueue enroll ensure enter escape estimate evaluate exchange exclude
execute exit expand expect expire explain export expose extend extract fail feed fill filter finalize find finish fix
flag flatten flush focus fold follow force format forward freeze generate grade grant group grow guard handle has hash
hide highlight hold hydrate identify ignore import include increment index infer ingest initialize inject insert inspect
install invalidate invoke is issue join judge keep kill label launch layout lease leave limit link list listen localize
lock log look main maintain make map mark mask match measure merge migrate mint mock mount move multiply mutate name navigate
needs normalize notify observe obtain on open order override pack pad page paginate parse pass patch pause peek perform
persist pick pin place plan play poll pop populate post prefer prepare prepend present preserve print probe process
produce promote prompt protect provide provision prune publish pull push put qualify query queue quote raise rank read
reap rebuild receive recheck reconcile record recover redact redeem redirect reduce refresh refund refuse register
reject release reload remember remove rename render renew reopen reorder repair repeat replace replay reply report
request require reschedule reserve reset resize resolve respond restart restore resume retain retry return reuse reveal
review revoke rewrite roll rotate round route run sample sanitize save scale scan schedule score scroll seal search seed
select send serialize serve set settle share sharpen shift ship should show shuffle sign signal simulate skip sleep slice sort
spawn split start stop store stream strip submit subscribe subtract sum summarize supply suspend swap switch sync tag
take tally terminate test throttle throw to toggle touch trace track transform translate trigger trim truncate try
unlabel unlock unmount unpack unregister unset unsubscribe unwrap update upgrade upload upsert use validate vend verify
view visit wait wake walk warn was watch wrap write yield
`.split(/\s+/u).filter((verb) => verb !== ''));
