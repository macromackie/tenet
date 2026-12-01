export function Drawer({ isOpen, children }: { readonly isOpen: boolean; readonly children: React.ReactNode }) {
  return (
    <aside
      style={{
        opacity: isOpen ? 1 : 0,
        transform: isOpen ? 'translateX(0)' : 'translateX(-100%)',
        transition: 'opacity 200ms, transform 200ms',
      }}
    >
      {children}
    </aside>
  );
}
