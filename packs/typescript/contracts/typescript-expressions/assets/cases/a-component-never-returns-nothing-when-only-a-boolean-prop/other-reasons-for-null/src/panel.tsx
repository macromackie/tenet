interface User {
  name: string;
}

export function Greeting({ user }: { user: User | undefined }) {
  if (!user) {
    return null;
  }

  return <p>{user.name}</p>;
}

export function Banner({ isVisible, isForced }: { isVisible: boolean; isForced: boolean }) {
  if (!isVisible && !isForced) {
    return null;
  }

  return <aside>Notice</aside>;
}

export function pickLabel({ enabled }: { enabled: boolean }) {
  if (!enabled) {
    return null;
  }

  return 'Enabled';
}
