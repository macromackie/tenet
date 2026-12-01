import type { ToolCall } from '@acme/agent-sdk';

export function readArguments({ args }: ToolCall): unknown {
  return args;
}

export function readFirstArgument(call: ToolCall): unknown {
  const { args } = call;

  return args;
}
