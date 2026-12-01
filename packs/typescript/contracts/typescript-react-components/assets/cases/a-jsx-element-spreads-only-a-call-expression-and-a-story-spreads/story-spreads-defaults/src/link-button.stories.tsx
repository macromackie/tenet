import { LinkButton } from './link-button.tsx';

const defaults = { href: '/home', label: 'Home' };

export const Default = { render: () => <LinkButton {...defaults} /> };
