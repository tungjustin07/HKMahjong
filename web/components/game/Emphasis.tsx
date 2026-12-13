/** Renders `**text**` spans from the tutor's strings in bold. */
export default function Emphasis({ text }: { text: string }) {
  const parts = text.split('**');
  return <>{parts.map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part))}</>;
}
