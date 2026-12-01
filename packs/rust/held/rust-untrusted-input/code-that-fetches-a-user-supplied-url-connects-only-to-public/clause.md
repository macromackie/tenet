## Code that fetches a user-supplied URL connects only to public addresses, checking the resolved address and every redirect.

Pack.

Without the check, a user can make the server fetch internal hosts, such as a cloud metadata address. A redirect or a
DNS change can point a public name to a private address after the first check.
