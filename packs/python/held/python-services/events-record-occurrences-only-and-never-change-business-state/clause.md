## Events record occurrences only and never change business state, and event payloads exclude credentials and user content.

Pack.

An event that changes state makes replay change state again. Payloads are copied to every consumer, so secrets and user
content do not belong in them.
