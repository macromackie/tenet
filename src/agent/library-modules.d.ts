/** A module that the type declarations of a pi-ai dependency import and that is not installed. */
declare module '@modelcontextprotocol/sdk/client/index.js' {
  /** The MCP client the Google provider can take. Tenet never passes one. */
  export type Client = never;
}

/*
 * Names that the type declarations of a pi-ai dependency use and that this worker's `es2024` library lacks.
 * The worker never calls the Google provider, so these stand-ins only let the declarations load.
 */

/** A fetch input, as the DOM library names it. */
type RequestInfo = Request | string;
/** Fetch headers, as the DOM library names them. */
type HeadersInit = ConstructorParameters<typeof Headers>[0];
/** A websocket error event, as the DOM library names it. */
type ErrorEvent = Event;
/** A websocket close event, as the DOM library names it. */
type CloseEvent = Event;
