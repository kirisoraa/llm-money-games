/** The placeholder panel of a game tab. The game views come in later changes. */

interface GamePlaceholderProps {
  title: string;
}

export function GamePlaceholder({ title }: GamePlaceholderProps) {
  return (
    <div className="placeholder">
      <h2 className="panel-title">{title}</h2>
      <p>The view of this game is not built yet.</p>
    </div>
  );
}
