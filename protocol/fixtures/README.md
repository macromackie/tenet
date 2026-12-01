# Protocol fixtures

The Rust CLI and the Node worker both test against these files. They show every request and event of the worker
protocol.

- `requests/*.json`: one valid request for each job. Each side must decode every file and encode it back to the same
  JSON value.
- `events/*.jsonl`: valid event streams. Each side must decode every line and encode it back to the same JSON value.
- `invalid/*`: inputs that each side must refuse.
- `slug-vectors.json`: clause sentences and their ids. A slug longer than 64 characters is cut at the last `-` found in
  its first 65 characters, or to 64 characters when there is none.

Only the lead of the rebuild changes these files. A builder that needs a new shape asks for it.
