import { LinkButton } from './link-button.tsx';

type Args = { readonly href: string; readonly label: string };

export const Default = {
  args: { href: '/home', label: 'Home' },
  render: (args: Args) => <LinkButton {...args} />,
};

export const Long = { args: { ...Default.args, label: 'A much longer label' }, render: Default.render };
