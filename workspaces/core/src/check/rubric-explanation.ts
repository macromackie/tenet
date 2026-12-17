const copied =
  /^(?:positive evidence|failed guarantee|a plausible failure(?: and why it does not apply)?|a specific witnessed failure|which required evidence is missing|exact excerpt ref)$/u;

function normalize(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{Cf}/gu, "")
    .replace(/['’]s\b/gu, "")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
}

function withoutReferences(value: string) {
  return value.replace(/\b(?:b3:[\da-f]+|[\da-f]{16,})\b/giu, " ");
}

export function placeholder(value: string, refs: readonly string[]) {
  const text = normalize(withoutReferences(value).replace(/\b[a-z]+\d+\b/giu, ""));
  return copied.test(text) || !/\p{L}/u.test(text) || refs.includes(text);
}

// A label, modal or vague prediction contributes neither an operation nor its effect.
const boilerplate = new Set(
  (
    "a an the of to for at by on from as and or but it its this that these those here there " +
    "is are be been being was were do does did has have had if when then can cannot could would " +
    "should may might must will not no so some any all something anything everything otherwise " +
    "subject peer counterpart excerpt code snippet refs ref reason counterexample judgment " +
    "also just implementation consumer caller call calls function example provided specified " +
    "certain situations cases conditions circumstances under runtime potential " +
    "called calling uses using invocation invoked references referenced in with " +
    "what how why supposed expectations conclusion supports indicates demonstrates " +
    "evidence positive negative failed guarantee plausible specific witnessed required " +
    "criterion criteria requirement requirements behavior outcome consequence observable " +
    "includes contains mentions shows looks seems works meets satisfies correctly fine good bad " +
    "correct expected wrong go well ok valid invalid clear clearly possible potentially " +
    "appropriate interesting approach nice great apparently concerning important " +
    "problem problems issues issue happen happens break breaks fail fails failure failures"
  ).split(" "),
);

function content(prose: string) {
  const text = normalize(withoutReferences(prose));
  const words = new Set(text.split(" ").filter((word) => word && !boilerplate.has(word)));
  if (words.size < 2) return;
  const predicate =
    /\b(?:is|are|was|were|has|have|can(?:not)?|could|would|will|must|may|might|should|does|do|did|to|without|before|after|when|if|unless)\b/u;
  if (predicate.test(text) || [...words].some((word) => /\p{L}{2}(?:s|ed|ing)$/u.test(word)))
    return words;
  return undefined;
}

export function independent(reason: string, counterexample: string) {
  const why = content(reason);
  const effect = content(counterexample);
  if (!why || !effect) return false;
  return why.size !== effect.size || !why.isSubsetOf(effect);
}
