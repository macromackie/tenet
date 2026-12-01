## A result type is an `enum` with a variant per outcome when independent `Option` fields or booleans would allow contradictory states.

Pack.

Independent fields allow states that cannot happen, such as a success that also has an error. An enum makes each outcome
a variant that carries exactly its own data.
