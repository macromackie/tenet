import { jwtDecode } from '@acme/tokens/decode';

export const decode = (token: string) => jwtDecode(token);

export const loadChart = () => import('chart.js');
