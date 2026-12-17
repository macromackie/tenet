import type { Rules } from "../inspection.ts";
import { testIntegrity } from "./test-integrity.ts";
import { automationReachability } from "./automation-reachability.ts";
import { automationChecks } from "./automation-checks.ts";
import { verificationParity } from "./verification-parity.ts";
import { stableFailureDispatch } from "./stable-failure-dispatch.ts";

export const universal3 = {
  "test-integrity": [
    "repository",
    "Preserve active verification. Do not silently disable, focus, bypass or vacate an existing check.",
    { ...testIntegrity, example: false },
  ],
  "durable-tests": [
    "repository",
    "Retain tests that protect consequential, distinct behavior. Preserve existing guarantees when replacing, weakening or removing checks.",
    "semantic",
  ],
  "automation-reachability": [
    "repository",
    "Keep executable automation reachable from a maintained entry point, discovery mechanism or documented operational command.",
    { ...automationReachability, example: false },
  ],
  "automation-checks": [
    "repository",
    "Include executable automation and substantial embedded programs in the applicable static verification path.",
    { ...automationChecks, example: false },
  ],
  "verification-parity": [
    "repository",
    "Derive verification from one authoritative task graph. Preserve its selected guarantees and pin reproducibility-critical inputs.",
    { ...verificationParity, example: false },
  ],
  "configuration-lifecycle": [
    "repository",
    "Give each configuration switch and compatibility path a concrete consumer and owner. Give temporary alternatives an observable removal condition.",
    "semantic",
  ],
  "behavior-ownership": [
    "repository",
    "Keep each behavior with one responsible owner. Additional layers must preserve a distinct boundary, guarantee or lifecycle responsibility.",
    "semantic",
  ],
  "stable-failure-dispatch": [
    "repository",
    "Select consequential failure behavior using typed failures or stable identifiers, including through normalization and helper calls.",
    { ...stableFailureDispatch, example: false },
  ],
} satisfies Rules;
