// Titles and the menu are set in capitals, where "POs" would read "POS": its s stays small.
export default function Caps({ words }: { words: string }) {
  return <>{words.split(/\b(POs)\b/).map((w, i) => (w === "POs" ? <span key={i} className="normal-case">{w}</span> : w))}</>;
}
