export function ReportList({ lines }: { lines: readonly string[] }) {
  return (
    <ul>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
      {/* eslint-disable-next-line react/no-unescaped-entities -- the quote is part of the label */}
      <li>That's all</li>
    </ul>
  );
}
