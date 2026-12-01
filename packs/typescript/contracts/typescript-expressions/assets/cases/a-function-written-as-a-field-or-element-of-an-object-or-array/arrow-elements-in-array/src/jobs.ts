declare function schedule(jobs: Array<() => void>): void;

schedule([() => console.log('saved'), () => console.log('refreshed')]);
