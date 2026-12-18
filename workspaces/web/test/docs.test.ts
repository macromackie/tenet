import { test } from "bun:test";
import { verify } from "./fixture.ts";
import { site } from "./site.ts";

test(
  "navigation, reference and excerpts match the standalone walkthrough",
  () => verify(site),
  30000,
);
