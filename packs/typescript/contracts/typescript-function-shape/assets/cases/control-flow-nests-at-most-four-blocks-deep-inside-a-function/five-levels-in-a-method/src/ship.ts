export class Router {
  route(paths: readonly string[], method: string): number {
    let hits = 0;
    for (const path of paths) {
      if (path.length > 0) {
        switch (method) {
          case 'GET': {
            while (hits < 3) {
              hits += 1;
              if (path.startsWith('/')) {
                hits += 1;
              }
            }
            break;
          }
          default:
            hits = 0;
        }
      }
    }

    return hits;
  }
}
