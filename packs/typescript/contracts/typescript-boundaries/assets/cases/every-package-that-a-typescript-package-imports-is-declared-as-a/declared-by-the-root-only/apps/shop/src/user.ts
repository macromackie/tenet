import { groupBy } from 'lodash-es';

export const byInitial = (names: readonly string[]) => groupBy(names, (name) => name[0]);
