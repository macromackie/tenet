const flag = process.argv.indexOf('--token');
const token = process.argv[flag + 1];

console.log(`logged in with a token of ${token?.length ?? 0} characters`);
