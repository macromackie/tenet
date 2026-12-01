export const stdout = {
  write(line: string): void {
    process.stdout.write(line);
  },
};

export const stderr = {
  write(line: string): void {
    process.stderr.write(line);
  },
};
