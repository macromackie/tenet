interface PanelProps {
  isVisible: boolean;
  title: string;
}

export function Panel({ isVisible, title }: PanelProps) {
  if (!isVisible) {
    return null;
  }

  return <section>{title}</section>;
}
