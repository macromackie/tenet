export const double = (value: number) => {
  const result = value * 2;

  return result;
};

export const stop = (): void => {
  return;
};

export const named = function (value: number) {
  return value;
};

export const holder = {
  read(value: number) {
    return value;
  },
};
