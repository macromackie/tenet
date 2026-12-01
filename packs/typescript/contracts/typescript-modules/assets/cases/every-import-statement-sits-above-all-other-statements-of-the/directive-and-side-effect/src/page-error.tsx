'use client';

import './page-error.css';

import type { ReactElement } from 'react';
import { ERROR_TITLE } from './constants.ts';

export function PageError(): ReactElement {
  return <h1>{ERROR_TITLE}</h1>;
}
