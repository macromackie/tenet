export function Drawer({ isOpen, children }: { readonly isOpen: boolean; readonly children: React.ReactNode }) {
  return (
    <aside style={{ width: isOpen ? 320 : 0, overflow: 'hidden', transition: 'width 200ms' }}>
      {children}
    </aside>
  );
}
